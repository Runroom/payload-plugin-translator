import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { provider } from '../../dev/payload.config.js'
import { RECORDS_SLUG, SYNC_SLUG } from '../../src/index.js'
import type { LocaleStatus } from '../../src/index.js'
import type { Harness } from './helpers.js'
import {
  boot,
  findRecord,
  findSync,
  richParagraph,
  shutdown,
  status,
  translateAndWait,
} from './helpers.js'

type Post = { title?: unknown; body?: unknown }

describe('translating between locales that already hold each other’s text', () => {
  let harness: Harness
  const sent = vi.spyOn(provider, 'translate')

  beforeAll(async () => {
    harness = await boot()
  })

  beforeEach(() => {
    sent.mockClear()
  })

  afterAll(async () => {
    sent.mockRestore()
    await shutdown(harness)
  })

  const createPost = async (title: string): Promise<string> =>
    String(
      (
        await harness.payload.create({
          collection: 'posts',
          locale: 'en',
          data: {
            title,
            body: richParagraph({
              plain: 'Read the ',
              bold: 'whole',
              link: 'guide',
              url: 'https://example.com/guide',
            }),
          } as never,
        })
      ).id,
    )

  const read = async (id: string, locale: string): Promise<Post> =>
    (await harness.payload.findByID({
      collection: 'posts',
      id,
      locale: locale as never,
      draft: true,
      fallbackLocale: false as never,
      depth: 0,
    })) as unknown as Post

  const editTitle = async (id: string, locale: string, title: string): Promise<void> => {
    await harness.payload.update({
      collection: 'posts',
      id,
      locale: locale as never,
      draft: true,
      data: { title } as never,
    })
  }

  const translate = (
    id: string,
    sourceLocale: string,
    targetLocales: string[],
    overwriteEdited = false,
  ): Promise<void> =>
    translateAndWait(harness, {
      collection: 'posts',
      id,
      sourceLocale,
      targetLocales,
      overwriteEdited,
    })

  // What reached the provider: the target locale and the texts of each call.
  const sentUnits = (): [string, string[]][] =>
    sent.mock.calls.map(([request]) => [
      request.targetLocale,
      Object.values(request.units),
    ])

  // The rows of the status as seen from `locale`, by locale.
  const rowsFrom = async (
    id: string,
    locale: string,
  ): Promise<Record<string, LocaleStatus>> => {
    const reply = await status(harness, { collection: 'posts', id, locale })
    expect(reply.status).toBe(200)
    return Object.fromEntries(reply.body.locales.map(item => [item.locale, item]))
  }

  const IN_SYNC = { stale: false, changed: 0, missing: 0, newer: 0 }
  const NOT_BEHIND = { behind: 0, newestLocale: null }

  it('carries a field edited in a translated locale to the others, the original included', async () => {
    const id = await createPost('Guide')
    await translate(id, 'en', ['es', 'fr'])

    // Right after translating, the original is in sync with what came out of it.
    const fresh = await rowsFrom(id, 'es')
    expect(fresh.en).toMatchObject({ state: 'source', ...IN_SYNC })
    expect(fresh.fr).toMatchObject({ state: 'done', ...IN_SYNC })
    expect(fresh.es).toMatchObject(NOT_BEHIND)

    await editTitle(id, 'es', 'Guía avanzada')

    const edited = await rowsFrom(id, 'es')
    expect(edited.en).toMatchObject({ stale: true, changed: 1, missing: 0, newer: 0 })
    expect(edited.fr).toMatchObject({ stale: true, changed: 1, missing: 0, newer: 0 })
    expect(edited.es).toMatchObject(NOT_BEHIND)
    const fromOriginal = await rowsFrom(id, 'en')
    expect(fromOriginal.es).toMatchObject({ stale: false, changed: 0, newer: 1 })
    expect(fromOriginal.fr).toMatchObject(IN_SYNC)
    expect(fromOriginal.en).toMatchObject({ behind: 1, newestLocale: 'es' })
    const fromFrench = await rowsFrom(id, 'fr')
    expect(fromFrench.es).toMatchObject({ stale: false, newer: 1 })
    expect(fromFrench.en).toMatchObject(IN_SYNC)
    expect(fromFrench.fr).toMatchObject({ behind: 1, newestLocale: 'es' })

    // Spanish into French: only the title goes to the provider.
    const frenchBody = (await read(id, 'fr')).body
    sent.mockClear()
    await translate(id, 'es', ['fr'])

    expect(sentUnits()).toEqual([['fr', ['Guía avanzada']]])
    expect((await read(id, 'fr')).title).toBe('[fr] Guía avanzada')
    expect((await read(id, 'fr')).body).toEqual(frenchBody)
    const afterFrench = await rowsFrom(id, 'es')
    expect(afterFrench.fr).toMatchObject(IN_SYNC)
    expect(afterFrench.en).toMatchObject({ stale: true, changed: 1, newer: 0 })
    // Spanish and French are both newer than the original: the first in config order.
    expect((await rowsFrom(id, 'en')).en).toMatchObject({
      behind: 1,
      newestLocale: 'es',
    })

    // Spanish into the original, without overwriting: its title follows, its body stays.
    const originalBody = (await read(id, 'en')).body
    sent.mockClear()
    await translate(id, 'es', ['en'])

    expect(sentUnits()).toEqual([['en', ['Guía avanzada']]])
    expect((await read(id, 'en')).title).toBe('[en] Guía avanzada')
    expect((await read(id, 'en')).body).toEqual(originalBody)
    expect(await findRecord(harness, { docId: id, targetLocale: 'en' })).toMatchObject({
      status: 'done',
      sourceLocale: 'es',
      kept: [],
    })
    for (const locale of ['en', 'es', 'fr']) {
      const rows = await rowsFrom(id, locale)
      for (const row of Object.values(rows)) {
        expect(row).toMatchObject(row.locale === locale ? NOT_BEHIND : IN_SYNC)
      }
    }
  })

  it('changes nothing in the original locale right after translating from it', async () => {
    const id = await createPost('Untouched')
    await translate(id, 'en', ['es'])
    const original = await read(id, 'en')
    sent.mockClear()

    await translate(id, 'es', ['en'])

    expect(sent).not.toHaveBeenCalled()
    expect(await read(id, 'en')).toMatchObject({
      title: original.title,
      body: original.body,
    })
    expect(await findRecord(harness, { docId: id, targetLocale: 'en' })).toMatchObject({
      status: 'done',
      kept: [],
      translatedAt: null,
    })
  })

  it('keeps a hand edit of the original locale unless asked to overwrite it', async () => {
    const id = await createPost('First title')
    await translate(id, 'en', ['es'])
    await editTitle(id, 'en', 'Title rewritten by hand')

    expect((await rowsFrom(id, 'es')).en).toMatchObject({
      stale: false,
      changed: 0,
      newer: 1,
    })
    sent.mockClear()
    await translate(id, 'es', ['en'])

    expect(sent).not.toHaveBeenCalled()
    expect((await read(id, 'en')).title).toBe('Title rewritten by hand')
    expect(await findRecord(harness, { docId: id, targetLocale: 'en' })).toMatchObject({
      status: 'done',
      kept: ['title'],
    })

    await translate(id, 'es', ['en'], true)

    expect(sentUnits()).toEqual([['en', ['[es] First title']]])
    expect((await read(id, 'en')).title).toBe('[en] [es] First title')
    expect((await rowsFrom(id, 'es')).en).toMatchObject(IN_SYNC)
  })

  // What 0.2.0 left behind: fingerprints per target in the records and no revisions.
  it('treats a document translated before the revisions existed as in sync', async () => {
    const { payload } = harness
    const id = await createPost('Legacy')
    await translate(id, 'en', ['es'])
    const sync = (await findSync(harness, id))!
    const record = (await findRecord(harness, { docId: id, targetLocale: 'es' }))!
    await payload.update({
      collection: RECORDS_SLUG as never,
      id: record.id,
      data: {
        fields: Object.fromEntries(
          Object.entries(sync).map(([path, field]) => [
            path,
            {
              source: field.locales.en!.hash,
              output: field.locales.es!.hash,
              sourceLocale: 'en',
            },
          ]),
        ),
      } as never,
    })
    await payload.delete({
      collection: SYNC_SLUG as never,
      where: { docId: { equals: id } },
    })
    expect(await findSync(harness, id)).toBeUndefined()

    expect((await rowsFrom(id, 'en')).es).toMatchObject({ state: 'done', ...IN_SYNC })
    expect((await rowsFrom(id, 'es')).en).toMatchObject({ state: 'source', ...IN_SYNC })
    // The status only reads: the revisions are stored by the next job that writes.
    expect(await findSync(harness, id)).toBeUndefined()

    await editTitle(id, 'en', 'Legacy, second edition')
    expect((await rowsFrom(id, 'en')).es).toMatchObject({ stale: true, changed: 1 })
    sent.mockClear()
    await translate(id, 'en', ['es'])

    expect(sentUnits()).toEqual([['es', ['Legacy, second edition']]])
    expect((await read(id, 'es')).title).toBe('[es] Legacy, second edition')
    expect(await findSync(harness, id)).toMatchObject({
      title: { rev: 2, locales: { en: { rev: 2 }, es: { rev: 2 } } },
      body: { rev: 1, locales: { en: { rev: 1 }, es: { rev: 1 } } },
    })
    expect((await rowsFrom(id, 'en')).es).toMatchObject(IN_SYNC)
  })
})
