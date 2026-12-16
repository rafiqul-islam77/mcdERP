# PHASE 6 — DASHBOARD, DIGITAL DISPLAY AND REPORTING DATA PIPELINE OPTIMIZATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** Phase 6 of 16-Phase Consolidated Optimization & PWA Roadmap  
**Execution Date (Asia/Dhaka):** 2026-12-16 13:08 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `a6c815a` (uncommitted Phase 1–6 working tree; 0 commits or pushes made)  
**Primary Objective:** Eliminate duplicate reference and historical transaction scans across Dashboard, Digital Display, Daily Report, Monthly Report, and Report Studio by introducing set-based PostgreSQL aggregation RPCs, request-scoped shared reference loading, and unified single/batch report execution while preserving 100% calculation parity and Phase 1–5 security and refresh policies.

---

## 1. Executive Summary

Phase 6 optimizes the analytical and reporting data pipelines without altering any UI, chart appearance, report template, stock calculation formula, or Phase 1–5 refresh/sync policy:

1. **PostgreSQL Set-Based Aggregation RPCs (`supabase/migrations/20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`):** Added three `STABLE SECURITY DEFINER` functions (`get_needle_daily_tx_aggregates`, `get_needle_period_tx_aggregates`, `get_needle_dashboard_analytics_aggregates`) that aggregate historical and current-period balances inside PostgreSQL instead of downloading thousands of raw transaction rows across `500`-row PostgREST pages.
2. **Request-Scoped Shared Reference & Aggregation Layer (`src/lib/reports/shared-analytics-data.ts`):** Added `loadSharedNeedleReferenceData`, `filterAuthorizedFloorIds`, and RPC-with-automatic-fallback helpers (`fetchDailyTxAggregatesWithFallback`, `fetchPeriodTxAggregatesWithFallback`, `fetchDashboardAnalyticsWithFallback`) so pre-migration environments and existing `.cjs`/`.ts` test mocks continue operating cleanly.
3. **Dashboard & Digital Display Pipeline Consolidation (`src/lib/dashboard/dashboard-data-service.ts`):** `getDashboardDataWithReports` (used by both Dashboard manual load and Digital Display hourly stats refresh) now loads `floors`, `normal_needle_items`, `idle_needle_items`, `normal_needle_floor_assignments`, and `idle_needle_floor_assignments` **once** per logical load (eliminating the previous 2x reference scans and unused `system_settings` doc/version queries) and runs Daily, Monthly, and 12-Month/Non-Moving aggregation in parallel.
4. **Daily Report, Monthly Report & Report Studio Unification (`src/lib/reports/daily-report-service.ts`, `src/lib/reports/monthly-report-service.ts`):** Consolidated `getDailyReportData` directly onto `getBatchDailyReportData` (eliminating duplicate `floors`, `needle_daily_sheets`, `unit_price_usd`, and `getDailyEntrySheetAction` queries while guaranteeing identical output between Individual Daily Report and Report Studio) and enforced authoritative floor-scope filtering inside both batch services.
5. **Independent from Unapplied Phase 5 Migration:** Phase 6 uses read-only aggregation over existing Phase 1 transaction tables and does not depend on Phase 5's pending `needle_operation_receipts` / atomic-write RPC migration.

---

## 2. Confirmed Query Inefficiencies

