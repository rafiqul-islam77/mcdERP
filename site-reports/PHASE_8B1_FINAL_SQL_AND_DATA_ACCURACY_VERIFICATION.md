# PHASE 8B-1 — FINAL SQL & DATA ACCURACY VERIFICATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Finding ID:** `DATA-TRUNC-P6-001` (Priority: **P0 — Data Accuracy**)  
**Verification Date (Asia/Dhaka):** 2026-12-24 18:30 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`  
**Mode:** Strictly Verification & Deployment Readiness Audit — **no production SQL executed, no production data modified, no commit/push/deploy performed, no Phase 8B-2/8B-3/8C/9 work started.**

---

## 1. Executive Summary

Independent verification of the Phase 8B-1 implementation passed across **real PostgreSQL execution (isolated PGlite 0.6.3 / PostgreSQL 19.0)**, **read-only live Supabase production parity & security probes**, **pagination boundary testing (`999` → `10,400` rows)**, **source inspection**, **automated regression tests**, **typecheck**, **lint**, and **production build**.

**Important Live Discovery:** During read-only live verification, `public.get_needle_dashboard_analytics_summary` returned HTTP `200 OK` for `service_role` and HTTP `401` (`42501 permission denied for function`) for the publishable/`anon` key — meaning **the `20261224000001` SQL migration is already deployed in production Supabase**, while the Phase 8B-1 **application code** remains uncommitted locally and ready for deployment.

**Quantified Impact of Fixing `DATA-TRUNC-P6-001` (Live Dec 2026, All 16 Active Floors):**

| Category | Previously Truncated Baseline (`0-999`) | Authoritative Full Ledger | Missing Data Restored |
|---|---:|---:|---:|
| **RUNNING** Closing Stock | `3,052` | **`26,870`** | **`88.6%` missing** |
| **RUNNING** Monthly Received | `5,450` | **`66,990`** | **`91.9%` missing** |
| **RUNNING** Monthly Delivery | `4,773` | **`68,005`** | **`93.0%` missing** |
| **NEW** Closing Stock | `2,492` | **`7,694`** *(live moved to `7,696` during check)* | **`67.6%` missing** |
| **NEW** Monthly Received | `1,760` | **`6,190`** | **`71.6%` missing** |
| **NEW** Monthly Delivery | `1,225` | **`5,364`** *(live moved to `5,362` during check)* | **`77.2%` missing** |
| **IDLE** Closing / Recv / Del | `518 / 179 / 425` | **`518 / 179 / 425`** | `0%` (was `155` rows from `1,000` cliff) |

**Verdict:** **PASS — READY FOR APPLICATION DEPLOYMENT** (zero blocking defects found; two minor low-severity operational notes documented below).

---

## 2. Repository State

- **Branch:** `implement-1.00-PWA-switching-supabase-optimization`
- **HEAD Commit:** `4e90d3b` (`perf(phase7): optimize auth, profile, and RBAC Supabase requests and add post-phase-7 corrections`)
- **Modified tracked files:**
  - `src/lib/dashboard/dashboard-data-service.ts` (`+28 / -1`)
  - `src/lib/offline/phase3-cache-db.ts` (`+1 / -1`)
  - `src/lib/reports/shared-analytics-data.ts` (`+197 / -78`)
- **Untracked Phase 8 / 8B-1 files:**
  - `supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql`
  - `tests/phase8b1-dashboard-truncation.test.ts`
  - `site-reports/PHASE_8_SERVER_CACHE_STOCK_CHECKPOINT_AUDIT_AND_PLAN.md`
  - `site-reports/PHASE_8B1_DASHBOARD_DATA_TRUNCATION_CORRECTION_REPORT.md`
- **Original Phase 6 migration (`20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql`):** Untouched.
- **No temporary scripts or artifacts created inside the repository** (all verification scripts ran under session `scratch/`).

---

## 3. SQL Migration Verification

File reviewed: `supabase/migrations/20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql`

| Check | Evidence Source | Result |
|---|---|---|
| SQL syntax & `BEGIN; ... COMMIT;` | **Verified with real PostgreSQL (PGlite 19.0)** | **PASS** |
| Signature `(TEXT, UUID[], DATE, DATE[], DATE[]) RETURNS JSONB` | **Verified with real PostgreSQL & live Supabase** | **PASS** |
| `STABLE` volatility & `LANGUAGE plpgsql` | **Verified with real PostgreSQL (`provolatile = 's'`)** | **PASS** |
| Category filtering (`NEW` / `RUNNING` / `IDLE` + invalid error) | **Verified with real PostgreSQL** | **PASS** |
| Floor assignment join (`entry_type` `'NEW'`, `'RUNNING'`, `''`, `NULL`, `SELECT DISTINCT`) | **Verified with real PostgreSQL & live Supabase** (`entry_type` = `running: 426, new: 218`, `0` duplicates, `0` missing item refs) | **PASS** |
| All 7 tx types (`OPENING`, `RECEIVE`, `ISSUE`, `TRANSFER_IN`, `TRANSFER_OUT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`) | **Verified with real PostgreSQL** | **PASS** |
| Numeric precision (`::NUMERIC`, fractional `12.5` qty) | **Verified with real PostgreSQL** | **PASS** |
| Date/month cumulative window calculation & future tx after `p_as_of_date` | **Verified with real PostgreSQL & live Supabase** | **PASS** |
| JSONB output contract & `total_movement_count` / `total_month_count` | **Verified with real PostgreSQL & live Supabase** | **PASS** |
| `NULL` handling (`NULL` floors, `NULL` `p_as_of_date`, `NULL` `quantity`, `COALESCE`) | **Verified with real PostgreSQL** | **PASS** |
| Empty dataset (`[]` floors → `0` months; empty floor UUID → `12` zero months) | **Verified with real PostgreSQL & live Supabase** | **PASS** |
| Compatibility with Phase 6 `get_needle_dashboard_analytics_aggregates` | **Verified with real PostgreSQL & live Supabase** (both coexist unchanged) | **PASS** |
| No mutation/deletion of historical transactions | **Verified with real PostgreSQL (counts unchanged) & source inspection** | **PASS** |

---

## 4. Function Security Assessment

| Check | Evidence Source | Result |
|---|---|---|
| `SECURITY DEFINER` (`prosecdef = true`) | **Verified with real PostgreSQL (PGlite)** | **PASS** |
| Pinned `search_path = pg_catalog, public` (`proconfig`) | **Verified with real PostgreSQL (PGlite)** | **PASS** |
| Function owner | **Verified with real PostgreSQL (`postgres`)** | **PASS** |
| `PUBLIC` cannot execute (`has_function_privilege('public', ...)`) | **Verified with real PostgreSQL (`false`)** | **PASS** |
| `anon` cannot execute | **Verified with real PostgreSQL (`SET ROLE anon` → `42501`) AND live Supabase (`HTTP 401`, `42501 permission denied for function get_needle_dashboard_analytics_summary`)** | **PASS** |
| `authenticated` cannot execute | **Verified with real PostgreSQL (`SET ROLE authenticated` → `42501`)** *(Live JWT test **Not verified** — no user token minted)* | **PASS (PGlite)** |
| `service_role` retains execute | **Verified with real PostgreSQL (`true` + `SET ROLE service_role`) AND live Supabase (`HTTP 200`)** | **PASS** |

*Note:* Direct inspection of live production `pg_proc.proowner` / `proacl` was **not verified** (no direct Postgres DSN in environment), though live `anon` refusal (`42501`) and `service_role` success (`200`) confirm the privilege grant/revoke took effect in production.

---

## 5. Real PostgreSQL Execution Results (Isolated PGlite 0.6.3 / PostgreSQL 19.0)

Both `20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql` and `20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql` were applied cleanly to an isolated PGlite instance with synthetic Supabase roles (`anon`, `authenticated`, `service_role`) and all 8 tables.

| Scenario | Floors | Tx Rows | Legacy RPC Rows | Summary Movements | Summary Months | Payload Bytes | Summary (ms) | Legacy (ms) | vs Independent JS | vs Untruncated Legacy |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| `RUNNING` all 16 floors (`>10k` rows) | 16 | 2,787 | **`11,648`** | 880 | 12 | 151,781 | `138.1` | `352.8` | **EXACT MATCH** | **EXACT MATCH** |
| `RUNNING` single floor (decimal, `NULL` qty, future tx) | 1 | 177 | 728 | 55 | 12 | 10,322 | `20.1` | `25.0` | **EXACT MATCH** | **EXACT MATCH** |
| `RUNNING` 3-floor subset | 3 | 525 | 2,184 | 165 | 12 | 29,198 | `26.4` | `64.6` | **EXACT MATCH** | **EXACT MATCH** |
| `NEW` all 16 floors (`>3k` rows) | 16 | 721 | **`3,133`** | 240 | 12 | 42,427 | `34.4` | `92.7` | **EXACT MATCH** | **EXACT MATCH** |
| `NEW` single floor (cross-category leak check) | 1 | 46 | 208 | 15 | 12 | 3,453 | `6.8` | `13.8` | **EXACT MATCH** | **EXACT MATCH** |
| `IDLE` all 16 floors (`>1k` rows) | 16 | 176 | **`1,040`** | 80 | 12 | 14,442 | `14.2` | `32.1` | **EXACT MATCH** | **EXACT MATCH** |

Additional isolated PostgreSQL checks passed:
- Duplicate assignment row deduplication (`SELECT DISTINCT` prevents double-counting).
- Unassigned orphan tx rows excluded identically to `dashboard-data-service.ts`.
- Invalid category raises `Invalid needle category`.
- Mismatched month arrays raise `Month start and end arrays must have equal non-zero lengths`.
- Ordering key `(record_kind, floor_id, needle_item_id, month_index)` confirmed **100% unique** across all `11,648` legacy rows.
- Row counts across all 3 transaction tables unchanged after execution (read-only).

---

## 6. Live Production Calculation Parity Results (Read-Only)

Compared **live `get_needle_dashboard_analytics_summary`** against an **independent full-ledger raw table scan** across `16` active floors (`8,722` RUNNING tx, `2,890` NEW tx, `401` IDLE tx; `0` `NULL` quantities; `0` inactive items; `195` unassigned RUNNING orphan tx and `3` unassigned NEW orphan tx properly excluded):

| Category | Scope | HTTP | RTT (ms) | Payload Bytes | Movements (meta/len) | Months (meta/len) | Month Diffs | Movement Diffs | Dec 2026 (`closing / recv / del`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `RUNNING` | All 16 Floors | `200` | `280.1` | `78,018` | `426 / 426` | `12 / 12` | **`0`** | **`0`** | `26,870 / 66,990 / 68,005` |
| `RUNNING` | Single `FL-A` | `200` | `206.4` | `7,452` | `36 / 36` | `12 / 12` | **`0`** | **`0`** | `2,273 / 5,380 / 5,808` |
| `RUNNING` | Multi 3 (`FL-A, FL-G, FL-TC`) | `200` | `281.5` | `13,396` | `69 / 69` | `12 / 12` | **`0`** | **`0`** | `4,845 / 11,000 / 11,206` |
| `NEW` | All 16 Floors | `200` | `250.8` | `40,187` | `217 / 217` | `12 / 12` | **`0`** | **`0`** | `7,696 / 6,190 / 5,362` |
| `NEW` | Single `FL-A` | `200` | `208.0` | `4,397` | `19 / 19` | `12 / 12` | **`0`** | **`0`** | `251 / 310 / 466` |
| `NEW` | Multi 3 (`FL-A, FL-G, FL-TC`) | `200` | `239.7` | `9,429` | `47 / 47` | `12 / 12` | **`0`** | **`0`** | `1,194 / 1,040 / 883` |
| `IDLE` | All 16 Floors | `200` | `203.2` | `12,667` | `65 / 65` | `12 / 12` | **`0`** | **`0`** | `518 / 179 / 425` |
| `IDLE` | Single `FL-A` | `200` | `197.5` | `2,945` | `11 / 11` | `12 / 12` | **`0`** | **`0`** | `43 / 20 / 140` |
| `IDLE` | Multi 3 (`FL-A, FL-G, FL-TC`) | `200` | `189.1` | `4,181` | `18 / 18` | `12 / 12` | **`0`** | **`0`** | `116 / 20 / 146` |

Also verified live paginated `get_needle_dashboard_analytics_aggregates` (`pageSize=500`, deterministic `.order()`):
- `RUNNING`: `5,720 / 5,720` fetched (`5,720` unique keys, `0` month diffs, `0` movement diffs).
- `NEW`: `2,834 / 2,834` fetched (`2,834` unique keys, `0` month diffs, `0` movement diffs).
- `IDLE`: `845 / 845` fetched (`845` unique keys, `0` month diffs, `0` movement diffs).

*(Note: Between the two live read-only runs ~60 seconds apart, active factory operators entered transactions shifting `NEW` Dec 2026 delivery by 2 units — `5,364` → `5,362` and closing `7,694` → `7,696`. Within each run, parity diffs were identically `0`.)*

---

## 7. Pagination Completeness Results

Verified via standalone boundary script (`verify_pagination_boundaries.ts`) exercising `fetchDashboardAnalyticsWithFallback` in pre-migration fallback mode (`PGRST202` → `executeRpcAllRows`, `pageCap = 1,000`, `pageSize = 500`):

| Row Count | Fetched | Unique Keys | Pages | Result |
|---:|---:|---:|---:|---|
| `999` | `999` | `999` | 2 | **PASS** |
| `1,000` | `1,000` | `1,000` | 3 | **PASS** |
| `1,001` | `1,001` | `1,001` | 3 | **PASS** |
| `2,834` | `2,834` | `2,834` | 6 | **PASS** |
| `5,720` | `5,720` | `5,720` | 12 | **PASS** |
| `10,400` | `10,400` | `10,400` | 21 | **PASS** |

- Ordering tie-breakers verified unique in both PGlite (`11,648/11,648`) and live Supabase (`5,720/5,720`, `2,834/2,834`, `845/845`).
- Error propagation verified in `phase1-regression.test.ts` (mid-pagination error aborts & throws without returning partial rows).
- Unpaginated `>= 1,000`-row response safeguard (`TRUNCATED_RPC_RESPONSE`) verified in `phase8b1-dashboard-truncation.test.ts`.

---

## 8. Concurrent Modification Assessment

- **Primary Summary RPC (`get_needle_dashboard_analytics_summary`):** **SAFE.** Runs as a single PostgreSQL query inside **one MVCC snapshot**, returning all movements and all 12 monthly rollups atomically. Concurrent inserts/updates/deletes cannot cause torn reads, duplicate rows, or skipped rows.
- **Secondary Paginated Legacy RPC Fallback (`executeRpcAllRows`):** **Low/Medium residual risk (fallback-only).** Each `.range(from, to)` HTTP request executes a separate PostgreSQL statement/snapshot. If a brand-new `(floor_id, needle_item_id)` receives its first transaction mid-pagination, `13` rows shift `OFFSET` positions and could temporarily duplicate or skip a row across a page boundary. Because the summary RPC is **already live in production**, this fallback is only reachable if the summary RPC is missing or unavailable.
- **Operational Assumption (`pageSize = 500`):** `fetchAllRowsPaginated` stops early if `data.length < effectivePageSize`. That is completely safe with Supabase PostgREST's `max_rows = 1,000` (verified live `0-999/5720`), but if `max_rows` were ever manually lowered below `500`, the pagination fallback would stop after page 1. (No change required unless `max_rows` is altered.)

---

## 9. Dashboard Compatibility

Verified through source inspection of `src/components/dashboard/dashboard-client.tsx` and `src/lib/dashboard/dashboard-data-service.ts`:
- **Manual-only loading preserved:** `useEffect` on mount/filter change reads local IndexedDB only (`0` network requests). Server call `getDashboardDataAction` fires exclusively on explicit **Load Dashboard** button click.
- **Filter changes:** Update React state and hydrate matching local cache key only — never auto-fetch from Supabase.
- **Tab/sub-category switching (`Normal ↔ Idle`, `All ↔ Running ↔ New`):** Operates on already-loaded data without extra DB calls.
- **Summary RPC consumption:** `dashboard-data-service.ts` lines `346–372` reads `summaryMovements` and `summaryMonths` ahead of legacy RPC and raw fallback paths, with exact bucket parity.

---

## 10. Digital Display Compatibility

Verified through source inspection of `src/lib/digital-display/display-data-service.ts`, `src/app/api/digital-display/route.ts`, `src/app/digital-display/page.tsx`, and `DisplayRotation.tsx`:
- Reuses `getDashboardDataWithReports(...)` directly — automatically inherits the Phase 8B-1 fix without modifying Display UI or chart components.
- `DIGITAL_DISPLAY_STATS_REFRESH_MS` remains `60 * 60 * 1000` (hourly refresh preserved).
- `includeOrganogram: false` on initial SSR page load and hourly stats refresh (Organogram remains independent).
- `GET /api/digital-display` enforces `401` unauthenticated, `403` without `digital_display.view`, `Cache-Control: no-store`.
- Slide rotation, manual refresh, and category separation (`Normal` vs `IDLE`) untouched.

---

## 11. IndexedDB Cache Correctness

Verified through source inspection of `src/lib/offline/phase3-cache-db.ts` and `tests/phase3-optimization.test.ts` + `tests/phase8b1-dashboard-truncation.test.ts`:
- `DASHBOARD_CACHE_SCHEMA_VERSION` bumped **`1` → `2`**.
- Both `buildDashboardScopeId` (`v2|...`), `buildDashboardCacheKey` (`v:2::...`), and `readDashboardCache` (`entry.schemaVersion !== DASHBOARD_CACHE_SCHEMA_VERSION`) reject all old `v:1` truncated snapshots.
- `ANALYTICS_CACHE_DB_VERSION` remains `1` (zero IndexedDB schema migration).
- `ORGANOGRAM_CACHE_SCHEMA_VERSION` remains `1` (Organogram cache untouched).
- `mcd_erp_daily_entry_v1` (drafts, pending sync queue, offline stock snapshots) untouched.
- User isolation, scope isolation, epoch guard, and 25-entry LRU cap preserved.

---

## 12. Deployment Sequence Verification

- **State A (App deployed before migration):** Falls back automatically on `PGRST202` / `42883` to deterministically paginated `get_needle_dashboard_analytics_aggregates` (`pageSize=500`) — zero silent truncation.
- **State B (App deployed after migration — current production DB state):** Uses `get_needle_dashboard_analytics_summary` directly (single MVCC snapshot, 1 HTTP request per category, `189–282 ms` RTT, `13–78 KB` payload) with strict count validation and `v:2` cache invalidation.
- **Rollback compatibility:** Dropping `get_needle_dashboard_analytics_summary` gracefully reverts the app to State A without breaking Dashboard or Digital Display.

---

## 13. Regression Test Results

| Verification Suite | Result | Notes |
|---|---|---|
| `npm run typecheck` | **PASS** (exit `0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (exit `0`) | Warnings only (pre-existing `no-explicit-any`), zero errors |
| `npm run build` | **PASS** (exit `0`) | 50/50 pages generated cleanly |
| Phase 1, 3, 6, 7, Post-Phase 7, 8B-1 tests (`npx tsx --test`) | **40 / 40 PASS** | `0` fail, `0` skipped |
| Digital Display tests (`node --test tests/digital-display.test.cjs`) | **6 / 6 PASS** | `0` fail |
| Standalone boundary script (`999`–`10,400` rows) | **6 / 6 PASS** | Zero duplicates, zero missing |
| Real PostgreSQL PGlite suite (`11,648` legacy rows) | **PASS** | `0` diffs across all 6 scenarios + `SET ROLE` denied |
| Live read-only Supabase summary RPC parity & anon refusal | **9 / 9 PASS** | `0` diffs across all 9 cells; `anon` returned `401 / 42501` |
| Known unrelated legacy suite (`tests/needle-actions.test.cjs`) | **Not re-run** | Pre-existing `4/9` cap assertion mismatch documented since Post-Phase 7 |

