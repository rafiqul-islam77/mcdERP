import type { LocalReferenceDataset } from './types'

const DEFAULT_FLOOR_SCOPE = 'all'
const DEFAULT_CATEGORY_SCOPE = 'ALL'

/**
 * Derives a non-secret environment/project key from NEXT_PUBLIC_SUPABASE_URL
 * so local caches from Preview, Staging, and Production never collide.
 */
export function getLocalEnvironmentKey(): string {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  if (!rawUrl) return 'default'
  try {
    return new URL(rawUrl).host.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase()
  } catch {
    return 'default'
  }
}

export function normalizeFloorScope(floorId?: string | null): string {
  const trimmed = (floorId || '').trim()
  return trimmed || DEFAULT_FLOOR_SCOPE
}

export function normalizeCategoryScope(category?: string | null): string {
  const trimmed = (category || '').trim().toUpperCase()
  return trimmed || DEFAULT_CATEGORY_SCOPE
}

/**
 * Builds a stable, secret-free composite key isolating reference records by
 * environment, employee identity, floor, needle category, dataset, and version.
 */
export function buildLocalReferenceKey(input: {
  environmentKey: string
  userId: string
  floorId?: string | null
  category?: string | null
  dataset: LocalReferenceDataset
  schemaVersion: number
}): string {
  return [
    `env:${input.environmentKey}`,
    `u:${input.userId}`,
    `f:${normalizeFloorScope(input.floorId)}`,
    `c:${normalizeCategoryScope(input.category)}`,
    `ds:${input.dataset}`,
    `v:${input.schemaVersion}`,
  ].join('::')
}

export function buildLocalScopeId(input: {
  userId: string
  floorId?: string | null
  category?: string | null
}): string {
  return [
    `u:${input.userId}`,
    `f:${normalizeFloorScope(input.floorId)}`,
    `c:${normalizeCategoryScope(input.category)}`,
  ].join('|')
}