| Module | Inefficiency Confirmed in Source Code | Phase 6 Resolution |
|---|---|---|
| Dashboard (`getDashboardDataWithReports`) & Digital Display (`loadDigitalDisplayData`) | `getDashboardDataWithReports` called `getBatchDailyReportData` + `getBatchMonthlyReportData` + its own 3-category preload loop, scanning `needle_running_transactions`, `needle_new_transactions`, and `needle_idle_transactions` **3 separate times** and querying `floors`, `normal_needle_items`, `idle_needle_items`, `normal_needle_floor_assignments`, `idle_needle_floor_assignments`, and `system_settings` **2 times** | Shared `loadSharedNeedleReferenceData` loaded **once** (`includeReportSettings: false`) and passed to Daily + Monthly + Dashboard analytics in `Promise.all`; transaction tables aggregated in PostgreSQL via 1 RPC per category |
| Individual Daily Report (`getDailyReportData`) | Called `getDailyEntrySheetAction` (loading sheet/tx/items/floors) and then re-queried `floors`, `needle_daily_sheets`, `normal_needle_items`/`idle_needle_items` (`unit_price_usd`), and `system_settings` separately | Delegates directly to `getBatchDailyReportData` after floor authorization check, guaranteeing zero duplicate queries and 100% parity with Report Studio |
| Batch Daily & Monthly Reports (`getBatchDailyReportData`, `getBatchMonthlyReportData`) | Downloaded every historical transaction (`<= date` or `<= monthEnd`) across `500`-row paginated PostgREST requests (`fetchAllRowsPaginated`) to sum in Node.js | Replaced with single-call `get_needle_daily_tx_aggregates` and `get_needle_period_tx_aggregates` PostgreSQL RPCs (with automatic paginated fallback on `42883`/`PGRST202`) |
| Batch service floor authorization | `getBatchDailyReportData` and `getBatchMonthlyReportData` relied solely on callers to pre-filter `floorIds` | Added `filterAuthorizedFloorIds(actor, params.floorIds)` defense-in-depth inside both services |

---

## 3. Previous and Revised Data Pipeline Architecture

```text
BEFORE PHASE 6 (Dashboard / Display Load):
  getDashboardDataWithReports
    ├─► getBatchDailyReportData   ──► floors + items + assignments + settings + sheets + bnr + ALL tx <= date (paginated)
    ├─► getBatchMonthlyReportData ──► floors + items + assignments + settings + bnr + ALL tx <= monthEnd (paginated)
    └─► 12-Month & Non-Moving     ──► ALL tx <= maxTxCutoff (paginated 3rd time!)

AFTER PHASE 6 (Dashboard / Display Load):
  getDashboardDataWithReports
    ├─► loadSharedNeedleReferenceData (1x parallel: floors + items + assignments)
    └─► Promise.all([
          getBatchDailyReportData(..., sharedRef)   ──► get_needle_daily_tx_aggregates RPC + sheets + bnr
          getBatchMonthlyReportData(..., sharedRef) ──► get_needle_period_tx_aggregates RPC + bnr
          fetchDashboardAnalyticsWithFallback       ──► get_needle_dashboard_analytics_aggregates RPC
        ])
```

---

## 4. Dashboard Optimization

- Preserved strictly manual **Load Dashboard** behavior, existing `phase3-cache-db.ts` user/scope/filter-isolated IndexedDB cache, and separated Normal (`RUNNING` + `NEW`) vs Idle (`IDLE`) structures.
- Eliminated duplicate reference-data loading and unused `system_settings` report doc/version queries (`includeReportSettings: false`).
- Replaced raw historical transaction scanning for 12-month trends and 2-month non-moving detection with `get_needle_dashboard_analytics_aggregates` (returning only compact `MOVEMENT` and `MONTH` summary rows).

---

## 5. Digital Display Optimization

- `loadDigitalDisplayData` (`src/lib/digital-display/display-data-service.ts`) reuses `getDashboardDataWithReports` once, automatically inheriting the shared reference loader and PostgreSQL aggregation RPCs.
- Hourly statistical refresh remains strictly decoupled from Organogram (`includeOrganogram = false` by default). Slide rotation, display settings, and `computeDeduplicatedDailyTransfers` remain unchanged.

---

## 6. Daily Report Optimization

- Consolidated `getDailyReportData` onto `getBatchDailyReportData` (`src/lib/reports/daily-report-service.ts`) so single-floor Daily Report, Excel exports (`/api/reports/present-balance-excel`, `exportDailyStockExcelAction`), and Report Studio execute the exact same authoritative pipeline.
- Within `getBatchDailyReportData`, `needle_daily_sheets`, `needle_bnr_records`, and `fetchDailyTxAggregatesWithFallback` execute concurrently in `Promise.all`.

