import type { es } from './es.js'

export const en: typeof es = {
  translator: {
    translate: 'Translate',
    drawerTitle: 'Translate from {{source}}',
    languages: 'Languages',
    options: 'Options',
    overwriteEdited: 'Also overwrite texts edited by hand',
    overwriteEditedHint:
      'Also translate from this language the fields that have changes of their own in the selected languages (hand corrections, imports or more recent versions). Those changes will be lost.',
    submit: 'Translate',
    stateNone: 'Not translated',
    stateUpToDate: 'Up to date',
    stateStale: 'Out of date',
    stateNewer: 'More recent',
    stateQueued: 'Queued',
    stateRunning: 'Translating…',
    stateDraftReady: 'Draft ready',
    statePublished: 'Published',
    stateFailed: 'Error',
    translatedFrom: 'translated from {{source}} {{when}}',
    originalText: 'original text',
    newerCount_one:
      '{{count}} field has changes of its own that {{source}} does not have: it will be kept',
    newerCount_other:
      '{{count}} fields have changes of their own that {{source}} does not have: they will be kept',
    changedCount_one: '{{count}} field changed in {{source}} since the last translation',
    changedCount_other:
      '{{count}} fields changed in {{source}} since the last translation',
    missingCount_one: '{{count}} field is empty in this language',
    missingCount_other: '{{count}} fields are empty in this language',
    attentionStale_one: '{{count}} language out of date',
    attentionStale_other: '{{count}} languages out of date',
    attentionFailed_one: '{{count}} language with errors',
    attentionFailed_other: '{{count}} languages with errors',
    retry: 'Retry',
    inProgress: 'Translating…',
    done: 'Translation ready. Review the drafts before publishing.',
    doneLive: 'Translation ready and published.',
    kept_one: '{{count}} field with changes of its own was left untouched.',
    kept_other: '{{count}} fields with changes of their own were left untouched.',
    failed: 'The translation failed: {{error}}',
    failedNoReason: 'The translation failed.',
    busy: 'A translation for this document is already in progress.',
    notConfigured: 'The translator is not configured in this environment.',
    requestFailed: 'The translation could not be started. Please try again.',
    forbidden: "You don't have permission to edit this content.",
    notFound: 'This content no longer exists or you do not have access to it.',
    badRequest: 'The request is not valid for this content.',
    statusUnavailable:
      'The translation status could not be checked. Press Retry to check it again.',
    statusUnavailableShort: 'Status unknown',
    review: 'Review',
    behindNotice_one:
      '{{count}} field is more recent in {{locale}}. To bring it to the other languages, translate from {{locale}}.',
    behindNotice_other:
      '{{count}} fields are more recent in {{locale}}. To bring them to the other languages, translate from {{locale}}.',
    goToSource: 'Go to {{source}}',
    finished: 'Translation finished.',
    translatingThisLocale:
      'This language is being translated; the changes will appear when it finishes. If you edit now, your changes could be lost or delay the translation.',
    readyThisLocale:
      'Translation ready. Reload before you keep editing: if you save without reloading, the translation will be lost.',
    readyNestedThisLocale:
      'Translation ready. Close and reopen this document before you keep editing: if you save without doing so, the translation will be lost.',
    reload: 'Reload',
    translatingShort: 'Translating this language…',
    readyShort: 'Translation ready: reload before editing',
    readyNestedShort: 'Translation ready: reopen before editing',
    opensInNewTab: '(opens in a new tab)',
    failedShort: 'Translation failed',
    staleShort: 'Out of date',
    chooseLanguage: 'Choose at least one language.',
    busyHint: 'A translation is in progress.',
    writesLive: 'This content has no drafts: the translation goes live immediately.',
    draftNotice:
      "The translation is saved as a draft in each language. It won't show on the website until you review and publish it.",
    unpublishedShort: 'Unpublished draft',
    unpublishedThisLocale:
      'Translation saved as a draft. Review it and press Publish to show it on the website.',
  },
}
