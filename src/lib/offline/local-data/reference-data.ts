import type { Floor } from '@/types'
import { getReferenceCacheEpoch, setActiveReferenceCacheUser } from './database'
import {
  clearLocalReferenceCache,
  readLocalReferenceRecord,
  writeLocalReferenceRecord,
} from './repository'
import type { LocalReferenceReadResult } from './types'

export {
  getBrowserStorageCapacity,
  getReferenceCacheEpoch,
  setActiveReferenceCacheUser,
} from './database'
export { clearLocalReferenceCache } from './repository'

/**
 * Stores already-authorized Floor master rows received from SSR or Server Actions.
 * Never triggers a network request and never substitutes for server authorization.
 */
export async function writeAuthorizedFloorsSnapshot(
  input: {
    userId: string
    floors: Floor[]
    environmentKey?: string
    fetchedAt?: number
  },
  customFactory?: IDBFactory | null
) {
  if (!input.userId || !Array.isArray(input.floors)) return null
  setActiveReferenceCacheUser(input.userId)
  const expectedEpoch = getReferenceCacheEpoch()
  return writeLocalReferenceRecord(
    {
      userId: input.userId,
      floorId: 'all',
      category: 'ALL',
      dataset: 'floors',
      data: input.floors,
      environmentKey: input.environmentKey,
      fetchedAt: input.fetchedAt,
      expectedEpoch,
    },
    customFactory
  )
}

export async function readAuthorizedFloorsSnapshot(
  input: {
    userId: string
    environmentKey?: string
    nowMs?: number
  },
  customFactory?: IDBFactory | null
): Promise<LocalReferenceReadResult<Floor[]>> {
  return readLocalReferenceRecord<Floor[]>(
    {
      userId: input.userId,
      floorId: 'all',
      category: 'ALL',
      dataset: 'floors',
      environmentKey: input.environmentKey,
      nowMs: input.nowMs,
    },
    customFactory
  )
}

/**
 * Stores approved non-sensitive reference settings for reuse (never auth/RBAC).
 */
export async function writeAuthorizedSettingsSnapshot<T extends Record<string, unknown>>(
  input: {
    userId: string
    dataset: 'settings_display' | 'settings_report'
    settings: T
    environmentKey?: string
    fetchedAt?: number
  },
  customFactory?: IDBFactory | null
) {
  if (!input.userId || !input.settings) return null
  setActiveReferenceCacheUser(input.userId)
  const expectedEpoch = getReferenceCacheEpoch()
  return writeLocalReferenceRecord(
    {
      userId: input.userId,
      floorId: 'all',
      category: 'ALL',
      dataset: input.dataset,
      data: input.settings,
      environmentKey: input.environmentKey,
      fetchedAt: input.fetchedAt,
      expectedEpoch,
    },
    customFactory
  )
}

export async function readAuthorizedSettingsSnapshot<T extends Record<string, unknown>>(
  input: {
    userId: string
    dataset: 'settings_display' | 'settings_report'
    environmentKey?: string
    nowMs?: number
  },
  customFactory?: IDBFactory | null
): Promise<LocalReferenceReadResult<T>> {
  return readLocalReferenceRecord<T>(
    {
      userId: input.userId,
      floorId: 'all',
      category: 'ALL',
      dataset: input.dataset,
      environmentKey: input.environmentKey,
      nowMs: input.nowMs,
    },
    customFactory
  )
}

/**
 * Wipes disposable Phase 10 reference cache on explicit user sign-out.
 * Never clears `mcd_erp_daily_entry_v1` drafts or pending operations.
 */
export async function clearUserReferenceDataOnSignOut(
  customFactory?: IDBFactory | null
): Promise<void> {
  return clearLocalReferenceCache(customFactory)
}
