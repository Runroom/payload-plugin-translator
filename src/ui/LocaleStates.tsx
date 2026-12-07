'use client'

import { Button } from '@payloadcms/ui'
import type { ReactElement, ReactNode } from 'react'
import { useId, useLayoutEffect, useRef } from 'react'

import type { LocaleStatus } from '../shared/api.js'
import { isPendingState } from '../shared/api.js'
import type { Tone } from './Notice.js'
import { Spinner } from './Notice.js'
import { useTranslator } from './TranslatorContext.js'
import type { Translate, TranslatorKey } from './messages.js'
import { failedMessage } from './messages.js'
import { formatRelative } from './relativeTime.js'

type RowState =
  | 'none'
  | 'upToDate'
  | 'stale'
  | 'newer'
  | 'queued'
  | 'running'
  | 'draftReady'
  | 'published'
  | 'failed'

const STATES: Record<RowState, { key: TranslatorKey; tone: Tone }> = {
  none: { key: 'translator:stateNone', tone: 'neutral' },
  upToDate: { key: 'translator:stateUpToDate', tone: 'success' },
  stale: { key: 'translator:stateStale', tone: 'warning' },
  newer: { key: 'translator:stateNewer', tone: 'info' },
  queued: { key: 'translator:stateQueued', tone: 'info' },
  running: { key: 'translator:stateRunning', tone: 'info' },
  draftReady: { key: 'translator:stateDraftReady', tone: 'success' },
  published: { key: 'translator:statePublished', tone: 'success' },
  failed: { key: 'translator:stateFailed', tone: 'error' },
}

const isFreshlyDone = (state: RowState): boolean =>
  state === 'draftReady' || state === 'published'

// A locale nobody translated into or from, with nothing a translation would update or
// keep: whatever is pending there is only empty fields.
const isUntranslated = (item: LocaleStatus): boolean =>
  item.state === 'none' && item.changed === 0 && item.newer === 0

/** Out of date against the open locale, and already translated at some point. */
export const isOutOfDate = (item: LocaleStatus): boolean =>
  item.stale && !isUntranslated(item)

// Only locales translated during this visit get "Review", and their pill says where the
// translation ended up: a draft pending publication, or already published when the entity
// has no drafts.
const rowState = ({
  item,
  translated,
  writesLive,
}: {
  item: LocaleStatus
  translated: string[]
  writesLive: boolean
}): RowState => {
  if (item.state === 'failed' || isPendingState(item.state)) return item.state as RowState
  if (isUntranslated(item)) return 'none'
  if (item.stale) return 'stale'
  if (item.state === 'done' && translated.includes(item.locale))
    return writesLive ? 'published' : 'draftReady'
  return item.newer > 0 ? 'newer' : 'upToDate'
}

type RowProps = {
  item: LocaleStatus
  label: string
  // Name of the locale this one was last translated from.
  sourceLabel: string
  // Name of the locale open in the admin, which the counts are measured against.
  openLabel: string
  state: RowState
  selected: boolean
  onToggle: () => void
  onRetry: () => void
  retryDescribedBy: string
  busy: boolean
}

const provenance = (
  { item, sourceLabel }: RowProps,
  { t, language }: { t: Translate; language: string },
): string | null => {
  if (item.translatedAt) {
    const when = formatRelative({ date: item.translatedAt, now: Date.now(), language })
    return t('translator:translatedFrom', { source: sourceLabel, when })
  }
  return item.state === 'source' ? t('translator:originalText') : null
}

const rowDetails = (
  props: RowProps,
  context: { t: Translate; language: string },
): string[] => {
  const { item, openLabel, state } = props
  const { t } = context
  const failure = state === 'failed' ? failedMessage(item.error) : null
  return [
    failure ? t(failure.key, failure.vars) : null,
    state === 'stale' && item.changed > 0
      ? t('translator:changedCount', { count: item.changed, source: openLabel })
      : null,
    state === 'stale' && item.missing > 0
      ? t('translator:missingCount', { count: item.missing })
      : null,
    item.newer > 0
      ? t('translator:newerCount', { count: item.newer, source: openLabel })
      : null,
    provenance(props, context),
  ].filter((text): text is string => text !== null)
}

const StatePill = ({ id, state }: { id: string; state: RowState }): ReactElement => {
  const { t } = useTranslator()
  return (
    <span id={id} className="rr-translator__pill" data-tone={STATES[state].tone}>
      {state === 'running' ? (
        <Spinner />
      ) : (
        <span className="rr-translator__pill-dot" aria-hidden="true" />
      )}
      {t(STATES[state].key)}
    </span>
  )
}

// The actions are inert until the batch ends: while a locale is in progress, "Review" would
// open text the job may still rewrite and "Retry" would get a 409. They stay mounted with
// `aria-disabled`, like the submit button, because unmounting them would drop the focus of
// a user who just pressed "Retry" onto the `<dialog>`.
const inertProps = (busy: boolean): Record<string, string | undefined> => ({
  'aria-disabled': busy ? 'true' : undefined,
})

