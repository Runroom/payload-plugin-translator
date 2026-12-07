import { describe, expect, it } from 'vitest'

import { fingerprintOf } from '../../src/core/fingerprint.js'
import type { TranslationPlan } from '../../src/core/plan.js'
import type { TranslatableValue } from '../../src/core/types.js'
import { dropEdited, syncWritesOf } from '../../src/server/localeHashes.js'
import type { LocaleRun } from '../../src/server/localeRun.js'

const field = (path: string, value: unknown): TranslatableValue => ({
  path,
  segments: [{ key: path }],
  kind: 'text',
  value,
})

const fields = [
  { name: 'title', type: 'text', localized: true },
  { name: 'subtitle', type: 'text', localized: true },
]

const run = {
  entity: { fields },
  payload: { config: { blocks: [] } },
  permissions: true,
  sourceLocale: 'es',
} as unknown as LocaleRun

const title = field('title', 'Curso')
const sent = { path: 'title', segments: title.segments, value: '[ca] Curso' }

const planOf = (targetHash: string | null = null): TranslationPlan => ({
  translate: [title],
  kept: [],
  targetHashes: { title: targetHash },
  revisions: { title: 3 },
})

describe('syncWritesOf', () => {
  const held = fingerprintOf(field('title', 'Antic'))!

  it('fingerprints what was saved, at the planned revision', () => {
    const plan = planOf(held)

    const writes = syncWritesOf({
      plan,
      writes: [sent],
      written: { title: '[ca] Curso' },
      before: new Map([['title', held]]),
      run,
    })

    expect(writes).toEqual([
      {
        path: 'title',
        rev: 3,
        sourceHash: fingerprintOf(title),
        targetHash: fingerprintOf(field('title', '[ca] Curso')),
      },
    ])
    expect(plan.kept).toEqual([])
  })

  // Payload kept `Antic`, the value the target held before the write: the write was
  // refused.
  it('lists a refused field as kept and records nothing for it', () => {
    const plan = planOf(held)

    const writes = syncWritesOf({
      plan,
      writes: [sent],
      written: { title: 'Antic' },
      before: new Map([['title', held]]),
      run,
    })

    expect(writes).toEqual([])
    expect(plan.kept).toEqual(['title'])
  })

  it('skips a planned field that was not sent', () => {
    const plan = planOf()

    expect(
      syncWritesOf({ plan, writes: [], written: {}, before: new Map(), run }),
    ).toEqual([])
    expect(plan.kept).toEqual([])
  })
})

describe('dropEdited', () => {
  it('keeps a field edited while the provider ran', () => {
    const plan = planOf()

    const left = dropEdited({
      plan,
      writes: [sent],
      current: new Map([['title', fingerprintOf(field('title', 'Editat'))]]),
    })

    expect(left).toEqual([])
    expect(plan.kept).toEqual(['title'])
  })

  it('lets through a field that still holds what it held when planned', () => {
    const plan = planOf()

    expect(
      dropEdited({ plan, writes: [sent], current: new Map([['title', null]]) }),
    ).toEqual([sent])
    expect(plan.kept).toEqual([])
  })
})
