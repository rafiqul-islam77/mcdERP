# PHASE 8B-2 — HISTORICAL TRANSACTION RETRIEVAL OPTIMIZATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Scope:** `PIPE-001` (Closing Stock Activity Dates) & `PIPE-002` (Daily Entry Historical Balance Retrieval)  
**Date (Asia/Dhaka):** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`  
**Execution Status:** Repository implementation, additive SQL migration file, real PostgreSQL (PGlite) verification, tests, typecheck, and lint completed. **Production SQL migration NOT executed. No commit, push, or deployment performed.**

---

## 1. Executive Summary

Phase 8B-2 eliminates the remaining two full-history raw transaction downloads identified in Phase 8A without changing any stock calculation, report format, export layout, UI, synchronization flow, or security boundary:

1. **`PIPE-001` — Closing Stock Activity Dates (`fetchClosingStockActivityDates`):** Replaced multi-page historical `RECEIVE`/`ISSUE` raw downloads (`24` requests, **`2.44 MB`**, `11,407` rows, `4,348.1 ms` measured live across all 16 floors) with an additive single-JSONB PostgreSQL RPC `public.get_needle_closing_stock_activity_dates` (projected `3` requests, `~125–135 KB`, `701` aggregated pairs, immune to PostgREST `max_rows = 1,000`), keeping a safe paginated fallback **only** for `42883`/`PGRST202` (never bypassing `42501` permission-denied errors).
2. **`PIPE-002` — Daily Entry Sheet (`getDailyEntrySheetAction`):** Reused the **already-live** Phase 6 `public.get_needle_daily_tx_aggregates` RPC via `fetchDailyTxAggregatesWithFallback`, eliminating growing paginated historical scans per floor/item (`FL-H` measured live: `2` requests / **`177.6 KB`** / `839` rows / `523.4 ms` → **`1` request / `10.4 KB` (`-94.2%`) / `39` rows / `215.1 ms`**) while preserving exact `previous`, `received`, `delivery`, `transfer_in`, `transfer_out`, `adjustment`, `present`, `bnr`, `req_no`, `receive_req_no` (`sheetReqNo`), and `last_transfer_note` parity.

---

## 2. Initial Repository State & Phase 8B-1 Dependency

- **Branch / HEAD:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`
- **Phase 8B-1 status:** Ready at repository level (`src/lib/dashboard/dashboard-data-service.ts`, `src/lib/offline/phase3-cache-db.ts`, `src/lib/reports/shared-analytics-data.ts`, `supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql`, `tests/phase8b1-dashboard-truncation.test.ts`), **all preserved intact**.
- **Release prerequisite:** Live Supabase already has Phase 8B-1's `get_needle_dashboard_analytics_summary` deployed, and Phase 6's `get_needle_daily_tx_aggregates` is live. **Phase 8B-1 application deployment & Dashboard visual smoke test remain a release prerequisite** prior to deploying Phase 8B-2.

---

## 3. Original vs Optimized Architecture

### 3.1 `PIPE-001` — Closing Stock Activity Dates

- **Callers (all unchanged, auth/RBAC preserved):**
  - `src/app/actions/reports.ts` (`exportClosingStockExcelAction`)
  - `src/app/api/reports/regular-closing-stock-excel/route.ts`
  - `src/app/api/reports/stock-excel/route.ts`
- **Before:** `fetchClosingStockActivityDates` ran `fetchAllRowsPaginated` on every `RECEIVE`/`ISSUE` transaction row `<= cutoffDate` for each category (`id, floor_id, needle_item_id, transaction_date, transaction_type`) and computed `MAX(transaction_date)` in Node.js.
- **After:** Calls `public.get_needle_closing_stock_activity_dates(p_category, p_floor_ids, p_cutoff_date)` returning a **single JSONB row** `{ rows, total_row_count }`:
  - Strictly validates `Array.isArray(rows)` and `rows.length === Number(total_row_count)`.
  - Preserves exact `RECEIVE`/`ISSUE`-only filter (excludes `OPENING`, `TRANSFER_IN`, `TRANSFER_OUT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`).
  - Falls back to complete `fetchAllRowsPaginated` scan **only** on `isRpcUnavailableError` (`42883`/`PGRST202`/missing function).
  - **Rethrows `42501` (permission denied)** and any unexpected/incomplete error — never silently bypasses auth failures.

