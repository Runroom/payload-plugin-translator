import { describe, expect, it } from 'vitest'

import type { FieldSync, Standing, SyncState } from '../../src/core/sync.js'
import {
  decide,
  deriveSync,
  recordWrites,
  restoreLocale,
  revisionOf,
  standingOf,
} from '../../src/core/sync.js'

const field: FieldSync = {
  rev: 2,
  locales: { en: { hash: 'en-1', rev: 1 }, es: { hash: 'es-2', rev: 2 } },
}

const EMPTY: Standing = { kind: 'empty' }
const current = (version: number): Standing => ({ kind: 'current', version })
const edited = (latest: number): Standing => ({ kind: 'edited', version: latest + 0.5 })

describe('standingOf', () => {
  it('is empty without text, whatever the entry says', () => {
    expect(standingOf({ field, locale: 'en', hash: null })).toEqual(EMPTY)
  })

  it('is current at its revision while the text is the one it was synced with', () => {
    expect(standingOf({ field, locale: 'en', hash: 'en-1' })).toEqual(current(1))
  })

  it('is edited, above the latest revision, when the text is another one', () => {
    expect(standingOf({ field, locale: 'en', hash: 'other' })).toEqual(edited(2))
  })

  it('is edited when the locale has text and no entry', () => {
    expect(standingOf({ field, locale: 'fr', hash: 'fr' })).toEqual(edited(2))
    expect(standingOf({ field: undefined, locale: 'fr', hash: 'fr' })).toEqual(edited(0))
  })
})

describe('decide', () => {
  // [name, source, target, decision, decision when overwriting]
  const cases: [string, Standing, Standing, string, string][] = [
    ['an empty source and an empty target', EMPTY, EMPTY, 'skip', 'skip'],
    ['an empty source and a synced target', EMPTY, current(1), 'skip', 'skip'],
    ['an empty source and an edited target', EMPTY, edited(1), 'skip', 'skip'],
    ['a synced source and an empty target', current(1), EMPTY, 'translate', 'translate'],
    ['an edited source and an empty target', edited(1), EMPTY, 'translate', 'translate'],
    ['a target behind the source', current(2), current(1), 'translate', 'translate'],
    ['a target behind an edited source', edited(1), current(1), 'translate', 'translate'],
    ['both at the same revision', current(1), current(1), 'unchanged', 'unchanged'],
    ['a target edited by hand', current(1), edited(1), 'kept', 'translate'],
    ['a hand edit over an older revision', current(1), edited(2), 'kept', 'translate'],
    ['both edited', edited(1), edited(1), 'kept', 'translate'],
    ['a target at a newer revision', current(1), current(2), 'kept', 'translate'],
  ]

  it.each(cases.map(([name, ...rest]) => ({ name, rest })))('with $name', ({ rest }) => {
    const [source, target, plain, overwriting] = rest

    expect(decide({ source, target, overwriteEdited: false })).toBe(plain)
    expect(decide({ source, target, overwriteEdited: true })).toBe(overwriting)
  })
})

describe('revisionOf', () => {
  it('starts a new revision for a pending edit in the source', () => {
    expect(revisionOf({ field, source: edited(2), target: current(2) })).toBe(3)
    expect(revisionOf({ field: undefined, source: edited(0), target: EMPTY })).toBe(1)
  })

  it('reuses the revision of a synced source', () => {
    expect(revisionOf({ field, source: current(2), target: current(1) })).toBe(2)
    expect(revisionOf({ field, source: current(1), target: EMPTY })).toBe(1)
  })

  it('starts a new revision for a source forced over a newer one', () => {
    expect(revisionOf({ field, source: current(1), target: current(2) })).toBe(3)
    expect(revisionOf({ field, source: current(1), target: edited(2) })).toBe(3)
  })

  // Two targets edited by hand and overwritten in one job: the second one must not get a
  // newer revision than the first.
  it('keeps the latest revision when the source that holds it overwrites a hand edit', () => {
    expect(revisionOf({ field, source: current(2), target: edited(2) })).toBe(2)
  })
})

describe('recordWrites', () => {
  it('sets both locales of the run at the revision and leaves the rest alone', () => {
    const state: SyncState = { title: field, lead: field }

    const next = recordWrites(state, {
      writes: [{ path: 'title', rev: 3, sourceHash: 'es-3', targetHash: 'fr-3' }],
      sourceLocale: 'es',
      targetLocale: 'fr',
    })

    expect(next).toEqual({
      lead: field,
      title: {
        rev: 3,
        locales: {
          en: { hash: 'en-1', rev: 1 },
          es: { hash: 'es-3', rev: 3 },
          fr: { hash: 'fr-3', rev: 3 },
        },
      },
    })
    expect(state.title).toBe(field)
  })

  it('never lowers the latest revision', () => {
    const next = recordWrites(
      { title: field },
      {
        writes: [{ path: 'title', rev: 1, sourceHash: 'en-1', targetHash: 'fr-1' }],
        sourceLocale: 'en',
        targetLocale: 'fr',
      },
    )

    expect(next.title?.rev).toBe(2)
    expect(next.title?.locales.fr).toEqual({ hash: 'fr-1', rev: 1 })
  })

  it('drops the entry of a target saved empty', () => {
    const next = recordWrites(
      { title: field },
      {
        writes: [{ path: 'title', rev: 2, sourceHash: 'es-2', targetHash: null }],
        sourceLocale: 'es',
        targetLocale: 'en',
      },
    )

    expect(next.title?.locales).toEqual({ es: { hash: 'es-2', rev: 2 } })
  })
})

