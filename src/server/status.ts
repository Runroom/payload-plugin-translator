import type { PayloadRequest } from 'payload'

import { mergeFieldPermissions } from '../core/permissions.js'
import type { Pending } from '../core/plan.js'
import { behindOf, countPending, newerPaths } from '../core/plan.js'
import { collectTranslatables } from '../core/schema.js'
import type { TranslatableValue } from '../core/types.js'
import type { LocaleStatus, StatusResponse } from '../shared/api.js'
import { isPendingState } from '../shared/api.js'
import type { DocPermissions } from './docAccess.js'
import { docPermissions } from './docAccess.js'
import type { Entity, EntityRef } from './entity.js'
import { defaultLocaleOf, entityOf, localesOf } from './entity.js'
import { BUSY_WINDOW_MS } from './limits.js'
import { notifyLiveWrites } from './liveWrites.js'
import { findLock, isLiveLock } from './lock.js'
import type { TranslationRecord } from './records.js'
import { findRecords } from './records.js'
import type { TranslatorSettings } from './settings.js'
import { loadSync } from './sync.js'

type LocaleRecord = TranslationRecord & { targetLocale: string }

type Translatables = TranslatableValue[]

// A record whose process died stays `running` forever, so it stops blocking a new
// translation once the busy window has passed.
const isBusy = (
  record: Pick<TranslationRecord, 'status' | 'updatedAt'> | undefined,
): boolean =>
  record !== undefined &&
  isPendingState(record.status) &&
  Date.now() - Date.parse(record.updatedAt) < BUSY_WINDOW_MS

// A locale measured against the open one. `newerPaths` are the fields it holds a more
// recent text of, which add up to the open locale's own `behind`.
type Comparison = Pending & { newerPaths: string[] }

const NOT_COMPARED: Pick<LocaleStatus, 'stale' | 'changed' | 'missing' | 'newer'> = {
  stale: false,
  changed: 0,
  missing: 0,
  newer: 0,
}

const NOT_BEHIND: Pick<LocaleStatus, 'behind' | 'newestLocale'> = {
  behind: 0,
  newestLocale: null,
}

// A locale whose job is pending or failed has nothing to measure yet.
const staleness = (
  state: LocaleStatus['state'],
  comparison: Comparison | undefined,
): typeof NOT_COMPARED => {
  if (!comparison || isPendingState(state) || state === 'failed') return NOT_COMPARED
  const { changed, missing, newer } = comparison
  return { stale: changed > 0 || missing > 0, changed, missing, newer }
}

const INTERRUPTED_ERROR =
  'The translation was interrupted before it finished; you can start it again'

// A `queued`/`running` record is still pending while the document's lock has a heartbeat:
// the job refreshes the lock, not the records of the locales still to come, so in a long
// job those pass the busy window before their turn. Without a live lock an expired record
// no longer blocks anything (`isBusy`), so the UI shows it as a failure that can be
// retried instead of an endless "Translating…". This is decided on read; `/status` never
// writes to the records.
const stateOf = (
  record: LocaleRecord,
  locked: boolean,
): Pick<LocaleStatus, 'state' | 'error'> => {
  if (isPendingState(record.status) && !locked && !isBusy(record))
    return { state: 'failed', error: INTERRUPTED_ERROR }
  return { state: record.status, error: record.error ?? null }
}

// A locale without a record of its own is either untouched or the one other locales were
// translated from.
const jobOf = ({
  record,
  locked,
  isSource,
}: {
  record: LocaleRecord | undefined
  locked: boolean
  isSource: boolean
}): Pick<LocaleStatus, 'state' | 'error'> =>
  record ? stateOf(record, locked) : { state: isSource ? 'source' : 'none', error: null }

const localeStatus = ({
  locale,
  record,
  comparison,
  locked,
  isSource,
  behind = NOT_BEHIND,
}: {
  locale: string
  record: LocaleRecord | undefined
  comparison: Comparison | undefined
  locked: boolean
  isSource: boolean
  // Only for the open locale's own row.
  behind?: typeof NOT_BEHIND
}): LocaleStatus => {
  const { state, error } = jobOf({ record, locked, isSource })
  return {
    locale,
    state,
    sourceLocale: record?.sourceLocale ?? null,
    ...staleness(state, comparison),
    ...behind,
    error,
    translatedAt: record?.translatedAt ?? null,
    kept: record?.kept?.length ?? 0,
  }
}

type LocaleAccess = Map<string, DocPermissions>

// Access rules may depend on `req.locale`, so read permission is decided per locale. The
// checks run one after the other: each one sets the locale on the shared request.
const accessByLocale = async ({
  req,
  ref,
  locales,
}: {
  req: PayloadRequest
  ref: EntityRef
  locales: string[]
}): Promise<LocaleAccess> => {
  const access: LocaleAccess = new Map()
  for (const locale of locales) {
    access.set(locale, await docPermissions({ req, ref, locale }))
  }
  return access
}