---

## 7. Monthly Report Optimization

- `getBatchMonthlyReportData` (`src/lib/reports/monthly-report-service.ts`) now uses `loadSharedNeedleReferenceData` (or reuses Dashboard's `sharedRef`) and executes `fetchPeriodTxAggregatesWithFallback` (`get_needle_period_tx_aggregates` RPC) concurrently with `needle_bnr_records`.
- Preserves exact Asia/Dhaka ongoing-month clamping (`today >= monthStart && today <= monthEnd`), opening balances (`< monthStart`), and historical correction propagation.

---

## 8. Report Studio Optimization

- Report Studio actions (`getDailyStockReportDataAction`, `getMonthlyStockReportDataAction`, `/api/reports/regular-daily-stock-excel`, `/api/reports/regular-monthly-stock-excel`) already route through `getBatchDailyReportData` and `getBatchMonthlyReportData`.
- With `getDailyReportData` unified onto `getBatchDailyReportData` and both batch services powered by `loadSharedNeedleReferenceData` + PostgreSQL aggregation RPCs, Individual Daily/Monthly reports and Report Studio batch exports share identical code paths, reference datasets, and calculation semantics.

---

## 9. Shared Data Services and Aggregation Functions

- **`src/lib/reports/shared-analytics-data.ts`:**
  - `loadSharedNeedleReferenceData`: single-pass parallel loader for `floors`, `normal_needle_items`, `idle_needle_items`, `normal_needle_floor_assignments`, `idle_needle_floor_assignments`, and optional `system_settings`.
  - `filterAuthorizedFloorIds`: authoritative floor-scope filter for non-Site-Admin actors.
  - `aggregateDailyTransactionsInMemory` / `aggregatePeriodTransactionsInMemory`: pure TypeScript aggregators matching the SQL RPCs for seamless `42883`/`PGRST202` pre-migration fallback.
  - `fetchDailyTxAggregatesWithFallback`, `fetchPeriodTxAggregatesWithFallback`, `fetchDashboardAnalyticsWithFallback`.
- **`supabase/migrations/20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`:**
  - `get_needle_daily_tx_aggregates(p_category TEXT, p_floor_ids UUID[], p_date DATE)`
  - `get_needle_period_tx_aggregates(p_category TEXT, p_floor_ids UUID[], p_start_date DATE, p_end_date DATE)`
  - `get_needle_dashboard_analytics_aggregates(p_category TEXT, p_floor_ids UUID[], p_as_of_date DATE, p_month_starts DATE[], p_month_ends DATE[])`

---

## 10. Calculation Parity Results

Verified in `tests/phase6-analytics-reporting-pipeline.test.ts` (mocked Supabase dataset exercising `OPENING`, `RECEIVE`, `ISSUE`, `TRANSFER_IN`, `TRANSFER_OUT`, `ADJUSTMENT_IN`, `BNR`, and multi-floor assignments across `RUNNING`, `NEW`, `IDLE`):

- **RPC Mode vs Raw Paginated Fallback:** `100%` identical `normal.kpis`, `idle.kpis`, `monthlyStockTrend`, `DailyReportData`, and `MonthlyReportData` (`stripTimestamps` on `server_updated_at`).
- **Individual Daily Report vs Batch / Report Studio:** `100%` identical `rows` and `summary` for Floor A `RUNNING` (`previous = 140`, `received = 20`, `delivery = 15`, `transfer_out = 10`, `present = 140`, `bnr = 3`).

---

## 11. Authorization and Security Verification

- **Authoritative Floor Filtering:** `filterAuthorizedFloorIds` restricts non-Site-Admin actors in `getDailyReportData`, `getBatchDailyReportData`, and `getBatchMonthlyReportData`. Tested in `tests/phase6-analytics-reporting-pipeline.test.ts`: Floor-A-only user requesting Floor B receives `Unauthorized` on single report and `[Floor A]`-only slice on batch Daily/Monthly reports.
- **Database RPC Hardening:** `20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql` sets `SET search_path = pg_catalog, public`, revokes `ALL` from `PUBLIC`, `anon`, and `authenticated`, and grants `EXECUTE` strictly to `service_role`. Verified by `tests/phase1-actions-integration.test.ts` (`AUTH-004`, `RBAC-002`, `PRIV-001`) and `tests/phase6-analytics-reporting-pipeline.test.ts`.

---

## 12. Before-and-After Performance Measurements

| Operation | Previous Audit / Baseline | Before Phase 6 (Source Count) | After Phase 6 (Source & Mocked Test Count) | Evidence Type |
|---|---|---|---|---|
| Dashboard manual load (`3` categories, `N` floors) | ~88 Supabase requests (earlier audit estimate) | `2x` ref scans (`floors`, `items`, `assignments`, `settings`) + `3x` full paginated tx table scans (~30–60+ HTTP requests depending on row counts) | `1x` ref batch (`5` queries, no doc/ver settings) + `1x` facility KPIs + `9` RPC calls + `1` sheets + `2` BNR (`0` raw tx rows transferred in mocked RPC run) | Source inspection + `tests/phase6-analytics-reporting-pipeline.test.ts` (`queryCounts` = `0` on all 3 tx tables) |
| Digital Display statistical refresh | ~95 requests (earlier combined audit estimate) | `getDashboardDataWithReports` + settings + floors + `3` transfer queries | `getDashboardDataWithReports` (optimized above) + settings + floors + `3` transfer queries (`0` Organogram queries) | Source inspection + `tests/digital-display.test.cjs` |
| Daily Report (single floor) | Multi-step (`getDailyEntrySheetAction` + duplicate `floors`, `sheets`, `items`, `settings`) | ~9–11 queries + paginated raw tx scan | `1x` `loadSharedNeedleReferenceData` + `1` RPC + `1` sheets + `1` BNR | Source inspection |
| Monthly Report / Report Studio batch | `fetchAllRowsPaginated` across full historical tx tables | Reference queries + full paginated raw tx scan | `1x` `loadSharedNeedleReferenceData` + `1` RPC per category + `1` BNR | Source inspection |

> [!NOTE]
> Live database execution times (`EXPLAIN ANALYZE`), production payload bytes, and Vercel-to-Supabase latency reductions are pending owner execution of the Phase 6 SQL migration.

---

## 13. Database Migrations and Execution Instructions

> [!IMPORTANT]
> **Migrations are prepared only and have NOT been executed against production.**

### 13.1 Read-Only Pre-Migration Verification SQL

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('needle_new_transactions', 'needle_running_transactions', 'needle_idle_transactions')
ORDER BY table_name;

SELECT n.nspname, p.proname
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_needle_daily_tx_aggregates',
    'get_needle_period_tx_aggregates',
    'get_needle_dashboard_analytics_aggregates'
  );
