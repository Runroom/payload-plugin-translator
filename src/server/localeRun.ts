import type { Payload, SanitizedFieldsPermissions } from 'payload'

import { buildUpdateData } from '../core/apply.js'
import { fingerprintOf } from '../core/fingerprint.js'
import type { TranslationPlan } from '../core/plan.js'
import { planTranslation } from '../core/plan.js'
import type { SyncState, SyncWrite } from '../core/sync.js'
import { recordWrites, restoreLocale } from '../core/sync.js'
import { translateUnits } from '../core/translateUnits.js'
import { translatedValue, unitIdsOf } from '../core/units.js'
import type { TranslationProvider } from '../provider/types.js'
import type { Entity, EntityRef } from './entity.js'
import { ConcurrentEditError, LockLostError } from './errors.js'
import type { PathWrite } from './localeHashes.js'
import { dropEdited, syncWritesOf, translatablesOf } from './localeHashes.js'
import { refreshLock } from './lock.js'
import { recordKeyOf, saveRecord } from './records.js'
import type { TranslatorSettings } from './settings.js'
import { loadSync, updateSync } from './sync.js'
import type { TransactionID } from './transaction.js'
import { inTransaction } from './transaction.js'

/**
 * The user who asked for the translation; the job acts on their behalf. `strategy` is the
 * auth strategy that authenticated them (`req.user._strategy`), so access rules that look
 * at it (a second factor, an API key) decide in the job as they did in the request.
 */
export type Requester = { collection: string; id: string; strategy?: string }

export type TranslationJobInput = EntityRef & {
  sourceLocale: string
  targetLocales: string[]
  overwriteEdited: boolean
  requester: Requester
  // Token of the document lock `POST /translate` took for this job.
  lockToken: string
}

export type LocaleRun = {
  payload: Payload
  provider: TranslationProvider
  settings: TranslatorSettings
  input: TranslationJobInput
  // Reads and writes as the requester, so Payload applies their access rules.
  entity: Entity
  sourceLocale: string
  targetLocale: string
  // The requester's field permissions for this pair of locales, checked when the job runs.
  permissions: SanitizedFieldsPermissions
}

export const LOCK_LOST = 'Superseded by a newer translation request'

// Extends the document lock, and stops the run when a newer request took it over: from
// then on that request's job owns the document and its records, and nothing more may be
// written here. Every write the job makes is preceded by this check.
export const assertLock = async ({
  payload,
  input,
}: Pick<LocaleRun, 'payload' | 'input'>): Promise<void> => {
  if (!(await refreshLock(payload, input, input.lockToken)))
    throw new LockLostError(LOCK_LOST)
}

/** The fields every record write of the job carries: which lock holder wrote it. */
export const recordStamp = ({
  lockToken,
}: TranslationJobInput): { lockToken: string } => ({
  lockToken,
})

const translatePlan = async ({
  plan,
  run,
}: {
  plan: TranslationPlan
  run: LocaleRun
}): Promise<PathWrite[]> => {
  const { payload, provider, settings, input, sourceLocale, targetLocale } = run
  const units = new Map(plan.translate.flatMap(unitIdsOf))
  const withMarks = new Set(
    plan.translate
      .filter(value => value.kind === 'richText')
      .flatMap(value => unitIdsOf(value).map(([id]) => id)),
  )
  const result = await translateUnits({
    provider,
    units,
    sourceLocale,
    targetLocale,
    instructions: settings.instructions({ sourceLocale, targetLocale }),
    withMarks: id => withMarks.has(id),
    // The record heartbeat is only for display (`/status`), so a failed save is not worth
    // discarding what was already translated; the lock refresh is what keeps the document.
    onBatch: async () => {
      await assertLock(run)
      try {
        await saveRecord(payload, {
          key: recordKeyOf(input, targetLocale),
          data: { status: 'running', ...recordStamp(input) },
        })
      } catch (err) {
        payload.logger.warn({ err, msg: 'Could not save the translation heartbeat' })
      }
    },
  })
  return plan.translate.map(value => ({
    path: value.path,
    segments: value.segments,
    value: translatedValue(value, result),
  }))
}

// Payload does not merge locales on save. Each save (a version or the document, depending
// on drafts) is written whole from the latest one, so an overlapping save in another
// locale can revert this locale's fields to their previous value. The re-read runs outside
// any transaction: inside the write's own transaction it would only ever see the write
// itself, while the overlapping save waits on the row locks and lands after the commit.
const verifyWrite = async ({
  run,
  writes,
  previous,
}: {
  run: LocaleRun
  writes: SyncWrite[]
  previous: SyncState
}): Promise<void> => {
  if (writes.length === 0) return
  const { entity, targetLocale } = run
  const saved = await entity.read({
    locale: targetLocale,
    withFallback: false,
    asStored: true,
  })
  const values = translatablesOf(run, saved)
  // A field only counts as verified if it holds our output. An empty field, or one with
  // other text, was overwritten between the write and this read.
  const reverted = writes
    .filter(({ path, targetHash }) => {
      const value = values.find(item => item.path === path)
      return targetHash === null || (value ? fingerprintOf(value) : null) !== targetHash
    })
    .map(({ path }) => path)
  if (reverted.length === 0) return
  await assertLock(run)
  await forgetReverted({ run, paths: reverted, previous })
  throw new ConcurrentEditError(
    `A concurrent edit overwrote the ${targetLocale} translation`,
  )
}

