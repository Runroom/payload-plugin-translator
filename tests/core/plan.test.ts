import { describe, expect, it } from 'vitest'

import { fingerprint, fingerprintOf } from '../../src/core/fingerprint.js'
import { validateUrl } from '../../src/core/lexical.js'
import {
  behindOf,
  countPending,
  newerPaths,
  planTranslation,
} from '../../src/core/plan.js'
import type { SyncState } from '../../src/core/sync.js'
import type { TranslatableValue } from '../../src/core/types.js'
import { unitsOf } from '../../src/core/units.js'

const field = (path: string, value: unknown): TranslatableValue => ({
  path,
  segments: [{ key: path }],
  kind: 'text',
  value,
})

const hashOf = (value: string): string => fingerprint(unitsOf(field('x', value)))!

// A field whose locales hold the given texts at the given revisions.
const synced = (
  rev: number,
  locales: Record<string, [text: string, rev: number]>,
): SyncState[string] => ({
  rev,
  locales: Object.fromEntries(
    Object.entries(locales).map(([locale, [text, at]]) => [
      locale,
      { hash: hashOf(text), rev: at },
    ]),
  ),
})

const pair = { sourceLocale: 'es', targetLocale: 'en' }

describe('planTranslation', () => {
  it('translates fields whose target is empty, as a first revision', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso')],
      target: [field('title', null)],
      overwriteEdited: false,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['title'])
    expect(plan.revisions).toEqual({ title: 1 })
  })

  it('skips empty source fields without touching the target', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', '  ')],
      target: [field('title', 'Course')],
      overwriteEdited: false,
    })

    expect(plan.translate).toEqual([])
    expect(plan.kept).toEqual([])
  })

  it('leaves untouched a target in sync with the source', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso')],
      target: [field('title', 'Course')],
      sync: { title: synced(1, { es: ['Curso', 1], en: ['Course', 1] }) },
      overwriteEdited: false,
    })

    expect(plan).toEqual({ translate: [], kept: [], targetHashes: {}, revisions: {} })
  })

  it('re-translates a synced target when the source changed, as a new revision', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso nuevo')],
      target: [field('title', 'Course')],
      sync: { title: synced(1, { es: ['Curso', 1], en: ['Course', 1] }) },
      overwriteEdited: false,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['title'])
    expect(plan.revisions).toEqual({ title: 2 })
  })

  it('keeps a target someone edited by hand', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso nuevo')],
      target: [field('title', 'Corrected course')],
      sync: { title: synced(1, { es: ['Curso', 1], en: ['Course', 1] }) },
      overwriteEdited: false,
    })

    expect(plan.translate).toEqual([])
    expect(plan.kept).toEqual(['title'])
  })

  it('keeps a target that was never ours, such as one written by an import', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso')],
      target: [field('title', 'Imported course')],
      overwriteEdited: false,
    })

    expect(plan.translate).toEqual([])
    expect(plan.kept).toEqual(['title'])
  })

  it('overwrites edited targets when asked to', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso')],
      target: [field('title', 'Imported course')],
      overwriteEdited: true,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['title'])
    expect(plan.kept).toEqual([])
  })

  // en → es and fr; the es title is edited; es → fr and then es → en.
  it('sends only the field edited in a translated locale to the other locales', () => {
    const sync: SyncState = {
      title: synced(1, { en: ['Course', 1], es: ['Curso', 1], fr: ['Cours', 1] }),
      lead: synced(1, { en: ['Intro', 1], es: ['Entrada', 1], fr: ['Entrée', 1] }),
    }
    const source = [field('title', 'Curso avanzado'), field('lead', 'Entrada')]

    const toFrench = planTranslation({
      sourceLocale: 'es',
      targetLocale: 'fr',
      source,
      target: [field('title', 'Cours'), field('lead', 'Entrée')],
      sync,
      overwriteEdited: false,
    })
    const toOriginal = planTranslation({
      sourceLocale: 'es',
      targetLocale: 'en',
      source,
      target: [field('title', 'Course'), field('lead', 'Intro')],
      sync,
      overwriteEdited: false,
    })

    expect(toFrench.translate.map(value => value.path)).toEqual(['title'])
    expect(toFrench.kept).toEqual([])
    expect(toOriginal.translate.map(value => value.path)).toEqual(['title'])
    expect(toOriginal.kept).toEqual([])
  })

  it('keeps a target that holds a newer revision than the source, unless overwriting', () => {
    const args = {
      sourceLocale: 'en',
      targetLocale: 'es',
      source: [field('title', 'Course')],
      target: [field('title', 'Curso avanzado')],
      sync: { title: synced(2, { en: ['Course', 1], es: ['Curso avanzado', 2] }) },
    }

    const kept = planTranslation({ ...args, overwriteEdited: false })
    const forced = planTranslation({ ...args, overwriteEdited: true })

    expect(kept).toMatchObject({ translate: [], kept: ['title'] })
    expect(forced.translate.map(value => value.path)).toEqual(['title'])
    expect(forced.revisions).toEqual({ title: 3 })
  })

  it('records the target fingerprint seen at planning time for every planned field', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso'), field('subtitle', 'Sub nuevo')],
      target: [field('title', null), field('subtitle', 'Old')],
      sync: { subtitle: synced(1, { es: ['Sub', 1], en: ['Old', 1] }) },
      overwriteEdited: false,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['title', 'subtitle'])
    expect(plan.targetHashes).toEqual({ title: null, subtitle: hashOf('Old') })
  })

  it('translates a new agenda row while leaving the existing ones alone', () => {
    const plan = planTranslation({
      ...pair,
      source: [
        field('agenda.days.d1.label', 'Día 1'),
        field('agenda.days.d2.label', 'Día 2'),
      ],
      target: [
        field('agenda.days.d1.label', 'Day 1'),
        field('agenda.days.d2.label', null),
      ],
      sync: { 'agenda.days.d1.label': synced(1, { es: ['Día 1', 1], en: ['Day 1', 1] }) },
      overwriteEdited: false,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['agenda.days.d2.label'])
  })

  it('translates a source field that has no entry in target at all (new row)', () => {
    const plan = planTranslation({
      ...pair,
      source: [
        field('agenda.days.d1.label', 'Día 1'),
        field('agenda.days.d2.label', 'Día 2'),
      ],
      target: [field('agenda.days.d1.label', 'Day 1')],
      sync: { 'agenda.days.d1.label': synced(1, { es: ['Día 1', 1], en: ['Day 1', 1] }) },
      overwriteEdited: false,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['agenda.days.d2.label'])
  })
})

