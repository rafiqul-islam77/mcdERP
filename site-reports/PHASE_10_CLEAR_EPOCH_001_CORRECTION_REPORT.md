# PHASE 10 — `P10-CLEAR-EPOCH-001` TARGETED SAFETY CORRECTION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Finding ID:** `P10-CLEAR-EPOCH-001`  
**Severity:** P3 — Low  
**Category:** Asynchronous IndexedDB cleanup race condition  
**Date (Asia/Dhaka):** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `0526d7835ffe0f3c9142cb85c6d8349dece56820`  
**Status:** **FIXED** *(zero database changes, zero unrelated code changes, zero commit/push/deploy)*

---

## 1. Original Issue

During Phase 10 real-browser verification ([PHASE_10_FINAL_BROWSER_VERIFICATION_AND_READINESS.md](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_10_FINAL_BROWSER_VERIFICATION_AND_READINESS.md)), source inspection identified that `clearLocalReferenceCache()` in `src/lib/offline/local-data/repository.ts` advanced the reference-cache epoch synchronously before `await openReferenceCacheDb()`, but did **not** recheck the epoch after the asynchronous open completed.

---

## 2. Root Cause

In `clearLocalReferenceCache()`:

1. `advanceReferenceCacheEpoch()` incremented `referenceCacheEpoch` and cleared `activeReferenceUserId`.
2. `await openReferenceCacheDb(customFactory)` suspended execution asynchronously.
3. If Employee B signed in (`setActiveReferenceCacheUser('emp-b')`, incrementing `referenceCacheEpoch`) and wrote fresh reference data while Employee A's `openReferenceCacheDb()` was still pending, Employee A's resumed cleanup unconditionally executed `tx.objectStore(REFERENCE_STORE_NAME).clear()`, wiping Employee B's newly written *disposable* floor snapshot.

This never exposed cross-user data and never touched `mcd_erp_daily_entry_v1` or `mcd_erp_analytics_cache_v1`, so severity remained **P3 — Low**.

---

## 3. Exact Code Changes

Only two repository files were modified:

1. **`src/lib/offline/local-data/repository.ts` (`clearLocalReferenceCache`, lines 219–244):**

```ts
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
```

2. **`tests/phase10-advanced-indexeddb.test.ts`:**
   - Added optional `delayNextOpen` gate hook and `_getOpenCount` helper to the test-only `createMockIdbFactory()`.
   - Added deterministic regression test: `Phase 10 (P10-CLEAR-EPOCH-001): delayed sign-out cleanup aborts without deleting newer user cache and closes DB`.

---

## 4. Epoch Validation Behavior

- `clearEpoch` is captured synchronously immediately after `advanceReferenceCacheEpoch()`.
- After `await openReferenceCacheDb(customFactory)` resolves, `if (getReferenceCacheEpoch() !== clearEpoch) return` runs **inside** the `try { ... } finally { db.close() }` block.
- **No `await` or async boundary** exists between the epoch recheck and initiating `db.transaction(REFERENCE_STORE_NAME, 'readwrite')` + `tx.objectStore(REFERENCE_STORE_NAME).clear()`.
- When the epoch changed, the outdated cleanup aborts without starting a transaction, leaves Employee B's data untouched, and closes the opened `IDBDatabase` connection in `finally`.
- When the epoch has **not** changed (normal sign-out), cleanup proceeds and clears `reference_records` identically to before.
- Return type (`Promise<void>`) and non-fatal error handling are unchanged.

---

## 5. Delayed-Cleanup Regression Test (Before vs After)

