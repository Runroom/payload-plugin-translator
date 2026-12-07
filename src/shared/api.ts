// The HTTP contract between the server endpoints and the admin UI.

export const TRANSLATE_PATH = '/translator/translate'
export const STATUS_PATH = '/translator/status'

// Identifies the edited entity in the translate body and in the status query string: a
// global by its slug, a document by collection and id. The status query also takes
// `locale`, the locale open in the admin.
export type EntityQuery = { global: string } | { collection: string; id: string }

export type TranslateOptions = { overwriteEdited: boolean }

export type TranslateRequestBody = EntityQuery & {
  sourceLocale: string
  targetLocales: string[]
} & Partial<TranslateOptions>

export type TranslatorErrorCode =
  | 'bad-request'
  | 'forbidden'
  | 'not-found'
  | 'not-configured'
  | 'busy'
  | 'failed'

export type TranslatorErrorBody = {
  error: TranslatorErrorCode
  busy?: string[]
}

export type TranslateQueuedBody = { queued: string[] }

/**
 * The translation state of one locale, as reported by `GET /status`. The counts are
 * measured against the locale the request names (`locale`, the one open in the admin):
 * they tell what translating from it into this one would do.
 */
export type LocaleStatus = {
  locale: string
  /**
   * `failed` also covers a job that stopped updating its record for 15 minutes, for
   * example because the process died. `source` is a locale without a translation of its
   * own that other locales were translated from; `none`, one nobody translated from.
   */
  state: 'none' | 'source' | 'queued' | 'running' | 'done' | 'failed'
  /** Locale it was last translated from; `null` without a record. */
  sourceLocale: string | null
  /**
   * `changed > 0 || missing > 0`. Not measured (`false`) while the locale is queued,
   * running or failed, for the open locale itself, or without read access to both.
   */
  stale: boolean
  /** Fields a translation from the open locale would update: this locale is behind. */
  changed: number
  /** Fields with text in the open locale that are empty in this one. */
  missing: number
  /**
   * Fields a translation from the open locale would keep: this locale was edited by
   * hand there, or holds a more recent revision than the open locale.
   */
  newer: number
  /**
   * Only for the open locale's own row: fields some other locale holds a more recent
   * text of. `0` in every other row.
   */
  behind: number
  /** The locale that is more recent on most of the `behind` fields; `null` when none. */
  newestLocale: string | null
  error: string | null
  /** Last time the job actually wrote something. */
  translatedAt: string | null
  /** Texts the last run left untouched because they were the locale's own. */
  kept: number
}

export const isPendingState = (state: LocaleStatus['state']): boolean =>
  state === 'queued' || state === 'running'

/** The body of a successful `GET /api/translator/status`. */
export type StatusResponse = {
  /** `false` when `provider` is `null`; the admin then hides the control. */
  enabled: boolean
  /** `true` for entities without drafts, where a translation goes live at once. */
  writesLive: boolean
  /**
   * Date of the latest published version, used to tell whether a translated draft has been
   * published since. Always `null` without drafts or if never published.
   */
  lastPublishedAt: string | null
  /** One entry per locale of the entity, in config order. */
  locales: LocaleStatus[]
}