### 3.2 `PIPE-002` — Daily Entry Historical Balances

- **File:** `src/app/actions/daily-entry.ts` (`getDailyEntrySheetAction`)
- **Before:** Called `fetchAllRowsPaginated` on `tables.transactions` downloading every historical row for `(floor_id, assignedItemIds)` `<= params.date`, then reduced balances, `req_no`, `receive_req_no`, and `last_transfer_note` in JS.
- **After:** Calls `fetchDailyTxAggregatesWithFallback({ admin, category, floorIds: [params.floorId], date: params.date })` reusing the existing Phase 6 `get_needle_daily_tx_aggregates` RPC (`executeRpcAllRows` with deterministic `['floor_id', 'needle_item_id']` ordering):
  - **Zero new SQL RPC required** for Daily Entry.
  - Exact parity preserved for `previous`, `received`, `delivery`, `transfer_in`, `transfer_out`, `adjustment`, `present`, `bnr`, `req_no` (`id DESC`), `receive_req_no` → `sheetReqNo` (`id ASC`, scoped to `needleItems`), and `last_transfer_note` (`id DESC`).
  - Preserves `42P01`/`PGRST205` → `dbReady = false` handling and rethrows `42501`/unexpected errors.
  - **Strictly untouched:** `saveDailyEntryCellAction`, `batchSyncDailyEntryAction`, `transferFloorStockAction`, transfer edit/delete actions, atomic write RPCs, pending queue, offline drafts, Realtime, and IndexedDB schemas.

---

## 4. SQL Migration Details (Prepared — NOT Executed on Production)

- **File:** `supabase/migrations/20261224000002_phase8b2_closing_stock_activity_dates_rpc.sql`
- **Function:** `public.get_needle_closing_stock_activity_dates(p_category TEXT, p_floor_ids UUID[], p_cutoff_date DATE) RETURNS JSONB`
- **Properties:** `LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public`
- **Privileges:** `REVOKE ALL` from `PUBLIC, anon, authenticated`; `GRANT EXECUTE` solely to `service_role` (dynamic `DO $$ ... LOOP` over `pg_proc`).
- **Immutability:** Read-only; does not alter any table, historical transaction, Phase 6 migration, or Phase 8B-1 migration.
- **Validation:** Raises explicit exceptions for invalid category or `NULL` cutoff date; returns `{ rows: [], total_row_count: 0 }` for empty/NULL floor arrays.

---

## 5. Before-and-After Request, Payload & Latency Comparison

| Operation | Metric | Before (Live Measured) | After | Change |
|---|---|---:|---:|---|
| **`PIPE-001`** Closing Stock Activity Dates (All 16 Floors, `RUNNING`+`NEW`+`IDLE`) | Requests | `24` (`17`+`6`+`1`) | **`3`** *(est. 1/cat)* | **`-87.5%`** |
| | Payload Bytes | `2,443,816` (`2.44 MB`) | **`~125–135 KB`** *(est.)* | **`~-94.5%`** |
| | Rows Transferred | `11,407` raw rows | **`701`** aggregated pairs | **`-93.9%`** |
| | Wall RTT | `4,348.1 ms` | **`~200–300 ms`** *(est.)* | **`~15×` faster** |
| **`PIPE-002`** Daily Entry Sheet (`FL-H`, `RUNNING`, `2026-12-24`) | Requests | `2` | **`1`** *(live measured)* | **`-50.0%`** |
| | Payload Bytes | `177,643` (`177.6 KB`) | **`10,371` (`10.4 KB`)** *(live measured)* | **`-94.2%`** |
| | Rows Transferred | `839` raw rows | **`39`** aggregated rows | **`-95.4%`** |
| | RTT | `523.4 ms` | **`215.1 ms`** *(live measured)* | **`2.4×` faster** |