describe('countPending', () => {
  const sync: SyncState = {
    title: synced(1, { es: ['Curso', 1], en: ['Course', 1] }),
    subtitle: synced(1, { es: ['Sub', 1], en: ['Subtitle', 1] }),
    lead: synced(1, { es: ['Entrada', 1], en: ['Intro', 1] }),
    note: synced(1, { es: ['Nota', 1], en: ['Note', 1] }),
  }

  it('tells what a translation would update, fill and keep', () => {
    expect(
      countPending({
        ...pair,
        sync,
        source: [
          field('title', 'Curso nuevo'),
          field('subtitle', 'Sub'),
          field('lead', 'Entrada'),
          field('note', 'Nota'),
          field('extra', ''),
        ],
        target: [
          field('title', 'Course'),
          field('subtitle', '  '),
          field('lead', 'Intro, corrected'),
          field('note', 'Note'),
          field('extra', 'Only here'),
        ],
      }),
    ).toEqual({ changed: 1, missing: 1, newer: 1 })
  })

  it('finds nothing pending in the original locale right after translating from it', () => {
    expect(
      countPending({
        sourceLocale: 'en',
        targetLocale: 'es',
        sync,
        source: [field('title', 'Course')],
        target: [field('title', 'Curso')],
      }),
    ).toEqual({ changed: 0, missing: 0, newer: 0 })
  })

  it('counts a field absent from the target as missing', () => {
    expect(
      countPending({ ...pair, sync: {}, source: [field('title', 'Curso')], target: [] }),
    ).toEqual({ changed: 0, missing: 1, newer: 0 })
  })
})

