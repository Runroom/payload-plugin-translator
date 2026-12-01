'use client'

import { Button } from '@payloadcms/ui'
import type { ReactElement } from 'react'

import type { LocaleStatus } from '../shared/api.js'
import { Notice } from './Notice.js'
import { useTranslator } from './TranslatorContext.js'
import { failedMessage } from './messages.js'
import { reloadPage } from './reloadPage.js'
import { isInFlight } from './useTranslatorStatus.js'

// The notice for the open locale lives in the controls bar, where a second line would clip
// Payload's metadata. Its visible text is short; the full sentence goes to screen readers
// (and, for a translation in progress, to the drawer).
//
// It follows the state of the open locale, not of the batch, so "ready" shows as soon as
// this locale finishes even if another one is still in progress. `sourceLocale` is the
// locale this one was translated from, which staleness is measured against.
type Props = {
  item: LocaleStatus
  seen: string[]
  unpublishedDraft: boolean
  sourceLocale: string
  sourceLabel: string
  // `false` in a nested drawer, where reloading the page would reload the parent document.
  canReload: boolean
}

// Reloading is the only way for the open form to get the translated text, and saving
// without reloading makes the old form overwrite the translation. That is why this is a
// warning and not a success.
const ReadyNotice = ({ canReload }: Pick<Props, 'canReload'>): ReactElement => {
  const { t } = useTranslator()
  return (
    <Notice
      tone="warning"
      icon="warning"
      srText={t(
        canReload ? 'translator:readyThisLocale' : 'translator:readyNestedThisLocale',
      )}
      action={
        canReload ? (
          <Button
            buttonStyle="secondary"
            size="small"
            margin={false}
            onClick={reloadPage}
          >
            {t('translator:reload')}
          </Button>
        ) : null
      }
    >
      {t(canReload ? 'translator:readyShort' : 'translator:readyNestedShort')}
    </Notice>
  )
}

const StaleNotice = ({
  item,
  sourceLocale,
  sourceLabel,
}: Pick<Props, 'item' | 'sourceLocale' | 'sourceLabel'>): ReactElement => {
  const { t, linkOf } = useTranslator()
  const link = linkOf(sourceLocale)
  return (
    <Notice
      tone="warning"
      icon="warning"
      srText={t(
        item.changed > 0 ? 'translator:staleNotice' : 'translator:missingNotice',
        { source: sourceLabel },
      )}
      action={
        link ? (
          <a
            className="rr-translator__notice-link"
            href={link.href}
            {...(link.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {t('translator:goToSource', { source: sourceLabel })}
            {link.newTab ? (
              <span className="rr-translator__sr-only">
                {' '}
                {t('translator:opensInNewTab')}
              </span>
            ) : null}
          </a>
        ) : null
      }
    >
      {t('translator:staleShort')}
    </Notice>
  )
}

// A failure of the open locale is always reported, whether or not it was seen during this
// visit. That includes an interrupted translation, which is only discovered on coming back.
export const TargetNotice = ({
  item,
  seen,
  unpublishedDraft,
  sourceLocale,
  sourceLabel,
  canReload,
}: Props): ReactElement | null => {
  const { t } = useTranslator()
  if (item.state === 'none' || item.state === 'source') return null
  if (isInFlight(item)) {
    return (
      <Notice tone="info" icon="progress" srText={t('translator:translatingThisLocale')}>
        {t('translator:translatingShort')}
      </Notice>
    )
  }
  if (item.state === 'failed') {
    const failure = failedMessage(item.error)
    return (
      <Notice tone="error" icon="warning" srText={t(failure.key, failure.vars)}>
        {t('translator:failedShort')}
      </Notice>
    )
  }
  if (seen.includes(item.locale)) return <ReadyNotice canReload={canReload} />
  if (item.stale) {
    return (
      <StaleNotice item={item} sourceLocale={sourceLocale} sourceLabel={sourceLabel} />
    )
  }
  if (!unpublishedDraft) return null
  return (
    <Notice tone="info" icon="info" srText={t('translator:unpublishedThisLocale')}>
      {t('translator:unpublishedShort')}
    </Notice>
  )
}
