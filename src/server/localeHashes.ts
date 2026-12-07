import type { FieldWrite } from '../core/apply.js'
import { fingerprintOf } from '../core/fingerprint.js'
import type { TranslationPlan } from '../core/plan.js'
import { collectTranslatables } from '../core/schema.js'
import type { SyncWrite } from '../core/sync.js'
import type { TranslatableValue } from '../core/types.js'
import type { LocaleRun } from './localeRun.js'

export type PathWrite = FieldWrite & { path: string }

export const translatablesOf = (
  run: LocaleRun,
  doc: Record<string, unknown>,
): TranslatableValue[] =>
  collectTranslatables({
    fields: run.entity.fields,
    data: doc,
    blocks: run.payload.config.blocks ?? [],
    permissions: run.permissions,
  })

// Payload does not reject a field whose row-level `access.update` denies the write (a
// locked row): it silently keeps the previous value. A field saved with the value it held
// right before the write, and not with what was sent, was refused that way. It is listed
// as kept, so the run does not fail, and its revisions stay as they were: a row that is
// still behind is tried again by the next run, once it is unlocked.
const wasRefused = ({
  value,
  sent,
  saved,
  before,
}: {
  value: TranslatableValue
  sent: PathWrite
  saved: TranslatableValue | undefined
  before: string | null | undefined
}): boolean => {
  const savedHash = saved ? fingerprintOf(saved) : null
  if (savedHash === fingerprintOf({ ...value, value: sent.value })) return false
  return savedHash === (before ?? null)
}

// The target fingerprint comes from what Payload saved, not from what was sent. If a
// `beforeChange` hook normalizes the value (a `formatSlug`), a fingerprint of the sent
// value would never match, and the next run would treat the field as edited by hand.
export const syncWritesOf = ({
  plan,
  writes,
  written,
  before,
  run,
}: {
  plan: TranslationPlan
  writes: PathWrite[]
  written: Record<string, unknown>
  before: Map<string, string | null>
  run: LocaleRun
}): SyncWrite[] => {
  const saved = translatablesOf(run, written)
  const result: SyncWrite[] = []
  for (const value of plan.translate) {
    const sent = writes.find(write => write.path === value.path)
    if (!sent) continue
    const savedValue = saved.find(item => item.path === value.path)
    if (wasRefused({ value, sent, saved: savedValue, before: before.get(value.path) })) {
      plan.kept.push(value.path)
      continue
    }
    result.push({
      path: value.path,
      rev: plan.revisions[value.path]!,
      sourceHash: fingerprintOf(value)!,
      targetHash: savedValue ? fingerprintOf(savedValue) : null,
    })
  }
  return result
}

// A planned field whose target no longer holds what it held at planning time was edited
// while the provider ran. It is kept like a hand edit found at planning time, whatever
// `overwriteEdited`: that option covers the edits that existed when the editor asked.
export const dropEdited = ({
  plan,
  writes,
  current,
}: {
  plan: TranslationPlan
  writes: PathWrite[]
  current: Map<string, string | null>
}): PathWrite[] =>
  writes.filter(write => {
    if ((current.get(write.path) ?? null) === plan.targetHashes[write.path]) return true
    plan.kept.push(write.path)
    return false
  })