describe('newerPaths and behindOf', () => {
  const sync: SyncState = {
    title: synced(2, { en: ['Course', 1], es: ['Curso avanzado', 2], fr: ['Cours', 2] }),
    lead: synced(1, { en: ['Intro', 1], es: ['Entrada', 1], fr: ['Entrée', 1] }),
    note: synced(1, { en: ['Note', 1] }),
  }
  const open = [field('title', 'Course'), field('lead', 'Intro'), field('note', 'Note')]
  const newerIn = (targetLocale: string, target: TranslatableValue[]): string[] =>
    newerPaths({ sourceLocale: 'en', targetLocale, sync, source: open, target })

  it('lists the fields another locale holds a newer revision or a pending edit of', () => {
    expect(
      newerIn('es', [
        field('title', 'Curso avanzado'),
        field('lead', 'Entrada, corregida'),
        field('note', ''),
      ]),
    ).toEqual(['title', 'lead'])
  })

  it('does not call a pending edit newer than another pending edit', () => {
    expect(
      newerPaths({
        sourceLocale: 'en',
        targetLocale: 'es',
        sync,
        source: [field('lead', 'Intro, rewritten')],
        target: [field('lead', 'Entrada, corregida')],
      }),
    ).toEqual([])
  })

  it('counts each field once and names the locale that is newer on most of them', () => {
    expect(
      behindOf([
        { locale: 'es', paths: ['title'] },
        { locale: 'fr', paths: ['title', 'lead'] },
      ]),
    ).toEqual({ behind: 2, newestLocale: 'fr' })
  })

  it('settles a tie by the order of the locales', () => {
    expect(
      behindOf([
        { locale: 'es', paths: ['title'] },
        { locale: 'fr', paths: ['lead'] },
      ]),
    ).toEqual({ behind: 2, newestLocale: 'es' })
  })

  it('names no locale when the open one is not behind', () => {
    expect(behindOf([{ locale: 'es', paths: [] }])).toEqual({
      behind: 0,
      newestLocale: null,
    })
  })
})

