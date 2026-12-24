import {
  DATASET_FRESHNESS_POLICIES,
  MAX_TOTAL_REFERENCE_RECORDS,
  REFERENCE_CACHE_SCHEMA_VERSION,
  REFERENCE_STORE_NAME,
  estimateSerializedBytes,
  evaluateRecordFreshness,
} from './cache-policy'
import {
  advanceReferenceCacheEpoch,
  getActiveReferenceCacheUser,
  getReferenceCacheEpoch,
  idbRequestToPromise,
  openReferenceCacheDb,
  txDone,
} from './database'
import {
  buildLocalReferenceKey,
  getLocalEnvironmentKey,
  normalizeCategoryScope,
  normalizeFloorScope,
} from './scope'
import type {
  LocalReferenceQuery,
  LocalReferenceReadResult,
  LocalReferenceRecord,
  LocalReferenceWriteInput,
} from './types'

/**
 * Reads a typed reference record scoped strictly to environment, user, floor,
 * category, dataset, and schema version. Never throws on unavailable IDB.
 */
export async function readLocalReferenceRecord<T>(
  query: LocalReferenceQuery,
  customFactory?: IDBFactory | null
): Promise<LocalReferenceReadResult<T>> {
  if (!query.userId || !query.dataset) {
    return { status: 'missing', record: null, usableOffline: false }
  }

  const environmentKey = query.environmentKey ?? getLocalEnvironmentKey()
  const floorId = normalizeFloorScope(query.floorId)
  const category = normalizeCategoryScope(query.category)
  const schemaVersion = query.schemaVersion ?? REFERENCE_CACHE_SCHEMA_VERSION
  const nowMs = query.nowMs ?? Date.now()
  const policy = DATASET_FRESHNESS_POLICIES[query.dataset]

  const db = await openReferenceCacheDb(customFactory)
  if (!db) {
    return { status: 'missing', record: null, usableOffline: false }
  }

  try {
    const key = buildLocalReferenceKey({
      environmentKey,
      userId: query.userId,
      floorId,
      category,
      dataset: query.dataset,
      schemaVersion,
    })

    const tx = db.transaction(REFERENCE_STORE_NAME, 'readonly')
    const store = tx.objectStore(REFERENCE_STORE_NAME)
    const raw = (await idbRequestToPromise(store.get(key))) as
      | LocalReferenceRecord<T>
      | undefined
    await txDone(tx)

    const status = evaluateRecordFreshness(raw, {
      environmentKey,
      userId: query.userId,
      floorId,
      category,
      dataset: query.dataset,
      schemaVersion,
      nowMs,
    })

    if (status === 'missing' || status === 'scope_mismatch' || status === 'version_mismatch') {
      return { status, record: null, usableOffline: false }
    }

    const usableOffline =
      policy.allowOfflineRead && (status === 'fresh' || status === 'stale')

    return {
      status,
      record: raw ?? null,
      usableOffline,
    }
  } catch {
    return { status: 'missing', record: null, usableOffline: false }
  } finally {
    try {
      db.close()
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Atomically writes a disposable, approved reference record with epoch guard,
 * foreign-user purge, per-dataset byte cap, and bounded retention.
 * Never throws or disrupts authoritative Supabase transactions on failure.
 */
export async function writeLocalReferenceRecord<T>(
  input: LocalReferenceWriteInput<T>,
  customFactory?: IDBFactory | null
): Promise<LocalReferenceRecord<T> | null> {
  if (!input.userId || !input.dataset) return null

  const activeUser = getActiveReferenceCacheUser()
  if (activeUser !== null && activeUser !== input.userId) return null
  if (input.expectedEpoch !== undefined && input.expectedEpoch !== getReferenceCacheEpoch()) {
    return null
  }

  const policy = DATASET_FRESHNESS_POLICIES[input.dataset]
  const byteSize = estimateSerializedBytes(input.data)
  if (byteSize === null || byteSize > policy.maxBytes) {
    return null
  }

  const environmentKey = input.environmentKey ?? getLocalEnvironmentKey()
  const floorId = normalizeFloorScope(input.floorId)
  const category = normalizeCategoryScope(input.category)
  const nowMs = Date.now()
  const fetchedAt = input.fetchedAt ?? nowMs

  const db = await openReferenceCacheDb(customFactory)
  if (!db) return null

  try {
    // Re-check epoch/user after async open to block late writes after sign-out
    const activeAfterOpen = getActiveReferenceCacheUser()
    if (activeAfterOpen !== null && activeAfterOpen !== input.userId) return null
    if (input.expectedEpoch !== undefined && input.expectedEpoch !== getReferenceCacheEpoch()) {
      return null
    }

    const key = buildLocalReferenceKey({
      environmentKey,
      userId: input.userId,
      floorId,
      category,
      dataset: input.dataset,
      schemaVersion: REFERENCE_CACHE_SCHEMA_VERSION,
    })

    const record: LocalReferenceRecord<T> = {
      key,
      environmentKey,
      userId: input.userId,
      floorId,
      category,
      dataset: input.dataset,
      data: input.data,
      fetchedAt,
      updatedAt: nowMs,
      schemaVersion: REFERENCE_CACHE_SCHEMA_VERSION,
      byteSize,
    }

    const tx = db.transaction(REFERENCE_STORE_NAME, 'readwrite')
    const store = tx.objectStore(REFERENCE_STORE_NAME)
    const existingAll = (await idbRequestToPromise(store.getAll())) as LocalReferenceRecord[]

    // Purge any records belonging to a different user (shared workstation isolation)
    const keptForUser: LocalReferenceRecord[] = []
    for (const entry of existingAll) {
      if (entry.userId !== input.userId) {
        store.delete(entry.key)
      } else if (entry.key !== key) {
        keptForUser.push(entry)
      }
    }

    store.put(record)

    // Enforce per-dataset cap (disposable reference cache only)
    const sameDataset = keptForUser
      .filter((e) => e.dataset === input.dataset)
      .sort((a, b) => a.updatedAt - b.updatedAt)
    const dsExcess = sameDataset.length + 1 - policy.maxRecordsPerDataset
    for (let i = 0; i < dsExcess && i < sameDataset.length; i++) {
      store.delete(sameDataset[i].key)
    }

    // Enforce global reference store cap (disposable reference cache only)
    const surviving = keptForUser
      .filter((e) => !(e.dataset === input.dataset && sameDataset.indexOf(e) < dsExcess))
      .sort((a, b) => a.updatedAt - b.updatedAt)
    const totalExcess = surviving.length + 1 - MAX_TOTAL_REFERENCE_RECORDS
    for (let i = 0; i < totalExcess && i < surviving.length; i++) {
      store.delete(surviving[i].key)
    }

    await txDone(tx)
    return record
  } catch {
    return null
  } finally {
    try {
      db.close()
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Clears ONLY the disposable Phase 10 `mcd_erp_reference_cache_v1` store on
 * logout or account switch. NEVER touches `mcd_erp_daily_entry_v1`,
 * `mcd_erp_analytics_cache_v1`, or Service Worker Cache Storage.
 */
export async function clearLocalReferenceCache(
  customFactory?: IDBFactory | null
): Promise<void> {
  advanceReferenceCacheEpoch()
  const clearEpoch = getReferenceCacheEpoch()
  const db = await openReferenceCacheDb(customFactory)
  if (!db) return

  try {
    // Abort outdated cleanup if a newer user session started while opening IDB
    if (getReferenceCacheEpoch() !== clearEpoch) {
      return
    }
    const tx = db.transaction(REFERENCE_STORE_NAME, 'readwrite')
    tx.objectStore(REFERENCE_STORE_NAME).clear()
    await txDone(tx)
  } catch {
    // Non-fatal cleanup error on sign-out
  } finally {
    try {
      db.close()
    } catch {
      // Ignore close errors
    }
  }
}
