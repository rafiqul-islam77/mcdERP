# GMS MCD ERP — Phase 0D Comprehensive Data Integrity, Schema Mismatch and Pagination Audit Report

**Document ID:** `PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT`  
**Audit Date / Time:** 2026-12-15 11:25 Asia/Dhaka (`2026-12-15T05:25Z` UTC)  
**Mode:** STRICTLY AUDIT ONLY (Zero source, schema, migration, database, IndexedDB, or configuration changes)  
**Target Repository:** `e:\PROJECT\htdocs\mcdERP` (`gms-erp` `v1.0.0`, branch `implement-1.00-PWA-switching-supabase-optimization`, HEAD `eac72e4`)  
**Previous Reports Baseline:** [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md), [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md), [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md)  

---

## 1. Executive Summary

Phase 0D establishes a forensic, code- and metadata-backed data integrity baseline across the **GMS MCD ERP** database schema, migrations, PostgREST query pagination, stock calculation formulas, Daily Entry lifecycle, floor transfers, Daily/Monthly/Report Studio exports, Dashboard/Digital Display aggregations, timezone boundaries, IndexedDB (`mcd_erp_daily_entry_v1` v5) caching, error handling, database constraints, concurrency control, and index coverage prior to any Supabase API optimization or Progressive Web App (PWA) implementation.

### Headline Verification Outcomes

1. **`DATA-001` (1,000-Row PostgREST Truncation Risk — `P0` Imminent, Not Yet Truncated at Floor Level):**
   - Live PostgREST `HEAD count=exact` measurements across **all 16 floors × 3 categories** (`2026-12-15T05:22Z`) confirm **zero floors currently exceed 1,000 rows** in a single `(floor_id, category)` slice: maximum is **693 rows** (`FL-I` `RUNNING`), followed by **691** (`FL-H` `RUNNING`), **672** (`FL-C`), **656** (`FL-G`), **628** (`FL-A`), **620** (`FL-F`), **610** (`FL-B`), **574** (`FL-D`), **525** (`FL-J`), and **508** (`FL-K`). Thus `10 / 16` floors sit in the **Monitor (500–749)** tier, leaving **307 rows of headroom** on `FL-I` before unpaginated `getDailyEntrySheetAction()`, `saveDailyEntryCellAction()`, and `batchSyncDailyEntryAction()` (`src/app/actions/daily-entry.ts:386,676,886,1343`) silently truncate transaction history.
   - Total table counts grew slightly since Phase 0: `needle_running_transactions` `7,229 → 7,231`, `needle_new_transactions` `2,302 → 2,306`, `needle_idle_transactions` stayed `349` (live sums across all 16 floors).
2. **`SCHEMA-001` (`needle_daily_sheets.req_no` Missing — `P1` Confirmed Live):**
   - Live OpenAPI schema (`GET /rest/v1/`) proves `needle_daily_sheets` has **9 columns** and lacks `req_no`; `HEAD /rest/v1/needle_daily_sheets?select=req_no&limit=0` returns **HTTP 400** (`PostgreSQL 42703`), proving migration [`20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) was never applied in production.
   - Read-only check `sheets_non_draft = 0` (`1,066` sheets all `'draft'`) shows `status` masking has not yet hidden locked sheets, but **Daily Entry sheet metadata (`sheetId = null`) and `getDailyReportData()` operator attribution (`createdByName` falling back to current viewer)** are actively degraded.
3. **`SUSP-004` (Legacy Assignment Tables — `P1` Confirmed Dead):**
   - Live OpenAPI contains `normal_needle_floor_assignments` (643 rows: `427 running`, `216 new`) and `idle_needle_floor_assignments` (65 rows), and **does not contain** `needle_floor_assignments` or `needle_idle_floor_assignments`. Current `getOfflineStockHistorySyncAction()` (`daily-entry.ts:1628-1653`) queries `normal_needle_floor_assignments` and `idle_needle_floor_assignments` (with legacy `entry_type` fallback), while earlier Phase 0 probes confirmed the dropped legacy tables return HTTP 404 (detailed in Section 10).
4. **Newly Identified Code-Level Integrity & Concurrency Risks:**
   - **`STOCK-001` (`P1` Latent Formula Mismatch):** Server stock math includes `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` (`daily-entry.ts:487`), whereas client `DailyEntryShell` recalculations (`daily-entry-shell.tsx:394,627,840,907,1170,1281,1303`), `DailyEntryRowItem` (`src/types/index.ts:362-378`), and IndexedDB offline calculation `resolveDayValues()` (`daily-entry-db.ts:1688-1790`) **omit adjustments**. Live `HEAD` checks confirm `0` adjustment rows currently exist (`running=0, new=0, idle=0`), so production balances are not yet corrupted, but using `ADJUSTMENT_IN`/`ADJUSTMENT_OUT` will immediately diverge client vs server.
   - **`REPORT-001` (`P1` Confirmed Formula Divergence):** `dashboard-data-service.ts` 12-month trend (`lines 277-278,364-405`) omits `assignedItems` filtering, clamps category balances via `Math.max(0, bBalance)`, and uses `monthEnd` instead of `today` (`getBatchMonthlyReportData`). Meanwhile, `normal_needle_items` has `59 / 359` items with `unit_price_usd IS NULL` silently valued at `$0` in valuation Excel exports.
   - **`DATE-001` (`P1` Confirmed Multi-Timezone Drift):** Concurrent use of UTC (`toISOString().slice(0,10)`), `Asia/Dhaka` (`Intl.DateTimeFormat`), and Node/browser local `Date` getters causes a 6-hour boundary window (`00:00–05:59 BST`) where Dashboard, Daily Entry, Report APIs, and `extractNonMovingItems` disagree on "today".
   - **`PAGINATION-001` (`P1`):** `daily-entry.ts:1488` duplicates `fetchAllRowsPaginated` with `pageSize = 1000` and **7 callers omit `.order('id')`** (`1626–1766`), creating non-deterministic offset paging risk above 1,000 rows. Meanwhile, `71` non-single/non-limit `.select()` sites exist without pagination (of which `8` query transaction/profile/assignment tables that can grow materially).
   - **`ERROR-001` & `CONCURRENCY-001` (`P1`):** `14` Supabase mutation calls in `daily-entry.ts` discard `{ error }` (including sheet/row requisition updates returning `{ success: true }`), `getDailyEntrySheetAction()` converts `42703` into `{ sheetData: null }` (`status='draft'`), and `saveDailyEntryCellAction()` / `batchSyncDailyEntryAction()` use unlocked read-then-write stock validation vulnerable to concurrent double-spend races.

---

## 2. Audit Scope and Restrictions

| Parameter | Audit Value / Boundary |
|---|---|
| Execution Mode | Strictly read-only audit, static code/SQL inspection, bounded metadata verification |
| Source Code Modifications | **NONE** (`0` lines modified) |
| Database / Schema / RLS / Index Mutations | **NONE** (`0` writes, `0` RPC executions, `0` migrations applied) |
| IndexedDB / Storage Modifications | **NONE** |
| Permitted New Repository File | `site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md` only |
| Audit-Generated Production Requests | **74 strictly read-only requests total** (`59` OpenAPI/floor/transfer/HEAD count matrix + `15` integrity invariant `HEAD count=exact` checks) |
| Observation Timestamps | `2026-12-15T05:22Z–05:25Z` UTC (`11:22–11:25` Asia/Dhaka UTC+06:00) |

---

## 3. Previous Reports Reviewed

| Artifact | Verified Scope & Relationship to Phase 0D |
|---|---|
| [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md) | Baseline 15 static findings (`API-001..005`, `REALTIME-001..002`, `AUTH-001`, `RBAC-001`, `POLL-001`, `CACHE-001`, `CLIENT-001`, `RENDER-001..004`, `SYNC-001`), 6 suspected issues (`SUSP-001..006`), `P=1` request hypotheses. |
| [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) | Initial live DB table counts (`7,229` running, `2,302` new, `349` idle, `1,066` sheets), live `ES256` JWKS verification, `SUSP-004` HTTP `404` confirmation, `BL-001..BL-030`. |
| [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) | Usage dashboard (`1.352 GB` Log Ingestion, `3.57 GB` Egress, `52.262 GB` Log Query, `0.039 GB` DB Size, `9` RT peak conn, `11,882` RT messages, `25` MAU), 1,000-row CSV forensic verification (`945` app Edge, `919` app GET, `481` paginated tx GETs `= 52.34%`, `5× SCHEMA-001`, `7× AUTH-002`), `BL-031..BL-042`. |
| [`supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv) | Cross-referenced `5` HTTP `400` / Postgres `42703` `needle_daily_sheets.req_no` events and `15`-page `running` scan signature. |
| [`ORGANOGRAM_IMPLEMENTATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/ORGANOGRAM_IMPLEMENTATION_REPORT.md), [`ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md), [`EMPLOYEE_SYSTEM_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/EMPLOYEE_SYSTEM_UPGRADE_REPORT.md), [`PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md) | Verified schema evolutions for `system_settings` organogram config, `profiles.deleted_at` / `avatar_path` / `avatar_thumbnail_path`, and dual-image avatar routes. |

---

## 4. Current Application and Database Environment

| Property | Verified Value | Evidence Source |
|---|---|---|
| Package / App Name | `gms-erp` `v1.0.0` | `package.json` |
| Git Branch & HEAD Commit | `implement-1.00-PWA-switching-supabase-optimization` @ `eac72e4` | `git branch`, `git log` |
| Repository Working Tree | Clean tracked files (`0` modified tracked); existing untracked files in `site-reports/` preserved | `git status` |
| Next.js / React | `next@15.5.28`, `react@^18.3.1`, `react-dom@^18.3.1` | `package.json` |
| Supabase SDKs | `@supabase/supabase-js@^2.45.4`, `@supabase/ssr@^0.5.2` | `package.json` |
| Export Libraries | `exceljs@^4.4.0`, `jspdf@^4.2.1`, `jspdf-autotable@^5.0.9`, `recharts@^3.10.1`, `zod@^3.23.8` | `package.json` |
| PostgREST `max_rows` Observed | **`1,000`** rows per response (`Content-Range: 0-999/*` on `HEAD` for `>1,000` sets) | Live `HEAD count=exact` (`206` status) |
| Live `public` Tables / RPCs | **`20` tables**, **`8` RPC functions** exposed via PostgREST OpenAPI | `GET /rest/v1/` (HTTP `200`) |
| Production Migration Files | **`32` SQL files** (`20241001000001` through `20261214000000`) | `supabase/migrations/*.sql` |
| Auth Signing & JWT State | Asymmetric `ES256` JWKS observed live (Phase 0); `user_access_tokens` + `profiles` | Phase 0 / OpenAPI |
| `supabase_migrations.schema_migrations` via REST | Not exposed on PostgREST (`HEAD` -> HTTP `404`); verified via schema inspection instead | Live HTTP `404` probe |

---

## 5. Complete Inventory Data Architecture

The application derives stock balances **dynamically from transaction ledgers** rather than storing materialized closing balances in PostgreSQL. Only `needle_bnr_records` stores a daily aggregate per `(record_date, floor_id, needle_item_id, category)`. Client/IndexedDB stock is calculated forward from a `30`-day rolling baseline (`stock_baselines_cache`) plus daily snapshots (`daily_stock_snapshots_cache`), movements (`stock_movements_cache`), and local drafts/queue (`drafts`, `pending_queue`).

```mermaid
flowchart TD
    DE["Daily Entry UI<br/>(daily-entry-shell.tsx)"] -->|Online Cell Save / Batch Sync| SA["Server Actions<br/>(saveDailyEntryCellAction / batchSyncDailyEntryAction)"]
    DE -->|Offline / Instant Draft| IDB[("IndexedDB v5<br/>mcd_erp_daily_entry_v1<br/>12 Object Stores")]
    IDB -->|Online Queue Drain| SA
    TR["Floor Transfer UI"] -->|RPC Calls| RPCS["Postgres Security/Transactional RPCs<br/>transfer_needle_stock_atomic<br/>edit_needle_floor_transfer_atomic<br/>delete_needle_floor_transfer_atomic"]
    SA -->|Validate Floor/Category/User| AUTH["Auth & RBAC<br/>(requireActiveAccount + permissions)"]
    AUTH -->|Unpaginated tx fetch + Insert/Update| DB[("PostgreSQL Ledger Tables<br/>needle_running_transactions<br/>needle_new_transactions<br/>needle_idle_transactions<br/>needle_bnr_records<br/>needle_daily_sheets")]
    RPCS -->|Atomic Paired TX + History| DB
    DB -->|Postgres Changes| RT["Supabase Realtime<br/>(postgres_changes)"]
    RT -->|Incremental Patch| DE
    RT -->|Full Reload| DD["Digital Display<br/>(display-data-service.ts)"]
    DB -->|Paginated 500-row Offset Scans| SVC["Aggregation Services<br/>daily-report-service.ts<br/>monthly-report-service.ts<br/>dashboard-data-service.ts"]
    SVC --> EX["Web Reports, Dashboard Charts, ExcelJS & jsPDF"]
```

### Key Failure & Divergence Points in the Data Pipeline
1. **Unpaginated Write-Side Stock Gate (`DATA-001`):** `getDailyEntrySheetAction()`, `saveDailyEntryCellAction()`, and `batchSyncDailyEntryAction()` compute stock without pagination (`max_rows = 1,000`). Once any `(floor, category)` slice exceeds `1,000` rows, both displayed `previous` balances and server-side available-stock validation silently under-read ledger history.
2. **Broken Sheet Metadata (`SCHEMA-001`):** Every `needle_daily_sheets` read/write selecting `req_no` fails (`42703`), preventing authoritative sheet IDs, sheet status (`submitted`/`locked`), and sheet operator attribution from flowing to Daily Entry and Daily Reports.
3. **Asymmetric Transaction Handling (`STOCK-001`, `REPORT-001`):** Client Daily Entry UI and IndexedDB `resolveDayValues()` exclude `ADJUSTMENT_IN` / `ADJUSTMENT_OUT`, client `handleRealtimeTransactionChange()` clamps `previous` to `>= 0` (`daily-entry-shell.tsx:906`), and Dashboard 12-month trend diverges from Monthly Report on floor assignment filtering, balance clamping, and end-date cutoff.
4. **Silent Partial Cache & Error Swallowing (`ERROR-001`):** Multiple sheet/requisition DB errors and IndexedDB persistence errors are swallowed with `.catch(() => {})` or unchecked `.update()` returns while returning `{ success: true }`.

---

## 6. Database Schema Inventory

Live OpenAPI (`GET /rest/v1/`, HTTP `200`, `2026-12-15T05:22Z`) exposes **20 tables** and **8 RPC functions**. Comparing `supabase/migrations/*.sql`, live OpenAPI definitions, and `src/` TypeScript code yields the complete table inventory below.

