import type { CollectionConfig, Payload } from 'payload'

import type { SyncState } from '../core/sync.js'
import { deriveSync } from '../core/sync.js'
import type { EntityRef } from './entity.js'
import { defaultLocaleOf, transactionOption } from './entity.js'
import { findRecords } from './records.js'
import type { TransactionID } from './transaction.js'

/**
 * Slug of the hidden collection that keeps, per entity, the revision of every translatable
 * field in every locale. It is closed over REST and GraphQL like the records.
 */
export const SYNC_SLUG = 'translation-sync'

type SyncDoc = { id: string; fields: SyncState | null }

// Forged revisions would make a translation overwrite text someone wrote, and the paths
// name fields of a document whose own `access` this collection does not know.
const DENY = (): boolean => false

export const syncCollection = (): CollectionConfig => ({
  slug: SYNC_SLUG,
  labels: {
    singular: { en: 'Translation sync state', es: 'Estado de sincronización' },
    plural: { en: 'Translation sync states', es: 'Estados de sincronización' },
  },
  admin: { hidden: true },
  access: { read: DENY, create: DENY, update: DENY, delete: DENY },
  indexes: [{ fields: ['entityType', 'collectionSlug', 'docId'], unique: true }],
  fields: [
    // For a global, `collectionSlug` holds the global's slug and `docId` is fixed.
    {
      name: 'entityType',
      type: 'select',
      required: true,
      defaultValue: 'collection',
      options: ['collection', 'global'],
    },
    { name: 'collectionSlug', type: 'text', required: true },
    { name: 'docId', type: 'text', required: true },
    { name: 'fields', type: 'json' },
  ],
})

const refOf = ({ entityType, collectionSlug, docId }: EntityRef): EntityRef => ({
  entityType,
  collectionSlug,
  docId,
})

const findSync = async (
  payload: Payload,
  ref: EntityRef,
  transactionID?: TransactionID,
): Promise<SyncDoc | null> => {
  const { entityType, collectionSlug, docId } = ref
  const { docs } = await payload.find({
    collection: SYNC_SLUG as never,
    where: {
      and: [
        { entityType: { equals: entityType } },
        { collectionSlug: { equals: collectionSlug } },
        { docId: { equals: docId } },
      ],
    } as never,
    limit: 1,
    depth: 0,
    ...transactionOption(transactionID),
  })
  return (docs[0] as unknown as SyncDoc | undefined) ?? null
}

// An entity translated before the revisions existed has no state of its own yet: it is
// worked out from the fingerprints its records kept, until a job stores it.
const stateOf = async (
  payload: Payload,
  ref: EntityRef,
  { doc, transactionID }: { doc: SyncDoc | null; transactionID?: TransactionID },
): Promise<SyncState> =>
  doc
    ? (doc.fields ?? {})
    : deriveSync({
        records: await findRecords(payload, ref, transactionID),
        defaultLocale: defaultLocaleOf(payload),
      })

export const loadSync = async (payload: Payload, ref: EntityRef): Promise<SyncState> =>
  stateOf(payload, ref, { doc: await findSync(payload, ref) })

// The state is read again right before it is written, inside the write's transaction when
// there is one, and only what `change` touches is replaced: a job never stores the state
// it planned with, which may lack what another run added since.
export const updateSync = async (
  payload: Payload,
  {
    ref,
    change,
    transactionID,
  }: {
    ref: EntityRef
    change: (state: SyncState) => SyncState
    transactionID?: TransactionID
  },
): Promise<void> => {
  const doc = await findSync(payload, ref, transactionID)
  const fields = change(await stateOf(payload, ref, { doc, transactionID }))
  if (doc) {
    await payload.update({
      collection: SYNC_SLUG as never,
      id: doc.id,
      data: { fields } as never,
      ...transactionOption(transactionID),
    })
    return
  }
  await payload.create({
    collection: SYNC_SLUG as never,
    data: { ...refOf(ref), fields } as never,
    ...transactionOption(transactionID),
  })
}