*(Note: `PIPE-001` "After" figures are projected from live distinct pair count `701` × JSONB row size and typical single-shot RPC RTT; live production measurement awaits applying `20261224000002`.)*

---

## 6. Verification Results

| Check | Result | Details |
|---|---|---|
| Real PostgreSQL (PGlite 0.6.3 / PG 19.0) — `20261224000002` | **PASS** | `SECURITY DEFINER`, `search_path = pg_catalog, public`, `SET ROLE anon/authenticated` denied (`42501`), `service_role` allowed, `RECEIVE`/`ISSUE`-only filter verified, `1,200` NEW pairs in single JSONB row |
| Real PostgreSQL (PGlite) — `get_needle_daily_tx_aggregates` (`IDLE`) | **PASS** | Exact parity on `previous=70`, `received=10`, `delivery=7`, `transfer_in=4`, `transfer_out=2`, `adjustment=2`, `req_no='REQ-LAST'`, `receive_req_no='REQ-FIRST'`, `last_transfer_note='To: FL-C \| Receiver: Karim'` |
| Phase 1–7 + Post-Phase 7 + 8B-1 + 8B-2 unit/integration tests | **55 / 55 PASS** | `0` fail, `0` skipped (`tests/phase8b2-historical-retrieval.test.ts` adds 5 new tests) |
| Digital Display tests (`tests/digital-display.test.cjs`) | **6 / 6 PASS** | `0` fail |
| `npm run typecheck` | **PASS** (exit `0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (exit `0`) | Warnings only (no errors) |
| `npm run build` | **PASS** (exit `0`) | 50/50 pages generated cleanly |
| Live production execution of `20261224000002` | **NOT PERFORMED** | Pending owner approval/migration run |

---

## 7. Modified & Created Files

| Action | Path | Notes |
|---|---|---|
| **Created** | `supabase/migrations/20261224000002_phase8b2_closing_stock_activity_dates_rpc.sql` | Additive single-JSONB Closing Stock activity-date RPC |
| **Modified** | `src/lib/reports/shared-analytics-data.ts` | `fetchClosingStockActivityDates` uses RPC primary + safe `PGRST202`/`42883` paginated fallback + `42501` rethrow |
| **Modified** | `src/app/actions/daily-entry.ts` | `getDailyEntrySheetAction` reuses `fetchDailyTxAggregatesWithFallback` (read-only; zero write changes) |
| **Created** | `tests/phase8b2-historical-retrieval.test.ts` | 5 targeted Phase 8B-2 parity, security, fallback & SQL hygiene tests |
| **Created** | `site-reports/PHASE_8B2_HISTORICAL_RETRIEVAL_OPTIMIZATION_REPORT.md` | This report |

Preserved unmodified: Phase 6 migration (`20261216000002`), Phase 8B-1 migration (`20261224000001`), `dashboard-data-service.ts` (Phase 8B-1), `phase3-cache-db.ts` (`DASHBOARD_CACHE_SCHEMA_VERSION = 2`), all Daily Entry mutation actions, offline sync queue, floor transfers, Dashboard/Display/Organogram UI & policies.

---

## 8. Remaining Risks, Deployment Sequence & Rollback

1. **Deployment Sequence:**
   - Complete **Phase 8B-1** app deployment & Dashboard visual smoke test first (release prerequisite).
   - Deploy **Phase 8B-2** app code (safe even **before** running `20261224000002` — `PIPE-002` works immediately against live Phase 6 RPC, and `PIPE-001` cleanly falls back to paginated raw scan on `PGRST202`).
   - Run `supabase/migrations/20261224000002_phase8b2_closing_stock_activity_dates_rpc.sql` on Supabase to activate the `24 → 3` request / `94.5%` payload reduction for Closing Stock exports.
2. **Rollback:** Revert the two edited `.ts` files or drop `public.get_needle_closing_stock_activity_dates` (the app falls back seamlessly to paginated raw retrieval). Zero data loss risk (strictly read-only).
3. **Scope Compliance:** No `unstable_cache`, no `revalidateTag`, no historical checkpoints, no new IndexedDB stores, no Service Worker, no 7-day sync, no commit/push/deploy.