---

## 14. Remaining Risks (Non-Blocking)

1. **Low — `authenticated` role live JWT probe not executed:** Confirmed denied (`42501`) in real PostgreSQL (PGlite) via `SET ROLE authenticated` and confirmed live `anon`/publishable denial (`401 / 42501`). Live authenticated-JWT verification can be confirmed with a single post-deploy check if desired.
2. **Low — Direct `pg_proc` catalog owner/ACL on live DB:** Not inspected (no direct Postgres DSN); runtime `401 / 42501` (`anon`) and `200` (`service_role`) confirm live privilege enforcement.
3. **Low/Medium (Fallback-only) — Non-atomic MVCC across `.range()` pages:** Affects only the secondary legacy fallback when `get_needle_dashboard_analytics_summary` is unavailable. Eliminated completely in State B (current live DB state).
4. **Low — `pageSize = 500` assumes PostgREST `max_rows >= 500`:** Current live `max_rows = 1,000`. Documented operational constraint.
5. **Observation (unrelated to Phase 8B-1) — `orphanTxCount`:** Live production holds `195` `RUNNING` and `3` `NEW` transaction rows whose `(floor_id, needle_item_id)` is not in `normal_needle_floor_assignments`. Both the Phase 8B-1 summary RPC and the existing Dashboard code exclude them consistently.

---

## 15. Required Corrections

**None.** No correctness or security defect was found in the Phase 8B-1 SQL migration or application code.

---

## 16. Production Deployment Readiness

- **Database migration (`20261224000001`):** Already present and verified live (`200` for `service_role`, `401 / 42501` for `anon`, `0` parity diffs across all 9 matrix cells).
- **Application code (`shared-analytics-data.ts`, `dashboard-data-service.ts`, `phase3-cache-db.ts`):** **READY FOR DEPLOYMENT.** No code modifications required before commit/deploy.
- **Post-deploy smoke check recommended:** Hard-refresh Dashboard, click **Load Dashboard** on All Floors (Dec 2026), and confirm displayed closing stock reflects authoritative values (`~26,870` Running, `~7,696` New, `~518` Idle as of `2026-12-24`) rather than the old truncated values (`3,052` / `2,492`).

---

## 17. Final Recommendation

**Approve Phase 8B-1 for production application deployment.** Do not begin Phase 8B-2, 8B-3, 8C, or Phase 9 until the owner commits, deploys, and completes the Dashboard/Digital Display visual smoke check.
