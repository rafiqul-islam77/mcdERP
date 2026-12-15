# GMS MCD ERP — Phase 1A Live Production Verification and Phase 1B–1D Implementation Plans

**Document ID:** `PHASE_1A_LIVE_PRODUCTION_VERIFICATION_REPORT`  
**Verification Timestamp:** 2026-12-15 15:06 Asia/Dhaka (`2026-12-15T09:06:46Z` UTC)  
**Execution Mode:** **STRICTLY READ-ONLY VERIFICATION (`Phase 1A` ONLY)** — `Phase 1B`, `Phase 1C`, and `Phase 1D` remain **UNEXECUTED PROPOSALS** requiring explicit owner approval  
**Target Repository:** `e:\PROJECT\htdocs\mcdERP` (`gms-erp` `v1.0.0`, branch `implement-1.00-PWA-switching-supabase-optimization`, HEAD `eac72e4`)  
**Consolidated Roadmap Alignment:** Follows the **Owner's Revised 16-Phase Roadmap** (`Phase 1A` → `1B` → `1C` → `1D`, superseding Phase 0B's earlier 21-phase numbering)

---

## 1. Executive Summary

Phase 1A executed **108 strictly read-only HTTP metadata and bounded aggregate requests** (`0` mutations, `0` schema/policy edits, `0` source changes) against the linked Supabase backend via existing authorized `.env.local` credentials at `2026-12-15T09:06Z` (`15:06 Asia/Dhaka`), combined with direct source-code and migration reconciliation across Phases 1B–1D:

1. **Live Production Drift & Ongoing Growth Confirmed (`SCHEMA-001`, `SUSP-004`, `DATA-001`):**
   - **Schema Drift (`SCHEMA-001`):** Live PostgREST OpenAPI confirms `needle_daily_sheets` still contains **9 columns** and lacks `req_no`; `HEAD /rest/v1/needle_daily_sheets?select=req_no&limit=0` returned **HTTP `400` (`42703`)** (`1,158` transaction rows hold `req_no` while the sheet header column remains absent).
   - **Legacy Assignment References (`SUSP-004`):** Live `HEAD` probes confirm `needle_floor_assignments` and `needle_idle_floor_assignments` return **HTTP `404` (`PGRST205`)**, while current [`daily-entry.ts:1628-1658`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1626-L1658) (`getOfflineStockHistorySyncAction`) STILL queries those dropped table names **AND filters by `.eq('active', true)` (`1631,1647,1656`)**, even though live `normal_needle_floor_assignments` and `idle_needle_floor_assignments` have NO `active` column!
   - **Floor Row Headroom (`DATA-001`):** Active production data grew even since this morning: `needle_running_transactions` reached **`7,237`** (`+6`), `needle_daily_sheets` **`1,070`** (`+4`), and `audit_logs` **`918`** (`+1`). Across all `16` floors, **`FL-I` `RUNNING` remains highest at `693` rows (`37` assigned items = `693` filtered rows)** and **`FL-H` `RUNNING` at `691`**, leaving **`307` rows** before unpaginated `getDailyEntrySheetAction()` (`line 386`) hits PostgREST `max_rows = 1,000`.
2. **Confirmed Application Authorization Defects & Critical Migration-Level DB Risks (`AUTH-004`, `RBAC-002`, `PRIV-001`, `RLS-001`, `RLS-002`, `RPC-SEC-001`):**
   - **Confirmed in Current Source Code (`High` Confidence):** All `6` `/api/reports/*` routes call `getCurrentUserFull()` instead of `getActiveApiActor()` (`AUTH-004`); `regular-daily-stock-excel/route.ts` and `regular-monthly-stock-excel/route.ts` pass raw `?categories=` unfiltered, while `updateSheetRequisitionNoAction` (`daily-entry.ts:997`) and `updateRowRequisitionNoAction` (`line 1073`) omit `canAccessCategory()` (`RBAC-002`); `daily-report-service.ts` (`lines 138, 354`) and `monthly-report-service.ts` (`line 160`) fall back to `{ isSiteAdmin: true }` when no actor is passed (`PRIV-001`).
   - **Confirmed in Migrations / Unavailable via REST (`P0` Priority Check):** Migrations define `ALL TO authenticated USING (true)` on `5` Daily Entry tables (`RLS-001`), `SELECT USING (true)` on `audit_logs` & `needle_floor_transfer_history` (`RLS-002`), and `SECURITY DEFINER` transfer RPCs executable by `authenticated` (`RPC-SEC-001`). Direct Postgres SQL (`DATABASE_URL` / `supabase` / `psql`) is unavailable in this environment (`Section 37`), so live `pg_policies` & `pg_proc` grants require one-time owner execution in Supabase SQL Editor. **If confirmed permissive live, Phase 1C MUST be prioritized first!**
3. **Representative Stock & Ledger Integrity (`Section 19–21`):** Bounded End-of-Day ledger verification across high-volume **`FL-I`** (`892` total rows) and low-volume **`FL-TC`** (`74` total rows) found **`0` EOD negative item-days**, **`0` duplicate same-day same-type entries**, **`0` non-opening null `daily_sheet_id` rows** across the entire database, **`0` negative quantities**, **`0` live `ADJUSTMENT_*` rows** (keeping `STOCK-001` latent today), and `100%` arithmetic parity (`serverMatchesAuthoritative = true`).
4. **Silent Data Loss Risk (`ERROR-001` Confirmed in `daily-entry.ts` & `needle.ts`):** Direct source checks confirm unchecked `.update()`/`.insert()`/`.delete()` mutations across `saveDailyEntryCellAction`, `batchSyncDailyEntryAction`, `updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction`, and `bulkSetNeedleFloorsAction` (`needle.ts:475-476`). Minimal `{ error }` checking should accompany Phase 1B/1D before broader Phase 5 sync redesign.

---

## 2. Phase 1 Scope and Authorization

| Sub-Phase | Scope | Current Status |
|---|---|---|
| **Phase 1A** | Read-only live production verification, source audit, & manual SQL package | **AUTHORIZED & EXECUTED (`108` read-only requests, `0` mutations)** |
| **Phase 1B** | Verified schema (`SCHEMA-001`) & legacy table (`SUSP-004`) fixes | **NOT STARTED — Documented Plan Only (`Section 29`)** |
| **Phase 1C** | Critical security, RLS, RPC (`RLS-001/002`, `RPC-SEC-001`), & authz (`AUTH-004`, `RBAC-002`, `PRIV-001`) fixes | **NOT STARTED — Documented Plan Only (`Section 30`)** |
| **Phase 1D** | Pagination (`DATA-001`, `PAGINATION-001`), stock/report (`STOCK-001`, `REPORT-001`), & Dhaka timezone (`DATE-001`) fixes | **NOT STARTED — Documented Plan Only (`Section 31`)** |

*(Owner policy constraints from Section 4 — `60m` heartbeat/Dashboard/Display stats, zero fixed TV hours, daily/manual Organogram, `~7d` sync window + historical editability, `10–20 KBps` Daily Entry, PWA end target — are preserved untouched as future gates without implementing them in Phase 1A.)*

---

## 3. Previous Reports Reviewed

