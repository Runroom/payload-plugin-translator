import { fingerprintOf } from './fingerprint.js'
import type { Decision, Standing, SyncState } from './sync.js'
import { decide, revisionOf, standingOf } from './sync.js'
import type { TranslatableValue } from './types.js'

export type TranslationPlan = {
  translate: TranslatableValue[]
  kept: string[]
  // Target fingerprint of every field in `translate` when it was planned, to notice a
  // field edited while the provider ran.
  targetHashes: Record<string, string | null>
  // The revision every field in `translate` is written at.
  revisions: Record<string, number>
}

type Pair = {
  source: TranslatableValue[]
  target: TranslatableValue[]
  sync: SyncState
  sourceLocale: string
  targetLocale: string
}

type Assessed = {
  value: TranslatableValue
  targetHash: string | null
  source: Standing
  target: Standing
}

const assess = ({
  source,
  target,
  sync,
  sourceLocale,
  targetLocale,
}: Pair): Assessed[] => {
  const targetByPath = new Map(target.map(value => [value.path, value]))
  return source.map(value => {
    const targetValue = targetByPath.get(value.path)
    const targetHash = targetValue ? fingerprintOf(targetValue) : null
    const field = sync[value.path]
    return {
      value,
      targetHash,
      source: standingOf({ field, locale: sourceLocale, hash: fingerprintOf(value) }),
      target: standingOf({ field, locale: targetLocale, hash: targetHash }),
    }
  })
}

const decisions = (
  pair: Pair,
  overwriteEdited: boolean,
): (Assessed & { decision: Decision })[] =>
  assess(pair).map(item => ({
    ...item,
    decision: decide({ source: item.source, target: item.target, overwriteEdited }),
  }))

export const planTranslation = ({
  overwriteEdited,
  sync = {},
  ...pair
}: Omit<Pair, 'sync'> & {
  sync?: SyncState
  overwriteEdited: boolean
}): TranslationPlan => {
  const plan: TranslationPlan = {
    translate: [],
    kept: [],
    targetHashes: {},
    revisions: {},
  }
  for (const item of decisions({ ...pair, sync }, overwriteEdited)) {
    const { path } = item.value
    if (item.decision === 'kept') plan.kept.push(path)
    if (item.decision !== 'translate') continue
    plan.translate.push(item.value)
    plan.targetHashes[path] = item.targetHash
    plan.revisions[path] = revisionOf({
      field: sync[path],
      source: item.source,
      target: item.target,
    })
  }
  return plan
}

export type Pending = { changed: number; missing: number; newer: number }

// What translating `sourceLocale` into `targetLocale` would do, without overwriting: the
// same decisions as `planTranslation`, so the counts predict the run. `missing` are the
// fields it would fill, `changed` the ones it would update, `newer` the ones it would keep.
export const countPending = (pair: Pair): Pending => {
  const pending: Pending = { changed: 0, missing: 0, newer: 0 }
  for (const { decision, target } of decisions(pair, false)) {
    if (decision === 'kept') pending.newer += 1
    if (decision !== 'translate') continue
    if (target.kind === 'empty') pending.missing += 1
    else pending.changed += 1
  }
  return pending
}

// Fields whose text in the target is more recent than in the source: a newer revision, or
// a pending edit over the source's synced text. Two pending edits are a conflict, not one
// being newer.
export const newerPaths = (pair: Pair): string[] =>
  assess(pair)
    .filter(
      ({ source, target }) =>
        source.kind !== 'empty' &&
        target.kind !== 'empty' &&
        target.version > source.version,
    )
    .map(({ value }) => value.path)

// How far behind the open locale is: the fields some other locale holds a newer text of,
// and the locale that is newer on most of them. `newer` comes in config order, which
// settles a tie.
export const behindOf = (
  newer: { locale: string; paths: string[] }[],
): { behind: number; newestLocale: string | null } => {
  const behind = new Set(newer.flatMap(item => item.paths)).size
  const newest = newer.reduce<{ locale: string; paths: string[] } | null>(
    (best, item) => (item.paths.length > (best?.paths.length ?? 0) ? item : best),
    null,
  )
  return { behind, newestLocale: newest?.locale ?? null }
}
