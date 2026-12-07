/** A locale's text fingerprint when it was last in sync, and the revision it held then. */
export type LocaleSync = { hash: string; rev: number }

/**
 * One translatable field across every locale: `rev` is its latest revision, and each
 * locale keeps the revision its text was synced at.
 */
export type FieldSync = { rev: number; locales: Record<string, LocaleSync> }

/** The revisions of an entity's fields, by field path. */
export type SyncState = Record<string, FieldSync>

// `edited` is text no translation accounts for: a hand edit, an import, or text older than
// the plugin. Its version sits half a step above the field's latest revision, so it is
// newer than every synced locale and equal to another pending edit, which is a conflict
// and not a winner.
export type Standing =
  | { kind: 'empty' }
  | { kind: 'current'; version: number }
  | { kind: 'edited'; version: number }

export const standingOf = ({
  field,
  locale,
  hash,
}: {
  field: FieldSync | undefined
  locale: string
  hash: string | null
}): Standing => {
  if (hash === null) return { kind: 'empty' }
  const entry = field?.locales[locale]
  if (entry?.hash === hash) return { kind: 'current', version: entry.rev }
  return { kind: 'edited', version: (field?.rev ?? 0) + 0.5 }
}

export type Decision = 'skip' | 'translate' | 'unchanged' | 'kept'

// `overwriteEdited` only reaches the fields that would be kept: text of the target's own
// (a pending edit, or a revision newer than the source's).
export const decide = ({
  source,
  target,
  overwriteEdited,
}: {
  source: Standing
  target: Standing
  overwriteEdited: boolean
}): Decision => {
  if (source.kind === 'empty') return 'skip'
  if (target.kind === 'empty') return 'translate'
  if (target.kind === 'current' && source.version > target.version) return 'translate'
  // Equal versions with a synced target mean a synced source too: an edit is never whole.
  if (target.kind === 'current' && source.version === target.version) return 'unchanged'
  return overwriteEdited ? 'translate' : 'kept'
}

// The revision a translation is written at. A pending edit in the source becomes a new
// revision, and so does a source forced over a target while behind the field's latest
// revision: it is the winner from then on. A source already at the latest revision keeps
// it, also when it overwrites a hand edit, so the other targets of the same job (and of
// its retries) land on the same revision instead of leaving the first ones behind.
export const revisionOf = ({
  field,
  source,
  target,
}: {
  field: FieldSync | undefined
  source: Standing
  target: Standing
}): number => {
  const latest = field?.rev ?? 0
  if (source.kind !== 'current') return latest + 1
  const forced = target.kind !== 'empty' && target.version > source.version
  return forced && source.version < latest ? latest + 1 : source.version
}

/** A field written into a target: the revision and the fingerprints both sides held. */
export type SyncWrite = {
  path: string
  rev: number
  sourceHash: string
  // `null` when what Payload saved is empty (a hook emptied it).
  targetHash: string | null
}

const EMPTY_FIELD: FieldSync = { rev: 0, locales: {} }

const withLocale = (
  locales: FieldSync['locales'],
  locale: string,
  entry: LocaleSync | undefined,
): FieldSync['locales'] => {
  const { [locale]: _dropped, ...rest } = locales
  return entry ? { ...rest, [locale]: entry } : rest
}

// Only the written paths change, and in them only the two locales of the run: every other
// entry (other locales, fields the requester may not touch) stays as it was.
export const recordWrites = (
  state: SyncState,
  {
    writes,
    sourceLocale,
    targetLocale,
  }: { writes: SyncWrite[]; sourceLocale: string; targetLocale: string },
): SyncState => {
  const next = { ...state }
  for (const { path, rev, sourceHash, targetHash } of writes) {
    const field = next[path] ?? EMPTY_FIELD
    const locales = withLocale(
      withLocale(field.locales, sourceLocale, { hash: sourceHash, rev }),
      targetLocale,
      targetHash === null ? undefined : { hash: targetHash, rev },
    )
    next[path] = { rev: Math.max(field.rev, rev), locales }
  }
  return next
}

// Puts a locale's entries back to what `previous` held for `paths`: a write that a
// concurrent save reverted no longer holds the text its entry describes.
export const restoreLocale = (
  state: SyncState,
  { paths, locale, previous }: { paths: string[]; locale: string; previous: SyncState },
): SyncState => {
  const next = { ...state }
  for (const path of paths) {
    const field = next[path]
    if (!field) continue
    next[path] = {
      ...field,
      locales: withLocale(field.locales, locale, previous[path]?.locales[locale]),
    }
  }
  return next
}

/** The per-target fingerprints the records kept before the revisions existed. */
export type LegacyFieldHashes = Record<
  string,
  { source: string; output: string | null; sourceLocale?: string }
>

export type LegacyRecord = {
  targetLocale: string
  sourceLocale?: string | null
  translatedAt?: string | null
  fields?: LegacyFieldHashes | null
}

const timeOf = (record: LegacyRecord): number =>
  record.translatedAt ? Date.parse(record.translatedAt) : 0

// The revisions an entity translated before they existed would have: its records are
// replayed oldest first. A target translated from text its source still held shares the
// source's revision; a source whose text had changed by then gets a new one. An entry
// without output was a field kept as a hand edit, which is what the missing entry says.
export const deriveSync = ({
  records,
  defaultLocale,
}: {
  records: LegacyRecord[]
  defaultLocale: string
}): SyncState => {
  let state: SyncState = {}
  for (const record of records.toSorted((a, b) => timeOf(a) - timeOf(b))) {
    for (const [path, entry] of Object.entries(record.fields ?? {})) {
      if (entry.output === null) continue
      const sourceLocale = entry.sourceLocale ?? record.sourceLocale ?? defaultLocale
      const field = state[path] ?? EMPTY_FIELD
      const known = field.locales[sourceLocale]
      const rev = known?.hash === entry.source ? known.rev : field.rev + 1
      state = recordWrites(state, {
        writes: [{ path, rev, sourceHash: entry.source, targetHash: entry.output }],
        sourceLocale,
        targetLocale: record.targetLocale,
      })
    }
  }
  return state
}