All prior artifacts in [`site-reports/`](file:///e:/PROJECT/htdocs/mcdERP/site-reports) were reviewed and reconciled under the **Owner's Revised 16-Phase Consolidated Roadmap**:
- [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md)
- [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) (`BL-001..BL-030`)
- [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) & [`supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv) (`BL-031..BL-042`)
- [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md) (`BL-043..BL-055`)
- [`PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md) (`BL-056..BL-074`)
- [`PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md) (`BL-075..BL-100`)
- [`PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md) (`BL-101..BL-120`; **earlier 21-phase numbering superseded cleanly by 16-phase structure**)

---

## 4. Current Repository and Production Environment

| Dimension | Verified State (`2026-12-15 15:06 Asia/Dhaka`) | Source / Verification Method |
|---|---|---|
| **Git Branch & HEAD** | `implement-1.00-PWA-switching-supabase-optimization` @ `eac72e4` (`chore(docs): move implementation report markdown files into site-reports/`) | `git branch`, `git log` |
| **Tracked Modifications** | **`0`** modified tracked files (`clean`) | `git diff --stat` / `git status -s` |
| **Untracked Files** | `site-reports/` prior reports (`0.1`, `0A`, `0B`, `0C`, `0D`, `0`, `supabase_logs.csv`) + new `PHASE_1A` report | `git status -s` |
| **Framework & Runtime** | `next@15.5.28`, `react@^18.3.1`, `node@v24.15.0`, `@supabase/supabase-js@2.118.0` (`^2.45.4` spec), `@supabase/ssr@^0.5.2` | `package.json`, `node -v`, Phase 0C |
| **Build Config** | `next.config.ts` (`experimental.serverActions.allowedOrigins`, `/running-needle` redirects); `vercel.json` (`{"framework":"nextjs"}`); `.next` on disk is `next dev` (`BUILD_ID: iO4ice11-BQc5U8eyFnyr`) | Direct read |
| **Migrations Directory** | `supabase/migrations/` (`32` `.sql` files from `20241001000001` through `20261214000000`); `supabase/.temp/cli-latest = v3.4.0` | Directory listing |
| **Supabase Access Available** | `.env.local` provides `NEXT_PUBLIC_SUPABASE_URL` (`*.supabase.co`, project ref redacted) & `SUPABASE_SERVICE_ROLE_KEY` -> **PostgREST OpenAPI + `HEAD count=exact` HTTP access active**. **No `psql`, `supabase` CLI, `vercel` CLI, or `DATABASE_URL` in env!** | `verify_phase1a_prod.mjs`, `Get-Command` |
| **PostgreSQL Exact Version** | **Unavailable directly** *(OpenAPI/REST hides exact minor PG patch; query `SELECT version()` in Manual SQL Package #1)* | Missing Direct SQL |
| **PostgREST Effective Limit** | **`1,000` rows per response** *(live `HTTP 206` `0-999/*` confirmed)* | Phase 0 / 0D `HEAD` probes |
| **Business Timezone** | `Asia/Dhaka` (`UTC+06:00`, `BANGLADESH_TIMEZONE` in `display-settings.ts:283`); mixed UTC/local elsewhere (`Section 23`) | Direct code inspection |

---

## 5. Production Deployment Verification

- **Repo vs Production Telemetry (`Verification Status: PARTIAL / DEPLOYMENT ISSUE FLAGGED`):**
  - `.env.local` sets `APP_URL=http://localhost:...` (`appUrlIsLocalhost: true`) and **no `.vercel/` directory or Vercel CLI authentication** exists in this workspace (`Test-Path .vercel = False`), so the exact active **Vercel Production Commit SHA** cannot be retrieved directly from Vercel APIs here.
  - **Live Evidence Indicating Earlier Deploy Lag vs Recent Feature Parity:** Comparing live OpenAPI schema (`20` tables including `avatar_thumbnail_path` from `20261214000000` and `needle_floor_transfer_history` from `20261111000000`) confirms recent commits' DB migrations **except `20261024090000`** were applied, while `2026-12-15T04:24Z–04:35Z` `supabase_logs.csv` captured live production `GET /rest/v1/needle_daily_sheets?select=id,status,req_no` calls (`SCHEMA-001` matching `HEAD` `daily-entry.ts:368`). However, **without Vercel deployment SHA verification**, local `HEAD` (`eac72e4`) cannot be assumed identical to hosted Vercel production (**Deployment Verification Issue: Owner must confirm active Vercel Deployment Commit SHA matches `eac72e4` before deploying Phase 1B–1D**).

---

## 6. Production Database Schema

Live OpenAPI (`GET /rest/v1/`, HTTP `200`, `2026-12-15T09:06Z`) exposes **20 `public` tables** and **8 RPCs**, re-confirming 100% of schema structure observed in Phase 0D (`0` unexpected schema changes since morning):

- **Operational Ledger & Sheets (`6` tables):** `needle_running_transactions` (`15` cols, `7,237` rows), `needle_new_transactions` (`15` cols, `2,306` rows), `needle_idle_transactions` (`15` cols, `349` rows), `needle_bnr_records` (`12` cols, `660` rows), `needle_floor_transfer_history` (`18` cols, `1` row), and **`needle_daily_sheets` (`9` cols — MISMATCHED, missing `req_no`, `1,070` rows)**.
- **Catalog, Floor & Config (`8` tables):** `normal_needle_items` (`12` cols, `359` rows), `idle_needle_items` (`12` cols, `42` rows), `normal_needle_floor_assignments` (`6` cols incl. `entry_type`, `643` rows), `idle_needle_floor_assignments` (`5` cols, `65` rows), `floors` (`9` cols, `16`), `floor_locations` (`8` cols, `8`), `designations` (`8` cols, `9`), `system_settings` (`10` cols, `28`).
- **Identity, RBAC & Audit (`6` tables):** `profiles` (`20` cols, `25` total / `23` active / `0` deleted), `roles` (`7` cols, `6`), `permissions` (`7` cols, `108`), `role_permissions` (`2` cols, `337`), `user_access_tokens` (`11` cols, `28`), `audit_logs` (`10` cols, `918`).

---

## 7. Migration History Verification

`HEAD /rest/v1/schema_migrations` returns `404` (`supabase_migrations` schema is not exposed via PostgREST). Applied status below is inferred from live OpenAPI columns/RPCs/constraints, while direct `supabase_migrations.schema_migrations` inspection is queued in **Manual SQL Package #1 (`Section 37`)**:

| Migration Range / File | Expected Change | Recorded `schema_migrations` Status | Actual Schema Status (`Live Verified`) | Future Action |
|---|---|---|---|---|
| `20241001000001`–`08` | Core auth/RBAC/audit/locations/legacy `needle_*` | **Unverified (`SQL #1`)** | Core tables live; `needle_items`/`needle_floor_assignments` dropped by `1023000002` | Confirm SQL `#1` |
| `20261022000000`–`20261023000002` | Split `normal_*` & `idle_*` catalogs + RPCs | **Unverified (`SQL #1`)** | **Confirmed Live** (`normal_*`/`idle_*` live; legacy tables `404`) | Confirm SQL `#1` |
| `20261023100000`–`20261024000000` | Daily entry v1 + `entry_type` on `normal_*_assignments` | **Unverified (`SQL #1`)** | **Confirmed Live** (`427` running + `216` new assignments) | Confirm SQL `#1` |
| **`20261024090000_daily_sheets_req_no.sql`** | **`ADD COLUMN IF NOT EXISTS req_no TEXT` on `needle_daily_sheets`** | **Unverified (`SQL #1`)** | **DEFINITELY NOT APPLIED (`400 / 42703` live, `9` cols)** | **Apply in Phase 1B** |
| `20261025080000`–`20261115120000` | Idempotency (`client_operation_id`), Realtime, Transfers, Settings | **Unverified (`SQL #1`)** | **Confirmed Live** (`client_operation_id` indexes, `needle_floor_transfer_history` & 5 transfer RPCs present) | Confirm RT SQL `#4` |
| **`20261125000000_*` (2 files)** | Admin employee ID update **AND** `dashboard_general_settings` | **Collision Risk (`SQL #1` required!)** | Dashboard settings live (`system_settings = 28` rows) | Verify both recorded safely in `SQL #1` |
| `20261125120000`–`20261214000000` | Soft delete, Organogram, Display RT/perms, `avatar_thumbnail_path` | **Unverified (`SQL #1`)** | **Confirmed Live** (`avatar_thumbnail_path`, `deleted_at` present; `1` active profile has thumb (`22/23` missing)) | Confirm SQL `#1` |

---

## 8. `SCHEMA-001` Verification — Missing `needle_daily_sheets.req_no`

- **Live Confirmation (`Confirmed in Current Production`):** `needle_daily_sheets` has **9 columns** (`id, entry_date, floor_id, category, status, created_by, updated_by, created_at, updated_at`), lacks `req_no`, and returns **HTTP `400`** (`42703`) to `HEAD /rest/v1/needle_daily_sheets?select=req_no&limit=0`. No subsequent migration dropped it — [`20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) (`ADD COLUMN IF NOT EXISTS req_no TEXT` nullable) was simply skipped on hosted production.
- **Requisition Dual-Layer Semantics & Live Values:** Live invariant probes confirm **`1,158` transaction rows** already store transaction-level `req_no` (`860` running, `187` new, `111` idle), which works independently via `RECEIVE` rows. Sheet-level `needle_daily_sheets.req_no` was designed cleanly to store a floor's session header REQ even before all rows have `RECEIVE` quantities and to preserve header REQ across updates.
- **All 7 Inspected Code Paths (`daily-entry.ts` & `daily-report-service.ts`):**
  1. `getDailyEntrySheetAction()` (`daily-entry.ts:368-380`): Fails `42703`, ignores `42703` (only checks `42P01`/`PGRST205`), returning `sheetId: null`, `sheetStatus: 'draft'`, falling back to transaction `req_no`.
  2. `getOfflineStockHistorySyncAction()` (`line 1724`): Selects `req_no` inside `fetchAllRowsPaginated` -> **throws `42703` & fails offline stock history completely**!
  3. `saveDailyEntryCellAction()` (`lines 586-619`) & `batchSyncDailyEntryAction()` (`lines 1212-1245`): Fail initial sheet lookup `42703` -> execute duplicate `INSERT` -> hit `23505` unique conflict -> fall back to `SELECT id` (`3` queries instead of `1` per save!). Line `727` & `1400` swallow `req_no` update error in `try/catch {}`.
  4. `updateSheetRequisitionNoAction()` (`lines 1018-1054`) & `updateRowRequisitionNoAction()` (`lines 1098-1129`): **Do not inspect `{ error }` on `.update()`/`.insert()`** (`FALSE SUCCESS`: return `{ success: true }` when sheet `req_no` write failed `42703`!).
  5. `getDailyReportData()` (`daily-report-service.ts:144-202`): Receives `sheetId = null` from step 1, skips querying `needle_daily_sheets.created_by`, and falls back to **current viewer's `actor.profile.name`** ("Prepared By" misattribution)!

---

## 9. `SCHEMA-002` Verification — Duplicate Migration Timestamp `20261125000000`

Two repository migration files share exact prefix `20261125000000`: `20261125000000_change_admin_employee_id.sql` and `20261125000000_dashboard_general_settings.sql`. Because `schema_migrations` is hidden from PostgREST, how Supabase CLI recorded both versions (`version` primary key!) cannot be verified remotely here. Do **not** rename files or run `db push` / `migration repair` until Manual SQL Query `#1` (`Section 37`) confirms exact `supabase_migrations.schema_migrations` rows!

---

## 10. `SUSP-004` Verification — Legacy Assignment Table References

- **Verified Live & In Source (`Confirmed in Current Production & Source Code`):**
  - Live probes `HEAD /rest/v1/needle_floor_assignments` & `HEAD /rest/v1/needle_idle_floor_assignments` both returned **HTTP `404` (`PGRST205`)**.
  - Live replacement tables verified via OpenAPI: `normal_needle_floor_assignments` has **6 columns** (`id, needle_item_id, floor_id, entry_type, created_at, updated_at` — `643` rows: `427` running + `216` new) and `idle_needle_floor_assignments` has **5 columns** (`id, needle_item_id, floor_id, created_at, updated_at` — `65` rows).
  - **CRITICAL COLUMN CATCH (`No active Column!`):** Neither `normal_needle_floor_assignments` nor `idle_needle_floor_assignments` has an `active` boolean column (assignments exist purely as present rows via `DELETE`/`INSERT` in `set_normal_needle_floors` / `set_idle_needle_floors`, while item-level `active` lives on `normal_needle_items` / `idle_needle_items`). Direct inspection of [`src/app/actions/daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1626-L1658) proves `getOfflineStockHistorySyncAction()` **both** queries the dropped tables (`needle_idle_floor_assignments` at `line 1628`, `needle_floor_assignments` at `lines 1643, 1653`) **AND calls `.eq('active', true)` at `lines 1631, 1647, 1656`**! A blind table-name search-and-replace without removing `.eq('active', true)` (matching `getAuthorizedNeedleMasterCacheAction()` at `lines 207–244`) would immediately trigger `42703: column *.active does not exist` in Phase 1B!
  - Because `reconcileAfterTransferMutation()` (`daily-entry-shell.tsx`) triggers `getOfflineStockHistorySyncAction()`, offline transfer edits/deletes currently hit `404` (`line 1628/1643`), then `42703` on `.active`, and then `42703` on `needle_daily_sheets.req_no` (`line 1724`).

---

## 11. Live RLS Policies (`RLS-001`)

Direct `pg_policies` access is unavailable via PostgREST (`Manual SQL Package #2` in Section 37). Authoritative migration state (`20261023100000`, `20261111000000`, `20261023000002`, `20241001000005`) is documented below as **`Migration-Verified / Live Unverified (Pending SQL #2)`**:

| Table | Migrated RLS Enabled | Migrated `SELECT` Policy | Migrated `INSERT` / `UPDATE` / `DELETE` Policies | Effective Client Grants (`Mig.`) | Security Assessment (`Pending Live SQL #2`) |
|---|---|---|---|---|---|
| `needle_running_transactions` | Yes | `TO authenticated USING (true)` | `ALL TO authenticated USING (true) WITH CHECK (true)` | `ALL` to `authenticated` | **`P0 CRITICAL (`RLS-001`)**: Bypasses floor/category boundaries if live matches migration!` |
| `needle_new_transactions` | Yes | `TO authenticated USING (true)` | `ALL TO authenticated USING (true) WITH CHECK (true)` | `ALL` to `authenticated` | **`P0 CRITICAL (`RLS-001`)**` |
| `needle_idle_transactions` | Yes | `TO authenticated USING (true)` | `ALL TO authenticated USING (true) WITH CHECK (true)` | `ALL` to `authenticated` | **`P0 CRITICAL (`RLS-001`)**` |
| `needle_daily_sheets` | Yes | `TO authenticated USING (true)` | `ALL TO authenticated USING (true) WITH CHECK (true)` | `ALL` to `authenticated` | **`P0 CRITICAL (`RLS-001`)**` |
| `needle_bnr_records` | Yes | `TO authenticated USING (true)` | `ALL TO authenticated USING (true) WITH CHECK (true)` | `ALL` to `authenticated` | **`P0 CRITICAL (`RLS-001`)**` |
| `needle_floor_transfer_history` | Yes | `TO authenticated USING (true)` | `service_role` only (`ALL`) | `SELECT` to `authenticated` | **`P1 (`RLS-002`)**: Cross-floor transfer history readable via direct JWT!` |
| `normal_needle_floor_assignments` | Yes | Check `20261023000002` | Check `20261023000002` | Read (`authenticated`), writes `service_role`/RPC | Verify live (`SQL #2`) |
| `idle_needle_floor_assignments` | Yes | Check `20261023000002` | Check `20261023000002` | Same | Verify live (`SQL #2`) |

---

## 12. Effective Table Privileges

All `318` application `.from()` calls run on Next.js servers through `getAdminClient()` (`service_role`), meaning **browser client sessions NEVER require direct `INSERT`, `UPDATE`, `DELETE`, or `SELECT` privileges on transaction/sheet/BNR/audit tables** (except Realtime WAL authorization on `SELECT` for scoped `useDailyEntryRealtime`). Removing `GRANT INSERT, UPDATE, DELETE ON needle_* TO authenticated` will not break any Next.js UI or Server Action functionality (`Section 30` plan). Exact live `information_schema.table_privileges` awaits **SQL Package #2**.

---

## 13. RPC Security and Execution Privileges (`RPC-SEC-001`)

Verified from `supabase/migrations/*.sql` and live OpenAPI (`/rpc/*`, `8` live functions):

| Function Signature | Security Mode | Owner (Mig.) | `search_path` (`Mig.`) | `PUBLIC` / `anon` | `authenticated` Access (`Mig.`) | `service_role` | Authorization Risk (`Pending Live SQL #3`) |
|---|---|---|---|---|---|---|---|
| `transfer_needle_stock_atomic(...)` | **`SECURITY DEFINER`** | `postgres` (def.) | Set (`public`) | Revoked (`20261023100000:412`) | **`GRANTED` (`line 413`)!** | Granted | **`P0 CRITICAL`**: Direct JWT `/rpc/` bypasses app perms & spoofs `p_actor_id`! |
| `edit_needle_floor_transfer_atomic(...)` | **`SECURITY DEFINER`** | `postgres` | `pg_catalog, public` | **PostgreSQL Default `PUBLIC EXECUTE` OMITTED `REVOKE` (`20261111000000`)!** | **Granted via `PUBLIC`!** | Granted | **`P0 CRITICAL`**: Can edit any floor's transfer directly & pass arbitrary `p_actor_id`! |
| `delete_needle_floor_transfer_atomic(...)` | **`SECURITY DEFINER`** | `postgres` | `pg_catalog, public` | **Default `PUBLIC EXECUTE` (`REVOKE` omitted!)** | **Granted via `PUBLIC`!** | Granted | **`P0 CRITICAL`**: Can cancel any floor's transfer directly! |
| `validate_needle_floor_stock_after_delta(...)` | **`SECURITY DEFINER`** | `postgres` | `pg_catalog, public` | **Default `PUBLIC EXECUTE`** | **Granted via `PUBLIC`!** | Granted | **`P1`**: Leaks floor stock existence across floors! |
| `resolve_needle_transfer_pair_locked(...)` | **`SECURITY DEFINER`** | `postgres` | `pg_catalog, public` | **Default `PUBLIC EXECUTE`** | **Granted via `PUBLIC`!** | Granted | **`P1`**: Reads/locks paired transfers across any floor! |
| `get_needle_tx_table_name(p_category)` | `IMMUTABLE` (Invoker) | `postgres` | `pg_catalog, public` | Default `PUBLIC` | Granted | Granted | Low (pure string mapper) |
| `set_normal_needle_floors(...)` | Invoker | `postgres` | Verify | Check migration | Denied by `table` RLS unless admin RLS | Granted | Check live `SQL #3` |
| `set_idle_needle_floors(...)` | Invoker | `postgres` | Verify | Check migration | Same | Granted | Check live `SQL #3` |

---

## 14. Audit Log and Transfer History Security (`RLS-002`)

[`20241001000005_audit.sql:45-50`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20241001000005_audit.sql#L45-L50) defines `authenticated_select_audit_logs FOR SELECT TO authenticated USING (true)`, and [`20261111000000_floor_transfer_management.sql:158-159`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261111000000_floor_transfer_management.sql#L158-L159) defines `Allow read needle_floor_transfer_history for authenticated FOR SELECT TO authenticated USING (true)`. Both UI consumers (`administration/audit/page.tsx` and `actions/floor-transfers.ts`) already execute strictly via server `getAdminClient()` after checking permissions (`admin.audit.view`, `floor_transfer.*`). Restricting both tables to `service_role` only breaks zero legitimate functionality (`Pending Live SQL #2`).

---

## 15. Application Authorization Findings (`AUTH-004`, `RBAC-002`, `PRIV-001`)

All three defect groups are **100% Confirmed in Current Source Code** via Phase 1A direct file inspection:

| Finding | Confirmed Source Locations | Verified Defect | Impact |
|---|---|---|---|
| **`AUTH-004`** | All `6` `/api/reports/*/route.ts` files (`present-balance-excel:8`, `regular-daily-stock-excel:11`, `regular-monthly-stock-excel:16`, `monthly-stock-excel` re-export, `regular-closing-stock-excel:8`, `stock-excel:7`) | Call `getCurrentUserFull()` instead of `getActiveApiActor()`! Disabled, `pending_activation`, or `credential_reset_required` users holding an unexpired session cookie bypass top-route `account_state !== 'active'` rejection unless downstream action calls `requireActiveAccount()` (`daily-stock` routes DO call `reports.ts`, whereas **`regular-daily-stock-excel`** & **`regular-monthly-stock-excel`** call `getBatch*` directly and **`NEVER` call `requireActiveAccount()`**!). | Disabled/pending user with valid JWT can download Regular Daily/Monthly bulk Excel workbooks! |
| **`RBAC-002`** | `regular-daily-stock-excel/route.ts:17-33,62-81`; `regular-monthly-stock-excel/route.ts:22-39,73-92`; `daily-entry.ts:997,1073` (`updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction`) | 1) Bulk Excel routes pass OR-gate if user has ANY report permission (e.g., `needle.daily_report.export_present_excel`), then parse raw `?categories=RUNNING,NEW,IDLE` directly into `getBatchDailyReportData`/`getBatchMonthlyReportData` without per-category filtering! *(Commit `8af0e3f` fixed Daily Entry & UI Daily Reports after `4ad65e7`, but missed these `2` API routes & req-no actions!)* <br>2) `updateSheet/RowRequisitionNoAction` check `isUserAuthorizedForFloor()` but **omit `canAccessCategory()`**, letting a `RUNNING`-only user on Floor A mutate `NEW` req_no on Floor A! | Unauthorized category data export & requisition mutation |
| **`PRIV-001`** | `daily-report-service.ts:138,354`; `monthly-report-service.ts:160` | `try { actor = await requireActiveAccount() } catch { actor = { profile: { name: 'System Operator' }, isSiteAdmin: true } }` — swallows auth exceptions and assumes **Site Admin privileges** whenever called without explicit `actor`! | Unsafe fail-open fallback on any internal caller omission |

---

## 16. Realtime Publication Verification

Migrations [`20261027000000`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261027000000_daily_entry_realtime.sql) and [`20261207000000`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261207000000_digital_display_settings_and_permissions.sql) place **8 tables** into `supabase_realtime` with `REPLICA IDENTITY FULL`:
`needle_daily_sheets`, `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`, `profiles`, `roles`, `designations`. *(Verify live via Manual SQL Package #4.)*

### Security Remediation Dependency Matrix for Realtime
1. **Tightening `SELECT` RLS on Daily Entry (`RLS-001` in Phase 1C):** Supabase Realtime evaluates each subscriber's `SELECT` RLS policy on Postgres WAL changes before sending events to `useDailyEntryRealtime`. Therefore, narrowing `SELECT` on those `5` tables **MUST preserve `auth_can_access_floor_category(floor_id, category)`** so operators still receive `INSERT`/`UPDATE`/`DELETE` patches for their authorized floors! Note also that `DELETE` WAL payloads under RLS must be tested cleanly in staging (`Phase 1C` regression test).
2. **`profiles` / `roles` / `designations` Publication Membership:** `profiles` (`authenticated_select_own_profile` RLS) currently triggers own-user Digital Display reloads (`REALTIME-001`) on `3m` heartbeats; keeping or removing `profiles`/`roles`/`designations` from `supabase_realtime` belongs cleanly to **Phase 2+ Background/Organogram Optimization**, NOT Phase 1C security (unless RLS proves leaky in SQL #2).

---

## 17. Updated Transaction Row Counts (`Measured 2026-12-15 15:06 Asia/Dhaka`)

| Table | Phase 0 (`10:30 BST`) | Phase 0D (`11:22 BST`) | **Phase 1A Live (`15:06 BST`)** | Delta Today | Notes |
|---|---:|---:|---:|---:|---|
| `needle_running_transactions` | `7,229` | `7,231` | **`7,237`** | `+8` | Active intraday growth |
| `needle_new_transactions` | `2,302` | `2,306` | **`2,306`** | `+4` | Matches morning growth |
| `needle_idle_transactions` | `349` | `349` | **`349`** | `0` | Stable |
| `needle_daily_sheets` | `1,066` | `1,066` | **`1,070`** | `+4` | All `'draft'` (`sheets_non_draft = 0`) |
| `needle_bnr_records` | `660` | `660` | **`660`** | `0` | — |
| `normal_needle_floor_assignments` | `643` | `643` | **`643`** (`427` run / `216` new) | `0` | `64.3%` of `1,000` PostgREST cap! |
| `idle_needle_floor_assignments` | `65` | `65` | **`65`** | `0` | Safe margin |
| `audit_logs` | `917` | — | **`918`** | `+1` | — |

---

## 18. Pagination Risk Matrix (`Effective Limit = 1,000 Rows`)

Complete `HEAD count=exact` breakdown across all **16 production floors × 3 categories (`48` checks, `15:06 BST`)**:

| Floor | Running Rows | Rem. to `1k` | `RUNNING` Tier | New Rows | Idle Rows | Top Query Filter Verified (`daily-entry.ts:386`) | Unbounded Queries Affecting Floor |
|---|---:|---:|---|---:|---:|---|---|
| **`FL-I`** (`I Floor`) | **`693`** | **`307`** | **Monitor (`500–749`)** | `186` | `13` | `37` assigned items -> **`693` matching rows (`100%`)** | `daily-entry.ts:386,676,886,1343` (Unpaginated!) |
| **`FL-H`** (`H Floor`) | **`691`** | **`309`** | **Monitor (`500–749`)** | `288` | `18` | `39` assigned items -> **`691` matching rows (`100%`)** | Same |
| **`FL-C`** (`C Floor`) | **`675`** (`+3` vs `0D`) | **`325`** | **Monitor (`500–749`)** | `188` | `29` | Same floor (`floor_id` max bound = `675`) | Same |
| **`FL-G`** | `656` | `344` | Monitor | `253` | `10` | `<= 656` | Same |
| **`FL-A`** | `628` | `372` | Monitor | `118` | `55` | `<= 628` | Same |
| **`FL-F`** | `620` | `380` | Monitor | `253` | `16` | `<= 620` | Same |
| **`FL-B`** | `610` | `390` | Monitor | `154` | `26` | `<= 610` | Same |
| **`FL-D`** | `574` | `426` | Monitor | `212` | `21` | `<= 574` | Same |
| **`FL-J`** | `525` | `475` | Monitor | `129` | `46` | `<= 525` | Same |
| **`FL-K`** | `511` (`+3` vs `0D`) | `489` | Monitor | `150` | `21` | `<= 511` | Same |
| **`FL-SMP`** | `363` | `637` | Safe `<500` | `112` | `23` | `<= 363` | Same |
| **`FL-E`** | `349` | `651` | Safe `<500` | `74` | `68` | `<= 349` | Same |
| **`FL-EMB`** | `156` | `844` | Safe `<500` | `104` | `0` | `<= 156` | Same |
| **`FL-M`** | `81` | `919` | Safe `<500` | `54` | `0` | `<= 81` | Same |
| **`FL-TC`** | `61` | `939` | Safe `<500` | `10` | `3` | `<= 61` | Same |
| **`FL-L`** | `44` | `956` | Safe `<500` | `21` | `0` | `<= 44` | Same |

- **Additional Critical Pagination Findings (`PAGINATION-001`):**
  1. **Multi-Floor Unordered Pagination (`daily-entry.ts:1488, 1626–1766`):** `getOfflineStockHistorySyncAction` queries ALL authorized floors simultaneously (`<= 7,237` rows for a Site Admin!), calling a duplicated `fetchAllRowsPaginated(pageSize=1000)` **WITHOUT `.order('id')`** across `7` queries — PostgreSQL heap/index scans across `8` pages (`> 1,000` rows) are **non-deterministic** and can skip/duplicate rows cleanly during concurrent edits!
  2. **`normal_needle_floor_assignments` (`daily-entry.ts:207, 216`):** Currently **`643 / 1,000`** (`64.3%`) across `16` floors with **no pagination**!
  3. **`needle.ts:14` Extra Round-Trip:** `fetchAllNeedleRows` triggers a redundant trailing empty query when rows divide evenly by `1,000`.
  4. **`floor-transfers.ts:192`:** Fallback stock validation omits pagination.

---

## 19. Transaction Uniqueness Verification

Verified directly across all transactions on representative high-volume **`FL-I` (`892` rows)** and low-volume **`FL-TC` (`74` rows)**:
- **`0` duplicate `(transaction_date, needle_item_id, transaction_type)` rows** exist on either `FL-I` or `FL-TC` (`RUNNING`, `NEW`, `IDLE`).
- **Database Constraint Reality:** `client_operation_id` has unique partial indexes (`uq_idx_*_client_op_id`), preventing network replay duplicates. However, no unique constraint protects non-transfer `(transaction_date, floor_id, needle_item_id, transaction_type)` against two distinct devices inserting on the same cell simultaneously — a database-wide SQL uniqueness check across all `16` floors is provided in **Manual SQL Package #6 (`Section 37`)** before adding future DB upsert rules (`Phase 5`).

---

## 20. Database Relationship Integrity

Live bounded `HEAD count=exact` invariants across **100% of production tables (`2026-12-15 15:06 BST`)**:

| Integrity Invariant | Live Count | Status |
|---|---:|---|
| Non-`OPENING` transactions with `daily_sheet_id IS NULL` (`running` / `new` / `idle`) | **`0` / `0` / `0`** | **Clean (`0` orphaned tx rows!)** |
| Ledger rows with negative `quantity < 0` (`running` / `new` / `idle`) | **`0` / `0` / `0`** | **Clean (`CHECK quantity >= 0` holds)** |
| `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` rows (`running` / `new` / `idle`) | **`0` / `0` / `0`** | **Clean (`STOCK-001` remains latent)** |
| Active `TRANSFER_IN` / `TRANSFER_OUT` ledger rows (`running` / `new` / `idle`) | **`0` / `0` / `0`** | **Matches `1` `'cancelled'` row in `needle_floor_transfer_history`** |
| `needle_daily_sheets` non-draft (`status != 'draft'`) | **`0`** (`1,070` `'draft'`) | Clean |
| `normal_needle_items` with `unit_price_usd IS NULL` | **`59` / `359`** (`16.43%`) | **`PRICE-001`**: Valued at `$0` silently in valuation Excel exports |
| Active `profiles` missing `avatar_thumbnail_path` | **`22` / `23`** | Backfill still optional (`SUSP-005`) |

*(Full 16-floor FK / orphaned-reference SQL join verification is included cleanly in Manual SQL Package #6.)*

---

## 21. Independent Stock Calculation Verification

Executed read-only chronological End-of-Day ledger verification across **high-volume `FL-I`** and **low-volume `FL-TC`** covering all `3` needle categories up to `2026-12-15` (`Asia/Dhaka`):

| Floor / Category | Rows Checked | Distinct Items | Nov-30 Closing Sum | Dec-15 Present Sum | EOD Negative Item-Days | Min EOD Bal | Server Formula Match (`daily-entry.ts:487`) | Status |
|---|---:|---:|---:|---:|---:|---:|---|---|
| **`FL-I` (`RUNNING`)** | `693` | `37` | `2,314` | `2,315` | **`0`** | `0` | **Exact Match** (`true`) | **Verified Clean** |
| **`FL-I` (`NEW`)** | `186` | `13` | `399` | `491` | **`0`** | `0` | **Exact Match** (`true`) | **Verified Clean** |
| **`FL-I` (`IDLE`)** | `13` | `4` | `13` | `8` | **`0`** | `0` | **Exact Match** (`true`) | **Verified Clean** |
| **`FL-TC` (`RUNNING`)** | `61` | `7` | `185` | `264` | **`0`** | `0` | **Exact Match** (`true`) | **Verified Clean** |
| **`FL-TC` (`NEW`)** | `10` | `4` | `74` | `72` | **`0`** | `0` | **Exact Match** (`true`) | **Verified Clean** |
| **`FL-TC` (`IDLE`)** | `3` | `3` | `15` | `15` | **`0`** | `0` | **Exact Match** (`true`) | **Verified Clean** |

*(Note: Remaining `14` floors' end-of-day balance sweep across all categories is packaged cleanly in Manual SQL Package #7 without downloading full row payloads over REST.)*

---

## 22. Server, Client and Report Calculation Parity (`STOCK-001`, `REPORT-001`)

Re-verified exact line-level code behavior in Phase 1A:
1. **`STOCK-001` (`Confirmed in Current Source Code; Latent Live`):** Server (`daily-entry.ts:487,697-707,1364-1373`) includes `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` in `previous` & `present`. Client `DailyEntryRowItem` (`src/types/index.ts`), `daily-entry-shell.tsx:906-907` (`const newPrev = Math.max(0, r.previous + delta); const present = newPrev + r.received + r.transfer_in - r.delivery - r.transfer_out`), and IDB `resolveDayValues()` (`daily-entry-db.ts:1716-1769`) **omit adjustments** AND clamp `newPrev >= 0` (`906`).
2. **`REPORT-001` (`Confirmed in Current Source Code`):** [`dashboard-data-service.ts:277-405`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts#L277-L405) computes 12-month trend closing stocks across all floor transactions **without `assignedItems` filtering**, clamps `Math.max(0, bBalance)` per category, and evaluates up to `target.endDate` (`monthEnd` instead of clamping to `today` like `monthly-report-service.ts:151-153`), creating divergence between Dashboard trends and Monthly Reports!

---

## 23. Timezone and Date Boundary Findings (`DATE-001`)

Verified direct source conflicts (`00:00–05:59 Asia/Dhaka` = `18:00Z–23:59Z` previous UTC date):
- **Correct Reference Implementation:** `getDhakaBusinessDateParts()` in [`src/lib/digital-display/display-settings.ts:304`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/digital-display/display-settings.ts#L304) using `Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka' })`.
- **Broken UTC Calls:** [`src/app/(protected)/dashboard/page.tsx:22`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/dashboard/page.tsx#L22), `dashboard-client.tsx:61,82`, `regular-report-client.tsx:60`, [`daily-entry.ts:48`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L48) (`generateReqNo`), `pdf-multi-generator.ts:504`, and all active `/api/reports/*` routes (`present-balance-excel:14`, `regular-daily-stock-excel:36`, `regular-closing-stock-excel:31`, `stock-excel:13`) call `new Date().toISOString().slice(0, 10)` (**UTC**!).
- **Runtime-Local Calls:** `monthly-report-service.ts:149` and `regular-monthly-stock-excel/route.ts:43` (`now.getFullYear()/getMonth()/getDate()`) resolve to UTC on Vercel serverless runtime while resolving to BST on Dhaka laptops — returning **wrong month cutoffs between `00:00–05:59 BST` on the 1st of the month**! `dashboard-aggregations.ts:323-326` mixes UTC date parsing with `.setDate(getDate() - 60)`.
- **Phase 1D Fix:** Export shared `getDhakaTodayStr()` / `getDhakaDateParts()` helper from `src/lib/date/dhaka.ts` across all date defaults and cutoffs.

---

## 24. False-Success and Pending-Operation Risks (`ERROR-001`)

Directly verified in [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts) and [`needle.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/needle.ts):
1. **`saveDailyEntryCellAction()` (`daily-entry.ts:644, 657, 727, 730, 741, 751, 775`):** BNR `upsert`/`delete`, transaction `update`/`insert`/`delete`, and header/tx `req_no` updates do **NOT** extract or check `{ error }` (with `try {} catch {}` ignoring exceptions on lines `726-736`), returning `{ success: true }` to the browser even on PostgreSQL write rejection!
2. **`batchSyncDailyEntryAction()` (`daily-entry.ts:1291, 1305, 1400, 1403, 1414, 1425, 1439`):** Identical unchecked mutations — if Postgres returns a constraint/network/timeout error, `batchSyncDailyEntryAction` pushes **`success: true` (`line 1445`)**, causing `DailyEntryShell` (`pending_queue`) to **permanently delete the unsaved pending operation from IndexedDB**!
3. **`updateSheetRequisitionNoAction()` (`1028, 1049`) & `updateRowRequisitionNoAction()` (`1107, 1114, 1122`):** Confirm `req_no` saves as `"Saved"` (`{ success: true }`) even while `42703` rejects every `needle_daily_sheets.req_no` write in live production!
4. **`getDailyEntrySheetAction()` (`line 375`):** Swallows `42703` silently (`sheetData = null`, returning `sheetStatus: 'draft'`).
5. **`needle.ts` (`lines 447, 475-476`):** Swallows RPC & assignment fallback `.delete()`/`.insert()` errors.
- **Scoping Decision (`Section 21`):** Minimal fail-fast `{ error }` propagation + stop-swallowing-`req_no` fixes (`1B` for schema-coupled calls + `1D` or immediate safety patch for `644..1439`) prevent silent queue deletion **immediately**, without waiting for the full Phase 5 sync manager rewrite!

---

## 25. Authentication Failure Verification (`AUTH-002`)

- **Confirmed CSV Evidence (`Confirmed in Historical Production Logs`):** `7` `POST /auth/v1/token?grant_type=refresh_token` **HTTP `400`** failures occurred at exact `:30s` marks every `180s` (`04:24:30.769Z`–`04:42:31.129Z`) from `Vercel Edge Functions` (`src/middleware.ts:51`).
- **Missing Auth JSON Sub-Code:** Internal Supabase Auth Logs (`invalid_grant` vs `refresh_token_already_used` vs `expired`) remain unavailable via PostgREST/CLI (`Section 37`).
- **Confirmed Triggering Path & Architectural Caution:** `PresenceProvider` (`presence-provider.tsx:41-48`) runs a blind `180s` `fetch('/api/auth/heartbeat')` that follows `middleware.ts:57`'s `307 -> /login` silently without cancelling the interval. Changing heartbeat to `60m` in future Phase 8 will lower frequency `20×`, **but will NOT fix expired-token handling** — `middleware.ts` returning `401` JSON on `/api/*` + explicit client session-expiry redirects belong in future Phase 2/Phase 8 remediation (out of Phase 1 scope).

---

## 26. Existing Index Inventory

Static extraction across all `32` migration files identified **`74` `CREATE INDEX` declarations** (exact live index sizes & `idx_scan` usage counters await **Manual SQL Package #8**):
- **Well-Covered:** `idx_nrt_floor_date`, `idx_nnt_floor_date`, `idx_nit_floor_date` on `(floor_id, transaction_date)`; single-column `needle_item_id` & `daily_sheet_id` indexes; `uq_idx_*_client_op_id` idempotency partial unique indexes; `idx_nbr_date_floor`; `needle_floor_transfer_history` indexes (`20261111000000`).
- **Identified Gaps (`Phase 1D` / `Phase 2+` Evaluation — Do Not Create in `1A`):**
  1. Missing composite `(floor_id, needle_item_id, transaction_date)` index on all `3` tx tables for single-item stock validation (`saveDailyEntryCellAction:676`, `validate_needle_floor_stock_after_delta`).
  2. Redundant duplicate indexes on `needle_daily_sheets` (`UNIQUE(entry_date, floor_id, category)` + `idx_nds_date_floor_cat`) and `system_settings` (`UNIQUE(setting_key)` + `idx_system_settings_key`).

---

## 27. Production Build Baseline

- **Current Status:** **`PENDING / REQUIRES ISOLATED STAGING BUILD` (`Section 24`)**.
  - `.next/` in `e:\PROJECT\htdocs\mcdERP` contains an active `next dev` session (`BUILD_ID: iO4ice11-BQc5U8eyFnyr`, dev static files total `23.7 MB` raw / `5.19 MB` gz incl. `.map` files), which **must NOT be treated as production transfer size**. Running `npm run build` in the working directory would overwrite `.next/`, and opening a local production server against production `.env.local` risks automated heartbeat/sync traffic.
- **Deferred Staging Procedure (`Isolated`):**
  1. Clone `HEAD` (`eac72e4`) into an isolated CI/staging directory configured against dummy/staging env vars (zero production DB keys).
  2. Run `npm ci && npm run build && npm run start` cleanly.
  3. Capture browser Playwright HAR profiles for `/login`, `/dashboard`, `/needle/daily-entry`, `/digital-display`, and `/organogram` (Cold vs Warm, gzipped JS/CSS/font/img KB, separating `recharts` and `jspdf`).

---

## 28. Consolidated Findings Register *(Phase 1A Re-Evaluated Statuses)*

Using strict status classifications (`Confirmed in current production`, `Confirmed in current source code`, `Confirmed in historical production logs`, `Potential risk`, `Partially verified`, `Requires isolated runtime testing`):

| Finding ID | Previous Status | Current Phase 1A Verification Status | Severity | Required Correction | Sub-Phase | Blocker? |
|---|---|---|---|---|---|---|
| **`SCHEMA-001`** | Confirmed in Prod | **Confirmed in current production** (`400 / 42703`, `9` cols live at `15:06 BST`; `1,158` tx rows hold `req_no`) | **P1** | Apply `20261024090000_daily_sheets_req_no.sql` + error handling | **1B** | **Yes** (`Blocks offline sync & 1724`) |
| **`SCHEMA-002`** | Confirmed Static | **Confirmed in current source code / Unverified live SQL** (`20261125000000` × 2) | **P2** | Verify `schema_migrations` (`SQL #1`) before pushing migrations | **1A SQL -> 1B** | Before CLI push |
| **`SUSP-004`** | Reconciled in `0B` | **Confirmed in current production (`404`) & Confirmed in current source code** (`daily-entry.ts:1628,1643,1653`) | **P1** | Replace `needle_idle_floor_assignments` / `needle_floor_assignments` w/ `idle_*` / `normal_*` | **1B** | **Yes** (`Blocks offline reconcile`) |
| **`RLS-001`** | Unverified live | **Confirmed in migrations / Insufficient evidence live** (`pg_policies` requires `SQL #2`) | **P0** | Run `SQL #2`; revoke `authenticated` direct DML & scope `SELECT` | **1C** *(Immediate if live!)* | **Critical Security** |
| **`RLS-002`** | Unverified live | **Confirmed in migrations / Insufficient evidence live** (`audit_logs`, `transfer_history` `SQL #2`) | **P1** | Drop `authenticated` `SELECT USING(true)` (`service_role` only) | **1C** | **Security** |
| **`RPC-SEC-001`** | Unverified live | **Confirmed in migrations / Insufficient evidence live** (`5` `SECURITY DEFINER` RPCs `SQL #3`) | **P0** | `REVOKE EXECUTE FROM PUBLIC, anon, authenticated; GRANT TO service_role` | **1C** *(Immediate if live!)* | **Critical Security** |
| **`REALTIME-003`** | Architectural gate | **Partially verified** (migrations put `8` tables in RT + `USING(true)` `SELECT`) | **P0** | Preserve authorized Daily Entry `SELECT` scope when tightening `RLS-001` | **1C** | Coupled to `RLS-001` |
| **`AUTH-004`** | Confirmed Static | **Confirmed in current source code** (`6` `/api/reports/*` routes skip `getActiveApiActor()`) | **P1** | Replace `getCurrentUserFull()` w/ `getActiveApiActor()` | **1C** | **Security** |
| **`RBAC-002`** | Confirmed Static | **Confirmed in current source code** (`2` bulk Excel `?categories=`, `daily-entry.ts:997,1073`) | **P1** | Enforce per-category perms on bulk exports & `canAccessCategory()` on req actions | **1C** | **Security** |
| **`PRIV-001`** | Confirmed Static | **Confirmed in current source code** (`daily-report-service:138,354`, `monthly-report-service:160`) | **P2** | Remove silent `{ isSiteAdmin: true }` catch mock; require valid `actor` | **1C** | Defense-in-depth |
| **`DATA-001`** | Monitor (`693/1k`) | **Confirmed Risk in current production** (`FL-I=693` assigned=`693`; `FL-H=691`; `643` assigns; `max_rows=1,000`) | **P0** | Paginate `daily-entry.ts:207,216,386,676,886,1343` & `floor-transfers.ts:192` | **1D** | **Imminent Truncation (`307` left)** |
| **`PAGINATION-001`** | Confirmed Static | **Confirmed in current source code** (`daily-entry.ts:1488`, `7` unordered sync calls, `needle.ts:14`) | **P1** | Single ordered pagination helper (`.order('id')`) + fix `needle.ts:14` | **1D** | Blocks multi-floor sync |
| **`STOCK-001`** | Latent (`0` live adj) | **Confirmed in current source code (`0` live adj rows at `15:06 BST`)** | **P1** | Include signed `adjustment` across types, `daily-entry-shell.tsx`, & `daily-entry-db.ts` | **1D** | Blocks parity if adj used |
| **`REPORT-001`** | Confirmed Static | **Confirmed in current source code** (`dashboard-data-service.ts:277-405` trend divergence + `PRICE-001` `59` NULL prices) | **P1** | Align trend filter (`assignedItems`), `today` cap, & remove category clamp | **1D** | Reporting consistency |
| **`DATE-001`** | Confirmed Static | **Confirmed in current source code** (`toISOString().slice(0,10)` & local `getDate()` vs `Asia/Dhaka`) | **P1** | Centralize `getDhakaTodayStr()` across all server/client date defaults | **1D** | Blocks midnight cutoffs |
| **`ERROR-001`** | Confirmed Static/Prod | **Confirmed in current production (`req_no`) & current source code (`644..1439`, `needle.ts:475`)** | **P1** | Propagate `{ error }` on all writes; stop dequeueing failed ops; stop masking `42703` | **1B** (`req`/masking) & **1D/Ph 5** (batch guard) | **Critical Silent Loss Risk** |
| **`AUTH-002`** | Confirmed Logs | **Confirmed in historical production logs** (`7× 400 @ 180s`; sub-code needs Auth logs) | **P1** | Fix Middleware `/api/*` `401` + `60m` HB clean error handling | **Phase 2+ / 8** | Out of Phase 1 scope |
| **`CONCURRENCY-001`** | Confirmed Static | **Potential risk** (`0` duplicate rows found on `FL-I`/`FL-TC`; SQL #5 pending for all `16` floors) | **P1** | Transactional upsert RPCs & future-date validation | **Phase 5** *(Full Sync)* | Deferred by revised roadmap |
| **`API-001..005`, `POLL-001`, `REALTIME-001..002`, `CACHE-*`, `PWA-*`** | Verified in `0`/`0C`/`0A`/`0B` | **Verified baseline intact** (Sidebar `prefetch=false`, `60m` HB/Dash/Display, Org, Checkpoints, PWA) | **P0–P2** | Executed across Phases `2–16` of revised roadmap after Phase 1 foundation | **Phases 2–16** | Gated on Phase 1 |

---

## 29. Proposed Phase 1B Implementation Plan *(NOT STARTED)*

**Scope:** Fix `SCHEMA-001`, `SUSP-004`, schema-coupled `ERROR-001` masks (`375, 1028, 1049, 1107, 1114, 1122`), and `SCHEMA-002` migration pre-check.
1. **Verified Root Causes & Fixes:**
   - **Database:** Verify `schema_migrations` (`SQL #1`). Then apply existing [`supabase/migrations/20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) (`ALTER TABLE public.needle_daily_sheets ADD COLUMN IF NOT EXISTS req_no TEXT;` — additive, nullable, preserves all `1,158` existing tx-level `req_no` rows without blind backfill). Do **not** run broad `db push` until `20261125000000` collision is checked cleanly.
   - **Source (`daily-entry.ts`):**
     - `lines 1628–1658`: Change `needle_idle_floor_assignments` → `idle_needle_floor_assignments` and `needle_floor_assignments` → `normal_needle_floor_assignments` inside `getOfflineStockHistorySyncAction()`, **AND remove the invalid `.eq('active', true)` filter at `lines 1631, 1647, 1656`** (intersecting against `active = true` master items if filtering inactive needles is needed, matching `getAuthorizedNeedleMasterCacheAction`). Also add `.order('id', { ascending: true })` cleanly or leave ordering for `1D`.
     - `line 375`: Stop suppressing non-`42P01`/`PGRST205` errors cleanly in `getDailyEntrySheetAction()`.
     - `lines 1028, 1049, 1107, 1114, 1122` (`updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction`) & `727, 730, 1400, 1403` (`saveDailyEntryCellAction`, `batchSyncDailyEntryAction` `req_no` & write checks): Inspect `{ error }` cleanly and return `{ success: false, error }` on failure! *(Include minimal fail-fast `{ error }` inspection on lines `644, 657, 741, 751, 775, 1291, 1305, 1414, 1425, 1439` right here or cleanly in `1D` so unconfirmed mutations NEVER vanish from `pending_queue`!)*
2. **Deployment Ordering:** Backup schema (`pg_dump --schema-only`) → Verify `SQL #1` → Apply `20261024090000` → Deploy Phase 1B Next.js code → Run `REG-1B-*` tests.
3. **Rollback:** Code changes revert cleanly via Git/Vercel; `needle_daily_sheets.req_no` is nullable and safe to retain even on rollback (**do NOT drop populated `req_no` column routinely!**).

---

## 30. Proposed Phase 1C Implementation Plan *(NOT STARTED — PRIORITY IF LIVE RLS CONFIRMED)*

**Scope:** Remediate `RLS-001`, `RLS-002`, `RPC-SEC-001`, `REALTIME-003`, `AUTH-004`, `RBAC-002`, and `PRIV-001`.
1. **Database SQL Changes (`UNEXECUTED PROPOSAL` — Section 34 / 37):**
   - Create helper `public.auth_can_access_floor_category(p_floor_id UUID, p_category TEXT)` (`SECURITY DEFINER`, `SET search_path = pg_catalog, public`, verifying `auth.uid()`, `deleted_at IS NULL`, `account_state = 'active'`, site admin OR floor match via `floor_id`/`floor_ids`, and `role_permissions` category view access!).
   - Drop `authenticated_write_*` (`ALL USING(true)`) & `authenticated_read_* USING(true)` on `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_daily_sheets`, `needle_bnr_records`. Replace with: `FOR ALL TO service_role` + `FOR SELECT TO authenticated USING (public.auth_can_access_floor_category(floor_id, <cat>))` (preserving authorized Daily Entry Realtime!). Also `REVOKE INSERT, UPDATE, DELETE ON ... FROM authenticated, anon, PUBLIC;`.
   - Drop `authenticated_select_audit_logs` (`audit_logs`) & `Allow read needle_floor_transfer_history for authenticated` (`needle_floor_transfer_history`), leaving `service_role` ONLY (plus optional `floor`-scoped read if ever client-queried; currently `0` client reads exist!).
   - `REVOKE EXECUTE ON FUNCTION public.transfer_needle_stock_atomic, edit_needle_floor_transfer_atomic, delete_needle_floor_transfer_atomic, validate_needle_floor_stock_after_delta, resolve_needle_transfer_pair_locked FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;`. *(Keep `set_normal_needle_floors` / `set_idle_needle_floors` service-role-only too!)*
2. **Source Code Changes:**
   - All `6` routes in `src/app/api/reports/*/route.ts`: Replace `getCurrentUserFull()` with **`getActiveApiActor()`** (`401` JSON if null/disabled/deleted).
   - `regular-daily-stock-excel/route.ts` & `regular-monthly-stock-excel/route.ts`: Intersect `validCategories` strictly against per-category export/view permissions (`RUNNING`/`NEW`/`IDLE`) rather than allowing any single OR perm to fetch all `?categories=`.
   - `src/app/actions/daily-entry.ts:997,1073`: Enforce `await canAccessCategory(actor.profile.id, actor.isSiteAdmin, params.category)` before requisition updates.
   - `src/lib/reports/daily-report-service.ts:138,354` & `monthly-report-service.ts:160`: Remove silent `{ isSiteAdmin: true }` catch block — throw `Unauthorized` if `actor` invalid.
3. **Rollback:** Fix bugs strictly forward — never restore `USING (true)` policies cleanly in production; test Daily Entry Realtime & negative authz suite in isolated staging before production cutover.

---

## 31. Proposed Phase 1D Implementation Plan *(NOT STARTED)*

**Scope:** Narrowly scoped fixes for `DATA-001`, `PAGINATION-001`, `STOCK-001`, `REPORT-001`, `DATE-001` (+ minimal write `{ error }` checks if not already shipped in `1B`).
1. **Unified Deterministic Pagination (`PAGINATION-001`, `DATA-001`):**
   - Extract one shared `fetchAllRowsPaginated(buildQuery, pageSize = 1000)` helper in `src/lib/supabase/pagination.ts` requiring callers to pass `.order('id', { ascending: true })`.
   - Replace unpaginated queries at `daily-entry.ts:207,216,386,676,886,1343`, add pagination to `floor-transfers.ts:192`, add `.order('id')` across `daily-entry.ts:1626-1766`, and eliminate `needle.ts:14` trailing empty query (`if (data.length < pageSize) break` clean termination!).
2. **Stock & Report Formula Parity (`STOCK-001`, `REPORT-001`):**
   - Add signed `adjustment` property (`ADJUSTMENT_IN - ADJUSTMENT_OUT`) to `DailyEntryRowItem` (`src/types/index.ts`), populate in `daily-entry.ts` & `daily-entry-db.ts:1716-1769`, include in `daily-entry-shell.tsx` recalculations & `present`, and remove `Math.max(0, r.previous + delta)` UI clamping at `daily-entry-shell.tsx:906`.
   - Align `dashboard-data-service.ts:277-405` 12-month trend to respect `assignedItems`, clamp active month cutoff to `today` (`Asia/Dhaka`), and remove erroneous intermediate per-category clamping (keep existing chart/PDF/Excel formatting untouched; check `PRICE-001` unpriced count display cleanly).
3. **Centralized Dhaka Timezone (`DATE-001`):**
   - Create `src/lib/date/dhaka.ts` (`getDhakaTodayStr()`, `getDhakaDateParts()` reusing `display-settings.ts:304` logic) and replace every `.toISOString().slice(0, 10)` and runtime-local `.getFullYear()/getMonth()/getDate()` date cutoff across `dashboard/page.tsx`, `dashboard-client.tsx`, `dashboard-aggregations.ts`, `monthly-report-service.ts`, `regular-report-client.tsx`, `daily-entry.ts:48`, `pdf-multi-generator.ts:504`, and `/api/reports/*`.
4. **Explicitly Deferred:** No monthly checkpoints, no `sync_change_journal`, no `7`-day incremental sync, no `60m` polling/SW/Manifest changes in Phase 1D!

---

## 32. Recommended Sub-Phase Execution Order

| Recommended Order | Sequence Rationale |
|---|---|
| **Step 0 (Immediate Owner Action)** | Run **Manual SQL Verification Packages #1–#8 (`Section 37`)** in Supabase SQL Editor (`~2 min`, read-only) so `pg_policies`, `pg_proc` grants, and `schema_migrations` are 100% confirmed. |
| **1st -> Phase 1C (Security Remediation)** *(If SQL #2/#3 confirm `USING(true)` / open RPCs live!)* | Confirmed `AUTH-004`/`RBAC-002` in source PLUS `P0` `RLS-001`/`RPC-SEC-001` database exposure represent immediate privilege-bypass risks that outrank schema/pagination fixes. |
| **2nd -> Phase 1B (Schema & `SUSP-004` + Fail-Fast `ERROR-001`)** | Applies missing additive `req_no` column (`20261024090000`), fixes `daily-entry.ts:1628..1653`, eliminates live `400/409` retries, stops silent queue loss, and restores offline history sync (`1724`). *(If live RLS is already tight, `1B` and `1C` may run tightly back-to-back!)* |
| **3rd -> Phase 1D (Pagination, Stock Parity & Dhaka Date)** | Resolves `FL-I` (`693/1,000`) truncation headroom (`DATA-001`), unordered sync (`PAGINATION-001`), adjustment parity (`STOCK-001`), Dashboard trend (`REPORT-001`), & midnight BST drift (`DATE-001`) before Phase 2+ optimization/caching begins. |

---

## 33. Exact Proposed File Modification Inventory *(UNEXECUTED PLANS)*

| Proposed File | Sub-Phase | Summary of Planned Change |
|---|---|---|
| `src/app/actions/daily-entry.ts` | **1B, 1C, 1D** | Fix `SUSP-004` (`1628,1643,1653`), fail-fast `{ error }` & `375` (`1B/1D`), add `canAccessCategory` (`997,1073` — `1C`), paginate `207,216,386,676,886,1343` & `.order('id')` `1626-1766`, add `adjustment` + `getDhakaTodayStr()` (`48` — `1D`). |
| `src/app/api/reports/*/route.ts` (`6` routes) | **1C, 1D** | Switch to `getActiveApiActor()` (`AUTH-004` — `1C`); enforce per-category filter in `regular-daily` & `regular-monthly` (`RBAC-002` — `1C`); use `getDhakaTodayStr()` (`1D`). |
| `src/lib/reports/daily-report-service.ts` & `monthly-report-service.ts` | **1C, 1D** | Remove `{ isSiteAdmin: true }` catch fallback (`PRIV-001` — `1C`); unify `fetchAllRowsPaginated` & `getDhakaTodayStr()` (`1D`). |
| `src/app/actions/needle.ts` & `floor-transfers.ts` | **1B/1D** | Check `{ error }` (`needle.ts:475-476`), stop empty terminal query (`needle.ts:14`), paginate fallback (`floor-transfers.ts:192`). |
| `src/types/index.ts`, `src/components/needle/daily-entry/daily-entry-shell.tsx`, `src/lib/offline/daily-entry-db.ts` | **1D** | Add `adjustment` field & formula parity, remove `daily-entry-shell.tsx:906` clamp. |
| `src/lib/dashboard/dashboard-data-service.ts`, `dashboard-aggregations.ts`, `src/app/(protected)/dashboard/page.tsx`, `dashboard-client.tsx`, `regular-report-client.tsx`, `pdf-multi-generator.ts` | **1D** | Align 12-mo trend (`REPORT-001`) + standardize `getDhakaTodayStr()` (`DATE-001`). |
| *(New)* `src/lib/date/dhaka.ts` & `src/lib/supabase/pagination.ts` | **1D** | Shared `Asia/Dhaka` business date helper & ordered `fetchAllRowsPaginated`. |

---

## 34. Proposed Database Change Inventory *(UNEXECUTED IMPLEMENTATION PROPOSAL — OWNER APPROVAL REQUIRED)*

1. **Phase 1B Migration Proposal (`M1`):** Execute existing `supabase/migrations/20261024090000_daily_sheets_req_no.sql` (`ALTER TABLE public.needle_daily_sheets ADD COLUMN IF NOT EXISTS req_no TEXT;`) after verifying `schema_migrations`.
2. **Phase 1C Migration Proposal (`M3` — Security Hardening SQL Preview):**
```sql
-- UNEXECUTED IMPLEMENTATION PROPOSAL — OWNER APPROVAL REQUIRED (Phase 1C ONLY)
-- Must test Daily Entry Realtime in isolated staging before applying!
CREATE OR REPLACE FUNCTION public.auth_can_access_floor_category(p_floor_id UUID, p_category TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_prof RECORD;
  v_perm_key TEXT;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  SELECT id, account_state, deleted_at, role_id, floor_id, floor_ids INTO v_prof
  FROM public.profiles WHERE id = v_uid;
  IF v_prof.id IS NULL OR v_prof.deleted_at IS NOT NULL OR v_prof.account_state <> 'active' THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.roles r WHERE r.id = v_prof.role_id AND r.active = true AND r.is_system = true) THEN
    RETURN true;
  END IF;
  IF NOT (p_floor_id = v_prof.floor_id OR (v_prof.floor_ids IS NOT NULL AND p_floor_id = ANY(v_prof.floor_ids))) THEN
    RETURN false;
  END IF;
  v_perm_key := CASE UPPER(COALESCE(p_category, ''))
    WHEN 'RUNNING' THEN 'needle.daily_entry.view'
    WHEN 'NEW' THEN 'broken.daily_entry.view'
    WHEN 'IDLE' THEN 'idle.daily_entry.view'
    ELSE NULL
  END;
  IF v_perm_key IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.permissions p ON p.id = rp.permission_id
    JOIN public.roles r ON r.id = rp.role_id
    WHERE rp.role_id = v_prof.role_id AND r.active = true AND p.key = v_perm_key
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auth_can_access_floor_category(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_can_access_floor_category(UUID, TEXT) TO authenticated, service_role;

-- Example narrowing (repeat identically across needle_new/idle_transactions, needle_bnr_records, needle_daily_sheets):
-- DROP POLICY IF EXISTS authenticated_write_nrt ON public.needle_running_transactions;
-- DROP POLICY IF EXISTS authenticated_read_nrt ON public.needle_running_transactions;
-- CREATE POLICY authenticated_scoped_select_nrt ON public.needle_running_transactions
--   FOR SELECT TO authenticated USING (public.auth_can_access_floor_category(floor_id, 'RUNNING'));
-- REVOKE INSERT, UPDATE, DELETE ON public.needle_running_transactions FROM PUBLIC, anon, authenticated;

-- Drop audit_logs & transfer_history open SELECT policies -> service_role ONLY!
-- REVOKE EXECUTE ON FUNCTION transfer_needle_stock_atomic, edit_needle_floor_transfer_atomic,
--   delete_needle_floor_transfer_atomic, validate_needle_floor_stock_after_delta,
--   resolve_needle_transfer_pair_locked FROM PUBLIC, anon, authenticated;
-- GRANT EXECUTE ON ... TO service_role;
```

---

## 35. Regression Test Plan *(Staging Only — Zero Production Mutations)*

| Test Area | Required Isolated Verification Scenarios (`Section 30`) | Target Sub-Phase |
|---|---|---|
| **Schema & `SUSP-004`** | Daily sheet `GET`/upsert, header + row `req_no`, `getOfflineStockHistorySyncAction` transfer edit/delete reconciliation, Daily Report `createdByName`, zero `400/42703` or `404/PGRST205` or `409/23505`. | **1B** |
| **Security & Authz** | Inactive/pending/deleted JWT vs all `6` `/api/reports/*` routes (`401`); `RUNNING`-only user vs `?categories=NEW,IDLE` & `updateSheetRequisitionNoAction` (`403`/filtered); direct browser JWT PostgREST writes & `/rpc/*` transfer calls (`401/403`); unauthorized floor RT event non-delivery + authorized floor RT `INSERT/UPDATE/DELETE` still live! | **1C** |
| **Pagination** | Deterministic `499`, `500`, `501`, `999`, `1,000`, `1,001`, `2,505` record sweeps (`ORDER BY id` across concurrent edits), intermediate error propagation (`no partial silent return`), zero redundant trailing query (`needle.ts`). | **1D** |
| **Stock & Timezone** | `RUNNING`/`NEW`/`IDLE` receipts, issues, transfers, adjustments (`STOCK-001`), backdated edits/deletes, month closing->opening carry, `REPORT-001` Dashboard trend match, & `25`-case `00:15 Asia/Dhaka` UTC-midnight rollover tests. | **1D** |
| **Preservation** | `0` unintended edits to existing ledger rows, employee accounts, existing `drafts`/`pending_queue`, or Excel/PDF templates. | **1B–1D** |

---

## 36. Data Preservation and Recovery Strategy

1. Take clean pre-change Supabase schema snapshot (`pg_dump --schema-only`) and data safety checkpoint before executing Phase 1B/1C SQL migrations.
2. Keep existing transactions (`1,158` `req_no` rows), employees, roles, and UI templates untouched; treat `req_no` on `needle_daily_sheets` as additive nullable without speculative backfill.
3. Preserve all browser IndexedDB `drafts` and `pending_queue` items untouched; deploy fail-fast `{ error }` guards cleanly so failed writes pause/preserve local queue records rather than deleting them.

---

## 37. Missing Evidence and Consolidated Manual SQL Verification Guide *(100% Read-Only)*

Because direct PostgreSQL (`DATABASE_URL` / `psql` / `supabase` CLI) and GoTrue Auth logs are unavailable here, execute these **8 read-only packages** in **Supabase Dashboard → SQL Editor** (`SET TRANSACTION READ ONLY;` wrapped where single-statement compatible):

```sql
-- ============================================================================
-- PACKAGE 1: PostgreSQL Version & Migration History (SCHEMA-001, SCHEMA-002)
-- Expected: version string + exact applied version list (check 20261024090000 & 20261125000000)
-- Blocks: Phase 1B
-- ============================================================================
SELECT version() AS postgres_version;
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;

-- ============================================================================
-- PACKAGE 2: Live RLS Policies & Table Privileges (RLS-001, RLS-002)
-- Expected: policyname, cmd, qual, with_check + grantee privileges
-- Blocks: Phase 1C
-- ============================================================================
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       CASE c.relreplident WHEN 'f' THEN 'FULL' WHEN 'd' THEN 'DEFAULT' ELSE c.relreplident::text END AS replica_identity
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname;

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;

SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee ORDER BY table_name, grantee;

-- ============================================================================
-- PACKAGE 3: Live RPC Definitions, Security Mode & Grants (RPC-SEC-001)
-- Expected: non_service_grants should NOT contain authenticated/PUBLIC on transfer RPCs
-- Blocks: Phase 1C
-- ============================================================================
SELECT p.proname, p.prosecdef AS is_security_definer, pg_get_userbyid(p.proowner) AS owner,
       p.proconfig AS search_path_cfg,
       COALESCE(string_agg(rp.grantee || ':' || rp.privilege_type, ', '), 'NONE') AS non_service_grants
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
LEFT JOIN information_schema.routine_privileges rp
  ON rp.routine_schema = n.nspname AND rp.routine_name = p.proname AND rp.grantee IN ('PUBLIC', 'anon', 'authenticated')
WHERE n.nspname = 'public'
GROUP BY p.proname, p.prosecdef, p.proowner, p.proconfig ORDER BY p.proname;

-- ============================================================================
-- PACKAGE 4: Live Supabase Realtime Publication Membership (Section 15)
-- Blocks: Phase 1C (verification before narrowing SELECT RLS)
-- ============================================================================
SELECT pubname, schemaname, tablename
FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY tablename;

-- ============================================================================
-- PACKAGE 5: Per-(floor, needle_item_id) Max Scope (DATA-001 single-item validation check)
-- Blocks: Phase 1D
-- ============================================================================
SELECT 'RUNNING' AS cat, f.code, COUNT(*) AS tx_rows
FROM public.needle_running_transactions t JOIN public.floors f ON f.id = t.floor_id
GROUP BY f.code, t.needle_item_id ORDER BY tx_rows DESC LIMIT 15;

-- ============================================================================
-- PACKAGE 6: All-16-Floor Duplicate Check & Orphaned Relationship Integrity (Section 18, 20)
-- Blocks: Future Phase 5 upsert constraints; validates Phase 1A cleanliness
-- ============================================================================
SELECT 'RUNNING_DUP' AS chk, transaction_date, floor_id, needle_item_id, transaction_type, COUNT(*)
FROM public.needle_running_transactions WHERE transaction_type NOT IN ('TRANSFER_IN', 'TRANSFER_OUT')
GROUP BY 2,3,4,5 HAVING COUNT(*) > 1
UNION ALL
SELECT 'NEW_DUP', transaction_date, floor_id, needle_item_id, transaction_type, COUNT(*)
FROM public.needle_new_transactions WHERE transaction_type NOT IN ('TRANSFER_IN', 'TRANSFER_OUT')
GROUP BY 2,3,4,5 HAVING COUNT(*) > 1;

-- ============================================================================
-- PACKAGE 7: All-16-Floor Independent Stock Negative EOD Parity Check (Section 19)
-- Blocks: Confirms zero undetected negative cumulative item-days on remaining 14 floors
-- ============================================================================
WITH daily AS (
  SELECT 'RUNNING' AS cat, floor_id, needle_item_id, transaction_date,
    SUM(CASE WHEN transaction_type IN ('OPENING','RECEIVE','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity
             WHEN transaction_type IN ('ISSUE','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END) AS day_net
  FROM public.needle_running_transactions GROUP BY 2,3,4
  UNION ALL
  SELECT 'NEW', floor_id, needle_item_id, transaction_date,
    SUM(CASE WHEN transaction_type IN ('OPENING','RECEIVE','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity
             WHEN transaction_type IN ('ISSUE','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END)
  FROM public.needle_new_transactions GROUP BY 2,3,4
  UNION ALL
  SELECT 'IDLE', floor_id, needle_item_id, transaction_date,
    SUM(CASE WHEN transaction_type IN ('OPENING','RECEIVE','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity
             WHEN transaction_type IN ('ISSUE','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END)
  FROM public.needle_idle_transactions GROUP BY 2,3,4
),
cum AS (
  SELECT cat, floor_id, needle_item_id, transaction_date,
    SUM(day_net) OVER (PARTITION BY cat, floor_id, needle_item_id ORDER BY transaction_date) AS eod_bal
  FROM daily
)
SELECT c.cat, f.code, COUNT(*) AS neg_eod_days, MIN(c.eod_bal) AS min_bal
FROM cum c JOIN public.floors f ON f.id = c.floor_id
WHERE c.eod_bal < 0 GROUP BY c.cat, f.code;

-- ============================================================================
-- PACKAGE 8: Live Index Usage & Size Audit (Section 23)
-- Blocks: Phase 1D / Phase 2+ optimization index tuning
-- ============================================================================
SELECT s.relname AS table_name, s.indexrelname AS index_name,
       pg_size_pretty(pg_relation_size(s.indexrelid)) AS index_size,
       s.idx_scan, s.idx_tup_read, i.indexdef
FROM pg_stat_user_indexes s
JOIN pg_indexes i ON i.schemaname = s.schemaname AND i.tablename = s.relname AND i.indexname = s.indexrelname
WHERE s.schemaname = 'public' ORDER BY s.relname, s.idx_scan DESC;
```

*(Also inspect **Supabase Dashboard → Logs → Auth Logs** (`status=400 /token`) for exact `AUTH-002` error body text, and confirm active **Vercel Production Deployment Commit SHA**.)*

---

## 38. Updated Baseline Metrics (`BL-121` – `BL-126`)

Preserving **`BL-001` through `BL-120`** unchanged, Phase 1A records fresh live verification metrics (`2026-12-15 15:06 Asia/Dhaka`):

| Metric | Description | Measured Value (`15:06 BST`) | Evidence & Method |
|---|---|---|---|
| **`BL-121`** | Live transaction totals (`running` / `new` / `idle` / `sheets`) | **`7,237` / `2,306` / `349` / `1,070`** | `HEAD count=exact` (`phase1a_live_verify.json`) |
| **`BL-122`** | Top floor exact filtered query scope (`daily-entry.ts:386`, `FL-I` & `FL-H`) | **`693`** (`37` items) / **`691`** (`39` items) vs `1,000` limit | `HEAD count=exact` w/ assigned item filter |
| **`BL-123`** | Live non-null `req_no` rows in transaction ledgers (`running` / `new` / `idle`) | **`860` / `187` / `111`** (`1,158` total vs `0` in `needle_daily_sheets`) | `HEAD count=exact` (`req_no=not.is.null`) |
| **`BL-124`** | Audited EOD negative item-days & duplicate cell rows (`FL-I` + `FL-TC`) | **`0` EOD neg** (`min = 0`), **`0` same-day/type dup** | `6` bounded `GET`s + `2` EOD verify runs |
| **`BL-125`** | Live orphaned non-opening tx without `daily_sheet_id` (`all 3 tables`) | **`0 / 0 / 0`** | `HEAD count=exact` |
| **`BL-126`** | Phase 1A audit-generated strictly read-only production HTTP calls | **`108`** (`99` verify + `7` parity + `2` EOD check; `0` mutations) | Execution log trace |

---

## 39. Phase 1A Completion Assessment

**Selected Status: `COMPLETE WITH LIMITATIONS`**

Live PostgREST OpenAPI schema, live `HEAD` counts across all `20` tables and all `48` floor × category slices (`+FL-I`/`FL-H` assigned filters), `SCHEMA-001`/`SUSP-004` live probes, live data integrity invariants, bounded representative floor stock verification (`FL-I` & `FL-TC`), and exact source-code audits (`AUTH-004`, `RBAC-002`, `PRIV-001`, `ERROR-001`, `STOCK-001`, `REPORT-001`, `DATE-001`) completed with zero side effects. Direct SQL metadata (`pg_policies`, `pg_proc` grants, `pg_publication_tables`, `schema_migrations`, all-16-floor SQL sweeps), internal Auth `400` log text, Vercel active production SHA, and an isolated production build HAR remain unavailable cleanly in Section 37 & Section 27.

---

## 40. Repository Integrity Verification

| Check | Pre-Phase 1A State | Post-Phase 1A Verified State |
|---|---|---|
| Git Branch | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** |
| Git HEAD Commit | `eac72e4` | **Unchanged (`0` commits)** |
| Tracked Source / Config / Migration / `package.json` Files | `0` modified | **`0` modified** |
| Existing Reports & `supabase_logs.csv` | Untouched | **Untouched** |
| Database / RLS / RPC Privileges / Realtime / Auth / Caches | Untouched | **Untouched (`108` strictly read-only requests; `0` mutations)** |
| Permitted New File | — | `site-reports/PHASE_1A_LIVE_PRODUCTION_VERIFICATION_REPORT.md` |

---

## 41. Next Sub-Phase Approval Requirements

Implementation of **Phase 1B**, **Phase 1C**, and **Phase 1D** remains **NOT STARTED** and awaits explicit owner approval:
1. Execute **Manual SQL Verification Packages #1–#8 (`Section 37`)** in Supabase SQL Editor and share redacted results (+ confirm Vercel deployed commit SHA).
2. **If live `pg_policies` / `pg_proc` confirm open `USING (true)` or `authenticated` RPC execution (`RLS-001` / `RPC-SEC-001`):** Approve **Phase 1C** as immediate top priority alongside **Phase 1B** (`20261024090000` + `SUSP-004` + fail-fast `{ error }` propagation), followed by **Phase 1D** (`DATA-001`, `PAGINATION-001`, `STOCK-001`, `REPORT-001`, `DATE-001`).
