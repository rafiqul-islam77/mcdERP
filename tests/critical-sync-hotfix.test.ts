import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

test('Forward-fix SQL migration eliminates unassigned RECORD variables and preserves 11-param service_role RPC', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql'),
    'utf8'
  )
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.upsert_daily_entry_cell_atomic\(/i)
  assert.doesNotMatch(sql, /\bv_existing_tx\s+RECORD/i)
  assert.doesNotMatch(sql, /\bv_existing_bnr\s+RECORD/i)
  assert.doesNotMatch(sql, /\bv_receipt\s+RECORD/i)
  assert.doesNotMatch(sql, /\bv_check\s+RECORD/i)
  assert.match(sql, /\bv_existing_tx_id\s+UUID\s*:=\s*NULL/i)
  assert.match(sql, /SET search_path = pg_catalog, public/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.upsert_daily_entry_cell_atomic.*FROM PUBLIC/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.upsert_daily_entry_cell_atomic.*FROM anon/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.upsert_daily_entry_cell_atomic.*FROM authenticated/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.upsert_daily_entry_cell_atomic.*TO service_role/i)
})

test('runWithSyncScopeLock reclaims stale same-tab reload leases & granted Web Locks without blocking live sibling tabs', async () => {
  const localMap = new Map<string, string>()
  const sessionMap = new Map<string, string>()
  sessionMap.set('mcd_erp_tab_id', 'tab-reloaded-1')

  const prevWindow = (globalThis as { window?: unknown }).window
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

  ;(globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => localMap.get(k) ?? null,
      setItem: (k: string, v: string) => localMap.set(k, v),
      removeItem: (k: string) => localMap.delete(k),
    },
    sessionStorage: {
      getItem: (k: string) => sessionMap.get(k) ?? null,
      setItem: (k: string, v: string) => sessionMap.set(k, v),
    },
  }

  try {
    delete require.cache[require.resolve('../src/lib/offline/sync-reliability')]
    const { runWithSyncScopeLock } = require('../src/lib/offline/sync-reliability') as typeof import('../src/lib/offline/sync-reliability')

    // Case 1: Live sibling tab holds active lease -> must NOT overlap
    localMap.set(
      'mcd_erp_sync_lease_sheetA',
      JSON.stringify({
        ownerToken: 'other-tok',
        tabId: 'tab-sibling-2',
        runtimeId: 'other-runtime',
        expiresAt: Date.now() + 30_000,
      })
    )
    let ranBlocked = false
    const okBlocked = await runWithSyncScopeLock('sheetA', async () => {
      ranBlocked = true
    })
    assert.equal(okBlocked, false)
    assert.equal(ranBlocked, false)

    // Case 2: Same tab reloaded after crash/refresh -> old runtimeId differs -> immediate reclaim!
    localMap.set(
      'mcd_erp_sync_lease_sheetA',
      JSON.stringify({
        ownerToken: 'crashed-tok',
        tabId: 'tab-reloaded-1',
        runtimeId: 'crashed-prev-runtime',
        expiresAt: Date.now() + 30_000,
      })
    )
    let ranReload = false
    const okReload = await runWithSyncScopeLock('sheetA', async () => {
      ranReload = true
    })
    assert.equal(okReload, true)
    assert.equal(ranReload, true)

    // Case 3: Navigator Web Locks grants lock -> reclaims crashed storage lease written with locksSupported
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      get: () => ({
        locks: {
          request: async (name: string, _opts: { ifAvailable?: boolean }, cb: (lock: unknown) => Promise<void>) => {
            await cb({ name })
          },
        },
      }),
    })
    localMap.set(
      'mcd_erp_sync_lease_sheetB',
      JSON.stringify({
        ownerToken: 'crashed-other',
        tabId: 'tab-gone-3',
        runtimeId: 'dead-runtime',
        locksSupported: true,
        expiresAt: Date.now() + 40_000,
      })
    )
    let ranWebLock = false
    const okWebLock = await runWithSyncScopeLock('sheetB', async () => {
      ranWebLock = true
    })
    assert.equal(okWebLock, true)
    assert.equal(ranWebLock, true)
  } finally {
    ;(globalThis as { window?: unknown }).window = prevWindow
    if (prevNavDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavDesc)
    }
  }
})

test('Daily Entry shell preserves orphan syncing recovery, manual Retry across sheets, and failed UI status on sheet load', () => {
  const shellSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/needle/daily-entry/daily-entry-shell.tsx'),
    'utf8'
  )
  assert.match(shellSrc, /orphanedSyncingIds/)
  assert.match(shellSrc, /o\.status === 'syncing'/)
  assert.match(shellSrc, /failedOps\.length > 0\) \{\s*setSaveStatus\('error'\)/)
  assert.match(shellSrc, /o\.status === 'uncertain'/)
})