describe('restoreLocale', () => {
  it('puts back the entries a locale had, or none, only for the given paths', () => {
    const previous: SyncState = { title: field }
    const written = recordWrites(
      { title: field, lead: field },
      {
        writes: [
          { path: 'title', rev: 3, sourceHash: 'es-3', targetHash: 'en-3' },
          { path: 'lead', rev: 3, sourceHash: 'es-3', targetHash: 'en-3' },
          { path: 'note', rev: 1, sourceHash: 'es-1', targetHash: 'en-1' },
        ],
        sourceLocale: 'es',
        targetLocale: 'en',
      },
    )

    const next = restoreLocale(written, {
      paths: ['title', 'note'],
      locale: 'en',
      previous,
    })

    expect(next.title?.locales.en).toEqual({ hash: 'en-1', rev: 1 })
    expect(next.title?.locales.es).toEqual({ hash: 'es-3', rev: 3 })
    expect(next.note?.locales).toEqual({ es: { hash: 'es-1', rev: 1 } })
    expect(next.lead).toEqual(written.lead)
  })
})

describe('deriveSync', () => {
  it('gives the targets of one source text the same revision (a star)', () => {
    const fields = (output: string): object => ({ title: { source: 'en-a', output } })

    expect(
      deriveSync({
        defaultLocale: 'en',
        records: [
          {
            targetLocale: 'es',
            sourceLocale: 'en',
            translatedAt: '2026-01-01',
            fields: fields('es-a'),
          },
          {
            targetLocale: 'fr',
            sourceLocale: 'en',
            translatedAt: '2026-01-01',
            fields: fields('fr-a'),
          },
        ] as never,
      }),
    ).toEqual({
      title: {
        rev: 1,
        locales: {
          en: { hash: 'en-a', rev: 1 },
          es: { hash: 'es-a', rev: 1 },
          fr: { hash: 'fr-a', rev: 1 },
        },
      },
    })
  })

  it('follows a chain whatever the order the records come in', () => {
    const state = deriveSync({
      defaultLocale: 'en',
      records: [
        {
          targetLocale: 'fr',
          sourceLocale: 'es',
          translatedAt: '2026-01-02',
          fields: { title: { source: 'es-a', output: 'fr-a' } },
        },
        {
          targetLocale: 'es',
          sourceLocale: 'en',
          translatedAt: '2026-01-01',
          fields: { title: { source: 'en-a', output: 'es-a' } },
        },
      ],
    })

    expect(state.title?.rev).toBe(1)
    expect(state.title?.locales.fr).toEqual({ hash: 'fr-a', rev: 1 })
  })

  it('starts a new revision when the middle of a chain was edited before going on', () => {
    const state = deriveSync({
      defaultLocale: 'en',
      records: [
        {
          targetLocale: 'es',
          sourceLocale: 'en',
          translatedAt: '2026-01-01',
          fields: { title: { source: 'en-a', output: 'es-a' } },
        },
        {
          targetLocale: 'fr',
          sourceLocale: 'es',
          translatedAt: '2026-01-02',
          fields: { title: { source: 'es-b', output: 'fr-b' } },
        },
      ],
    })

    expect(state.title).toEqual({
      rev: 2,
      locales: {
        en: { hash: 'en-a', rev: 1 },
        es: { hash: 'es-b', rev: 2 },
        fr: { hash: 'fr-b', rev: 2 },
      },
    })
  })

  it('sets nothing for a field kept as a hand edit', () => {
    expect(
      deriveSync({
        defaultLocale: 'en',
        records: [
          {
            targetLocale: 'es',
            sourceLocale: 'en',
            translatedAt: '2026-01-01',
            fields: { title: { source: 'en-a', output: null } },
          },
        ],
      }),
    ).toEqual({})
  })

  it('takes a missing source locale from the record, then from the default locale', () => {
    const state = deriveSync({
      defaultLocale: 'en',
      records: [
        {
          targetLocale: 'fr',
          sourceLocale: 'es',
          translatedAt: '2026-01-02',
          fields: {
            title: { source: 'es-a', output: 'fr-a' },
            lead: { source: 'en-a', output: 'fr-b', sourceLocale: 'en' },
          },
        },
        {
          targetLocale: 'es',
          translatedAt: null,
          fields: { title: { source: 'en-a', output: 'es-a' } },
        },
      ],
    })

    expect(Object.keys(state.title!.locales).toSorted()).toEqual(['en', 'es', 'fr'])
    expect(Object.keys(state.lead!.locales).toSorted()).toEqual(['en', 'fr'])
  })
})