| Table Name | Business Purpose | Expected App Columns | Live Cols | PK | Notable FK / Unique / Check Constraints (from Migrations) | RLS Status | Associated Migrations | Key Source References | Schema Status |
|---|---|---|---:|---|---|---|---|---|---|
| `profiles` | Employee accounts, RBAC, floor scope, presence | 20 cols (incl. `floor_ids`, `deleted_at`, `avatar_path`, `avatar_thumbnail_path`) | 20 | `id` | FK `auth.users`, FK `designations`, FK `floors`, FK `roles`; `UNIQUE(employee_id)`, `CHECK account_state IN ('pending','active','suspended','disabled')` | Enabled (migrations) | `20241001000001`, `02`, `03`, `06`, `20261125120000`, `20261214000000` | `src/lib/auth/index.ts`, `organogram/server.ts`, `employees/page.tsx` | **Matching** |
| `floors` | Factory sewing/cutting/EMB floors | 9 cols (incl. `floor_location_id`) | 9 | `id` | `UNIQUE(name)`, `UNIQUE(code)`, FK `floor_locations(id) ON DELETE SET NULL` | Enabled | `20241001000002`, `20241001000007` | `src/app/actions/floors.ts`, `daily-entry.ts`, `daily-report-service.ts` | **Matching** |
| `floor_locations` | Physical buildings/blocks grouping floors | 8 cols | 8 | `id` | `UNIQUE(name)`, `UNIQUE(code)` | Enabled | `20241001000007` | `src/app/actions/floor-locations.ts` | **Matching** |
| `designations` | Employee job titles | 8 cols | 8 | `id` | `UNIQUE(name)` | Enabled | `20241001000002` | `src/app/actions/designations.ts`, `organogram/server.ts` | **Matching** |
| `roles` | RBAC roles (`Site Admin`, etc.) | 7 cols | 7 | `id` | `UNIQUE(name)` | Enabled | `20241001000003` | `src/app/actions/roles.ts`, `src/lib/permissions/index.ts` | **Matching** |
| `permissions` | Fine-grained permission registry (108 seeded) | 7 cols | 7 | `id` | `UNIQUE(key)` | Enabled | `20241001000003`, `20261028000000`, `20261115000000`, `20261207000000` | `src/lib/permissions/index.ts`, `keys.ts` | **Matching** |
| `role_permissions` | M:N mapping role → permission | 2 cols | 2 | `(role_id, permission_id)` | FKs to `roles`, `permissions` (`ON DELETE CASCADE`) | Enabled | `20241001000003` | `src/lib/permissions/index.ts`, `src/app/actions/roles.ts` | **Matching** |
| `user_access_tokens` | Single-use setup/reset encrypted tokens | 11 cols | 11 | `id` | FK `profiles(id) ON DELETE CASCADE`, `CHECK status/purpose` | Enabled | `20241001000004`, `20261101000001` | `src/lib/tokens/index.ts`, `src/app/actions/employees.ts` | **Matching** |
| `audit_logs` | Immutable security & business audit trail | 10 cols | 10 | `id` | FKs `profiles(id) ON DELETE SET NULL` | Enabled | `20241001000005` | `src/lib/audit/index.ts`, `administration/audit/page.tsx` | **Matching** |
| `system_settings` | App, dashboard & digital display settings (28 rows) | 10 cols | 10 | `id` | `UNIQUE(setting_key)`, FK `profiles(id)` | Enabled | `20261028000001`, `20261125000000`, `20261207000000` | `src/app/actions/system-settings.ts`, `display-data-service.ts` | **Matching** |
| `normal_needle_items` | Master items for Regular & New categories (359 rows) | 12 cols | 12 | `id` | `UNIQUE(item_code)`, `tac_inventory_item_code`, prices (`59` NULL USD) | Enabled | `20261023000002` | `src/app/actions/needle.ts`, `daily-entry.ts`, `daily-report-service.ts` | **Matching** |
| `idle_needle_items` | Master items for Idle category (42 rows) | 12 cols | 12 | `id` | `UNIQUE(item_code)` | Enabled | `20261023000002` | `src/app/actions/needle.ts`, `daily-entry.ts` | **Matching** |
| `normal_needle_floor_assignments` | Floor assignments for Normal items (`new`/`running`, 643 rows) | 6 cols (incl. `entry_type`) | 6 | `id` | FKs `normal_needle_items`, `floors`; `UNIQUE(needle_item_id, floor_id, entry_type)`; `CHECK(entry_type IN ('new','running'))` | Enabled | `20261023000002`, `20261024000000` | `daily-entry.ts`, `needle.ts`, `daily-report-service.ts`, `monthly-report-service.ts` | **Matching** |
| `idle_needle_floor_assignments` | Floor assignments for Idle items (65 rows) | 5 cols | 5 | `id` | FKs `idle_needle_items`, `floors`; `UNIQUE(needle_item_id, floor_id)` | Enabled | `20261023000002` | `daily-entry.ts`, `needle.ts`, `daily-report-service.ts` | **Matching** |
| `needle_daily_sheets` | Daily sheet headers per `(entry_date, floor_id, category)` (1,066 rows) | **10 cols (expects `req_no`)** | **9** | `id` | FK `floors(id)`, `UNIQUE(entry_date, floor_id, category)`, `CHECK category/status` | Enabled | `20261023100000`, `20261024090000` *(unapplied)* | `daily-entry.ts:368,617,1007,1084,1222,1724`, `daily-report-service.ts:506` | **MISMATCHED (`SCHEMA-001`: missing `req_no`)** |
| `needle_running_transactions` | Running/Regular ledger (7,231 rows) | 15 cols | 15 | `id` | FKs `floors`, `normal_needle_items`, `needle_daily_sheets`; `CHECK quantity >= 0`, `CHECK transaction_type`; `uq_idx_nrt_client_op_id` | Enabled | `20261023100000`, `20261025080000`, `20261111000000` | `daily-entry.ts`, `floor-transfers.ts`, `reports/*`, `dashboard/*` | **Matching** |
| `needle_new_transactions` | New needle ledger (2,306 rows) | 15 cols | 15 | `id` | Same structure as running | Enabled | `20261023100000`, `20261025080000`, `20261111000000` | Same | **Matching** |
| `needle_idle_transactions` | Idle needle ledger (349 rows) | 15 cols | 15 | `id` | FK `idle_needle_items`, `floors`, `needle_daily_sheets`; `CHECK quantity >= 0` | Enabled | `20261023100000`, `20261025080000`, `20261111000000` | Same | **Matching** |
| `needle_bnr_records` | Broken Needle Records daily count (660 rows) | 12 cols | 12 | `id` | `UNIQUE(record_date, floor_id, needle_item_id, category)`, `uq_idx_nbr_client_op_id`, `CHECK quantity >= 0` | Enabled | `20261023100000`, `20261025080000` | `daily-entry.ts`, `reports/*` | **Matching** |
| `needle_floor_transfer_history` | Transfer audit/edit/cancel history (1 row) | 18 cols | 18 | `id` | FKs `floors(id)`, `profiles(id)`; `CHECK quantity > 0`, `CHECK category`, `CHECK status` | Enabled | `20261111000000` | `src/app/actions/floor-transfers.ts` | **Matching** |
| `needle_items` *(Dropped)* | Pre-split master catalog | Obsolete | **0 (404)** | — | Dropped in `20261023000002` | — | `20241001000008` → `20261023000002` | None active in `src/` | **Obsolete (Dropped)** |
| `needle_floor_assignments` *(Dropped)* | Pre-split assignments | Obsolete | **0 (404)** | — | Dropped in `20261023000002`; touched conditionally in `20261024000000` | — | `20241001000008` → `20261023000002` | Documented/probed in `SUSP-004` (`404`) | **Obsolete (Dropped)** |

### Live PostgreSQL RPC Functions Verified in OpenAPI (`8` total)

1. `set_normal_needle_floors(p_item_id, p_floor_ids, p_entry_type)` — Security Invoker, `service_role` only.
2. `set_idle_needle_floors(p_item_id, p_floor_ids)` — Security Invoker, `service_role` only.
3. `transfer_needle_stock_atomic(...)` — Atomic paired `TRANSFER_OUT` / `TRANSFER_IN`.
4. `get_needle_tx_table_name(p_category)` — Dynamic category table resolver.
5. `validate_needle_floor_stock_after_delta(...)` — Re-computes ledger balance under transaction lock.
6. `resolve_needle_transfer_pair_locked(...)` — Locks paired transfer rows `FOR UPDATE`.
7. `edit_needle_floor_transfer_atomic(...)` — Atomic transfer edit + history append (`20261111000000`).
8. `delete_needle_floor_transfer_atomic(...)` — Atomic transfer delete + `'cancelled'` history (`20261111000000`).

---

## 7. Production Migration History

There are **32 SQL migration files** in `supabase/migrations/`. Because `supabase_migrations.schema_migrations` is not exposed via PostgREST (`HTTP 404`), applied status below is **inferred from live OpenAPI columns, RPCs, indexes, and data presence** rather than direct `schema_migrations` query.

