# PHASE 8B-1 — DASHBOARD & DIGITAL DISPLAY DATA ACCURACY CORRECTION REPORT

**Project:** GMS MCD ERP  
**Finding ID:** `DATA-TRUNC-P6-001` (Priority: **P0 — Critical Data Integrity**)  
**Date:** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`  
**Execution Status:** Application code, tests, build, and additive SQL migration file completed. **Production SQL migration NOT executed. No commit, push, or deployment performed.**

---

## 1. Executive Summary

Phase 8A confirmed a P0 silent data truncation defect (`DATA-TRUNC-P6-001`) in the Phase 6 RPC `public.get_needle_dashboard_analytics_aggregates`. Because the RPC returned `1` `MOVEMENT` row plus `12` `MONTH` rows per `(floor_id, needle_item_id)`, Supabase PostgREST's `max_rows = 1,000` response cap truncated HTTP `200 OK` responses for:

- **RUNNING:** `5,720` actual rows → `1,000` returned (`4,720` `MONTH` rows silently dropped — **89.4%** of trend data).
- **NEW:** `2,834` actual rows → `1,000` returned (`1,834` `MONTH` rows silently dropped — **70.1%** of trend data).
- **IDLE:** `845` actual rows → `845` returned (approaching the `1,000`-row cliff).

This Phase 8B-1 implementation eliminates the root cause and adds defense-in-depth safeguards across all affected analytical RPCs without changing any UI, refresh policy, Dashboard manual-load behavior, Digital Display slide rotation, Organogram independence, or existing Phase 6 migration file:

1. **Additive PostgreSQL Summary RPC (Prepared, NOT executed):** `supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql` adds `public.get_needle_dashboard_analytics_summary`, which joins authoritative floor assignments inside PostgreSQL, rolls up `MONTH` totals by `month_index` inside SQL, and returns a **single JSONB row** with explicit `total_movement_count` and `total_month_count` metadata.
2. **Pre-Migration & Multi-Layer Truncation Safeguards:** `src/lib/reports/shared-analytics-data.ts` uses the new summary RPC as primary, falls back to **deterministically paginated** `get_needle_dashboard_analytics_aggregates` (`.order(['record_kind','floor_id','needle_item_id','month_index']).range()`, `pageSize = 500`, verified live returning HTTP `206 content-range: 0-499/5720`), refuses unpaginated `>= 1,000`-row responses (`TRUNCATED_RPC_RESPONSE`), and falls back to authoritative paginated raw table scan `fetchRawCategoryTransactionsUpTo`.
3. **Daily & Period Aggregation RPC Protection:** `fetchDailyTxAggregatesWithFallback` and `fetchPeriodTxAggregatesWithFallback` now use the same `executeRpcAllRows` helper ordered deterministically by `['floor_id', 'needle_item_id']`.
4. **Dashboard Cache Invalidation:** Bumped `DASHBOARD_CACHE_SCHEMA_VERSION` from `1` → `2` in `src/lib/offline/phase3-cache-db.ts` so previously cached truncated Dashboard snapshots in IndexedDB cannot be reused, without changing `ANALYTICS_CACHE_DB_VERSION`, `ORGANOGRAM_CACHE_SCHEMA_VERSION`, or `mcd_erp_daily_entry_v1`.

---

## 2. Confirmed Root Cause (`DATA-TRUNC-P6-001`)

- `get_needle_dashboard_analytics_aggregates` outputs unrolled rows of shape `(record_kind, floor_id, needle_item_id, month_index, closing_stock, received, delivery, first_tx_date, last_qualifying_date)`.
- `dashboard-data-service.ts` sums **all** `MONTH` rows into `monthBuckets[month_index - 1]` and never requires per-item/per-floor `MONTH` granularity.
- PostgREST enforces `max_rows = 1,000` on unpaginated RPC calls while still returning HTTP `200 OK`.
- The previous TypeScript caller performed `admin.rpc('get_needle_dashboard_analytics_aggregates', rpcArgs)` with no `.order()` or `.range()` pagination and no completeness check.

---

## 3. Consumer Impact & Granularity Audit

| Consumer | File | Data Required | Affected? |
|---|---|---|---|
| Dashboard 12-month trend | `src/lib/dashboard/dashboard-data-service.ts` | Summed monthly `closing_stock`, `received`, `delivery` per `month_index` | **Yes (P0)** |
| Dashboard non-moving items | `src/lib/dashboard/dashboard-data-service.ts` | Per-`(floor_id, needle_item_id)` `first_tx_date`, `last_qualifying_date` | **Yes (if `MOVEMENT` rows exceed cap)** |
| Digital Display historical charts | `src/lib/digital-display/display-data-service.ts` | Reuses `getDashboardDataWithReports()` | **Yes (inherited from Dashboard)** |
| Daily Report / Report Studio | `src/lib/reports/shared-analytics-data.ts` | Per-`(floor_id, needle_item_id)` daily aggregates | **Protected prophylactically** |
| Monthly Report / Report Studio | `src/lib/reports/shared-analytics-data.ts` | Per-`(floor_id, needle_item_id)` period aggregates | **Protected prophylactically** |

---

## 4. Chosen Solution Architecture

Combined **Option A (PostgreSQL-side JSONB rollup)** + **Option B (deterministic pagination fallback)**:

```text
fetchDashboardAnalyticsWithFallback()
  ├── 1. Primary: get_needle_dashboard_analytics_summary (1 JSONB row)
  │        • Validates movements.length === total_movement_count
  │        • Validates months.length === total_month_count
  │        • Validates floorIds.length === 0 || months.length === monthTargets.length
  │
  ├── 2. Secondary (if 42883 / PGRST202 — pre-migration compatibility):
  │        executeRpcAllRows('get_needle_dashboard_analytics_aggregates', ...)
  │        • Deterministic ORDER BY: record_kind, floor_id, needle_item_id, month_index
  │        • Page size: 500 (well under PostgREST max_rows = 1,000)
  │        • Verified live: HTTP 206 content-range: 0-499/5720
  │
  └── 3. Tertiary (if TRUNCATED_RPC_RESPONSE or legacy RPC unavailable):
           fetchRawCategoryTransactionsUpTo() (paginated raw table scan)