describe('fingerprintOf a richText', () => {
  const text = (value: string, extra: Record<string, unknown> = {}): object => ({
    type: 'text',
    text: value,
    format: 0,
    ...extra,
  })
  const paragraph = (
    children: object[],
    extra: Record<string, unknown> = {},
  ): object => ({
    type: 'paragraph',
    children,
    ...extra,
  })
  const link = (url: string): object => ({
    type: 'link',
    fields: { url, newTab: false, linkType: 'custom' },
    children: [text('aquí')],
  })
  const richText = (...children: object[]): TranslatableValue => ({
    path: 'description',
    segments: [{ key: 'description' }],
    kind: 'richText',
    value: { root: { type: 'root', children } },
  })
  const base = richText(paragraph([text('Más info '), link('https://a.example')]))

  it('changes when a link url changes', () => {
    const moved = richText(paragraph([text('Más info '), link('https://b.example')]))

    expect(fingerprintOf(moved)).not.toEqual(fingerprintOf(base))
  })

  it('ignores the encoding layers Payload adds to a url on every save', () => {
    const once = richText(
      paragraph([text('Más info '), link(encodeURIComponent('example.com/a b'))]),
    )
    const twice = richText(
      paragraph([
        text('Más info '),
        link(encodeURIComponent(encodeURIComponent('example.com/a b'))),
      ]),
    )
    const other = richText(
      paragraph([text('Más info '), link(encodeURIComponent('example.com/c'))]),
    )

    expect(fingerprintOf(twice)).toEqual(fingerprintOf(once))
    expect(fingerprintOf(other)).not.toEqual(fingerprintOf(once))
  })

  // What Payload's link `beforeChange` stores after `times` saves of `url`.
  const storedAfter = (url: string, times: number): string =>
    Array.from({ length: times }).reduce<string>(
      current => (validateUrl(current) ? current : encodeURIComponent(current)),
      url,
    )

  // Checked against `validateUrl` in @payloadcms/richtext-lexical 3.90.2
  // (dist/lexical/utils/url.js): accepted urls are compared literally, rejected ones are
  // re-encoded by Payload on every save and compared decoded.
  const urlRule: [string, boolean][] = [
    ['https://example.com/a/b', true],
    ['https://example.com/a%2Fb', true],
    ['https://a.example/100%', true],
    ['https://', true],
    ['www.example.com/resource', true],
    ['mailto:email@example.com', true],
    ['tel:+1234567890', true],
    ['/a/b', true],
    ['/page?id=123#section', true],
    ['#anchor', true],
    ['/a%2Fb', false],
    ['/path/with spaces', false],
    ['http://localhost:3000/x', false],
    ['http:/example.com', false],
    ['example.com/x', false],
    ['', false],
  ]

  it.each(urlRule)('mirrors Payload: validateUrl(%j) is %s', (url, accepted) => {
    expect(validateUrl(url)).toBe(accepted)
  })

  it.each(urlRule.map(([url]) => url))(
    'gives %j the fingerprint of what Payload stores after one or more saves',
    url => {
      const source = richText(paragraph([text('Más info '), link(url)]))

      for (const times of [1, 2, 3]) {
        const stored = richText(
          paragraph([text('Más info '), link(storedAfter(url, times))]),
        )
        expect(fingerprintOf(stored)).toEqual(fingerprintOf(source))
      }
    },
  )

  it('compares literally a url Payload keeps as-is, so an encoded slash is a change', () => {
    // `https://example.com/a%2Fb` passes Payload's absolute regexp (`%` is allowed in the
    // path), so it is stored as typed and differs from `https://example.com/a/b`.
    const encoded = richText(
      paragraph([text('Más info '), link('https://example.com/a%2Fb')]),
    )
    const plain = richText(
      paragraph([text('Más info '), link('https://example.com/a/b')]),
    )

    expect(fingerprintOf(encoded)).not.toEqual(fingerprintOf(plain))
  })

  it('collapses an encoded slash in a path Payload re-encodes on save', () => {
    // `/a%2Fb` fails Payload's relative regexp (no `%` allowed), so Payload stores it as
    // `%2Fa%252Fb`; decoding that layer by layer gives `/a/b`, the same as the literal path.
    const encodedPath = richText(paragraph([text('Más info '), link('/a%2Fb')]))
    const storedPath = richText(paragraph([text('Más info '), link('%2Fa%252Fb')]))
    const plainPath = richText(paragraph([text('Más info '), link('/a/b')]))

    expect(storedAfter('/a%2Fb', 1)).toBe('%2Fa%252Fb')
    expect(fingerprintOf(storedPath)).toEqual(fingerprintOf(encodedPath))
    expect(fingerprintOf(encodedPath)).toEqual(fingerprintOf(plainPath))
  })

  it('decodes only the urls Payload encodes on save', () => {
    const bare = richText(paragraph([text('Más info '), link('example.com/x')]))
    const once = richText(paragraph([text('Más info '), link('example.com%2Fx')]))
    const twice = richText(paragraph([text('Más info '), link('example.com%252Fx')]))
    const local = richText(
      paragraph([text('Más info '), link('http://localhost:3000/x')]),
    )
    const localEncoded = richText(
      paragraph([text('Más info '), link('http%3A%2F%2Flocalhost%3A3000%2Fx')]),
    )

    expect(fingerprintOf(once)).toEqual(fingerprintOf(bare))
    expect(fingerprintOf(twice)).toEqual(fingerprintOf(bare))
    expect(fingerprintOf(localEncoded)).toEqual(fingerprintOf(local))
  })

  it('keeps a url with a stray percent sign comparable', () => {
    const broken = richText(
      paragraph([text('Más info '), link('https://a.example/100%')]),
    )

    expect(fingerprintOf(broken)).toEqual(fingerprintOf(broken))
    expect(fingerprintOf(broken)).not.toEqual(fingerprintOf(base))
  })

  it('changes when the format of a text node changes', () => {
    const bold = richText(
      paragraph([text('Más info ', { format: 1 }), link('https://a.example')]),
    )

    expect(fingerprintOf(bold)).not.toEqual(fingerprintOf(base))
  })

  it('changes when an upload is added', () => {
    const withUpload = richText(
      paragraph([text('Más info '), link('https://a.example')]),
      { type: 'upload', relationTo: 'media', value: 'm1', version: 3 },
    )

    expect(fingerprintOf(withUpload)).not.toEqual(fingerprintOf(base))
  })

  it('ignores the keys Lexical normalizes', () => {
    const normalized = richText(
      paragraph(
        [
          text('Más info ', { version: 1, detail: 0, mode: 'normal', style: '' }),
          link('https://a.example'),
        ],
        { direction: 'ltr', version: 1, indent: 0, textFormat: 0, textStyle: '' },
      ),
    )

    expect(fingerprintOf(normalized)).toEqual(fingerprintOf(base))
  })

  it('does not change the units sent to the model', () => {
    expect(unitsOf(base)).toEqual(['<1>Más info </1><2><3>aquí</3></2>'])
  })

  const list = (
    listType: string,
    extra: Record<string, unknown>,
    item: Record<string, unknown> = {},
  ): TranslatableValue =>
    richText({
      type: 'list',
      listType,
      tag: listType === 'number' ? 'ol' : 'ul',
      ...extra,
      children: [{ type: 'listitem', value: 1, ...item, children: [text('Uno')] }],
    })
  const hola = richText(paragraph([text('Hola')]))

  it.each([
    ['alignment', hola, richText(paragraph([text('Hola')], { format: 'center' }))],
    ['indent', hola, richText(paragraph([text('Hola')], { indent: 1 }))],
    ['list start', list('number', { start: 1 }), list('number', { start: 3 })],
    [
      'checklist checked',
      list('check', {}, { checked: false }),
      list('check', {}, { checked: true }),
    ],
    ['text style', hola, richText(paragraph([text('Hola', { style: 'color: red' })]))],
    [
      'link newTab',
      base,
      richText(
        paragraph([
          text('Más info '),
          {
            type: 'link',
            fields: { url: 'https://a.example', newTab: true, linkType: 'custom' },
            children: [text('aquí')],
          },
        ]),
      ),
    ],
  ])('changes when the %s copied from the source changes', (_, before, after) => {
    expect(fingerprintOf(after)).not.toEqual(fingerprintOf(before))
  })

  it('counts custom link fields, whatever the order of their keys', () => {
    const withRel = (rel: string, first: boolean): TranslatableValue =>
      richText(
        paragraph([
          text('Más info '),
          {
            type: 'link',
            fields: first
              ? { rel, url: 'https://a.example', newTab: false, linkType: 'custom' }
              : { url: 'https://a.example', newTab: false, linkType: 'custom', rel },
            children: [text('aquí')],
          },
        ]),
      )

    expect(fingerprintOf(withRel('nofollow', true))).toEqual(
      fingerprintOf(withRel('nofollow', false)),
    )
    expect(fingerprintOf(withRel('sponsored', true))).not.toEqual(
      fingerprintOf(withRel('nofollow', true)),
    )
  })

  it('ignores a change of only version or direction', () => {
    const rewritten = richText(
      paragraph([text('Más info ', { version: 2 }), link('https://a.example')], {
        direction: 'rtl',
        version: 2,
      }),
    )

    expect(fingerprintOf(rewritten)).toEqual(fingerprintOf(base))
  })

  it('fingerprints a richText with only an upload by its structure', () => {
    const upload = (value: string): TranslatableValue =>
      richText({ type: 'upload', relationTo: 'media', value, fields: null })

    expect(fingerprintOf(upload('m1'))).not.toBeNull()
    expect(fingerprintOf(upload('m2'))).not.toEqual(fingerprintOf(upload('m1')))
    expect(fingerprintOf({ ...upload('m1'), value: null })).toBeNull()
  })

  it('still has no fingerprint when empty or with only empty paragraphs', () => {
    expect(fingerprintOf(richText())).toBeNull()
    expect(fingerprintOf(richText(paragraph([]), paragraph([text('  ')])))).toBeNull()
  })
})