```

### 13.2 Exact Migration File & Execution Order

- **File:** `supabase/migrations/20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`
- **Order:** Independent of Phase 5's `20261216000001_*` migration; requires Phase 1 schema migrations (`20261023100000_*`, `20261215000001_*`..`20261215000003_*`). Single atomic `BEGIN; ... COMMIT;` transaction.

### 13.3 Read-Only Post-Migration Verification SQL

```sql
SELECT p.oid::regprocedure AS signature,
       pg_get_functiondef(p.oid) ILIKE '%SET search_path%' AS has_pinned_search_path,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_needle_daily_tx_aggregates',
    'get_needle_period_tx_aggregates',
    'get_needle_dashboard_analytics_aggregates'
  )
ORDER BY p.proname;
```

### 13.4 Compatibility & Deployment Order

1. Apply `20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql` first (read-only RPC additions; 100% non-breaking for currently deployed clients).
2. Deploy the Next.js build. Even if deployed in reverse order, `shared-analytics-data.ts` automatically detects `42883`/`PGRST202` and falls back cleanly until the SQL migration is applied.

### 13.5 Safe Rollback / Forward-Fix Strategy

- Rollback/fix requires only `CREATE OR REPLACE FUNCTION` in a new timestamped forward-fix migration (no table schema or data changes are performed by Phase 6).

---

## 14. Modified and Newly Created Files

### Newly Created Files (Phase 6)
- `supabase/migrations/20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`
- `src/lib/reports/shared-analytics-data.ts`
- `tests/phase6-analytics-reporting-pipeline.test.ts`
- `site-reports/PHASE_6_ANALYTICS_REPORTING_PIPELINE_OPTIMIZATION_REPORT.md` (this report)

### Modified Files (Phase 6)
- `src/lib/dashboard/dashboard-data-service.ts` (`+172 / -164`)
- `src/lib/reports/daily-report-service.ts` (`+159 / -482`)
- `src/lib/reports/monthly-report-service.ts` (`+82 / -284`)

*(Prior uncommitted Phase 1–5 files remain intact and unmodified by Phase 6.)*

---

## 15. Test and Build Results

| Check | Outcome | Details |
|---|---|---|
| `npm run typecheck` | **Passed** (exit `0`) | Zero TypeScript errors |
| `npm run lint` | **Passed** (exit `0`) | Zero lint errors (pre-existing `no-explicit-any` warnings only) |
| Isolated `npx next build` (`scratch/iso_build`) | **Passed** (exit `0`) | Compiled in `57s`; `48/48` pages generated with placeholder `NEXT_PUBLIC_SUPABASE_*` env vars |
| Phase 6 + Regression Run (`node --import tsx --test` on `phase6-analytics-reporting-pipeline.test.ts`, `digital-display.test.cjs`, `phase1-actions-integration.test.ts`, `phase3-on-demand-dashboard.test.ts`, `phase4-realtime-presence.test.ts`, `phase5-daily-entry-reliability.test.ts`, `daily-entry-actions.test.cjs`) | **30/30 Passed** (exit `0`) | Verified RPC vs fallback parity, single-floor vs batch Daily Report parity, `0` raw transaction queries in RPC mode, floor authorization enforcement, SQL grant hardening, and Phase 1/3/4/5/Daily Entry/Digital Display regressions |
| Full repo test suite (not re-run after Phase 6 edits) | **Not re-run** | Pre-existing Phase 5-reported limitations apply (`category-permission-authorization`, `real-report-accuracy`, `@electric-sql/pglite` absence, `needle-actions`, and CASE 1 offline-date-stock snapshot guard) |
| Live PostgreSQL RPC execution (`EXPLAIN ANALYZE` / real DB) | **Not executed (Pending Migration)** | Local `npx supabase status` unavailable (`inbucket` config error) & `@electric-sql/pglite` not installed |

---

## 16. Remaining Limitations and Deployment Blockers

1. **Pending SQL Migration:** `20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql` must be executed by the owner before production uses PostgreSQL-side aggregation (until then, the automatic `42883`/`PGRST202` fallback keeps all functionality working with shared reference loading).
2. **Phase 5 Migration Independence:** Phase 5's `20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` remains unexecuted; Phase 6 has **zero** runtime dependency on it.
3. **Live PostgreSQL Integration & Query Plans:** Could not be executed locally without a running PostgreSQL instance.

---

## 17. Safe Rollback or Forward-Fix Strategy

- Revert or hotfix RPCs via a new timestamped `CREATE OR REPLACE FUNCTION` migration, or temporarily rely on the built-in paginated fallback without data loss.

---

## 18. Phase 6 Completion Assessment

- **Repository Code, Unit/Parity Tests & Build:** Implemented and verified (`typecheck`, `lint`, isolated `next build`, and `30/30` targeted Phase 6 + Phase 1/3/4/5/DailyEntry/DigitalDisplay tests passing).
- **Live PostgreSQL Verification:** **Pending** owner execution of `20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`.

---

## 19. Phase 7 Readiness

Ready to proceed to Phase 7 (Centralized Authentication & RBAC Optimization) once the owner reviews Phase 6 and schedules the Phase 5 and Phase 6 SQL migrations.