const canRead = (access: LocaleAccess, locale: string): boolean =>
  access.get(locale)?.read === true

type Doc = Record<string, unknown>

// The documents the comparisons need, one per locale the requester may read. The open
// locale is read as a translation from it would read its source: as the requester and
// without fallback, so a field empty there counts as empty. The others are read as stored:
// only counts come out of them, so a field the requester may update but not read there
// still counts.
const readDocs = async ({
  entity,
  access,
  openLocale,
  otherLocales,
}: {
  entity: Entity
  access: LocaleAccess
  openLocale: string
  otherLocales: string[]
}): Promise<{ open: Doc | undefined; others: Map<string, Doc> }> => {
  const readable = otherLocales.filter(locale => canRead(access, locale))
  const [open, ...others] = await Promise.all([
    canRead(access, openLocale)
      ? entity.read({ locale: openLocale, withFallback: false })
      : undefined,
    ...readable.map(locale =>
      entity.read({ locale, withFallback: false, asStored: true }),
    ),
  ])
  return {
    open,
    others: new Map(readable.map((locale, index) => [locale, others[index]!])),
  }
}

// Every other locale is compared with the open one, the source of the translation the
// drawer would start, with the fields the requester may read there and update in the
// target, as that translation would. Without read permission on either locale there is
// nothing to compare: the counts would tell about text the requester may not see.
const comparisons = async ({
  req,
  ref,
  entity,
  access,
  openLocale,
  otherLocales,
}: {
  req: PayloadRequest
  ref: EntityRef
  entity: Entity
  access: LocaleAccess
  openLocale: string
  otherLocales: string[]
}): Promise<Map<string, Comparison>> => {
  const [{ open, others }, sync] = await Promise.all([
    readDocs({ entity, access, openLocale, otherLocales }),
    loadSync(req.payload, ref),
  ])
  const blocks = req.payload.config.blocks ?? []
  const result = new Map<string, Comparison>()
  if (!open) return result
  for (const [targetLocale, target] of others) {
    const permissions = mergeFieldPermissions(
      access.get(openLocale)!.fields,
      access.get(targetLocale)!.fields,
    )
    const collect = (data: Doc): Translatables =>
      collectTranslatables({ fields: entity.fields, data, blocks, permissions })
    const pair = {
      source: collect(open),
      target: collect(target),
      sync,
      sourceLocale: openLocale,
      targetLocale,
    }
    result.set(targetLocale, { ...countPending(pair), newerPaths: newerPaths(pair) })
  }
  return result
}

export const buildStatus = async ({
  req,
  settings,
  ref,
  locale,
}: {
  req: PayloadRequest
  settings: TranslatorSettings
  ref: EntityRef
  // The locale open in the admin, which every row is measured against.
  locale?: string
}): Promise<StatusResponse | null> => {
  const { payload } = req
  const config = localesOf(settings, ref)
  // Read as the requester, so Payload applies their access rules to what is compared.
  const entity = config ? entityOf(payload, ref, { user: req.user ?? undefined }) : null
  if (!config || !entity) return null
  const defaultLocale = defaultLocaleOf(payload)
  const openLocale = locale ?? defaultLocale
  const [doc, records, lock] = await Promise.all([
    entity.find({ locale: defaultLocale }),
    findRecords(payload, ref),
    findLock(payload, ref),
  ])
  if (!doc) return null
  const locked = lock !== null && isLiveLock(lock)
  // Locales some record was translated from, whatever its state; a record without
  // `sourceLocale` was translated from the default locale.
  const usedAsSource = new Set(records.map(item => item.sourceLocale ?? defaultLocale))
  const access = await accessByLocale({
    req,
    ref,
    locales: [...new Set([...config.locales, openLocale])],
  })
  // A requester who cannot read the document in any of its locales gets no status, as if
  // it did not exist. One readable locale is enough: the others are reported without
  // comparison data.
  if (!config.locales.some(item => canRead(access, item))) return null
  if (entity.writesLive) await notifyLiveWrites({ req, settings, ref, records })
  const otherLocales = config.locales.filter(item => item !== openLocale)
  const [compared, lastPublishedAt] = await Promise.all([
    comparisons({ req, ref, entity, access, openLocale, otherLocales }),
    entity.lastPublishedAt(),
  ])
  const behind = behindOf(
    otherLocales.map(item => ({
      locale: item,
      paths: compared.get(item)?.newerPaths ?? [],
    })),
  )
  return {
    enabled: settings.provider !== null,
    writesLive: entity.writesLive,
    lastPublishedAt,
    locales: config.locales.map(item =>
      localeStatus({
        locale: item,
        record: records.find(record => record.targetLocale === item),
        comparison: compared.get(item),
        locked,
        isSource: usedAsSource.has(item),
        behind: item === openLocale ? behind : undefined,
      }),
    ),
  }
}