describe('planTranslation with a richText without text', () => {
  const uploadOnly = (path: string, value: unknown): TranslatableValue => ({
    path,
    segments: [{ key: path }],
    kind: 'richText',
    value,
  })
  const state = {
    root: {
      type: 'root',
      children: [
        { type: 'upload', relationTo: 'media', value: 'm1' },
        { type: 'horizontalrule' },
      ],
    },
  }

  it('copies it to an empty target and leaves it once the target holds it', () => {
    const first = planTranslation({
      ...pair,
      source: [uploadOnly('gallery', state)],
      target: [uploadOnly('gallery', null)],
      overwriteEdited: false,
    })
    expect(first.translate.map(value => value.path)).toEqual(['gallery'])

    const hash = fingerprintOf(uploadOnly('gallery', state))!
    const again = planTranslation({
      ...pair,
      source: [uploadOnly('gallery', state)],
      target: [uploadOnly('gallery', state)],
      sync: {
        gallery: { rev: 1, locales: { es: { hash, rev: 1 }, en: { hash, rev: 1 } } },
      },
      overwriteEdited: false,
    })
    expect(again.translate).toEqual([])
  })

  it('counts it as missing like any other field', () => {
    expect(
      countPending({
        ...pair,
        sync: {},
        source: [uploadOnly('gallery', state)],
        target: [uploadOnly('gallery', null)],
      }),
    ).toEqual({ changed: 0, missing: 1, newer: 0 })
  })
})

