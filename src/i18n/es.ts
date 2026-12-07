export const es = {
  translator: {
    translate: 'Traducir',
    drawerTitle: 'Traducir desde {{source}}',
    languages: 'Idiomas',
    options: 'Opciones',
    overwriteEdited: 'Sobrescribir también los textos editados a mano',
    overwriteEditedHint:
      'Traduce desde este idioma también los campos con cambios propios en los idiomas marcados (correcciones a mano, importaciones o versiones más recientes). Se perderán esos cambios.',
    submit: 'Traducir',
    stateNone: 'Sin traducir',
    stateUpToDate: 'Al día',
    stateStale: 'Desactualizada',
    stateNewer: 'Más reciente',
    stateQueued: 'En cola',
    stateRunning: 'Traduciendo…',
    stateDraftReady: 'Borrador listo',
    statePublished: 'Publicada',
    stateFailed: 'Error',
    translatedFrom: 'traducida desde {{source}} {{when}}',
    originalText: 'texto original',
    newerCount_one:
      '{{count}} campo tiene cambios propios que no están en {{source}}: se conservará',
    newerCount_other:
      '{{count}} campos tienen cambios propios que no están en {{source}}: se conservarán',
    changedCount_one:
      '{{count}} campo ha cambiado en {{source}} desde la última traducción',
    changedCount_other:
      '{{count}} campos han cambiado en {{source}} desde la última traducción',
    missingCount_one: '{{count}} campo está vacío en este idioma',
    missingCount_other: '{{count}} campos están vacíos en este idioma',
    attentionStale_one: '{{count}} idioma desactualizado',
    attentionStale_other: '{{count}} idiomas desactualizados',
    attentionFailed_one: '{{count}} idioma con error',
    attentionFailed_other: '{{count}} idiomas con error',
    retry: 'Reintentar',
    inProgress: 'Traduciendo…',
    done: 'Traducción lista. Revisa los borradores antes de publicar.',
    doneLive: 'Traducción lista y publicada.',
    kept_one: '{{count}} campo con cambios propios no se ha tocado.',
    kept_other: '{{count}} campos con cambios propios no se han tocado.',
    failed: 'La traducción ha fallado: {{error}}',
    failedNoReason: 'La traducción ha fallado.',
    busy: 'Ya hay una traducción en curso para este documento.',
    notConfigured: 'El traductor no está configurado en este entorno.',
    requestFailed: 'No se ha podido iniciar la traducción. Inténtalo de nuevo.',
    forbidden: 'No tienes permiso para editar este contenido.',
    notFound: 'Este contenido ya no existe o no tienes acceso.',
    badRequest: 'La petición no es válida para este contenido.',
    statusUnavailable:
      'No se ha podido comprobar el estado de la traducción. Pulsa Reintentar para volver a consultarlo.',
    statusUnavailableShort: 'Estado desconocido',
    review: 'Revisar',
    behindNotice_one:
      '{{count}} campo es más reciente en {{locale}}. Para llevarlo a los demás idiomas, traduce desde {{locale}}.',
    behindNotice_other:
      '{{count}} campos son más recientes en {{locale}}. Para llevarlos a los demás idiomas, traduce desde {{locale}}.',
    goToSource: 'Ir a {{source}}',
    finished: 'Traducción terminada.',
    translatingThisLocale:
      'Se está traduciendo este idioma; los cambios aparecerán al terminar. Si editas ahora, tus cambios podrían perderse o retrasar la traducción.',
    readyThisLocale:
      'Traducción lista. Recarga antes de seguir editando: si guardas sin recargar, perderás la traducción.',
    readyNestedThisLocale:
      'Traducción lista. Cierra y vuelve a abrir este documento antes de seguir editando: si guardas sin hacerlo, perderás la traducción.',
    reload: 'Recargar',
    translatingShort: 'Traduciéndose este idioma…',
    readyShort: 'Traducción lista: recarga antes de editar',
    readyNestedShort: 'Traducción lista: reabre antes de editar',
    opensInNewTab: '(se abre en una pestaña nueva)',
    failedShort: 'Error al traducir',
    staleShort: 'Desactualizada',
    chooseLanguage: 'Elige al menos un idioma.',
    busyHint: 'Hay una traducción en curso.',
    writesLive:
      'Este contenido no tiene borradores: la traducción se publica al momento.',
    draftNotice:
      'La traducción se guarda como borrador en cada idioma. No se verá en la web hasta que la revises y la publiques.',
    unpublishedShort: 'Borrador sin publicar',
    unpublishedThisLocale:
      'Traducción en borrador. Revísala y pulsa Publicar para que se vea en la web.',
  },
}