const ReviewAction = ({
  item,
  label,
  busy,
}: Pick<RowProps, 'item' | 'label' | 'busy'>): ReactElement | null => {
  const { t, linkOf } = useTranslator()
  const link = linkOf(item.locale)
  if (!link) return null
  return (
    <Button
      el="anchor"
      url={link.href}
      newTab={link.newTab}
      buttonStyle="secondary"
      size="small"
      margin={false}
      className={busy ? 'btn--disabled' : undefined}
      extraButtonProps={inertProps(busy)}
      // With `onClick`, Payload's `Button` cancels the link navigation.
      onClick={busy ? (): void => {} : undefined}
    >
      {t('translator:review')}{' '}
      <span className="rr-translator__sr-only">
        {label}
        {link.newTab ? ` ${t('translator:opensInNewTab')}` : null}
      </span>
    </Button>
  )
}

const rowActions = (props: RowProps, t: Translate): ReactElement | null => {
  const { label, state, onRetry, retryDescribedBy, busy } = props
  if (isFreshlyDone(state)) return <ReviewAction {...props} />
  if (state === 'failed') {
    return (
      <Button
        buttonStyle="secondary"
        size="small"
        margin={false}
        className={busy ? 'btn--disabled' : undefined}
        extraButtonProps={{ ...inertProps(busy), 'aria-describedby': retryDescribedBy }}
        onClick={() => {
          if (!busy) onRetry()
        }}
      >
        {t('translator:retry')} <span className="rr-translator__sr-only">{label}</span>
      </Button>
    )
  }
  return null
}

// When the retried locale becomes "Queued", its button unmounts while it has focus, so
// focus returns to the checkbox of the same row. Whether the button had focus is checked on
// unmount, while it is still in the document, and focus is moved afterwards only if
// nothing else took it.
const RowActions = ({
  fallbackFocus,
  children,
}: {
  fallbackFocus: { current: HTMLElement | null }
  children: ReactNode
}): ReactElement => {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const container = ref.current
    const target = fallbackFocus.current
    return (): void => {
      if (!container?.contains(document.activeElement)) return
      queueMicrotask(() => {
        const lost =
          document.activeElement === null || document.activeElement === document.body
        if (target?.isConnected && lost) target.focus()
      })
    }
  }, [fallbackFocus])
  return (
    <div ref={ref} className="rr-translator__row-actions">
      {children}
    </div>
  )
}

const LocaleRow = (props: RowProps): ReactElement => {
  const { label, state, selected, onToggle } = props
  const { t, language } = useTranslator()
  const inputId = useId()
  const stateId = `${inputId}-state`
  const detailsId = `${inputId}-details`
  const checkboxRef = useRef<HTMLInputElement>(null)
  const details = rowDetails(props, { t, language })
  const actions = rowActions(props, t)
  return (
    <li className="rr-translator__row" data-state={state}>
      <input
        ref={checkboxRef}
        id={inputId}
        type="checkbox"
        className="rr-translator__checkbox"
        checked={selected}
        aria-describedby={details.length > 0 ? `${stateId} ${detailsId}` : stateId}
        onChange={onToggle}
      />
      <div className="rr-translator__row-main">
        <div className="rr-translator__row-title">
          <label htmlFor={inputId} className="rr-translator__row-label">
            {label}
          </label>
          <StatePill id={stateId} state={state} />
        </div>
        {details.length > 0 ? (
          <p id={detailsId} className="rr-translator__row-details">
            {details.map(text => (
              <span key={text} className="rr-translator__detail">
                {text}
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {actions ? (
        <RowActions key={state} fallbackFocus={checkboxRef}>
          {actions}
        </RowActions>
      ) : null}
    </li>
  )
}

export const LocaleStates = ({
  locales,
  selected,
  translated,
  busy,
  error,
  onToggle,
  onRetry,
  retryDescribedBy,
  writesLive,
}: {
  locales: LocaleStatus[]
  selected: string[]
  translated: string[]
  busy: boolean
  error: string | null
  onToggle: (code: string) => void
  onRetry: (code: string) => void
  retryDescribedBy: string
  writesLive: boolean
}): ReactElement => {
  const { t, labelOf, sourceLabelOf, openLabel } = useTranslator()
  const errorId = useId()
  return (
    <fieldset
      className="rr-translator__section"
      aria-describedby={error ? errorId : undefined}
    >
      <legend className="rr-translator__section-title">
        {t('translator:languages')}
      </legend>
      <ul className="rr-translator__rows">
        {locales.map(item => (
          <LocaleRow
            key={item.locale}
            item={item}
            label={labelOf(item.locale)}
            sourceLabel={sourceLabelOf(item)}
            openLabel={openLabel}
            state={rowState({ item, translated, writesLive })}
            selected={selected.includes(item.locale)}
            onToggle={() => onToggle(item.locale)}
            onRetry={() => onRetry(item.locale)}
            retryDescribedBy={retryDescribedBy}
            busy={busy}
          />
        ))}
      </ul>
      {/* Always mounted, even when empty, so screen readers announce the error when it
          appears. */}
      <p id={errorId} role="alert" className="rr-translator__field-error">
        {error}
      </p>
    </fieldset>
  )
}