describe('planTranslation with overwriteEdited', () => {
  it('leaves alone a field in sync with the source', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso')],
      target: [field('title', 'Course')],
      sync: { title: synced(1, { es: ['Curso', 1], en: ['Course', 1] }) },
      overwriteEdited: true,
    })

    expect(plan.translate).toEqual([])
  })

  // The source is already at the field's latest revision, so every target it overwrites
  // lands on that one: a second target does not leave the first behind.
  it('overwrites a hand edit at the revision the source already holds', () => {
    const plan = planTranslation({
      ...pair,
      source: [field('title', 'Curso')],
      target: [field('title', 'Corrected course')],
      sync: { title: synced(1, { es: ['Curso', 1], en: ['Course', 1] }) },
      overwriteEdited: true,
    })

    expect(plan.translate.map(value => value.path)).toEqual(['title'])
    expect(plan.revisions).toEqual({ title: 1 })
  })
})

describe('planTranslation when the source is emptied and filled again', () => {
  it('keeps the old translation as its own, so the refilled source is translated again', () => {
    const sync = { title: synced(1, { es: ['Curso', 1], en: ['[en] Curso', 1] }) }

    const emptied = planTranslation({
      ...pair,
      source: [field('title', '')],
      target: [field('title', '[en] Curso')],
      sync,
      overwriteEdited: false,
    })
    expect(emptied.translate).toEqual([])

    const refilled = planTranslation({
      ...pair,
      source: [field('title', 'Curso nuevo')],
      target: [field('title', '[en] Curso')],
      sync,
      overwriteEdited: false,
    })
    expect(refilled.translate.map(value => value.path)).toEqual(['title'])
    expect(refilled.kept).toEqual([])
  })
})
