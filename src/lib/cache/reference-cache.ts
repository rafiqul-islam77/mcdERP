import { unstable_cache, revalidateTag } from 'next/cache'
import { getAdminClient } from '@/lib/supabase/admin'
import { fetchAllRowsPaginated } from '@/lib/supabase/pagination'
import { ALL_DIGITAL_DISPLAY_SETTING_KEYS } from '@/lib/digital-display/display-settings'

type AdminClient = ReturnType<typeof getAdminClient>

/**
 * Cache tags for non-sensitive, non-authorization global reference datasets.
 * NEVER use these tags for auth identities, profiles, roles, permissions,
 * employee floor/category access, transactions, or calculated stock balances.
 */
export const REF_CACHE_TAGS = {
  FLOORS: 'ref:floors',
  FLOOR_LOCATIONS: 'ref:floor-locations',
  NEEDLES_NORMAL: 'ref:needles:normal',
  NEEDLES_IDLE: 'ref:needles:idle',
  ASSIGNMENTS_NORMAL: 'ref:assignments:normal',
  ASSIGNMENTS_IDLE: 'ref:assignments:idle',
  SETTINGS_PUBLIC: 'ref:settings:public',
} as const

export type RefCacheTag = (typeof REF_CACHE_TAGS)[keyof typeof REF_CACHE_TAGS]

/**
 * Bounded safety-net TTLs (seconds) ensuring direct SQL edits / maintenance
 * scripts converge even if they bypass Next.js mutation actions.
 */
export const REF_CACHE_TTL_SECONDS = {
  MASTER_DATA: 600, // 10 minutes
  PUBLIC_SETTINGS: 300, // 5 minutes
} as const

/**
 * Explicit allowlist of non-sensitive public/presentation settings eligible
 * for server-side Data Cache. Any setting key NOT in this list is never cached.
 */
export const PUBLIC_SETTING_KEYS_ALLOWLIST = Array.from(
  new Set<string>([
    'daily_report.running.document_no',
    'daily_report.running.version_no',
    'daily_report.new.document_no',
    'daily_report.new.version_no',
    'daily_report.idle.document_no',
    'daily_report.idle.version_no',
    'daily_report.document_no',
    'daily_report.version_no',
    'total_needle_booth',
    'total_manpower',
    ...ALL_DIGITAL_DISPLAY_SETTING_KEYS,
  ])
).sort()

export interface CachedFloorRow {
  id: string
  name: string | null
  code: string | null
  active: boolean | null
  sort_order: number | null
  floor_locations: { name: string | null } | null
}

export interface CachedNeedleItemRow {
  id: string
  item_code: string | null
  needle_type: string | null
  size_dia: string | null
  brand: string | null
  unit_price_usd: number | string | null
  active: boolean | null
}

export interface CachedNormalAssignmentRow {
  id: string
  needle_item_id: string
  floor_id: string
  entry_type?: string | null
}

export interface CachedIdleAssignmentRow {
  id: string
  needle_item_id: string
  floor_id: string
}

export interface CachedPublicSettingRow {
  setting_key: string
  setting_value: string | null
}

/**
 * Derives a non-secret cache namespace from the configured Supabase project host
 * and deployment environment so Preview/Staging/Production datasets never collide.
 */
export function getReferenceCacheNamespace(): string {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  let host = 'default'
  if (rawUrl) {
    try {
      host = new URL(rawUrl).host.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase()
    } catch {
      host = 'default'
    }
  }
  const envName = (process.env.VERCEL_ENV || process.env.NODE_ENV || 'dev')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .toLowerCase()
  return `${envName}:${host}`
}

function isMissingIncrementalCacheError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const msg = String((err as { message?: unknown }).message || '')
  return (
    msg.includes('incrementalCache missing') ||
    msg.includes('staticGenerationStore') ||
    msg.includes('unstable_cache') && msg.includes('outside a request')
  )
}

async function runWithReferenceCache<T>(options: {
  keyParts: string[]
  tags: RefCacheTag[]
  revalidate: number
  fetchFromDb: (admin?: AdminClient) => Promise<T>
  fallbackAdmin?: AdminClient
}): Promise<T> {
  const fullKey = ['gms-ref-v1', getReferenceCacheNamespace(), ...options.keyParts]

  try {
    const cachedFn = unstable_cache(
      () => options.fetchFromDb(undefined),
      fullKey,
      {
        tags: options.tags,
        revalidate: options.revalidate,
      }
    )
    return await cachedFn()
  } catch (err) {
    if (isMissingIncrementalCacheError(err)) {
      return await options.fetchFromDb(options.fallbackAdmin)
    }
    throw err
  }
}

/**
 * Invalidates specific reference-cache tags AFTER a committed database mutation.
 * Logs and swallows invalidation errors so a committed write is never reported
 * as failed (preventing misleading retry prompts).
 */
export function revalidateReferenceTags(tags: RefCacheTag[]): void {
  const uniqueTags = Array.from(new Set(tags))
  for (const tag of uniqueTags) {
    try {
      revalidateTag(tag)
    } catch (err) {
      console.error(`[reference-cache] Failed to invalidate tag "${tag}":`, err)
    }
  }
}

/**
 * Cached global floor master rows with embedded location names.
 * Callers MUST filter by live authorized `floorIds` after reading.
 */
export async function getCachedFloorsWithLocations(
  fallbackAdmin?: AdminClient
): Promise<CachedFloorRow[]> {
  return runWithReferenceCache<CachedFloorRow[]>({
    keyParts: ['floors-with-locations'],
    tags: [REF_CACHE_TAGS.FLOORS, REF_CACHE_TAGS.FLOOR_LOCATIONS],
    revalidate: REF_CACHE_TTL_SECONDS.MASTER_DATA,
    fallbackAdmin,
    fetchFromDb: async (adminArg) => {
      const admin = adminArg ?? getAdminClient()
      const { data, error } = await admin
        .from('floors')
        .select('id, name, code, active, sort_order, floor_locations(name)')
        .order('sort_order', { ascending: true })
      if (error) throw error
      return (data || []) as unknown as CachedFloorRow[]
    },
  })
}