```

---

## 5. Files Created & Modified

| Action | File | Summary |
|---|---|---|
| **Created** | `supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql` | Additive `get_needle_dashboard_analytics_summary` JSONB RPC (NOT executed on prod) |
| **Modified** | `src/lib/reports/shared-analytics-data.ts` (`+197 / -78`) | Added `executeRpcAllRows`, summary RPC primary path with strict count validation, paginated legacy RPC fallback, `TRUNCATED_RPC_RESPONSE` safeguard |
| **Modified** | `src/lib/dashboard/dashboard-data-service.ts` (`+28 / -1`) | Consumes `res.usedSummaryRpc && res.summaryMovements && res.summaryMonths` ahead of legacy RPC and raw paths |
| **Modified** | `src/lib/offline/phase3-cache-db.ts` (`+1 / -1`) | Bumped `DASHBOARD_CACHE_SCHEMA_VERSION` from `1` → `2` |
| **Created** | `tests/phase8b1-dashboard-truncation.test.ts` | 7 focused tests covering summary RPC, validation rejection, 2,834/5,720-row pagination, `TRUNCATED_RPC_RESPONSE`, Daily/Period pagination, cache version bump, and SQL security hygiene |

Untouched as required:
- `supabase/migrations/20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`
- `ANALYTICS_CACHE_DB_VERSION = 1`, `ORGANOGRAM_CACHE_SCHEMA_VERSION = 1`, and `mcd_erp_daily_entry_v1`

---

## 6. SQL Migration Security & Compatibility Hygiene

File: `supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql`

- Wrapped in `BEGIN; ... COMMIT;`.
- `LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public`.
- Filters floor assignments inside PostgreSQL (`normal_needle_floor_assignments` with `UPPER(COALESCE(a.entry_type, '')) IN ('NEW','')` / `('RUNNING','')`, or `idle_needle_floor_assignments`) matching `loadSharedNeedleReferenceData`.
- Dynamic `DO $$ ... LOOP` over `pg_proc` / `pg_namespace`:
  - `REVOKE ALL ON FUNCTION %s FROM PUBLIC;`
  - `REVOKE ALL ON FUNCTION %s FROM anon;`
  - `REVOKE ALL ON FUNCTION %s FROM authenticated;`
  - `GRANT EXECUTE ON FUNCTION %s TO service_role;`
- Additive only: does **not** drop or alter `get_needle_dashboard_analytics_aggregates`.

---

## 7. Live Read-Only Compatibility Verification

Executed prior to edits (read-only):
- Live PostgREST probe on `POST .../rpc/get_needle_dashboard_analytics_aggregates?order=record_kind.asc,floor_id.asc,needle_item_id.asc,month_index.asc&offset=0&limit=500` returned **HTTP `206`**, `content-range: 0-499/5720`, `len=500`.
- Unpaginated baseline confirmed `content-range: 0-999/5720` (`RUNNING`), `content-range: 0-999/2834` (`NEW`), `845` rows (`IDLE`).

> **Note:** Real PostgreSQL execution of the new `20261224000001` migration has **not** been performed yet. Mocked unit tests validate the application layer and SQL text hygiene only.

---

## 8. Test, Typecheck, Lint & Build Results

| Check | Command | Result |
|---|---|---|
| Phase 1–7 + Post-Phase 7 + Phase 8B-1 tests | `npx tsx --test tests/phase1-actions-integration.test.ts ... tests/phase8b1-dashboard-truncation.test.ts` | **50 / 50 PASS** (`0` fail, `0` skipped) |
| Digital Display tests | `node --test tests/digital-display.test.cjs` | **6 / 6 PASS** (`0` fail) |
| TypeScript typecheck | `npm run typecheck` | **PASS** (exit `0`) |
| ESLint | `npm run lint` | **PASS** (exit `0`, warnings only — no errors) |
| Production build | `npm run build` | **PASS** (exit `0`, 50/50 pages generated) |
| Live PostgreSQL test of `20261224000001` | Pending owner approval/deployment | **NOT EXECUTED** |

Pre-existing unrelated test note: `tests/needle-actions.test.cjs` was previously recorded as having `4/9` failing legacy assertions (`cap: 37`/`cap: 100` vs `fetchAllRowsPaginated` `pageSize: 500`); it was not modified in Phase 8B-1.

---

## 9. Deployment & Rollout Sequence

1. **Deploy application code first** (safe before SQL migration): Immediately eliminates truncation on production via deterministic `.order().range()` pagination on `get_needle_dashboard_analytics_aggregates` and invalidates old `v:1` Dashboard IndexedDB snapshots.
2. **Apply SQL migration** (`supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql`) in staging/production via approved owner workflow: Switches Dashboard and Digital Display automatically to the single-JSONB summary RPC (1 request per category instead of 6–12 paginated requests).
3. **Post-migration verification:** Confirm `get_needle_dashboard_analytics_summary` returns exact parity on `RUNNING`, `NEW`, and `IDLE` via explicit **Load Dashboard** click and Digital Display refresh, and verify `anon`/`authenticated` cannot execute the RPC.

---

## 10. Scope Compliance

- **No** Phase 8B-2 (`fetchClosingStockActivityDates` RPC, `getDailyEntrySheetAction` RPC reuse) implemented.
- **No** Phase 8B-3 (`unstable_cache` / `revalidateTag`) implemented.
- **No** Phase 8C (historical stock checkpoints) implemented.
- **No** Phase 9 (PWA) implemented.
- **No** production migration, commit, push, or deployment executed.