// The target's revisions already say it holds our output. A reverted field gets back the
// entry it had before the write; otherwise, on the retry, the text the overlapping save
// put there would match no entry and count as edited by hand. The fields that survived
// keep theirs, so the retry leaves them alone.
const forgetReverted = async ({
  run,
  paths,
  previous,
}: {
  run: LocaleRun
  paths: string[]
  previous: SyncState
}): Promise<void> => {
  const { payload, input, targetLocale } = run
  try {
    await updateSync(payload, {
      ref: input,
      change: state => restoreLocale(state, { paths, locale: targetLocale, previous }),
    })
  } catch (err) {
    payload.logger.error({ err, msg: 'Could not correct the translation revisions' })
  }
}

type Written = {
  writes: PathWrite[]
  written: Record<string, unknown> | null
  // Target fingerprints right before the write, to notice a field Payload refused to write.
  before: Map<string, string | null>
}

// Re-read the target right before writing. The provider calls happen between planning and
// this point, and groups are sent whole, so a stale snapshot would revert non-localized
// data that an import or an editor changed in the meantime. An edit between this read and
// the write can still be lost, but that window is milliseconds, not the provider call.
const writeTranslation = async ({
  run,
  plan,
  writes,
  transactionID,
}: {
  run: LocaleRun
  plan: TranslationPlan
  writes: PathWrite[]
  transactionID: TransactionID | undefined
}): Promise<Written> => {
  const { entity, targetLocale } = run
  const targetDoc = await entity.read({
    locale: targetLocale,
    withFallback: false,
    transactionID,
    asStored: true,
  })
  const before = new Map(
    translatablesOf(run, targetDoc).map(value => [value.path, fingerprintOf(value)]),
  )
  const left = dropEdited({ plan, writes, current: before })
  if (left.length === 0) return { writes: left, written: null, before }
  await entity.write({
    locale: targetLocale,
    data: buildUpdateData({ targetDoc, writes: left }),
    transactionID,
  })
  // The fingerprints come from the saved value: a `beforeChange` hook (a `formatSlug`) can
  // rewrite what was sent.
  const written = await entity.read({
    locale: targetLocale,
    withFallback: false,
    transactionID,
    asStored: true,
  })
  return { writes: left, written, before }
}

export type Outcome = { kept: string[]; translated: boolean }

/** Saves the locale's `done` record, inside the write's transaction when there is one. */
export type SaveOutcome = (
  outcome: Outcome,
  transactionID: TransactionID | undefined,
) => Promise<void>

const unchanged = (plan: TranslationPlan): Outcome => ({
  kept: plan.kept,
  translated: false,
})

type Committed = { outcome: Outcome; synced: SyncWrite[]; verified: boolean }

// The write, the revisions that say the text is ours and the record commit together: a
// save that fails must not leave our text in the document without its revisions, or the
// retry would keep it as a hand edit. Without a transaction there is nothing to wait for,
// so the write is verified before the record says `done`; with one, the verification
// comes after the commit (see `verifyWrite`).
const writeAndRecord = async ({
  run,
  plan,
  translated,
  sync,
  save,
  transactionID,
}: {
  run: LocaleRun
  plan: TranslationPlan
  translated: PathWrite[]
  sync: SyncState
  save: SaveOutcome
  transactionID: TransactionID | undefined
}): Promise<Committed> => {
  const { payload, input, sourceLocale, targetLocale } = run
  const { writes, written, before } = await writeTranslation({
    run,
    plan,
    writes: translated,
    transactionID,
  })
  const synced = written ? syncWritesOf({ plan, writes, written, before, run }) : []
  if (synced.length === 0) {
    const outcome = unchanged(plan)
    await save(outcome, transactionID)
    return { outcome, synced, verified: true }
  }
  await updateSync(payload, {
    ref: input,
    change: state => recordWrites(state, { writes: synced, sourceLocale, targetLocale }),
    transactionID,
  })
  const verified = transactionID === undefined
  if (verified) await verifyWrite({ run, writes: synced, previous: sync })
  const outcome = { kept: plan.kept, translated: true }
  await save(outcome, transactionID)
  return { outcome, synced, verified }
}

const commitTranslation = async ({
  run,
  plan,
  translated,
  sync,
  save,
}: {
  run: LocaleRun
  plan: TranslationPlan
  translated: PathWrite[]
  sync: SyncState
  save: SaveOutcome
}): Promise<Outcome> => {
  const { outcome, synced, verified } = await inTransaction(run.payload, transactionID =>
    writeAndRecord({ run, plan, translated, sync, save, transactionID }),
  )
  // A `done` record is already committed; if the verification finds a field reverted, its
  // revisions are corrected and the locale is retried.
  if (!verified) await verifyWrite({ run, writes: synced, previous: sync })
  return outcome
}

// The source is read without fallback: a field empty in the source locale has nothing of
// its own to translate, and the default locale's text standing in for it would be recorded
// as the source's, at a revision newer than the text it was copied from.
export const execute = async (run: LocaleRun, save: SaveOutcome): Promise<Outcome> => {
  const { payload, entity, input, sourceLocale, targetLocale } = run
  const [sourceDoc, targetDoc, sync] = await Promise.all([
    entity.read({ locale: sourceLocale, withFallback: false }),
    entity.read({ locale: targetLocale, withFallback: false, asStored: true }),
    loadSync(payload, input),
  ])
  const plan = planTranslation({
    source: translatablesOf(run, sourceDoc),
    target: translatablesOf(run, targetDoc),
    sync,
    overwriteEdited: input.overwriteEdited,
    sourceLocale,
    targetLocale,
  })
  if (plan.translate.length === 0) {
    const outcome = unchanged(plan)
    await assertLock(run)
    await save(outcome, undefined)
    return outcome
  }

  const translated = await translatePlan({ plan, run })
  // The provider calls took a while: make sure the lock is still ours before writing.
  await assertLock(run)
  return commitTranslation({ run, plan, translated, sync, save })
}