/**
 * Cached Normal (REGULAR / NEW) needle master catalog.
 */
export async function getCachedNormalNeedleItems(
  fallbackAdmin?: AdminClient
): Promise<CachedNeedleItemRow[]> {
  return runWithReferenceCache<CachedNeedleItemRow[]>({
    keyParts: ['needles', 'normal'],
    tags: [REF_CACHE_TAGS.NEEDLES_NORMAL],
    revalidate: REF_CACHE_TTL_SECONDS.MASTER_DATA,
    fallbackAdmin,
    fetchFromDb: async (adminArg) => {
      const admin = adminArg ?? getAdminClient()
      return fetchAllRowsPaginated<CachedNeedleItemRow>(() =>
        admin
          .from('normal_needle_items')
          .select('id, item_code, needle_type, size_dia, brand, unit_price_usd, active')
          .order('id', { ascending: true })
      )
    },
  })
}

/**
 * Cached Idle needle master catalog.
 */
export async function getCachedIdleNeedleItems(
  fallbackAdmin?: AdminClient
): Promise<CachedNeedleItemRow[]> {
  return runWithReferenceCache<CachedNeedleItemRow[]>({
    keyParts: ['needles', 'idle'],
    tags: [REF_CACHE_TAGS.NEEDLES_IDLE],
    revalidate: REF_CACHE_TTL_SECONDS.MASTER_DATA,
    fallbackAdmin,
    fetchFromDb: async (adminArg) => {
      const admin = adminArg ?? getAdminClient()
      return fetchAllRowsPaginated<CachedNeedleItemRow>(() =>
        admin
          .from('idle_needle_items')
          .select('id, item_code, needle_type, size_dia, brand, unit_price_usd, active')
          .order('id', { ascending: true })
      )
    },
  })
}

/**
 * Cached Normal (REGULAR / NEW) floor-to-needle reference mappings.
 * Callers MUST filter by live authorized `floorIds` after reading.
 */
export async function getCachedNormalNeedleAssignments(
  fallbackAdmin?: AdminClient
): Promise<CachedNormalAssignmentRow[]> {
  return runWithReferenceCache<CachedNormalAssignmentRow[]>({
    keyParts: ['assignments', 'normal'],
    tags: [REF_CACHE_TAGS.ASSIGNMENTS_NORMAL],
    revalidate: REF_CACHE_TTL_SECONDS.MASTER_DATA,
    fallbackAdmin,
    fetchFromDb: async (adminArg) => {
      const admin = adminArg ?? getAdminClient()
      try {
        return await fetchAllRowsPaginated<CachedNormalAssignmentRow>(() =>
          admin
            .from('normal_needle_floor_assignments')
            .select('id, needle_item_id, floor_id, entry_type')
            .order('id', { ascending: true })
        )
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code
        const message = String((err as { message?: string })?.message || '')
        if (code === '42703' || message.includes('entry_type')) {
          const fb = await fetchAllRowsPaginated<Omit<CachedNormalAssignmentRow, 'entry_type'>>(() =>
            admin
              .from('normal_needle_floor_assignments')
              .select('id, needle_item_id, floor_id')
              .order('id', { ascending: true })
          )
          return [
            ...fb.map((a) => ({ ...a, entry_type: 'new' })),
            ...fb.map((a) => ({ ...a, entry_type: 'running' })),
          ]
        }
        throw err
      }
    },
  })
}

/**
 * Cached Idle floor-to-needle reference mappings.
 * Callers MUST filter by live authorized `floorIds` after reading.
 */
export async function getCachedIdleNeedleAssignments(
  fallbackAdmin?: AdminClient
): Promise<CachedIdleAssignmentRow[]> {
  return runWithReferenceCache<CachedIdleAssignmentRow[]>({
    keyParts: ['assignments', 'idle'],
    tags: [REF_CACHE_TAGS.ASSIGNMENTS_IDLE],
    revalidate: REF_CACHE_TTL_SECONDS.MASTER_DATA,
    fallbackAdmin,
    fetchFromDb: async (adminArg) => {
      const admin = adminArg ?? getAdminClient()
      return fetchAllRowsPaginated<CachedIdleAssignmentRow>(() =>
        admin
          .from('idle_needle_floor_assignments')
          .select('id, floor_id, needle_item_id')
          .order('id', { ascending: true })
      )
    },
  })
}

/**
 * Cached allowlisted non-sensitive presentation/report settings.
 * Throws on Supabase query errors so failed reads are never cached as empty.
 */
export async function getCachedPublicSettingsRows(
  fallbackAdmin?: AdminClient
): Promise<CachedPublicSettingRow[]> {
  return runWithReferenceCache<CachedPublicSettingRow[]>({
    keyParts: ['settings', 'public-allowlist'],
    tags: [REF_CACHE_TAGS.SETTINGS_PUBLIC],
    revalidate: REF_CACHE_TTL_SECONDS.PUBLIC_SETTINGS,
    fallbackAdmin,
    fetchFromDb: async (adminArg) => {
      const admin = adminArg ?? getAdminClient()
      const { data, error } = await admin
        .from('system_settings')
        .select('setting_key, setting_value')
        .in('setting_key', PUBLIC_SETTING_KEYS_ALLOWLIST)
      if (error) throw error
      return (data || []) as CachedPublicSettingRow[]
    },
  })
}