Test sequence in `tests/phase10-advanced-indexeddb.test.ts`:
1. Initialize Employee A and write Employee A's floor snapshot.
2. Start `clearLocalReferenceCache(idb)` while holding its `open()` promise via `delayNextOpen`.
3. Confirm `referenceCacheEpoch` incremented on cleanup start.
4. Switch active user to Employee B (`setActiveReferenceCacheUser('emp-b')`, incrementing epoch again) and write Employee B's floor snapshot.
5. Release Employee A's delayed open and await the outdated cleanup.
6. Assert:
   - Outdated cleanup closed its opened DB connection (`closedEvents.length === closedBeforeRelease + 1`).
   - Employee B's record remains `fresh` (`id === 'fl-b'`).
   - Employee A's record is `null` (absent, not exposed).
   - Store size is `1` (only Employee B's record).
7. Run a subsequent normal `clearLocalReferenceCache(idb)` with no epoch change and assert store size is `0`.

| Run | Result | Evidence |
|---|---|---|
| **Before fix** (vulnerable `repository.ts`) | **FAIL** (deterministically reproduced) | `AssertionError: 'missing' !== 'fresh'` — Employee A's delayed cleanup deleted Employee B's snapshot |
| **After fix** (patched `repository.ts`) | **PASS** | `6/6` tests in `tests/phase10-advanced-indexeddb.test.ts` passed (`0` fail) |

### Additional Real-Browser Chromium Verification (`Edg/159.0.4402.78`)

Also executed the exact delayed-open sequence against the **actual re-bundled production modules** and **real native Edge IndexedDB** in an isolated disposable profile (`scratch/browser_verify_phase10/verify_clear_epoch_edge.mjs`, wrapping `indexedDB.open` only inside the test harness):

```json
{
  "engine": "Edg/159.0.4402.78",
  "epochBefore": 1,
  "epochDuring": 2,
  "epochB": 3,
  "closedAfterAbort": 1,
  "empBStatus": "fresh",
  "empBFloorId": "fl-b-live",
  "empANull": true,
  "rowCountAfterAbort": 1,
  "rowCountAfterNormalClear": 0,
  "pendingExactByteMatch": true
}
```

---

## 6. Employee Account-Switching Safety

Verified in both mocked `IDBFactory` unit tests and real Edge `159.0.4402.78`:
- Employee A's restricted snapshot was atomically purged when Employee B wrote.
- Late writes from Employee A remain blocked by the existing epoch guard.
- Delayed sign-out cleanup from Employee A now aborts when Employee B's epoch is active.

---

## 7. Existing Reference-Cache Preservation

- `mcd_erp_reference_cache_v1` (v`1`, `reference_records` store) name, schema version, indexes, composite keys, and freshness/retention policies are completely unchanged.
- Normal sign-out cleanup still empties the store completely (`rowCountAfterNormalClear: 0`).

---

## 8. Daily Entry Database Preservation

- `mcd_erp_daily_entry_v1` (v`5`, `12` stores) was **not** modified.
- Zero imports of `src/lib/offline/local-data` exist in `daily-entry-db.ts` or Daily Entry sync modules.

---

## 9. Pending-Operation Preservation

- In the real Edge delayed-cleanup verification script, a seeded Daily Entry pending RECEIVE op (`REQ-EPOCH-1`) matched byte-for-byte before and after both the aborted stale cleanup and the normal sign-out cleanup (`pendingExactByteMatch: true`).
- Offline drafts and `mcd_erp_analytics_cache_v1` (`schemaVersion: 2`) remain untouched.

---

## 10. Regression Test Results

| Suite | Result | Details |
|---|---|---|
| Phase 1–10 TypeScript suites (13 files, incl. new `P10-CLEAR-EPOCH-001` test) | **`70 / 70 PASS`** (`0` fail, `0` skipped, `11.4s`) | `TSX_EXIT=0` |
| Digital Display suite (`tests/digital-display.test.cjs`) | **`6 / 6 PASS`** (`0` fail, `2.0s`) | Passed |
| Daily Entry offline `.cjs` suites (7 files) | `26 / 42` pass (`16` pre-existing legacy harness failures) | Passing: `daily-entry-sync-reliability.test.cjs` (`4/4`), `daily-entry-auto-30day-offline-download.test.cjs` (`9/9`), `daily-entry-offline-prev-present-parity.test.cjs` (`3/3`), `daily-entry-offline-date-stock` (`5/6`), `daily-entry-offline-stock-window` (`4/6`), `daily-entry-offline-sync` (`1/6`). All `16` failures are pre-existing unrelated harness gaps (`MODULE_NOT_FOUND` for `@/lib/supabase/pagination` and legacy mock `0 !== 500`), **zero** failures related to Phase 10 or `P10-CLEAR-EPOCH-001`. |

---

## 11. Typecheck, Lint and Build Results

| Command | Result | Details |
|---|---|---|
| `npm run typecheck` | **PASS** (`TYPECHECK_EXIT=0`) | Zero TypeScript errors (`10s`) |
| `npm run lint` | **PASS** (`LINT_EXIT=0`) | Zero errors (pre-existing `@typescript-eslint/no-explicit-any` warnings only) |
| `npm run build` | **PASS** (`BUILD_EXIT=0`) | `51 / 51` pages generated cleanly (`1m 17s`, `Next.js 15.5.28`) |

---

## 12. Remaining Risks

- **Cross-browser engines:** Real-browser delayed-open verification ran on Microsoft Edge `159.0.4402.78` (Chromium). Firefox and WebKit remain **Not Tested** (not installed on workstation).
- **Cross-tab simultaneous logout:** The epoch guard is per-tab (in-memory module state). If Employee A clicks Sign Out in Tab 1 while Employee B signs in using Tab 2, IndexedDB `clear()` could still clear Tab 2's *disposable* floor snapshot (cache miss only — zero leakage, zero pending-op loss). Not modified here to keep scope minimal and avoid introducing new cross-tab locking.
- **Unchanged legacy `.cjs` test harnesses:** 16 pre-existing harness failures in older Daily Entry `.cjs` files remain outside this task's scope.

---

## 13. Final Correction Status

- **`P10-CLEAR-EPOCH-001`:** **FIXED** (deterministic before/after unit test + real Edge `159.0.4402.78` delayed-open verification).
- **Production code scope:** Minimal 5-line addition inside `clearLocalReferenceCache()` only.
- **Database / Service Worker / Phase 11 / Deployment:** None performed.