| # | Migration File | Purpose | Live Schema State Inferred | Evidence |
|---|---|---|---|---|
| 1–8 | `20241001000001` – `20241001000008` | Core auth, `profiles`, `floors`, `roles`, `permissions`, `tokens`, `audit_logs`, `floor_locations`, legacy `needle_items` & `needle_floor_assignments` | Applied (later overridden by #12) | All tables/cols live (`profiles.floor_ids`, `floors.floor_location_id`) |
| 9–11 | `20261022000000` – `20261023000001` | Needle assignments & seed scripts | Superseded by #12 | Live catalog split active |
| 12 | `20261023000002_reset_separate_needle_catalogs.sql` | Drops legacy tables; creates `normal_*` and `idle_*` items/assignments + RPCs | **Applied** | Live OpenAPI shows `4` new tables & `2` RPCs; legacy `needle_items`/`needle_floor_assignments` absent (`404`) |
| 13 | `20261023100000_needle_daily_entry_v1.sql` | Creates `needle_daily_sheets`, 3 tx tables, `needle_bnr_records`, `transfer_needle_stock_atomic` | **Applied** | All 5 tables + RPC live; `1,066` sheets |
| 14 | `20261024000000_needle_floor_entry_type.sql` | Adds `entry_type` (`'new'`/`'running'`) to `normal_needle_floor_assignments` & updates `set_normal_needle_floors` | **Applied** | OpenAPI shows `entry_type*`; live `427` running + `216` new assignments |
| **15** | **`20261024090000_daily_sheets_req_no.sql`** | Adds `req_no TEXT` to `needle_daily_sheets` | **NOT APPLIED** *(Confirmed Drift)* | Live `needle_daily_sheets` has **9 cols** (no `req_no`); `HEAD ?select=req_no` returns **HTTP 400** (`42703`) |
| 16 | `20261025080000_daily_entry_idempotency.sql` | Adds `client_operation_id UUID` + unique partial indexes to 4 tables | **Applied** | OpenAPI shows col; live non-null counts: `6,868/7,231`, `2,121/2,306`, `287/349`, `660/660` |
| 17 | `20261027000000_daily_entry_realtime.sql` | Adds sheets, 3 tx tables, `bnr` to `supabase_realtime` | **Applied** *(App-observed)* | Daily Entry subscribes & receives events in CSV/code |
| 18–23 | `20261027010000` – `20261101000001` | Excel workbook seeds, Phase 3 perms, `system_settings`, token renewal | **Applied** | `system_settings` (`28` rows), report perms live |
| 24 | `20261111000000_floor_transfer_management.sql` | Adds `transfer_group_id`, `needle_floor_transfer_history`, `edit`/`delete` transfer RPCs | **Applied** | OpenAPI shows 18-col history table (`1` `'cancelled'` row) + 5 transfer RPCs |
| 25–28 | `20261115000000` – `20261125000000` *(note: two `20261125000000_*` files share identical timestamp prefix!)* | Monthly perms, Running→Regular rename, admin ID change, `dashboard_general_settings` | **Applied** *(Migration naming collision risk)* | Dashboard settings live; **duplicate prefix `20261125000000`** can trigger CLI migration order issues |
| 29–32 | `20261125120000` – `20261214000000` | Employee soft delete/avatar, organogram settings, digital display settings/perms, `avatar_thumbnail_path` | **Applied** | OpenAPI shows `deleted_at`, `avatar_path`, `avatar_thumbnail_path` on `profiles` |

---

## 8. Schema Drift and Mismatch Findings

| Drift ID | Expected Schema Change | Actual Production State | Affected Functionality | Evidence | Recommended Future Action |
|---|---|---|---|---|---|
| **`SCHEMA-001`** | `20261024090000_daily_sheets_req_no.sql`: `needle_daily_sheets.req_no TEXT` | Column absent (`9` cols live; `HEAD ?select=req_no` -> `400` / `42703`) | Daily Entry sheet fetch (`sheetId=null`), sheet-level `req_no`, `getDailyReportData()` operator attribution (via `sheetId=null`), offline history sync (`1724`), batch/cell sheet header upsert | Live OpenAPI + CSV `5× 42703` | Apply corrective/target migration or confirm transaction-only `req_no` policy (see Section 9) |
| **`SCHEMA-002`** *(Migration Prefix Collision)* | Unique chronological timestamps on all migrations | Two files share `20261125000000`: `_change_admin_employee_id.sql` & `_dashboard_general_settings.sql` | Future `supabase db push` / CI migration tracking | Repository listing (`supabase/migrations/`) | Audit `supabase_migrations.schema_migrations` manually before future pushes; avoid modifying historical prefix without DB check |
| **`SUSP-004`** *(Dead Table Assumptions)* | App fallback code references pre-split assignment table behaviors | `needle_floor_assignments` & `needle_idle_floor_assignments` dropped in `20261023000002` (`404`) | Legacy schema expectations; Phase 0 probe proved `404` | OpenAPI + Phase 0 `HEAD` | Remove obsolete fallback paths only after checking all `floor-transfers.ts` / `daily-entry.ts` error branches |
| **`SCHEMA-003`** *(Conditional Fallbacks for Old Schema)* | `daily-entry.ts`, `daily-report-service.ts`, `monthly-report-service.ts`, `display-data-service.ts` retain `catch (42703)` fallbacks for `entry_type` and `transfer_group_id` | Both `entry_type` and `transfer_group_id` exist in production | Extra failed queries only if errors occur; harmless defensive fallback when valid, masks real `42703` like `req_no` | OpenAPI + `daily-entry.ts:375` (`sheets` catches both `42P01`/`42703` implicitly!) | Cleanly scope fallbacks only to verified optional columns after schema alignment |

---

## 9. `SCHEMA-001` — Missing `req_no` Column Investigation

### 9.1 Requisition Architecture: Dual-Layer Intent vs Actual Implementation
The codebase implements **both** transaction-level and sheet-level requisition numbers:
- **Transaction-Level (`needle_*_transactions.req_no`, Live & Populated):** `daily-entry.ts` saves `req_no` directly on `RECEIVE` transaction rows via `updateRowRequisitionNoAction()` (`lines 1084–1135`) or per-cell saves. Daily Report extracts per-row `req_no` from transactions (`daily-report-service.ts`), falling back to the sheet `req_no` when transaction-level `req_no` is absent.
- **Sheet-Level (`needle_daily_sheets.req_no`, Missing in Production):** Added in migration `20261024090000_daily_sheets_req_no.sql` (`ALTER TABLE public.needle_daily_sheets ADD COLUMN IF NOT EXISTS req_no TEXT;`) just one day after `20261023100000`. Intended as a sheet-wide header REQ saved by `updateSheetRequisitionNoAction()` (`daily-entry.ts:996–1055`) and loaded in `getDailyEntrySheetAction()` (`daily-entry.ts:368`).

### 9.2 Exact Affected Code Paths & Impact Analysis

| Source Location | Query / Action | Production Failure Mode | Functional Impact |
|---|---|---|---|
| `src/app/actions/daily-entry.ts:368-380` | `getDailyEntrySheetAction()`: `.from('needle_daily_sheets').select('id, status, req_no')` | Returns `42703` (`HTTP 400`). Lines `375-380` only set `dbReady = false` for `42P01`/`PGRST205`, silently ignoring `42703` so `sheetData` stays `null`! | Returns `sheetId: null`, `sheetStatus: 'draft'` (even if a sheet were submitted/closed), `requisitionNo: null` on every sheet load. Also causes `getDailyReportData()` to fall back to `actor.profile.name`! |
| `src/app/actions/daily-entry.ts:587-645` | `saveDailyEntryCellAction()`: `.select('id, status, req_no')` on `needle_daily_sheets` | Fails with `42703` (`existingSheet` stays `null`). Code attempts `INSERT` into `needle_daily_sheets` -> hits **`23505` unique violation** (`entry_date, floor_id, category`) on existing dates -> executes fallback `.select('id').maybeSingle()` (`613`)! | Generates **3 Supabase calls instead of 1** per cell save on an existing date (`400 SELECT` -> `409 INSERT` -> `200 SELECT`)! Transaction insert still succeeds with `daily_sheet_id`. |
| `src/app/actions/daily-entry.ts:1007-1052` | `updateSheetRequisitionNoAction()`: selects/inserts/updates `needle_daily_sheets.req_no` | Both `.update({ req_no })` (line `1030`) and `.insert({ req_no })` (line `1039`) fail with `42703`. Lines `1028`/`1049` **do not inspect `{ error }`**! | UI receives **`{ success: true }`** (`FALSE SUCCESS`) while sheet-level `req_no` update silently fails on the database! |
| `src/app/actions/daily-entry.ts:1084-1135` | `updateRowRequisitionNoAction()`: updates `req_no` on transaction rows & optional sheet | `tx` update on `RECEIVE` row ignores `{ error }` (`line 1122`) and `INSERT` fallback (`line 1107/1114`) ignores `{ error }` (`ERROR-001`). | Sheet `req_no` lookup still fails (`42703`) if reached. |
| `src/app/actions/daily-entry.ts:1213-1255` | `batchSyncDailyEntryAction()`: `.select('id, req_no')` on `needle_daily_sheets` | Identical 3-step `42703 -> 23505 -> SELECT('id')` failure cascade during offline queue sync. | Slows offline sync & generates `400` + `409` log noise on Supabase Edge. |
| `src/app/actions/daily-entry.ts:1724` | `getOfflineStockHistorySyncAction()`: `fetchAllRowsPaginated(() => admin.from('needle_daily_sheets').select('id, entry_date, floor_id, category, req_no, status, updated_at'))` | Throws `42703` cleanly (`if (error) throw error`), **breaking the entire `getOfflineStockHistorySyncAction()` pipeline (`success: false`)**! | Completely blocks 30-day offline stock history & snapshot sync (`PRE_CACHE` / rolling window) from ever succeeding in production! |
| `src/lib/reports/daily-report-service.ts:185-202` & `506` | `getDailyReportData()` (`185-202`, depends on `sheetId` from `getDailyEntrySheetAction`); `getBatchDailyReportData()` (`506` already omits `req_no` from `.select()`, setting `req_no: null` at `523`) | In single-floor `getDailyReportData()`, `sheetId` is **`null`** because `getDailyEntrySheetAction()` failed with `42703`, skipping the `needle_daily_sheets` query (`if (sheetId)`) and falling back to `actor.profile.name`! | Single-floor Daily Report ("Prepared By" / operator attribution) displays the **current report viewer's name** instead of the original operator (`getBatchDailyReportData()` is unaffected on operator name). |

### 9.3 Future Resolution Evaluation
- **Safest Approved Solution (Option S1):** Apply [`20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) (`ADD COLUMN IF NOT EXISTS req_no TEXT` on `needle_daily_sheets`) **plus** add explicit `{ error }` checks on lines `1028, 1049, 1107, 1114, 1122` and fix `getDailyEntrySheetAction()` so unexpected errors throw cleanly instead of pretending `status='draft'`. Why: `req_no TEXT NULL` is additive, non-breaking, preserves existing transaction-level `req_no`, immediately restores `getOfflineStockHistorySyncAction()`, eliminates `400`/`409` retries, and fixes operator attribution on Daily Reports. No table data backfill is strictly required to stop errors, though optional backfill from latest non-null transaction `req_no` per sheet can be evaluated separately.

---

## 10. `SUSP-004` — Legacy Assignment Table Investigation

Phase 0 executed two `HEAD` probes confirming that `needle_floor_assignments` and `needle_idle_floor_assignments` return **HTTP 404** (`PGRST205` — table not found in schema cache). Live OpenAPI inspection in Phase 0D confirms neither table exists; both were intentionally dropped by `20261023000002_reset_separate_needle_catalogs.sql` and replaced by:
- `normal_needle_floor_assignments` (`643` rows: `427 running`, `216 new`, with `entry_type`)
- `idle_needle_floor_assignments` (`65` rows)

| Source Location & Context | Reference / Query Behavior | Verification Finding | Data Integrity & Operational Impact |
|---|---|---|---|
| `src/app/actions/daily-entry.ts:1626-1656` (`getOfflineStockHistorySyncAction`) | Uses `idle_needle_floor_assignments` & `normal_needle_floor_assignments` (`catch` falls back to omitting `entry_type`, NOT querying `needle_floor_assignments`). | **Corrected in current `HEAD`** (earlier audit report referenced pre-fix table names; current code uses `normal_*`/`idle_*`). However, `getOfflineStockHistorySyncAction` STILL fails at Step D line `1724` due to `SCHEMA-001` (`needle_daily_sheets.req_no`). | Offline stock history still fails to sync in production (due to `SCHEMA-001`, not `SUSP-004`), preventing offline transfer reconciliation from having complete local baseline snapshots. |
| `supabase/migrations/20261024000000_needle_floor_entry_type.sql:66-88` | Conditional `IF to_regclass('public.needle_floor_assignments') IS NOT NULL` fallback block | Harmless dead SQL guard in migration history. | Zero runtime impact. |
| `src/app/actions/needle.ts:324,336,459,475` | Error-fallback branches re-querying `catalog.assignments` without `entry_type` (legacy pre-`20261024000000` schema compatibility) | All resolve to `normal_needle_floor_assignments` or `idle_needle_floor_assignments` via `getNeedleCatalog()` (`src/lib/needles/catalogs.ts`). Note lines `475-476` **swallow `.delete()` and `.insert()` errors**! | Fallback only triggers on error; lines `475-476` have `ERROR-001` risk during `bulkSetNeedleFloorsAction`. |
| `src/lib/reports/daily-report-service.ts:437-449` & `monthly-report-service.ts:244-256` | Catch `42703` on `entry_type` and duplicate assignments across `'new'` and `'running'` | Fallback points to `normal_needle_floor_assignments` (alive), NOT dead tables. | Dead compatibility branch since `entry_type` is live; safe unless unrelated `42703` triggers spurious duplication. |
| CSV / Production Edge Logs (`PHASE_0.1`) | Zero application-generated `404` requests to `needle_floor_assignments` / `needle_idle_floor_assignments` in 20.1m CSV (only `2` Phase 0 audit probes). | **`SUSP-004` Confirmed Dead Tables at DB, Mitigated in `src/` Assignment Names; Broken Sync Remains via `SCHEMA-001`.** | Indirect impact on transfer edit/delete offline cache reconciliation persists until `SCHEMA-001` is resolved and `getOfflineStockHistorySyncAction` succeeds end-to-end. |

---

## 11. Complete Supabase Query Pagination Inventory

Static AST/regex scan across all **207** `.ts`/`.tsx` files in `src/` found:
- **`318`** total `.from()` call sites (`159` `.select`, `43` `.update`, `29` `.insert`, `8` `.upsert`, `19` `.delete`, `60` chained/multiline builder calls).
- Breakdown of the **`159` `.select()` sites**:
  - **`31`** use `fetchAllRowsPaginated()` (`24` in `reports/*`, `dashboard/*`, `digital-display/*` using `pageSize = 500` with `.order('id')`; **`7`** in `daily-entry.ts` using `pageSize = 1000` **without `.order('id')`**).
  - **`50`** use `.single()` or `.maybeSingle()` (guaranteed single-row).
  - **`5`** use `.limit()` (e.g., `audit/page.tsx:21` `.limit(200)`, `employees.ts:443`, `floor-transfers.ts:103,165,178`).
  - **`3`** use `.range()` (`src/app/actions/needle.ts:98,121,131` inside `fetchAllNeedleRows`, `pageSize = 1000`).
  - **`71`** are **unpaginated, non-single, non-limit `.select()` calls**.

### Classification of the `71` Unpaginated `.select()` Call Sites

| Classification | Count | Tables / Source Examples | Current Production Scope vs `max_rows = 1,000` | Truncation Risk |
|---|---:|---|---|---|
| **Unpaginated Transaction Ledger Queries (`DATA-001`)** | **4** | `daily-entry.ts:386` (`getDailyEntrySheetAction`), `676` (`saveDailyEntryCellAction`), `886` (`transferFloorStockAction`), `1343` (`batchSyncDailyEntryAction`) | Max single `(floor, category)` = **`693`** (`FL-I` `RUNNING`). Post-cutoff date `<= D` returns `<= 693` today, growing daily. | **CRITICAL / IMMINENT (`P0`)** |
| **Unpaginated Transaction Queries (Per-Item or Filtered Fallback)** | **3** | `floor-transfers.ts:130,140,192` (`getFloorTransfersForRowAction` day-scoped; fallback validation per `(floor, item)` without pagination) | Single day transfers (`1` row total today); per `(floor, item)` fallback historical rows (`<= ~20–60` typical, unbounded long-term) | **Low Today / Growing (`P2`)** |
| **Unpaginated Sheet / BNR Day-Scoped Queries** | **1** | `daily-entry.ts:403` (`needle_bnr_records` for 1 `(floor, category, date)`) | Bounded by `<= ~100` items per floor/day (`401` total catalog items) | **Low (Bounded by Floor Items)** |
| **Unpaginated Master/Assignment Queries in `daily-entry.ts` & `needle.ts`** | **12** | `daily-entry.ts:207,216,229,242,251,315,330,357`, `needle.ts:373,387`, `daily-report-service.ts:218` | `normal_needle_items = 359`, `normal_needle_floor_assignments = 643`, `idle_* = 42 / 65`. Notice **`643 / 1,000` (64.3%)** on `normal_needle_floor_assignments` in `getAuthorizedNeedleMasterCacheAction` (`daily-entry.ts:207,216`)! | **Monitor / Growing (`643 / 1,000`) (`P1` if catalog > 1,000)** |
| **Guaranteed Small Reference / Admin Queries** | **51** | `floors` (`16`), `floor_locations`, `designations` (`9`), `roles` (`6`), `permissions` (`108`), `role_permissions` (`337`), `system_settings` (`28`), `profiles` (`25`), `user_access_tokens` (`employees/page.tsx:50` — currently tiny, monitor as users grow) | `16` floors, `337` role_permissions, `28` settings, `25` profiles | **Low Current Risk** |

---

## 12. `DATA-001` — Stock History Truncation Investigation

### 12.1 Verified PostgREST Response Limit
Live `HEAD count=exact` requests returning **HTTP 206 Partial Content** (`Content-Range: 0-999/6868` on `needle_running_transactions` and `0-999/2121` on `needle_new_transactions`) independently verify that Supabase PostgREST enforces **`max_rows = 1,000`** per API response.

### 12.2 Unpaginated Queries Requiring Urgent Investigation

1. **`getDailyEntrySheetAction()` — `src/app/actions/daily-entry.ts:386-399`:**
   ```ts
   admin.from(tables.transactions)
     .select('needle_item_id, transaction_date, transaction_type, quantity, req_no, notes')
     .eq('floor_id', params.floorId)
     .in('needle_item_id', assignedItemIds)
     .lte('transaction_date', params.date)
   ```
   - **Risk:** Queries **all historical rows from project inception up to `params.date`** for all assigned items on that floor without `.range()` or `fetchAllRowsPaginated()`. Because `assignedItemIds` contains nearly every active item on a floor, the returned row count equals **virtually 100% of historical transactions for that `(floor_id, category)`**!
   - At `1,001` rows, Supabase silently returns only `1,000` rows (in arbitrary heap order since there is no `.order()`!), silently corrupting `previous`, `received`, `delivery`, and `present` for the entire floor sheet!
2. **`saveDailyEntryCellAction()` (`daily-entry.ts:676`) & `batchSyncDailyEntryAction()` (`daily-entry.ts:1343`):**
   - When `targetType === 'ISSUE'`, fetches `.from(tables.transactions).select('id, transaction_date, transaction_type, quantity, req_no').eq('floor_id', ...).eq('needle_item_id', ...).lte('transaction_date', ...)` without pagination.
   - **Scope distinction:** Filtered to a **single `(floor_id, needle_item_id)`**, typically ~20–100 rows (1–2 rows per active date). Much lower immediate count than floor-wide `386`, yet permanently unbounded for high-velocity needles across multi-year operation.
3. **`transferFloorStockAction()` (`daily-entry.ts:886`) & `validateTransferBalanceFallback()` (`floor-transfers.ts:192`):**
   - Filtered to single `(floor_id, needle_item_id)` without pagination. Same single-item unbounded horizon.
4. **`getAuthorizedNeedleMasterCacheAction()` (`daily-entry.ts:207,216`):**
   - Queries `normal_needle_floor_assignments` (`643` rows globally, currently `427 running` + `216 new`). If a Site Admin (with access to all 16 floors) loads all `normal_needle_floor_assignments` globally and assignments grow past `1,000` (only `357` more floor-needle assignments needed!), `.select('needle_item_id, floor_id, entry_type')` will silently truncate!

---

## 13. Floor-Level Transaction Row Count Analysis

Executed `48` live read-only `HEAD count=exact` queries across **all 16 active floors × 3 categories** (`2026-12-15T05:22Z`, recorded in `floor_matrix.json` scratch artifact). Note: floor-wide `(floor_id)` counts closely approximate `getDailyEntrySheetAction()` (`line 386`) because virtually all floor items are active assigned items.

| Floor Code | Floor Name | `RUNNING` Rows | `RUNNING` Cap. Left (of 1,000) | `RUNNING` Risk Tier | `NEW` Rows | `NEW` Risk Tier | `IDLE` Rows | `IDLE` Risk Tier | Combined Floor Rows |
|---|---|---:|---:|---|---:|---|---:|---|---:|
| `FL-I` | I Floor | **693** | **307** | **Monitor (Closest to limit)** | 186 | Low | 13 | Low | 892 |
| `FL-H` | H Floor | **691** | **309** | **Monitor** | **288** | Low (Highest NEW) | 18 | Low | **997** |
| `FL-C` | C Floor | **672** | **328** | **Monitor** | 188 | Low | 29 | Low | 889 |
| `FL-G` | G Floor | **656** | **344** | **Monitor** | 253 | Low | 10 | Low | 919 |
| `FL-A` | A Floor | **628** | **372** | **Monitor** | 118 | Low | 55 | Low | 801 |
| `FL-F` | F Floor | **620** | **380** | **Monitor** | 253 | Low | 16 | Low | 889 |
| `FL-B` | B Floor | **610** | **390** | **Monitor** | 154 | Low | 26 | Low | 790 |
| `FL-D` | D Floor | **574** | **426** | **Monitor** | 212 | Low | 21 | Low | 807 |
| `FL-J` | J Floor | **525** | **475** | **Monitor** | 129 | Low | 46 | Low | 700 |
| `FL-K` | K Floor | **508** | **492** | **Monitor** | 150 | Low | 21 | Low | 679 |
| `FL-SMP` | Sample Floor | 363 | 637 | Low | 112 | Low | 23 | Low | 498 |
| `FL-E` | E Floor | 349 | 651 | Low | 74 | Low | **68** | Low (Highest IDLE) | 491 |
| `FL-EMB` | EMB | 156 | 844 | Low | 104 | Low | 0 | Low | 260 |
| `FL-M` | M FLOOR | 81 | 919 | Low | 54 | Low | 0 | Low | 135 |
| `FL-TC` | Training Centre | 61 | 939 | Low | 10 | Low | 3 | Low | 74 |
| `FL-L` | L Floor | 44 | 956 | Low | 21 | Low | 0 | Low | 65 |
| **TOTAL** | **16 Active Floors** | **7,231** | — | **10 Monitor / 6 Low** | **2,306** | **16 Low** | **349** | **16 Low** | **9,886** |

> [!IMPORTANT]
> Risk classification scale: `0–499` Low current risk; `500–749` Monitor; `750–899` Elevated; `900–999` Critical proximity; `1,000` Boundary reached; `>1,000` Truncated.

---

## 14. Confirmed and Potential Truncation Cases

- **Confirmed Currently Truncated Single Queries:** **`0`** (all `48` floor × category slices are `<= 693` < `1,000`, `normal_needle_floor_assignments = 643` < `1,000`, `normal_needle_items = 359` < `1,000`, and paginated consumers of >1,000 table-wide scans use `fetchAllRowsPaginated`).
- **Imminent Unpaginated Failure Cases (High Probability Within Weeks):**
  1. `daily-entry.ts:386` (`getDailyEntrySheetAction` on `FL-I` `693`, `FL-H` `691`, `FL-C` `672`, `FL-G` `656`).
  2. `daily-entry.ts:207,216` (`getAuthorizedNeedleMasterCacheAction` reading `normal_needle_floor_assignments`, currently `643 / 1,000` for Site Admin or multi-floor users).
  3. `getOfflineStockHistorySyncAction()` (`daily-entry.ts:1626-1766`) uses `fetchAllRowsPaginated` **without `.order('id')`** whenever `priorTxRows` across a multi-floor user's assigned floors exceeds `1,000` rows! Note: for a 16-floor Site Admin, `priorTxRows` across all floors easily hits **~5,000–7,000 rows**! Without `ORDER BY`, multi-page `range()` queries are **non-deterministic** in PostgreSQL (potential page-boundary duplicate/skip if rows update or planner uses parallel seq scan).

---

## 15. Transaction Growth and Future Row-Limit Risks

Using actual observed period metrics from [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) and Phase 0 → Phase 0D deltas:
- **Inception Timeline:** Ledger migration `20261023100000` occurred ~53 days prior to `2026-12-15` (~`40–45` working days, plus `1` working day delta between Phase 0 (`7,229`/`2,302`) and Phase 0D (`7,231`/`2,306`, observed early morning at `11:22 BST`)).
- **Historical Average Factory Daily Growth:** `(7,231 − 363 OPENING) / ~45 active days ≈ 152.6` non-opening `RUNNING` rows/day (~`150–185/day` total across active floors; **~10–15 rows/day on high-volume floors** like `FL-I` and `FL-H`).
- **Floor-Level Runway Calculation (Transparent Linear Bound):**
  - `FL-I` (`693`, remaining `307` rows): At `12–16` rows/working day, `FL-I` reaches **1,000 rows in ~19–26 working days (~3–4 weeks)**.
  - `FL-H` (`691`, remaining `309` rows): **~19–26 working days (~3–4 weeks)**.
  - `FL-C` (`672`), `FL-G` (`656`): **~20–28 working days (~4 weeks)**.
- **Assignment Growth Risk:** Adding `1` new needle item across all `16` floors × `2` entry types adds up to **`32` rows** in `normal_needle_floor_assignments`. Adding just `~12` universally assigned needle items pushes `643` past **`1,000`**.

---

## 16. Existing Pagination Helper Analysis

The repository contains **three separate, inconsistent pagination helpers**:

| Property | Helper 1: `src/lib/reports/daily-report-service.ts:308` | Helper 2: `src/app/actions/daily-entry.ts:1488` | Helper 3: `src/app/actions/needle.ts:14` |
|---|---|---|---|
| Function Name | `fetchAllRowsPaginated` (exported) | `fetchAllRowsPaginated` (local) | `fetchAllNeedleRows` (local) |
| Configured `pageSize` | **`500`** | **`1,000`** | **`1,000`** |
| Range Step Advance | `from += pageSize` (`500`) | `from += pageSize` (`1,000`) | `rows.length` |
| Termination Condition | `!data \|\| data.length === 0 \|\| data.length < pageSize` | `!data \|\| data.length === 0 \|\| data.length < pageSize` | `!data?.length` (**always sends extra empty terminal request!**) |
| `.order('id')` Enforced on Callers | **Yes** — all `24` callers across `daily-report-service`, `monthly-report-service`, `dashboard-data-service`, `display-data-service` pass `.order('id', { ascending: true })` | **NO (`PAGINATION-001`)** — all `7` callers in `getOfflineStockHistorySyncAction` (`lines 1626–1766`) omit `.order()`! | Callers in `needle.ts:95,117,127` pass `.order('item_code')` (`95`) or omit `.order()` (`117,127` on assignments) |
| Empty Terminal Page on Exact Multiple | Only when `count % 500 === 0` | Only when `count % 1000 === 0` | **Always** (`100%` of calls issue an extra empty round-trip!) |
| Concurrency Under Live Mutations | Uses UUIDv4 random `id` ascending ordering across multiple HTTP requests (no snapshot isolation!). Inserts/deletes during scan can slightly shift offsets. | Unordered multi-page offset scan can duplicate or drop arbitrary rows when `>1,000` rows! | Unordered assignment scan (`needle.ts:117,127`) + extra empty terminal query. |
| Network Overhead | On `7,231` rows (`pageSize=500`), requires **`15` HTTP calls** per scan instead of `8` (`pageSize=1000`) or `1` DB aggregate RPC. | Better batch size (`1000`), unsafe missing `ORDER BY`. | Extra round-trip per catalog query. |

---

## 17. Stock Calculation Formula Inventory

Every formula extracted directly from inspected `src/` files:

| Calculation | Module | Source File & Lines | Inputs / Transaction Types Included | Exact Formula | Date Boundary | Output |
|---|---|---|---|---|---|---|
| **Daily Entry Previous** | Server `daily-entry.ts` | `daily-entry.ts:435-459` | `OPENING`, `RECEIVE`, `TRANSFER_IN`, `ADJUSTMENT_IN` (`+`); `ISSUE`, `TRANSFER_OUT`, `ADJUSTMENT_OUT` (`-`) | `sum(opening + receive + transferIn + adjIn - issue - transferOut - adjOut)` *(unclamped!)* | `tx.transaction_date < D` | `previous` (`number`) |
| **Daily Entry Today Totals & Present** | Server `daily-entry.ts` | `daily-entry.ts:460-487` | `RECEIVE`, `ISSUE`, `TRANSFER_IN`, `TRANSFER_OUT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT` | `present = previous + received + transfer_in - delivery - transfer_out + adjustment` | `tx.transaction_date === D` | `present` *(unclamped)* |
| **Daily Entry Client Delta** | Client `DailyEntryShell` | `daily-entry-shell.tsx:394,627,840,907,1170,1281,1303` | `previous`, `received`, `transfer_in`, `delivery`, `transfer_out` (**MISSING `adjustment`!**) | `present = previous + received + transfer_in - delivery - transfer_out` | Client state for date `D` | `present` (**`STOCK-001` omits `adjustment`!**) |
| **Daily Entry Client Historical RT Clamp** | Client `DailyEntryShell` | `daily-entry-shell.tsx:906` | `previous`, `delta` | `newPrev = Math.max(0, r.previous + delta)` | `tx.transaction_date < D` via Realtime | Clamped `previous` (`>=0`, diverges from server!) |
| **Server Issue / Transfer Stock Check** | Server `daily-entry.ts` & RPCs | `daily-entry.ts:680-715,890-905,1346-1380`; `validate_needle_floor_stock_after_delta` | All types `OPENING/RECEIVE/TRANSFER_IN/ADJUSTMENT_IN` minus `ISSUE/TRANSFER_OUT/ADJUSTMENT_OUT` | `availableStock` up to `D`, requiring `availableStock >= qty`; RPC also enforces future-date cumulative stock never dips `< 0` | Cell save `<= D`; RPC checks future `>= D` too! | Validation error or allow |
| **Daily Report Stock & Carry Forward** | Report `daily-report-service.ts` | `daily-report-service.ts:640-750` | Same 7 tx types (`OPENING..ADJUSTMENT_OUT`) | `prev += tx` (`< D`), `dayNet` (`=== D`), `present = prev + rcvd + adjIn + trfIn - dvld - adjOut - trfOut`. Carry-forward rows when no tx on `D` keep prior closing | `< D` and `=== D` | `DailyReportRow` (`req_no` tx→sheet fallback) |
| **Monthly Report Stock** | Report `monthly-report-service.ts` | `monthly-report-service.ts:138-165, 380-480` | Same 7 tx types (`OPENING..ADJUSTMENT_OUT`), `bnr` summed across month | `previous = closing(< monthStart)`, `present = previous + received + trfIn + adjIn - delivery - trfOut - adjOut`. Current month caps `endDate = today` | `< monthStart`, `[monthStart, endDate]` | `MonthlyReportRow` (omits `req_no` & `unit_price`) |
| **Dashboard KPIs & Charts** | `dashboard-data-service.ts` | `dashboard-data-service.ts:260-440` | Delegates snapshot KPIs to `getBatchDailyReportData()` / `getBatchMonthlyReportData()`, **EXCEPT** 12-month trend! | `monthTrendPoints` (`lines 364-405`): iterates **ALL floor txs** without `assignedItems`, uses **`monthEnd` (future end of month!)** for current month, and clamps **`Math.max(0, bBalance)`** per category! | `tx <= monthEnd` | Dashboard Trend vs Monthly Report diverge! |
| **Digital Display Calculations** | `display-data-service.ts` | `display-data-service.ts:100-675` | Delegates Daily & Monthly stocks to `getBatchDailyReportData` / `getBatchMonthlyReportData`; transfers via `computeDeduplicatedDailyTransfers` | Same underlying report services; deduplicates outbound transfers by `transfer_group_id` or fallback key | `Asia/Dhaka` business date | TV Display payloads |
| **IndexedDB Offline Sync & Calc** | `daily-entry.ts:1680-1930` & `daily-entry-db.ts:1688-1810` | Same `7` tx types on server snapshot generator (`1847-1925`), **BUT** client `resolveDayValues()` (`daily-entry-db.ts:1716-1790`) drops `adjustment_in`/`adjustment_out`! | `present = prev + rcvd + trfIn - dvld - trfOut` (and `1743-1769` movements fallback omits `ADJUSTMENT_IN`/`OUT` too!) | Rolling 30-day `[D-30, D]` | `CachedNeedleSheetResult` |

---

## 18. Cross-Module Stock Calculation Consistency

| Stock Metric | Daily Entry (Server) | Daily Entry (Client / IDB) | Daily Report | Monthly Report | Dashboard Trend | Floor Transfer RPC | Consistency Verdict |
|---|---|---|---|---|---|---|---|
| Includes `OPENING` in prior balance | Yes | Yes (in server baseline) | Yes | Yes | Yes | Yes | **Consistent** |
| Includes `TRANSFER_IN` / `TRANSFER_OUT` in `received` / `delivery` vs separate? | Separate fields, both summed into `present` | Separate fields, both summed into `present` | Summed into `present` (check report display) | Summed into `present` | Summed into `present` | Validated on `validate_needle_floor_stock_after_delta` | **Consistent** |
| Includes `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` | **Yes** (`daily-entry.ts:487`) | **NO (`STOCK-001`)** — client UI & IDB `resolveDayValues()` drop adjustments! | **Yes** | **Yes** | **Yes** | **Yes** | **DIVERGENT (`STOCK-001`)** — `0` live adj rows today |
| Clamps negative `previous` or balance at `0` | **No** (can show negative if invalid data existed) | **Yes on RT delta (`daily-entry-shell.tsx:906`)** | **No** | **No** | **Yes on 12-mo trend (`Math.max(0, bBalance)`)** | **No** (blocks future negative stock!) | **DIVERGENT** |
| Filters transactions by active floor `assignedItems` | **Yes** (`in('needle_item_id', assignedItemIds)`) | **Yes** | **Yes** | **Yes** | **NO in 12-month trend (`dashboard-data-service.ts:364`)** | N/A (single item) | **DIVERGENT (`REPORT-001`)** |
| Current-month end date cutoff | Selected date `D` | Selected date `D` | Selected date `D` | `today` (local server Date!) | **`monthEnd` (`2026-12-31` in Dec!)** + UTC/local `today` drift | Future-aware (`>= date`) | **DIVERGENT (`REPORT-001`, `DATE-001`)** |

---

## 19. Daily Entry Integrity Findings

Tracing all 15 lifecycle stages in `daily-entry-shell.tsx` (`1,810` lines) + `daily-entry.ts` (`1,958` lines):
1. **Sheet Load (`loadSheetData`):** Fetches server sheet (`getDailyEntrySheetAction`), which triggers `SCHEMA-001` (`400` on `needle_daily_sheets.req_no`), forcing `sheetId = null` and `sheetStatus = 'draft'`.
2. **Client-Side Issue Cap Bypass Risk (`RENDER-002` / Concurrency):** `handleCellChange` saves optimistically to IndexedDB (`drafts` + `pending_queue`) before network confirmation. If a user is online, debounced saves or manual sync call `saveDailyEntryCellAction()` / `batchSyncDailyEntryAction()`.
3. **Reconnect & Multi-Tab Races (`daily-entry-shell.tsx:311-334`):** Multiple listeners (`window.addEventListener('online')`, `focus`, `visibilitychange`, plus `30s` `retryInterval`) trigger `drainPendingQueue()`. Although `drainAllUserPendingOps` sets `status='syncing'`, `recoverStuckSyncingOps()` resets syncing items older than threshold, and idempotency checks in `daily-entry.ts:1332` (`batchSyncDailyEntryAction`) happen **before** transaction insert/stock fetch without an atomic DB claim. Two overlapping calls before first commit can both read pre-write stock and pass validation. While `uq_idx_*_client_op_id` blocks duplicate `INSERT` retries on `client_operation_id`, on **updates** (`same date + needle_item_id + transaction_type` row already exists) `batchSyncDailyEntryAction` overwrites the existing row's `quantity` and `client_operation_id` directly—so two concurrent updates (`qty=5` then stale retry `qty=3`) suffer **Last-Write-Wins** overwrite without an optimistic version/timestamp check.
4. **Future-Stock Invariant Gap in Direct Cell Saves vs Transfers:** `transfer_needle_stock_atomic` / `edit_needle_floor_transfer_atomic` verify that backdated edits do not push **any future date (`>= transfer_date`)** negative (`validate_needle_floor_stock_after_delta`). In contrast, `saveDailyEntryCellAction()` (`daily-entry.ts:676`) and `batchSyncDailyEntryAction()` (`daily-entry.ts:1343`) ONLY check `lte('transaction_date', params.date)`! Thus **increasing a backdated `delivery` (`ISSUE`) or decreasing a backdated `received` (`RECEIVE`) on an earlier day can silently drive subsequent days' `present` stock negative!**
5. **Requisition Number Update Swallowing:** Editing `req_no` returns `{ success: true }` even when `needle_daily_sheets` and fallback updates fail (`ERROR-001`).

---

## 20. Floor Transfer Integrity Findings

Inspecting `src/app/actions/floor-transfers.ts` (`862` lines), `src/lib/transfers/transfer-helpers.ts`, `daily-entry.ts:810-990`, and `20261111000000_floor_transfer_management.sql`:
1. **Atomic Database Execution (Strong Design):** Creating, editing, and deleting transfers execute inside PostgreSQL `PL/pgSQL` RPCs (`transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic`) which lock paired rows (`resolve_needle_transfer_pair_locked` `FOR UPDATE`), enforce `from_floor_id <> to_floor_id`, verify future-date non-negative stock across all affected floors/items via `validate_needle_floor_stock_after_delta`, and log snapshots to `needle_floor_transfer_history`.
2. **Audit Verification of Live Transfer Data (`2026-12-15T05:22Z`):**
   - `TRANSFER_OUT = 0` and `TRANSFER_IN = 0` across all 3 transaction tables (`6` `HEAD` checks).
   - `needle_floor_transfer_history` contains exactly **`1` row** (`category: RUNNING`, `status: 'cancelled'`, `transfer_date: 2026-11-10`, `quantity: 50`), proving a transfer was created and later cleanly cancelled without leaving orphaned `TRANSFER_OUT`/`TRANSFER_IN` rows.
3. **Identified Code-Level Transfer Vulnerabilities:**
   - **Pre-Check in `daily-entry.ts:886` Unpaginated:** Before calling `transfer_needle_stock_atomic`, TS runs an unpaginated `.select()` on `tables.transactions` (`886`); if `>1,000` item rows ever accrue, pre-validation diverges from the RPC (`COUNT`/`SUM` in Postgres has no 1,000-row cap).
   - **Offline Transfer Reconciliation Blocked by `SCHEMA-001` (`SUSP-004` / `SCHEMA-001`):** `reconcileAfterTransferMutation()` triggers incremental `getOfflineStockHistorySyncAction()`, which crashes at `daily-entry.ts:1724` due to missing `needle_daily_sheets.req_no`. Thus IndexedDB caches on devices offline or open to Daily Entry cannot reconcile transfer edits/deletes via that sync path until `SCHEMA-001` is fixed.
   - **Fallback Query in `floor-transfers.ts:192` Unpaginated:** When `edit_needle_floor_transfer_atomic` is missing/fallback triggers (`validateTransferBalanceFallback`), line `192` reads transaction history unpaginated.

---

## 21. Daily Report Consistency Findings

Inspecting `src/lib/reports/daily-report-service.ts` and `src/app/actions/reports.ts`:
- Uses shared `fetchAllRowsPaginated` (`pageSize = 500`, `.order('id')`), so historical ledger scans above `1,000` rows **are properly paginated**.
- **`SCHEMA-001` Operator Attribution Defect (`getDailyReportData()` only):** Single-floor `getDailyReportData()` (`daily-report-service.ts:185-202`) checks `if (sheetId)` where `sheetId` comes from `getDailyEntrySheetAction()`. Because `getDailyEntrySheetAction()` fails with `42703` (`needle_daily_sheets.req_no`) and returns **`sheetId = null`**, `getDailyReportData()` skips looking up `needle_daily_sheets` and displays the **logged-in viewer's profile name (`actor.profile.name`)** instead of the original operator. *(By contrast, `getBatchDailyReportData()` at `506` omits `req_no` from `.select()` and correctly joins `profiles` for operator names.)*
- **`REPORT-002` Missing `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` Column Visibility:** Calculations include adjustments in stock math, while Daily Report UI/PDF/Excel columns only display `PREVIOUS`, `RECEIVED`, `REQ`, `DELIVERY`, `PRESENT BALANCE`, `BNR` (folding transfers/adjustments silently into net balances or notes if unmapped in UI columns). Note: keeping approved column layout unchanged is a mandatory requirement.
- **Requisition Number Resolution:** Properly prefers transaction-level `req_no` (`RECEIVE` row) over sheet-level `req_no`, preserving requisition visibility for rows with transaction `req_no` despite `SCHEMA-001`.

---

## 22. Monthly Report Consistency Findings

Inspecting `src/lib/reports/monthly-report-service.ts` (`560+` lines) and `src/app/actions/reports.ts:445-661`:
- **Pagination:** Properly uses `fetchAllRowsPaginated` (`pageSize = 500`, `.order('id')`).
- **Functional Requirements Compliance:**
  - `previous` accurately reflects closing stock prior to `monthStart` (`tx.transaction_date < monthStart`).
  - Current-month reports cap `endDate` at `today` (`monthly-report-service.ts:149`), preventing future-dated rows (if any) from inflating current-month movements.
  - Approved omission of `REQ` and `UNIT PRICE` columns is preserved across web (`monthly-balance-table.tsx`), Excel (`excel-monthly-report.ts`), and PDF (`pdf-monthly-generator.ts`).
  - Regular Needle terminology is preserved.
- **`DATE-001` Defect in `getMonthBoundaries` (`monthly-report-service.ts:149`):** Computes `now = new Date()` using local Node runtime timezone (`getFullYear()`, `getMonth()`, `getDate()`) instead of explicit `Asia/Dhaka` (`UTC+06:00`). On Vercel (`UTC`), between `00:00` and `05:59` BST, `getMonthBoundaries` treats current-month cutoff as **yesterday**, omitting today's `00:00–05:59 BST` entries from "Current Month" reports!

---

## 23. Report Studio and Export Consistency

Cross-checking `excel-present-balance.ts`, `excel-summary-sheet.ts`, `excel-monthly-report.ts`, `excel-stock-report.ts`, `pdf-generator.ts`, `pdf-multi-generator.ts`, `pdf-monthly-generator.ts`, and `/api/reports/*/route.ts`:
- **Data Source Parity:** All Report Studio & batch Excel/PDF exports consume `getBatchDailyReportData()` / `getBatchMonthlyReportData()`, so arithmetic totals (`summary.totalPrevious`, `totalReceived`, `totalDelivery`, `totalPresent`, `totalBnr`) match the web UI.
- **Excel Formulas:** `excel-present-balance.ts:292-318` writes live `SUM()` formulas with cached `.result` matching TS `summary`, ensuring Excel recalculation matches display.
- **Missing Unit Price Silent Default (`PRICE-001`):** `excel-stock-report.ts:114,184` computes valuation as `const price = item.unit_price_usd ?? 0`. Live `HEAD` check reveals **`59` of `359` normal needle items (`16.43%`) have `unit_price_usd IS NULL`** in production, causing stock valuation spreadsheets to silently under-value inventory unless null prices are flagged/populated.
- **Export Route UTC Defaulting (`DATE-001`):** All 4 daily Excel API routes (`present-balance-excel`, `regular-closing-stock-excel`, `regular-daily-stock-excel`, `stock-excel`) default missing `?date=` using `new Date().toISOString().slice(0, 10)` (**UTC**), mismatching `Asia/Dhaka` users during `00:00–05:59 BST`.

---

## 24. Dashboard and Digital Display Calculation Parity

Inspecting `src/lib/dashboard/dashboard-data-service.ts` (`542` lines), `dashboard-aggregations.ts` (`397` lines), `display-data-service.ts` (`680` lines), and `display-settings.ts` (`334` lines):

### Consolidation Feasibility & Parity Matrix

| Scan / Consumer | Purpose | Required Fields & Filters | Required Date Scope | Shareable With | Confirmed Inconsistency |
|---|---|---|---|---|---|
| `getBatchDailyReportData` (`daily-report-service.ts`) | Dashboard KPIs, Daily Stock, Report Studio, Digital Display Daily Slides | `items`, `assignments`, `sheets`, all 3 tx tables (`lte(date)`), `bnr` (`eq(date)`) | `< D` and `=== D` | Dashboard, Daily Report, Digital Display | Sets `sheetInfo.req_no = null` at `523` (transaction `req_no` preserved) |
| `getBatchMonthlyReportData` (`monthly-report-service.ts`) | Monthly Reports, Dashboard Monthly Movement, Digital Display Monthly Slides | `items`, `assignments`, all 3 tx tables (`lte(endDate)`), `bnr` | `< monthStart` and `[monthStart, today]` | Dashboard, Monthly Report, Digital Display | Local `new Date()` `today` cutoff (`DATE-001`) |
| `dashboard-data-service.ts:283,295,307` (`12-Month Trend`) | Re-scans `needle_running/new/idle_transactions` **a second time** after reports | `needle_item_id, floor_id, quantity, transaction_type, transaction_date` (`lte(maxTxCutoff)`) | Full history up to **`monthEnd`** (all 12 months) | **100% Shareable** with a single pre-loaded transaction fetch | **`REPORT-001`**: No `assignedItems` filter + `Math.max(0, bBalance)` clamp + `monthEnd` (`Dec 31`) instead of `today` |
| `dashboard-aggregations.ts:323-360` (`extractNonMovingItems`) | Top slow/non-moving items card (`> 60 days`) | Derived from preloaded tx rows + report rows | `today - 60 days` | Already derived, **except date math bug** | **`DATE-001`**: Mixes `new Date('YYYY-MM-DD')` (UTC) + `.setDate(getDate()-60)` (local) + `.toISOString().slice(0,10)` (UTC)! |
| `loadDigitalDisplayData()` (`display-data-service.ts`) | TV polling every `60s` (`95` Supabase requests/tick measured in `PHASE_0.1`!) | `system_settings` + `floors` + `getBatchDailyReportData` + `getBatchMonthlyReportData` + deduplicated transfers + organogram | `getDhakaBusinessDateParts()` (**Explicit `Asia/Dhaka`!**) | Dashboard single-pass cache | Digital Display uses explicit **`Asia/Dhaka`**, whereas Dashboard uses **UTC `toISOString()`**! Between `00:00–05:59 BST`, **TV Display shows Today while Dashboard defaults to Yesterday!** |
| `computeDeduplicatedDailyTransfers` (`display-data-service.ts:257-282`) | Daily Transfer summary screen on Digital Display | `TRANSFER_OUT`, `TRANSFER_IN` on `businessDate` | `=== businessDate` | Can read from single-pass transaction dataset | Clean deduplication via `transfer_group_id` or fallback key |


---

## 25. Date Boundary and Timezone Findings (`DATE-001`)

The operational factory timezone is **Asia/Dhaka (`UTC+06:00`, no DST)**. The repository exhibits **three mutually inconsistent date-resolution patterns**:

| Mechanism | Source Locations | Timezone Used | Failure Window (`Asia/Dhaka`) |
|---|---|---|---|
| **Explicit `Asia/Dhaka` Formatting** | `src/lib/digital-display/display-settings.ts:304` (`getDhakaBusinessDateParts`, `Intl.DateTimeFormat(..., { timeZone: 'Asia/Dhaka' })`) | `Asia/Dhaka (UTC+06:00)` | **None** (authoritative factory date) |
| **UTC `.toISOString().slice(0, 10)`** | `src/app/(protected)/dashboard/page.tsx:22`, `dashboard-client.tsx:61,82`, `regular-report-client.tsx:60`, `src/app/api/reports/{present-balance,regular-closing-stock,regular-daily-stock,stock}-excel/route.ts`, `daily-entry.ts:48`, `pdf-multi-generator.ts:504` | **UTC (`+00:00`)** | **`00:00–05:59 BST`**: defaults to **yesterday's date** (`-6h` lag) |
| **Runtime-Local `new Date()` Getters / Mixed UTC+Local Arithmetic** | `monthly-report-service.ts:149` (`getFullYear/Month/Date()`), `daily-entry.ts:1519` (`new Date(`${startDate}T00:00:00`)`), `dashboard-aggregations.ts:323-326` (`new Date('YYYY-MM-DD')` UTC midnight + `.setDate(getDate() - 60)` local + `.toISOString().slice(0,10)` UTC) | **UTC on Vercel; Local on dev machines; Mixed in browser** | **`00:00–05:59 BST` on Vercel** + potential off-by-1 day on western client timezones (`getDate()` after UTC midnight parse) |

### Boundary Test Vectors (Required in Future Regression Suite)

| Test Case | Dhaka Local Input (`UTC+06:00`) | Equivalent UTC | Expected Behavior | Current Buggy Path |
|---|---|---|---|---|
| **Midnight Rollover** | `2026-12-15 00:15:00` | `2026-12-14 18:15:00Z` | Active business date = `2026-12-15` across Dashboard, Display, Exports | Dashboard (`page.tsx:22`) & Daily Excel routes default to `2026-12-14`; Digital Display uses `2026-12-15`! |
| **First / Last Day of Month** | `2026-12-01 02:00:00` | `2026-11-30 20:00:00Z` | Current month = `2026-12` (`[2026-12-01, 2026-12-01]`) | `monthly-report-service.ts:149` sees Nov 30 UTC on Vercel -> wrong month cutoff! |
| **Dec 31 / Jan 1 Year Turn** | `2027-01-01 01:00:00` | `2026-12-31 19:00:00Z` | Year = `2027`, Date = `2027-01-01` | UTC defaults resolve to `2026-12-31` |
| **Leap Year Cutoff** | `2028-02-29` → `2028-03-01 00:30` | `2028-02-29 18:30:00Z` | Rolling window `-60d` and `-30d` valid without skips | `getDatesInRange` (`daily-entry.ts:1519`) local DST-free ok, `extractNonMovingItems` mixes UTC/local |
| **Backdated Entry Save** | Edit `2026-12-10` on `2026-12-15` | Same DATE `'2026-12-10'` | Must validate cumulative stock through `2026-12-15`, not just `<= 2026-12-10` | `saveDailyEntryCellAction` checks only `<= 2026-12-10`! |
| **Offline Sync After Midnight** | Draft saved `2026-12-14 23:45 BST`, synced `2026-12-15 00:30 BST` | Syncs at `18:30Z` | Operation preserves `op.entry_date = '2026-12-14'` | Preserved cleanly (`PendingSyncOperation.entry_date` carried explicitly) |

---

## 26. Historical Transaction Modification Analysis

Transactions are stored as `DATE` ledgers **without closed-period locks** (`sheets_non_draft = 0` live). Any backdated `RECEIVE`, `ISSUE`, `ADJUSTMENT_*`, or `TRANSFER_*` edit alters **every subsequent day's opening/previous balance** for `(floor_id, needle_item_id, category)`.

Currently, the application only maintains localized mutation awareness in IndexedDB:
- On Daily Entry Realtime `postgres_changes` (`daily-entry-shell.tsx:895-920`), historical edits (`payloadDate < selectedDate`) shift in-memory `previous` using delta math (`Math.max(0, r.previous + delta)`), leaving `daily_stock_snapshots` on other floors/dates in IndexedDB un-recomputed until the next online `getOfflineStockHistorySyncAction()` — which **currently crashes in production (`SCHEMA-001`)**.
- Server-side `saveDailyEntryCellAction` and `batchSyncDailyEntryAction` **never revalidate future dates (`> params.date`)** for negative closing balance cascades.

---

## 27. Cache Invalidation Dependency Matrix

| Historical Modification | Directly Affected DB Data | Later Affected Dates | Affected Reports & Views | Affected Local Caches (IndexedDB) | Required Future Invalidation (for Phase 0B) |
|---|---|---|---|---|---|
| **Backdated `RECEIVE` / `ISSUE` / `ADJUSTMENT_*`** | `needle_*_transactions` row (`date = T`) | `[T, today]` `previous` & `present` for `(floor, cat, item)` | Daily Reports (`>= T`), Monthly Report (month of `T` + all future months), Dashboard KPIs & 12-mo Trend, Digital Display | `stock_movements_cache`, `daily_stock_snapshots` (`>= T`), `sheet_snapshots_cache` (`>= T`) | Recompute/invalidate snapshots `[T, today]` + targeted Realtime/SSE cursor bump per `(floor, cat)` |
| **Backdated Transfer Create / Edit / Delete** | Paired `TRANSFER_OUT` / `TRANSFER_IN` + `needle_floor_transfer_history` | `[T, today]` on **both** `from_floor_id` and `to_floor_id` | Daily & Monthly Reports (2 floors), Dashboard, Digital Display Transfer Screen & Stock Slides | `daily_stock_snapshots` & `stock_movements_cache` on **both** floors (note: user without `from_floor` permission may view `to_floor`!) | Dual-floor snapshot invalidation `[T, today]` |
| **Historical `req_no` Change** | `needle_*_transactions.req_no` or `needle_daily_sheets.req_no` | Date `T` only | Daily Report (`REQ` column), Excel/PDF Daily Balance | `daily_sheet_headers_cache`, `daily_stock_snapshots` (`T`), `sheet_snapshots_cache` (`T`) | Single-day header/row metadata update |
| **Needle Floor Assignment Toggle** | `normal_needle_floor_assignments` / `idle_needle_floor_assignments` | Any open view of `floor` | Daily Entry row list, Daily/Monthly Reports, Dashboard Trend (if aligned) | `floor_assignments_cache`, `master_cache_meta`, `stock_cache_coverage` | Refresh `master_cache_meta` version + incremental assignment delta |
| **Needle Master Edit (`item_code`, `unit_price_usd`, `active`)** | `normal_needle_items` / `idle_needle_items` | All dates displaying item metadata or valuation | Daily/Monthly/Valuation Excel & PDF | `normal_master_cache` / `idle_master_cache`, cached `sheet_snapshots_cache` | Master version increment / delta upsert |

---

## 28. IndexedDB and Offline Stock Integrity

Verified [`src/lib/offline/daily-entry-db.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts) lines `1–2309`:
- **Database:** `mcd_erp_daily_entry_v1` | **Schema Version:** `5` | **Object Stores:** **`12` verified** (`drafts`, `pending_queue`, `normal_master_cache`, `idle_master_cache`, `floor_assignments_cache`, `sheet_snapshots_cache`, `master_cache_meta`, `stock_baselines_cache`, `stock_movements_cache`, `daily_sheet_headers_cache`, `stock_cache_coverage`, `daily_stock_snapshots`).

| Offline Integrity Finding / Behavior | Exact Code Location | Risk Assessment |
|---|---|---|
| **Offline `resolveDayValues()` Drops Adjustments (`STOCK-001`)** | `daily-entry-db.ts:1716-1790` (lines `1716-1725` & `1746-1769`) | Server creates `adjustment_in`/`adjustment_out` fields on `DailyStockSnapshotRecord` (`daily-entry.ts:1919-1920`), **but `getCachedNeedleSheet()` never reads them**! Offline `present` omits adjustments (`0` live adjustment rows today; latent `P1` defect). |
| **Offline Sync Blocked by `SCHEMA-001`** | `daily-entry.ts:1724` (`getOfflineStockHistorySyncAction`) | Selecting `needle_daily_sheets.req_no` fails (`42703`) inside `fetchAllRowsPaginated`, preventing `stock_baselines_cache`, `daily_stock_snapshots`, and `stock_cache_coverage` from populating in production! Consequently, opening unvisited offline dates returns `status: 'coverage_incomplete'` (`'—'`) instead of calculated stock. |
| **Pending Queue User & Safety Guard (`Good`)** | `daily-entry-db.ts:178-390`, `getCachedNeedleSheet:1384-1391` | `PendingSyncOperation` carries `user_id` & `client_operation_id`; `meta.authorized_floor_ids` restricts cached reads to the logged-in user's floors. **However**, `normal_master_cache`, `idle_master_cache`, and `floor_assignments_cache` are shared per origin without user partitioning (`clearStaleMasterCacheForUser` only triggers if called on user switch; shared workstation security review deferred to **Phase 0C** / **Phase 0A**). |
| **Non-Atomic `openDB` Per Call + Multiple Stores Read** | `daily-entry-db.ts:56, 1344` | Opens and closes `IDBDatabase` on every read/write (`12` stores opened for `getCachedNeedleSheet`), slightly increasing latency on low-end Android phones (addressed cleanly in Phase 0A/0B). |
| **Coverage `record_count` Overcounting on Incremental Sync** | `daily-entry-db.ts:1296-1298` | `finalRecordCount = (existing.record_count || 0) + snapCount` adds overwritten snapshot counts cumulatively rather than replacing unique count (cosmetic metadata bug). |

---

## 29. Error Handling and False Success Findings (`ERROR-001`)

Verified systematically across server actions and client components (`steps/206/output.txt` + targeted reads):

| Severity | Source Location | Defective Pattern | Impact / False Success Risk |
|---|---|---|---|
| **P1 (Confirmed)** | `src/app/actions/daily-entry.ts:1028, 1049` (`updateSheetRequisitionNoAction`) | Awaits `.from('needle_daily_sheets').update({ req_no })` and `.from('needle_new_transactions').update({ req_no })` **without checking `{ error }`** (`42703` occurs on every call in live production!). Returns `{ success: true }`. | User receives confirmation toast ("Saved") while DB sheet requisition write **100% failed**! |
| **P1 (Confirmed)** | `src/app/actions/daily-entry.ts:1107, 1114, 1122` (`updateRowRequisitionNoAction`) | Discards `{ error }` on transaction fallback `INSERT` (`1107`, `1114`) and `UPDATE` (`1122`). | Silent failure returning `{ success: true }` to UI. |
| **P1 (Confirmed)** | `src/app/actions/daily-entry.ts:375-378` (`getDailyEntrySheetAction`) | Conditionally skips error handling allowing `42703` on `needle_daily_sheets.req_no` to resolve `sheetData = null`, returning `sheetStatus: 'draft'` and `sheetId: null`. | Masks missing column as an unsaved draft sheet; could unlock `'submitted'` sheets if status changes existed (`0` non-draft sheets live today). |
| **P1 (Confirmed)** | `src/app/actions/daily-entry.ts:727, 730, 741, 751` (`saveDailyEntryCellAction`) & `1400, 1403, 1414, 1425, 1439` (`batchSyncDailyEntryAction`) | Multiple `.update()` / `.insert()` ledger mutations and fallback `catch {}` blocks discard `{ error }` (e.g., updating existing day row's `quantity` returns `{ success: true }` even if PostgreSQL rejects the update!). | Potential silent data loss on transient DB errors / constraint violations during cell save or offline queue drain (queue item gets **removed from IndexedDB** as `"confirmed"` despite DB failure!). |
| **P2** | `src/app/actions/needle.ts:383, 447, 475-476` | Empty `catch {}` blocks & unchecked `.delete()`/`.insert()` in `bulkSetNeedleFloorsAction` fallback. | Partial assignment loss if RPC fails and fallback insert silently errors. |
| **P2** | `src/components/needle/daily-entry/daily-entry-shell.tsx` (`~20` `.catch(() => {})` calls) | Swallows IndexedDB snapshot/draft/master persistence failures (`257, 409, 694, 862, 923, 1085, 1644`). | User may believe device is offline-cached when IDB quota/write failed (important for `10–20 KBps` PWA readiness). |

---

## 30. Database Constraints and Relationship Integrity

Cross-referencing all `32` migrations, live OpenAPI schema, and `15` live integrity `HEAD` checks:

| Constraint Category | Existing Database Enforcement | Verified Live State (`2026-12-15`) | Identified Gaps |
|---|---|---|---|
| **Non-Negative Single-Row Quantity** | `CHECK (quantity >= 0)` on `needle_*_transactions`, `needle_bnr_records`; `CHECK (quantity > 0)` on `needle_floor_transfer_history` | **`0`** negative quantity rows across all 3 tx tables (`running_neg_qty=0`, `new_neg_qty=0`, `idle_neg_qty=0`) | Single-row check cannot prevent cumulative negative floor stock across sequential `ISSUE` rows. |
| **Valid Transaction Types & Categories** | `CHECK transaction_type IN ('OPENING','RECEIVE','ISSUE','TRANSFER_IN','TRANSFER_OUT','ADJUSTMENT_IN','ADJUSTMENT_OUT')`; `CHECK category IN ('NEW','RUNNING','IDLE')` | Consistent across all 3 tables | Note TS `transfer-helpers.ts:87-99` also switches on unused `'RECEIPT'`, `'PRODUCTION_IN'`, `'DELIVERY'` labels (not permitted by DB `CHECK`). |
| **Sheet Uniqueness** | `UNIQUE(entry_date, floor_id, category)` on `needle_daily_sheets` | `1,066` sheets; `0` non-draft | Live DB triggers **`23505` conflict** on every existing-date save because `SCHEMA-001` causes initial `SELECT` (`req_no`) to fail and branch into `INSERT`. |
| **Assignment Uniqueness** | `UNIQUE(needle_item_id, floor_id, entry_type)` on `normal_needle_floor_assignments`; `UNIQUE(needle_item_id, floor_id)` on `idle_*` | `427` running + `216` new (`=643` total); `65` idle | **Matching & clean.** |
| **Idempotency Uniqueness** | Partial unique index `uq_idx_*_client_op_id` `WHERE client_operation_id IS NOT NULL` on all 3 tx tables + `needle_bnr_records` | Applied live (`6,868` running + `2,121` new + `287` idle + `660` BNR rows populated with `client_operation_id`; `363` `OPENING` running rows have `NULL`) | **Strong protection on INSERT retries**, but does not protect concurrent `UPDATE` overwrites on existing date rows (`client_operation_id` is overwritten on the same row!). |
| **Concurrent Duplicate `(date, floor, item, type)` Prevention** | **NONE** for `(transaction_date, floor_id, needle_item_id, transaction_type)` on transaction tables | Unchecked via REST without `GROUP BY` (see Manual SQL Guide Section 43) | Two concurrent `INSERT`s with different `client_operation_id`s (e.g., two devices or offline queue + online edit) can insert duplicate `RECEIVE`/`ISSUE` rows for the same day/item! `getDailyEntrySheetAction` sums both, whereas `saveDailyEntryCellAction` uses `.maybeSingle()` or updates only the first! |

---

## 31. Concurrency and Transaction Consistency (`CONCURRENCY-001`)

| Operation Path | Locking / Atomicity Mechanism | Race Vulnerability Assessment |
|---|---|---|
| **Floor Transfer Create / Edit / Delete** | `PL/pgSQL` RPCs (`transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic`) | **Strong.** Uses `FOR UPDATE` row locks (`resolve_needle_transfer_pair_locked`), atomic dual-floor writes, and future cumulative stock checks (`validate_needle_floor_stock_after_delta`). *(Pre-check in `daily-entry.ts:886` is unpaginated, but the authoritative DB RPC prevents negative commits.)* |
| **Daily Entry Single Cell & Batch Sync (`RECEIVE` / `ISSUE`)** | Read-then-write in TypeScript (`getAdminClient()`), NO PostgreSQL transaction lock or `FOR UPDATE` | **Vulnerable (`CONCURRENCY-001`):** **(1) Double-Spend Delivery:** Two operators (or overlapping `focus` + `online` drain tabs) reading the same available stock pass TS `availableStock >= qty` simultaneously and commit cumulative `ISSUE > availableStock`. **(2) Update Lost-Update:** Rapid edits (`qty=10` then `qty=6`) across slow `10–20 KBps` retries with no `updated_at` / version check overwrite newer server values. **(3) Future Stock Regression:** No check against dates `> params.date`. |
| **Offline Queue Drain (`daily-entry-shell.tsx`)** | `window.online` + `focus` + `visibilitychange` + `30s` timer calling `drainPendingQueue()` | Multiple triggers close together can fire overlapping `batchSyncDailyEntryAction()` calls before IDB marks `status='syncing'` across async microtasks/tabs (`RENDER-002` / `SYNC-001`). |

---

## 32. Database Index and Query Performance Review

Static extraction from `32` migrations found **74 `CREATE INDEX` statements** covering core foreign keys and date lookups. Note: exact live index usage statistics (`pg_stat_user_indexes` / unused index bloat) require SQL Editor access (Section 43).

### Critical Query Patterns vs Migration Index Coverage

| Table & Query Pattern | Existing Migration Index | Coverage Assessment & Optimization Note |
|---|---|---|
| `needle_*_transactions`: `.eq('floor_id', f).in('needle_item_id', ids).lte('transaction_date', d)` & Dashboard/Report `.in('floor_id', ...).lte('transaction_date', d)` | `idx_nrt_floor_date (floor_id, transaction_date)` (+ `nnt`, `nit`) & single-col `(needle_item_id)` | **Good** for date scans; however **NO composite `(floor_id, needle_item_id, transaction_date)` index** exists for single-item stock validation (`saveDailyEntryCellAction:676`, `validate_needle_floor_stock_after_delta`), forcing extra heap/bitmap filtering on `(floor_id, needle_item_id)`. |
| `fetchAllRowsPaginated` across `daily-report-service`, `monthly-report-service`, `dashboard-data-service`: `.in('floor_id', ...).lte('transaction_date', d).order('id', ascending: true)` | Primary Key `id` (`btree(id)`), `idx_*_floor_date (floor_id, transaction_date)` | **Suboptimal Pagination Scan (`BL-041`):** Ordering by random UUID `id` while filtering `(floor_id, transaction_date)` cannot walk the `(floor_id, transaction_date)` index in `id` order — Postgres must gather matching rows and perform a `Sort` step on every single `500`-row `.range()` page (`15` full sort passes on `7,231` rows!). |
| `needle_daily_sheets`: `(entry_date, floor_id, category)` | `UNIQUE(entry_date, floor_id, category)` + `idx_nds_date_floor_cat` | **Redundant duplicate index** on identical column order (PK/unique constraint already creates a unique B-tree index!). |
| `system_settings`: `.eq('setting_key', ...)` | `UNIQUE(setting_key)` + `idx_system_settings_key (setting_key)` | **Redundant duplicate B-tree index** on `setting_key`. |
| `normal_needle_floor_assignments`: `.eq('floor_id', ...).eq('entry_type', ...)` | `idx_normal_needle_floor_assignments_floor (floor_id)`, `idx_nnfa_entry_type (entry_type)`, `idx_nnfa_item_entry (needle_item_id, entry_type)` | Partial/composite `(floor_id, entry_type)` helpful at scale (`643` rows tiny today). |

---

## 33. Independent Stock Calculation Verification

Phase 0D performed **`74` strictly read-only HTTP metadata checks** against production PostgREST (`59` in `inspect_phase0d_db.mjs` + `15` in `inspect_phase0d_integrity.mjs`, zero row payloads downloaded for transactions, `0` mutations):

| Verification Query (`HEAD count=exact`) | Observed Result | Integrity Conclusion |
|---|---|---|
| All `16` floors × `3` categories (`48` `HEAD`s) | Sum `running=7,231`, `new=2,306`, `idle=349`; **Max single slice = `693`** (`FL-I`) | **`0` floors > `1,000`**; `10` floors in Monitor (`508–693`). |
| `TRANSFER_OUT` / `TRANSFER_IN` counts across 3 tables (`6` `HEAD`s) + `needle_floor_transfer_history` (`1` `GET`) | All `0` active transfer ledger rows; `1` `cancelled` history row (`RUNNING`, `2026-11-10`, `qty=50`) | Zero orphaned active transfer pairs in live database. |
| Negative quantity check (`quantity=lt.0`, `3` `HEAD`s) | `running=0`, `new=0`, `idle=0` | `CHECK (quantity >= 0)` holds cleanly across all `9,886` ledger rows. |
| `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` count (`3` `HEAD`s) | `running=0`, `new=0`, `idle=0` | Confirms latent **`STOCK-001` has caused `0` live discrepancies so far**! |
| `OPENING` count on `running` (`1` `HEAD`) + `client_operation_id=not.is.null` (`4` `HEAD`s) | `OPENING=363`; `running client_op=6,868` (`6,868 + 363 = 7,231` exact match!); `new=2,121/2,306`; `idle=287/349`; `bnr=660/660` | Proves `20261025080000_daily_entry_idempotency.sql` is applied and actively deduplicating online/offline writes. |
| `needle_daily_sheets` (`status=neq.draft`, `1` `HEAD` + `?select=req_no`, `1` `HEAD`) | `non_draft = 0` (`1,066` all `'draft'`); `?select=req_no` returns **HTTP 400** (`42703`) | `SCHEMA-001` confirmed live; status lock masking not yet triggered because all sheets are `'draft'`. |
| `normal_needle_items` null price (`1` `HEAD`) + `normal_needle_floor_assignments` split (`2` `HEAD`s) | `unit_price_usd IS NULL = 59` (of `359`); `running=427`, `new=216` (`427+216=643`) | Exposes `PRICE-001` (`16.43%` unpriced items in valuation Excel); proves `20261024000000` `entry_type` split live. |

> [!NOTE]
> Complete multi-day ledger arithmetic recomputation (`SUM(previous + in - out)` per `(floor, item)`) and duplicate `(transaction_date, floor_id, needle_item_id, transaction_type)` SQL grouping cannot run over PostgREST without downloading raw rows; ready-to-run `SELECT` queries are provided in **Section 43**.

---

## 34. Future Stock Architecture Comparison (Evaluation Only)

No architecture change is implemented in Phase 0D. Tradeoffs evaluated against production (`9,886` ledger rows growing `~185/day`, `1.352 GB` Log Ingestion vs `1 GB` limit, and **`10–20 KBps` Daily Entry target**):

| Option | Architectural Approach | Daily Request & Log Ingestion Impact | Egress / `10–20 KBps` Payload | Concurrency & Integrity Safety | Implementation Risk & Effort |
|---|---|---|---|---|---|
| **A: Corrected Existing Pagination** | Add pagination to `daily-entry.ts` (`386, 676, 886, 1343, 207, 216`) + `.order('id')` on lines `1626–1766`, unify `pageSize=1000` | *Slight increase* on Daily Entry once floors hit `>1,000` (`+1` page/load); fixes `DATA-001` only, leaves Dashboard/Display `15`-page storms untouched (`~156k–187k/day` still huge!) | Unacceptable long-term (`~2–4×` round trips, repeats entire history forever) | Fixes truncation (`DATA-001`) but leaves `CONCURRENCY-001` read-then-write races | **Very Low** (Immediate **Phase 1B** safety bridge only) |
| **B: Consolidated Single-Pass Transaction Loading** | Fetch each transaction table **once** per Dashboard/Display/Report batch request instead of `3×` passes (`Daily + Monthly + Trend`) | Cuts Dashboard (`88 → ~32`) and Digital Display (`95 → ~33`) by **~65%**, dramatically lowering Log Ingestion | Cuts server egress by ~65%; minimal change to browser Daily Entry (`10–20 KBps`) payload | Eliminates cross-pass formula drift (`REPORT-001`) if single aggregator feeds all consumers | **Low–Medium** (Target for optimization phase after `1A–1G`) |
| **C: Database-Side Aggregation (PostgreSQL RPC / Views)** | Move opening-balance summation (`SUM` prior to `D`) and Daily/Monthly rollups into `PL/pgSQL` `STABLE` RPCs (`<=1` row per floor×item instead of `7,231` raw rows) | Drops `15`-page scans (`~15` HTTP calls × `3`) down to **`1` RPC call per category (`1–3` calls total!)** — **>90% log ingestion drop** | Shrinks DB→Next.js payload by **~90%+**; `getDailyEntrySheetAction` payload stays minimal for `10–20 KBps`! | Single PostgreSQL snapshot (`READ COMMITTED` statement consistency!) eliminates page-drift races completely | **Medium** (Requires SQL parity verification tests vs TS formulas) |
| **D: Periodic Authoritative Stock Snapshots** | Store closed monthly/daily `(floor, category, item, closing_qty)` checkpoints in a table invalidated/recomputed on backdated writes | Turns historical scan from `O(total_lifetime_rows)` into `O(days_since_checkpoint)` (**`O(1)` forever**) | Keeps transfer & query egress tiny across 5+ years of ERP growth | High complexity if backdated edits/transfers must reliably cascade forward (`Section 27`) via trigger/RPC | **Medium–High** (Multi-year scalability enhancement) |
| **E: Incremental Synchronization (`updated_at` / Version Cursors)** | Client/IndexedDB fetches only rows/snapshots changed since `last_sync_at`, paired with scoped Realtime invalidation | Near-zero idle/warm traffic (`0–1` tiny delta request on open); ideal for **10–20 KBps** Daily Entry! | Tiny delta frames (**<5 KB**) well within `10–20 KBps` (`0.25–0.5s`!) | Requires tombstones/soft-deletes or delete-epoch tracking so deletions/transfers aren't missed offline | **Medium–High** (Requires `Phase 0B` Unified Cache Design) |
| **F: Hybrid Architecture *(Recommended Long-Term Target)*** | **Immediate `1B` (`pageSize=1000` + `.order('id')` pagination)** → **DB-Side Aggregation RPCs (C) + Atomic Write/Lock RPCs** for Dashboard/Display/Reports/Daily Entry → **Monthly Checkpoints (D)** + **Incremental IndexedDB Delta Sync (E)** for PWA | **>90–95% reduction** in Supabase API calls & Log Ingestion (safely back under `1 GB/mo` allowance) | Browser downloads small deltas/aggregates (`<15 KB`), enabling **reliable `10–20 KBps` Daily Entry** | Atomic Postgres write RPCs + snapshot read RPCs eliminate `CONCURRENCY-001`, `DATA-001`, and `REPORT-001` | **Phased (`1A–1G` first → `0C` → `0A/0B` → Implementation Phases)** |

---

## 35. Consolidated Findings Register

All verified existing + newly identified data integrity, schema, and pagination findings:

| ID | Sev | Title | Exact Files & Lines | Tables | Evidence | Root Cause & Current Behavior | Expected Behavior | Modules / Floors Impacted | Impact (`Stock` / `Report` / `API` / `Offline` / `PWA` / `Security`) | Rec. Future Solution | Status / Conf. | Target |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **`DATA-001`** | **P0** | Unpaginated Daily Entry & Master Queries Near `1,000` Limit | `daily-entry.ts:386,676,886,1343,207,216` | `needle_*_transactions`, `normal_needle_floor_assignments` | `MEASURED` (`48` floor counts, max `693`, `643` assigns, `206` limit `1,000`) | Unpaginated `.select()` on lifetime floor tx (`386`) & global assignments (`207,216`) | Fetch 100% of matching history/assignments | Daily Entry (all 16 floors; `FL-I` `693`, `FL-H` `691` closest) | **Stock:** Imminent corruption >1,000; **Offline/PWA:** Incomplete pre-validation | Add ordered pagination (`1B`), later DB `SUM` RPC (`Opt C/F`) | **Confirmed Risk (Not Yet Truncated Live)** (`High`) | **1B** |
| **`SCHEMA-001`** | **P1** | Missing `needle_daily_sheets.req_no` Column | `daily-entry.ts:368,587,1007,1084,1213,1724`; `daily-report-service.ts:185-202`; `20261024090000_daily_sheets_req_no.sql` | `needle_daily_sheets` | `MEASURED` (`HTTP 400` / `42703`, OpenAPI `9` cols, `5×` CSV errors) | Migration unapplied; sheet queries fail `42703`, trigger `23505` duplicate inserts, crash offline sync (`1724`), hide `getDailyReportData()` operator via `sheetId=null` | Column exists cleanly; `getOfflineStockHistorySyncAction` succeeds | Daily Entry, `getDailyReportData()`, Offline Sync | **Stock:** `0` non-draft sheets today; **Report:** Wrong `Prepared By` on single Daily Report; **API:** 3× calls/save; **Offline/PWA:** Sync completely broken | Apply `20261024090000_daily_sheets_req_no.sql` + verify (`Phase 1A`) | **Confirmed in Production** (`High`) | **1A** |
| **`SUSP-004`** | **P1** | Obsolete Pre-Split Assignment Tables Dropped in Production | Phase 0 `404` probes; OpenAPI; legacy fallbacks in `needle.ts`, `reports/*`, `daily-entry.ts:1641-1656` | `needle_floor_assignments` (dead), `normal_needle_floor_assignments` (live) | `MEASURED` (`404` OpenAPI absent; `643` normal, `65` idle live) | Old tables dropped in `20261023000002`; current `daily-entry.ts` uses `normal_*`/`idle_*`, while `getOfflineStockHistorySyncAction` fails at `1724` via `SCHEMA-001` | Remove dead migration/fallback assumptions; restore full sync | Needle Master, Offline Sync, Transfer Reconciliation | **Offline/PWA:** Transfer offline reconciliation broken downstream of `1724` | Audit & clean dead `42703`/`42P01` branches carefully (`Phase 1C`) | **Confirmed Dead at DB; Mitigated in Active Table Names** (`High`) | **1C** |
| **`PAGINATION-001`** | **P1** | Duplicate `fetchAllRowsPaginated` (`pageSize=1000`) Missing `.order('id')` & `needle.ts` Extra Empty Round-Trip | `daily-entry.ts:1488,1626-1766`; `needle.ts:14,117,127` | All tx, sheets, bnr, assignments | `STATIC TRACE` | `daily-entry.ts` omits `.order('id')` on `7` paginated sync calls (`>1,000` across multi-floor users = non-deterministic!). `needle.ts` always adds 1 empty terminal query. | Deterministic `.order('id')` on single shared helper | Offline History Sync, Needle Master Admin | **Stock/Offline:** Potential skipped/duplicated baseline rows for Site Admin (`>1,000` txs); **API:** Extra empty calls | Consolidate to one ordered helper (`Phase 1B`) | **Confirmed by Static Analysis** (`High`) | **1B** |
| **`STOCK-001`** | **P1** | Client Daily Entry & IndexedDB Omit `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` & Clamp `previous >= 0` | `daily-entry-shell.tsx:394,627,840,906-907,1170,1281,1303`; `daily-entry-db.ts:1716-1790`; `src/types/index.ts:362-378` | `needle_*_transactions` | `STATIC TRACE` + `MEASURED` (`0` live adj rows) | Client & IDB `present` formulas drop `adjustment`; line `906` clamps `Math.max(0, prev+delta)` | Server, Client UI, and IDB share exact `adjustment` math | Daily Entry UI, Offline Sync Mode | **Stock:** Latent (`0` live adj rows today); severe drift once adjustments are used | Add `adjustment` to `DailyEntryRowItem`, IDB, & client formula (`Phase 1D`) | **Confirmed by Static Analysis; Zero Live Impact Yet** (`High`) | **1D** |
| **`REPORT-001`** | **P1** | Dashboard 12-Month Trend Diverges from Monthly Report | `dashboard-data-service.ts:277-278,364-405` | `needle_*_transactions` | `STATIC TRACE` | Scans all floor txs without `assignedItems`, uses `monthEnd` instead of `today`, clamps `Math.max(0, bBalance)` | Dashboard trend matches Monthly Report closing rules | Dashboard Analytics | **Report:** Trend chart can differ from Monthly Report; **API:** Extra full scan pass | Derive from shared dataset + align filter/date rules (`Phase 1D` / `Opt B`) | **Confirmed by Static Analysis** (`High`) | **1D** |
| **`DATE-001`** | **P1** | Mixed UTC / `Asia/Dhaka` / Local `Date` Boundaries | `dashboard/page.tsx:22`; `dashboard-client.tsx:61,82`; `monthly-report-service.ts:149`; `dashboard-aggregations.ts:323-326`; `api/reports/*/route.ts` | Read queries & cutoffs | `STATIC TRACE` | `toISOString().slice(0,10)` (UTC) vs `getDate()` (local) vs `Asia/Dhaka` disagree during `00:00–05:59 BST` | Universal `Asia/Dhaka` business date helper | Dashboard, Monthly Report, Excel APIs, Display | **Report:** `6h` daily date mismatch across modules & `-60d` non-moving drift | Standardize `getDhakaTodayStr()` across all server & client date defaults (`Phase 1D`) | **Confirmed by Static Analysis** (`High`) | **1D** |
| **`ERROR-001`** | **P1** | Silent DB Write Failures & Masked Read Errors (`False Success`) | `daily-entry.ts:375-378,727-751,1028,1049,1107-1122,1400-1439`; `needle.ts:475-476` | `needle_daily_sheets`, `needle_*_transactions`, `normal_*_assignments` | `STATIC TRACE` + `MEASURED` (`req_no` write ignores `42703`) | Unchecked `.update()`/`.insert()` results + `empty catch {}` return `{ success: true }` and dequeue IDB ops | Fail fast, preserve IDB pending op, surface error | Daily Entry Saves, Req No, Offline Queue Drain | **Stock/Offline:** Silent data loss on failed writes; **PWA:** Critical offline sync risk | Inspect `{ error }` on every mutation & stop empty catches (`Phase 1E`) | **Confirmed in Production (`req_no`) & Static (`update`)** (`High`) | **1E** |
| **`CONCURRENCY-001`** | **P1** | Unlocked Read-Then-Write Stock Checks & Overwrite Races (`Daily Entry`) | `daily-entry.ts:676-760,1332-1445`; `daily-entry-shell.tsx:311-334` | `needle_*_transactions`, `needle_bnr_records` | `STATIC TRACE` | TS checks stock without DB locks or future-date guard; `UPDATE` overwrites without version check; parallel tab triggers | Atomic Postgres RPC or serializable check + future-date stock invariant | Daily Entry Cell Save & Batch Sync | **Stock:** Double-spend `ISSUE`, backdated negative future stock, lost update on retry | Future atomic upsert RPC + optimistic conflict detection (`Phase 1F` / Opt C) | **Confirmed by Static Analysis** (`High`) | **1F** |
| **`PRICE-001`** | **P2** | `59 / 359` Normal Needles Missing `unit_price_usd` Silently Valued at `$0` | `excel-stock-report.ts:114,184`; `normal_needle_items` | `normal_needle_items` | `MEASURED` (`59` null rows) | `unit_price_usd IS NULL` falls back to `0` silently | Surface unpriced item count or require master price completion | Valuation Excel Reports | **Report:** Understated total stock USD value | Operational price data hygiene + unpriced summary indicator (`Phase 1D`/Admin) | **Confirmed in Production** (`High`) | **1D** |
| **`SCHEMA-002`** | **P2** | Duplicate Migration Timestamp Prefix (`20261125000000`) | `supabase/migrations/20261125000000_*` (2 files) | Migration tracking | `STATIC TRACE` | Two migrations share exact `20261125000000` timestamp | Strictly unique migration versions | Supabase CLI deployments | **Deployment:** Potential CLI migration tracking confusion | Check `schema_migrations` manually before future `db push` (`Phase 1A`) | **Confirmed by Static Analysis** (`High`) | **1A** |
| **`API-002 / 003 / 004`** | **P0/P1/P2** | Redundant Multi-Pass Transaction Scans (`Dashboard`, `Display`, `Daily Report`, `DE Init`) | `dashboard-data-service.ts`, `display-data-service.ts`, `daily-report-service.ts`, `daily-entry.ts` | All tx & reference tables | `MEASURED` (CSV `481/919 = 52.34%` paginated tx GETs) | Each consumer re-fetches entire tx tables with `pageSize=500` sorted by UUID `id` | Single-pass dataset sharing + DB aggregation RPC | Dashboard, Digital Display, Reports, DE Init | **API/Logs:** Drives `1.352 GB` Log Ingestion (>135% cap) & `3.57 GB` Egress | Implement after `1A–1G` via Opt B/C/F (separate approved phase) | **Confirmed in Production** (`High`) | **Opt Phase** |
| **`RENDER-002 / SYNC-001`** | **P1/P2** | Reconnect / Focus / Visibility Overlap & 30s Retry Cadence | `daily-entry-shell.tsx:311-334` | Auth, DB via `batchSyncDailyEntryAction` | `STATIC TRACE` | Multiple window events enqueue overlapping drains; non-transient errors retried blindly every `30s` | Single in-flight lock across tabs (`BroadcastChannel`/Web Locks in Phase 0A/0B) + transient vs permanent error classification | Daily Entry Offline Drain | **API/Offline:** Duplicate sync bursts & retries at `10–20 KBps` | Add lock & error classification (`Phase 1E–1F`, enhanced in PWA `0A/0B`) | **Confirmed by Static Analysis** (`High`) | **1E/1F** |

---

## 36. Updated Master Baseline Metrics

Carrying forward and preserving **`BL-001` through `BL-042`** from [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) with explicit Phase 0.1 review clarifications:
- **Paginated Transaction GET Share (`BL-035` clarification):** Verified `481 / 919 = 52.34%` for paginated transaction GET traffic out of `919` application Edge GETs (whereas `488 / 919 = 53.10%` includes all `7` non-paginated/single-page transaction GETs).
- **Modeled Daily Totals Clarification (`BL-001`):** Phase 0 modeled endpoint row sums including double-counted overlapping queries (`156,832` Model A sum / `187,232` Model B sum) are kept distinct from the intended adjusted daily totals (`156,432` / `186,832`), pending full 24h Log Explorer telemetry.
- **Digital Display Runtime Attribution (`BL-011` / `BL-012`):** Strongly supported by CSV `60s` `system_settings` polling + `15`-page `running` pattern (`~95` requests/tick), subject to isolated `/api/digital-display` staging verification.

### New Phase 0D Data Integrity Baseline Metrics (`BL-043`–`BL-055`)

| Metric | Description | Measured Value | Unit | Observation Date | Measurement Method | Evidence & Classification | Confidence | Limitations & Future Comparison |
|---|---|---:|---|---|---|---|---|---|
| **`BL-043`** | Total unpaginated `.select()` queries (non-single, non-limit) / High-risk tx & assign sites | **`71`** total (**`4`** critical tx + **`2`** global assign + **`3`** fallback tx) | queries | `2026-12-15` | Static AST/regex scan of `207` `.ts`/`.tsx` files | `STATIC TRACE` (`steps/206/output.txt`) | **High** | Static site count; target **`0`** critical unpaginated queries after `Phase 1B`. |
| **`BL-044`** | Confirmed truncated query count in live production | **`0`** *(imminent risk, none `>1,000` yet)* | queries | `2026-12-15` | `48` floor×category `HEAD count=exact` checks + OpenAPI `206` check (`max_rows=1000`) | `MEASURED` (`floor_matrix.json`, `integrity_checks`) | **High** | Verifies single `(floor, cat)` scope; per-item multi-floor `priorTxRows` (`daily-entry.ts:1671`) uses unordered pagination. Target **`0`** permanently. |
| **`BL-045`** | Floors with relevant transaction histories exceeding `max_rows = 1,000` | **`0`** of `16` (**`10`** in Monitor tier `508–693`) | floors | `2026-12-15` | Live `HEAD count=exact` per floor × 3 categories | `MEASURED` (`floor_matrix.json`) | **High** | Growth `~12–16 rows/day` on top floors means `FL-I`/`FL-H` cross `1,000` in ~3–4 weeks without `Phase 1B`. |
| **`BL-046`** | Maximum matching transaction rows for an affected unpaginated query (`daily-entry.ts:386`) | **`<= 693`** (`FL-I` `RUNNING` floor total; exact assigned subset `<= 693`) | rows | `2026-12-15` | Live `HEAD count=exact` (`FL-I`) + static filter inspection | `MEASURED` (upper bound per floor) | **High** | Unassigned items on `FL-I` could slightly reduce assigned subset; compare vs `max_rows = 1,000`. |
| **`BL-047`** | Confirmed database schema mismatches (`live` vs `code` / `migrations`) | **`2`** (`SCHEMA-001` missing `needle_daily_sheets.req_no`; `SCHEMA-002` duplicate `20261125000000` prefix; + `SUSP-004` dropped legacy tables) | mismatches | `2026-12-15` | Live OpenAPI diff vs `32` migrations + `src/` | `MEASURED` / `STATIC TRACE` | **High** | Migration `schema_migrations` table `404` on REST; re-verify via OpenAPI after `Phase 1A`. |
| **`BL-048`** | Obsolete table reference count (active query calls to dead `needle_floor_assignments` / `needle_idle_floor_assignments`) | **`0`** active `src/` calls (`1` conditional SQL block in `20261024000000`; Phase 0 confirmed DB `404`) | references | `2026-12-15` | Static scan of `318` `.from()` sites + OpenAPI | `STATIC TRACE` / `MEASURED` | **High** | Prior audit flagged pre-refactor sync code; current `HEAD` already calls `normal_*`/`idle_*` (still clean legacy `42703` branches in `1C`). |
| **`BL-049`** | Missing required column reference count (`needle_daily_sheets.req_no` `.from('needle_daily_sheets')` query/mutation sites in `src/`) | **`11`** sites in `daily-entry.ts` (`368,587,1019,1029,1034,1099,1108,1213,1224,1238,1723`) + indirect `daily-report-service.ts:185` (`sheetId=null`) | code sites | `2026-12-15` | Exact line trace + live `HTTP 400 / 42703` probe | `MEASURED` + `STATIC TRACE` | **High** | Target **`0`** failing queries once `Phase 1A` adds column. |
| **`BL-050`** | Confirmed stock calculation discrepancies across modules | **`2`** distinct code divergences (`STOCK-001` client/IDB omitting adjustments; `daily-entry-shell.tsx:906` clamping `prev>=0`) | divergences | `2026-12-15` | Cross-module formula audit + `HEAD` live check (`0` adj rows) | `STATIC TRACE` + `MEASURED` | **High** | Zero live financial corruption today due to `0` adjustment rows; target **`0`** discrepancies in `Phase 1D`. |
| **`BL-051`** | Confirmed report calculation / valuation / boundary discrepancies | **`3`** (`REPORT-001` Dashboard trend vs Monthly Report; `DATE-001` UTC vs Dhaka cutoffs; `PRICE-001` `59` null USD prices `-> $0`) | discrepancies | `2026-12-15` | Code diff (`dashboard-data-service` vs `monthly-report-service`) + `HEAD` null check | `STATIC TRACE` + `MEASURED` | **High** | Target parity across all web, Excel, PDF, and Dashboard outputs (`Phase 1D`). |
| **`BL-052`** | Transfer relationship inconsistencies (live DB vs code guards) | **`0`** orphaned/unpaired live transfers (`0` active tx, `1` clean `'cancelled'` history); **`2`** unpaginated TS fallback/pre-checks | `0` live / `2` code risks | `2026-12-15` | Live `HEAD` (`6` tx transfer checks + `1` history row) + `floor-transfers.ts` | `MEASURED` + `STATIC TRACE` | **High** | Offline transfer cache reconciliation currently fails downstream via `SCHEMA-001`. |
| **`BL-053`** | Unsafe error-handling paths (`ignored { error }`, `empty catch {}`, masked `42703`) | **`14`** unchecked server DB mutations in `daily-entry.ts` + **`3`** `needle.ts` + **`~20`** client IDB `.catch(() => {})` + masked `375` | code paths | `2026-12-15` | Static scan (`steps/206/output.txt`) + targeted reads | `STATIC TRACE` | **High** | Target **`0`** silent server write/dequeue paths after `Phase 1E`. |
| **`BL-054`** | Offline cache integrity risks (`IDB v5`, `12` stores) | **`4`** (`1724` broken sync via `SCHEMA-001`, `resolveDayValues` drops adjustments, unordered pagination on sync, `record_count` overcount) | defects | `2026-12-15` | Full inspection of `daily-entry-db.ts` & `daily-entry.ts:1626-1958` | `STATIC TRACE` | **High** | Runtime `navigator.storage.estimate()` unavailable until Phase 0A browser test. |
| **`BL-055`** | Historical modification cache invalidation gaps | **`5`** uncoordinated downstream scopes (future-date negative validation on cell save; multi-floor IDB transfer invalidation; other-date snapshot staleness; dashboard/display cache staleness; assignment change sync) | gaps | `2026-12-15` | Cross-module dependency trace (Section 27) | `STATIC TRACE` | **High** | Requires `Phase 1F` future-stock guard + `Phase 0B` unified cache invalidation protocol. |

---

## 37. Security Implications

- All `318` server-side DB accesses run through `getAdminClient()` (`service_role`), relying **100% on Next.js Server Actions** (`requireActiveAccount()` + `requirePermission()` + `getAuthorizedContextAction()`) to restrict floor/category scope. Therefore, **no authentication or permission shortcuts are authorized** during data integrity fixes (`Phase 0C` will audit `getClaims()`, `AUTH-002`, RLS policies, and Realtime `profiles` publication exposure).
- **Shared-Device IndexedDB Risk (`normal_master_cache`, `idle_master_cache`, `floor_assignments_cache`):** While `drafts`, `pending_queue`, `stock_cache_coverage`, and `master_cache_meta` key by `userId` (`getCachedNeedleSheet` checks `authorized_floor_ids`), master catalogs are shared per origin. Full browser storage isolation and revocation hardening will be addressed jointly across **Phase 0C** (Security) and **Phase 0A/0B** (PWA & Device Caching).

---

## 38. PWA Compatibility and Dependencies

Reaching the planned installable, local-first PWA capable of reliable Daily Entry at **10–20 KBps** depends strictly on resolving Phase 0D findings first:
1. **`SCHEMA-001` (`Phase 1A`) is an absolute prerequisite for offline stock:** `getOfflineStockHistorySyncAction()` (`1724`) fails on every production invocation until `needle_daily_sheets.req_no` exists.
2. **`ERROR-001` (`Phase 1E`) is mandatory before offline-first queuing:** `batchSyncDailyEntryAction()` must never confirm failed operations or cause `daily-entry-shell.tsx` to purge unsynchronized queue items from `pending_queue`.
3. **`DATA-001` + `PAGINATION-001` (`Phase 1B`) prevents baseline corruption on initial offline sync** when multi-floor supervisors exceed `1,000` `priorTxRows`.
4. **`STOCK-001` & `DATE-001` (`Phase 1D`)** guarantee that offline IndexedDB calculations (`mcd_erp_daily_entry_v1`) match online server calculations identically at midnight Dhaka boundaries and when adjustments occur.

---

## 39. Proposed Data Integrity Resolution Roadmap

*(Proposal Only — Implementation Remains Unapproved Until Explicit User Sign-Off After Preliminary Audits)*

| Proposed Phase | Scope & Findings Addressed | Key Changes & Dependencies | Regression Risk & API Impact |
|---|---|---|---|
| **Phase 1A** *(Do First)* | Resolve verified schema mismatch (`SCHEMA-001`, verify `SCHEMA-002`) | Apply `20261024090000_daily_sheets_req_no.sql` (`ADD COLUMN req_no TEXT` on `needle_daily_sheets`); manually inspect `schema_migrations` for `20261125000000` collision; optional backfill of sheet `req_no` if approved. | **Very Low** (Additive nullable column). **Immediately cuts `400` + `409` retries (~3× → 1× per cell save)** and restores `getOfflineStockHistorySyncAction`. |
| **Phase 1B** | Resolve imminent pagination & truncation risks (`DATA-001`, `PAGINATION-001`) | Paginate `daily-entry.ts:386,676,886,1343,207,216` & `floor-transfers.ts:192`; unify `fetchAllRowsPaginated` with `pageSize=1000` + mandatory deterministic `.order('id')`; fix `needle.ts:14` extra empty round-trip. | **Low** (Strictly read-side completeness). Eliminates empty terminal `needle.ts` calls; prevents imminent `FL-I`/`FL-H` corruption. |
| **Phase 1C** | Clean obsolete assignment table & schema fallbacks (`SUSP-004`, `SCHEMA-003`) | Safely remove dead SQL-table error fallbacks referencing pre-`20261024000000` schemas in `daily-entry.ts`, `needle.ts`, `reports/*` once `SCHEMA-001` is confirmed applied. | **Very Low** (Removes masked-error branches). |
| **Phase 1D** | Correct stock, report & timezone divergences (`STOCK-001`, `REPORT-001`, `DATE-001`, `PRICE-001`) | Add `adjustment` field to `DailyEntryRowItem`, `daily-entry-shell.tsx`, and `daily-entry-db.ts:1716-1790`; remove `daily-entry-shell.tsx:906` `prev>=0` clamp; fix `dashboard-data-service` 12-mo trend filter/date/clamp parity; enforce shared `getDhakaTodayStr()` helper; flag null `unit_price_usd`. | **Low–Medium** (Affects client UI numbers only if adjustments exist / midnight BST; preserves all report column layouts, Excel formulas, & Monthly omission rules!). |
| **Phase 1E** | Correct error-handling & false-success paths (`ERROR-001`) | Inspect `{ error }` on all `14` mutations in `daily-entry.ts` & `3` in `needle.ts`; stop `getDailyEntrySheetAction:375` masking `42703`; classify permanent vs transient errors in `batchSyncDailyEntryAction` & IDB drain so failed writes stay in `pending_queue`. | **Low** (Zero silent data loss on failed writes). |
| **Phase 1F** | Resolve transfer & concurrency stock safeguards (`CONCURRENCY-001`, `RENDER-002`) | Add cumulative future-date balance check (`>= date`) to cell saves / batch sync (or transactional upsert RPC); add duplicate-drain mutex across tab focus/online listeners; add updated/version guard or idempotent upsert RPC. | **Medium** (Requires concurrency integration tests; eliminates `ISSUE` double-spend and backdated negative balances). |
| **Phase 1G** | Comprehensive data integrity & parity verification suite | Run automated regression tests (Section 41) verifying SQL↔Server↔Client↔IDB↔Report parity before launching **Phase 1+ API Optimization (Opt B/C/F)** & **PWA Conversion**. | **Zero Risk** (Verification gate). |

---

## 40. Proposed File and Migration Modification Inventory

*(Audit Reference Only — Zero Files Modified Now)*

| File / Artifact | Future Phase | Planned Modification Summary | Existing Behavior Preserved |
|---|---|---|---|
| `supabase/migrations/20261024090000_daily_sheets_req_no.sql` | **1A** | Execute existing migration (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS req_no TEXT`) against production DB | Existing transaction `req_no` rows & sheet constraints untouched |
| `src/app/actions/daily-entry.ts` | **1B, 1C, 1D, 1E, 1F** | Paginate queries (`207,216,386,676,886,1343`), add `.order('id')` (`1626–1766`), add `adjustment` to row DTO, check `{ error }` on all mutations, stop masking non-`PGRST116` errors on `375`, add Dhaka date helper | All authorization, sheet status rules, and approval workflows |
| `src/app/actions/needle.ts` | **1B, 1C, 1E** | Stop extra empty page query in `fetchAllNeedleRows`, check `{ error }` on `475–476`, clean dead fallbacks | Master catalog UX & multi-floor RPCs |
| `src/app/actions/floor-transfers.ts` | **1B** | Paginate `validateTransferBalanceFallback` (`192`) | Existing atomic transfer RPCs & history schema |
| `src/types/index.ts`, `src/components/needle/daily-entry/daily-entry-shell.tsx`, `src/lib/offline/daily-entry-db.ts` | **1D, 1E, 1F** | Add `adjustment` field & formula parity, remove line `906` `Math.max(0, prev+delta)`, surface IDB write errors, deduplicate online/focus queue drain | Offline UI placeholders (`'—'`), per-user drafts/queue safety |
| `src/lib/dashboard/dashboard-data-service.ts`, `dashboard-aggregations.ts`, `monthly-report-service.ts`, `src/app/(protected)/dashboard/page.tsx`, `src/app/api/reports/*/route.ts`, `src/components/*` | **1D** | Unify `getDhakaTodayStr()` date boundary; fix 12-mo trend `assignedItems` + `today` + unclamped parity; share `fetchAllRowsPaginated` (`pageSize=1000`, `.order('id')`) | All chart types, Excel/PDF layouts, Monthly Report omitted REQ/price rules |

---

## 41. Regression and Calculation Parity Test Plan

To be executed in isolated staging prior to Phase 1 deployment (**Phase 1G**):

1. **Pagination Boundary Suite (`max_rows = 1,000`):** Seed `999`, `1,000`, `1,001`, and `2,505` synthetic transactions in staging `(floor, category)` and verify `getDailyEntrySheetAction`, `saveDailyEntryCellAction`, `batchSyncDailyEntryAction`, `transferFloorStockAction`, and `getOfflineStockHistorySyncAction` return identical balances to full `SELECT SUM(...)` with `0` missing/duplicate rows.
2. **Stock & Report Formula Parity Suite:** Compare outputs of `Server Daily Entry`, `Daily Entry React State`, `IndexedDB getCachedNeedleSheet`, `getDailyReportData`, `getMonthlyReportData`, and `Dashboard KPIs + 12-Month Trend` across test fixtures containing `OPENING`, `RECEIVE`, `ISSUE`, `TRANSFER_IN/OUT`, `ADJUSTMENT_IN/OUT`, negative edge attempts, and `0`-row days. Assert difference = `0` across all rows.
3. **Schema Compatibility Suite:** Assert `getDailyEntrySheetAction`, `updateSheetRequisitionNoAction`, `getOfflineStockHistorySyncAction`, and `getBatchDailyReportData` produce zero `400` (`42703`) and zero `409` (`23505`) HTTP responses on existing dates and correctly populate `createdByName`.
4. **Synchronization & Concurrency Suite:** Simulate dual parallel `saveDailyEntryCellAction` (`ISSUE`) and `online`+`focus` offline drain triggers at simulated `10 KBps` throttling; confirm no negative closing balance commits, no duplicate inserts, and permanent validation failures stay flagged as `'conflict'`/`failed` in `pending_queue` rather than silently disappearing.
5. **Timezone Boundary Suite:** Execute `25`-case Dhaka midnight suite (`18:00Z–23:59Z` UTC = `00:00–05:59 BST`) covering Dashboard defaults, Monthly cutoff, Daily Excel routes, and `extractNonMovingItems` `60`-day lookback.
6. **PWA Compatibility Suite:** Verify IDB `v5` schema (`12` stores) populates `30`-day baselines cleanly after `Phase 1A`, preserves drafts across offline reload, and maintains user floor authorization isolation.

---

## 42. Rollback Strategies

| Change Type | Reversibility | Backup / Sequencing Requirement | Rollback Strategy |
|---|---|---|---|
| **Source Code Updates (`1B–1F`)** | **Fully Reversible** | None (Stateless Vercel/Next.js build) | Instant Vercel rollback / `git revert` to prior commit; no data structure mutated. |
| **`20261024090000_daily_sheets_req_no.sql` (`1A`)** | **Reversible (with care)** | Snapshot `pg_dump` schema + verify `supabase_migrations` before running | Nullable `TEXT` column has zero side effects; if reverted while untouched, `ALTER TABLE needle_daily_sheets DROP COLUMN IF EXISTS req_no` (only if user data not yet entered in column). Deploy `1A` migration **before** removing any compatibility fallback code (`1C`). |
| **Optional `req_no` Backfill (`If ever approved`)** | **Requires Pre-Update Backup** | Snapshot `needle_daily_sheets` & tx `req_no` before running `UPDATE` | Restore snapshot table or set `req_no = NULL` for backfilled IDs. |
| **Future `CONCURRENCY-001` Unique Constraints / RPCs (`1F`)** | **Requires Sequencing** | Run duplicate-detection `SELECT` (Section 43) first; deploy DB RPC **before** TS callers | Revert TS action to prior path if RPC hits edge cases; drop unused constraint if blocking valid workflows. |

---

## 43. Missing Evidence and Audit Limitations + Manual SQL Verification Guide

### Missing Production Evidence Requiring Owner SQL Execution

| Missing Evidence Item | Why Required & Finding Affected | Blocks Arch Planning? | Blocks Phase 1 Impl? | How to Collect Safely |
|---|---|---|---|---|
| **`supabase_migrations.schema_migrations` table rows** | Confirms authoritative applied list & how duplicate `20261125000000` prefix is recorded (`SCHEMA-001`, `SCHEMA-002`). | No | **Recommended before `1A` (`db push`)** | Run Query **#1** below in Supabase SQL Editor |
| **Live `pg_policies` & `pg_indexes` / `pg_stat_user_indexes`** | Verifies live RLS rules (needed for **Phase 0C**) and index bloat/usage (`Phase T`). | No (`0D`) / **Yes (`0C`)** | No for `1A/1B` | Run Queries **#2–#3** |
| **Per `(floor, needle_item)` max row counts & Duplicate day/item rows** | Confirms whether single-item queries (`saveDailyEntryCellAction:676`) or concurrent edits created duplicate `(date, floor, item, type)` rows (`CONCURRENCY-001`). | No | **Recommended before `1F`** | Run Queries **#4–#5** |
| **Aggregate Balance Parity Verification (`SUM` SQL vs App)** | Independently confirms zero undetected negative cumulative balances exist in live ledger (`STOCK-001`). | No | No (`1A/1B`); **Yes before `1F` constraints** | Run Query **#6** |

### Safe Read-Only SQL Verification Guide *(Zero Mutations — Copy into Supabase Dashboard → SQL Editor)*

```sql
-- Query 1: Inspect Applied Migrations & Check Duplicate Timestamp 20261125000000
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version;

-- Query 2: Inspect Live RLS Policies (Critical Input for Phase 0C)
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- Query 3: Inspect Live Indexes & Usage Stats (Supports Phase T)
SELECT s.relname AS table_name, s.indexrelname AS index_name,
       pg_size_pretty(pg_relation_size(s.indexrelid)) AS index_size,
       s.idx_scan, s.idx_tup_read, s.idx_tup_fetch, i.indexdef
FROM pg_stat_user_indexes s
JOIN pg_indexes i ON i.schemaname = s.schemaname AND i.tablename = s.relname AND i.indexname = s.indexrelname
WHERE s.schemaname = 'public'
ORDER BY s.relname, s.idx_scan DESC;

-- Query 4: Top (floor_id, needle_item_id) Historical Row Counts & Max Item Scope
SELECT 'RUNNING' AS category, f.code, COUNT(*) AS tx_rows
FROM public.needle_running_transactions t
JOIN public.floors f ON f.id = t.floor_id
GROUP BY f.code, t.needle_item_id
ORDER BY tx_rows DESC
LIMIT 20;

-- Query 5: Detect Any Duplicate Same-Day Same-Type Transactions or Orphaned Daily Sheet FKs
SELECT 'RUNNING_DUP' AS check_name, transaction_date, floor_id, needle_item_id, transaction_type, COUNT(*) AS row_count
FROM public.needle_running_transactions
GROUP BY transaction_date, floor_id, needle_item_id, transaction_type
HAVING COUNT(*) > 1
UNION ALL
SELECT 'NEW_DUP', transaction_date, floor_id, needle_item_id, transaction_type, COUNT(*)
FROM public.needle_new_transactions
GROUP BY transaction_date, floor_id, needle_item_id, transaction_type
HAVING COUNT(*) > 1;

-- Query 6: Verify No Floor × Item Currently Holds a Negative Cumulative Stock Balance
WITH ledger AS (
  SELECT 'RUNNING' AS cat, floor_id, needle_item_id,
    SUM(CASE WHEN transaction_type IN ('OPENING','RECEIVE','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity
             WHEN transaction_type IN ('ISSUE','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END) AS balance
  FROM public.needle_running_transactions GROUP BY 2, 3
  UNION ALL
  SELECT 'NEW', floor_id, needle_item_id,
    SUM(CASE WHEN transaction_type IN ('OPENING','RECEIVE','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity
             WHEN transaction_type IN ('ISSUE','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END)
  FROM public.needle_new_transactions GROUP BY 2, 3
  UNION ALL
  SELECT 'IDLE', floor_id, needle_item_id,
    SUM(CASE WHEN transaction_type IN ('OPENING','RECEIVE','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity
             WHEN transaction_type IN ('ISSUE','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END)
  FROM public.needle_idle_transactions GROUP BY 2, 3
)
SELECT l.cat, f.code, COUNT(*) AS negative_items, MIN(l.balance) AS min_balance
FROM ledger l JOIN public.floors f ON f.id = l.floor_id
WHERE l.balance < 0
GROUP BY l.cat, f.code;
```

---

## 44. Phase 0D Completion Assessment

**Status: `COMPLETE WITH LIMITATIONS`**

Static code auditing across all `207` TypeScript files (`318` `.from()` / `159` `.select()` call sites), `32` migrations, live PostgREST OpenAPI schema (`20` tables, `8` RPCs), all `48` floor × category `HEAD` row counts, and `15` targeted live integrity checks (`74` read-only remote requests total) are complete. Remaining runtime SQL inspection (`schema_migrations`, `pg_policies`, `pg_stat_user_indexes`, duplicate `(date, floor, item, type)` grouping, negative balance SQL aggregate) is safely documented via non-mutating SQL queries in Section 43 and does not block architectural planning or Phase 1A/1B design.

---

## 45. Recommended Next Audit Phase

Proceed next to **Phase 0C — RLS, Authentication and Realtime Security Audit** to resolve `AUTH-002` (3-minute `POST /auth/v1/token` `400` failures), inspect live `pg_policies`, evaluate `profiles` Realtime broadcast visibility (`REALTIME-001`), and validate safe `getClaims()` / session revocation boundaries before finalizing **Phase 0A** (PWA Feasibility & Local Hardware) and **Phase 0B** (Unified Server & Device Caching Architecture).

---

## 46. Repository Integrity Verification

| Check | Pre-Audit State | Post-Audit Verified State |
|---|---|---|
| Git Branch | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** |
| Git HEAD Commit | `eac72e4` | **Unchanged** |
| Tracked File Modifications | `0` modified tracked files | **`0` modified tracked files** |
| Existing Reports in `site-reports/` | Unmodified | **Unmodified** |
| Migrations / DB Schema / RLS / Indexes / Data | Unmodified | **Unmodified (`0` writes; `74` strictly read-only metadata calls)** |
| Permitted New File | — | `site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md` |

---

## 47. Implementation Approval Status

- **IMPLEMENTATION STATUS:** NOT STARTED
- **SOURCE CODE MODIFICATIONS:** NONE
- **DATABASE / SCHEMA / MIGRATION MODIFICATIONS:** NONE
- **PWA IMPLEMENTATION:** NOT STARTED
- **STATUS:** Awaiting user review and explicit approval of Phase 0D findings prior to **Phase 0C** or **Phase 1A–1G** remediation.
