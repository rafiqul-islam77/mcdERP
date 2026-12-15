# GMS MCD ERP — Phase 1B Implementation Report: Schema, Legacy Assignment Tables & False-Success Corrections

**Document ID:** `PHASE_1B_SCHEMA_CORRECTION_IMPLEMENTATION_REPORT`  
**Implementation Date:** 2026-12-15 (Asia/Dhaka, UTC+06:00)  
**Consolidated Roadmap Alignment:** **Phase 1B** of the Owner's Revised 16-Phase Implementation Roadmap  
**Execution Status Matrix:**
- **Source Code Corrections:** Implemented in repository (`src/app/actions/daily-entry.ts`, `src/app/actions/needle.ts`, `src/lib/reports/daily-report-service.ts`)
- **Database Migration Prepared:** `supabase/migrations/20261215000001_phase1b_daily_sheets_req_no_ensure.sql` (created in repository; **NOT applied to live production**)
- **Automated Regression Verification:** Passed (`17/17` tests across `tests/phase1-regression.test.ts` and `tests/phase1-actions-integration.test.ts`, `npm run typecheck`, `npm run lint`)
- **Production Database Execution & Deployment:** Pending explicit owner execution of SQL Packages A → B → D and deployment approval

---

## 1. Executive Summary

Phase 1B resolves the verified schema mismatch (`SCHEMA-001`), documents safe handling for the duplicate migration prefix (`SCHEMA-002`), eliminates crashed offline synchronization caused by legacy assignment table queries and nonexistent `.eq('active', true)` filters (`SUSP-004`), enforces strict fail-closed `{ error }` and affected-row checks across all Daily Entry and Needle floor assignment mutations (`ERROR-001`), and corrects Daily Report header attribution handling without speculative backfills or destructive migrations.

---

## 2. `SCHEMA-001` — Missing `public.needle_daily_sheets.req_no` Column

### Root Cause & Production Verification
Phase 1A live metadata probes confirmed `public.needle_daily_sheets` has **9 columns** and returns HTTP `400` (`42703: column needle_daily_sheets.req_no does not exist`), even though [`supabase/migrations/20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) defines:
```sql
ALTER TABLE public.needle_daily_sheets ADD COLUMN IF NOT EXISTS req_no TEXT;
```
Live transaction ledgers simultaneously preserve **1,158 transaction rows** holding non-null transaction-level `req_no` (`860` running, `187` new, `111` idle per Phase 1A `BL-123`).

### Repository Corrections Implemented
1. **Corrective Idempotent Migration Prepared:** Created [`supabase/migrations/20261215000001_phase1b_daily_sheets_req_no_ensure.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261215000001_phase1b_daily_sheets_req_no_ensure.sql) adding `req_no TEXT` (`ADD COLUMN IF NOT EXISTS req_no TEXT`) with a column comment. Using a unique timestamped corrective migration ensures the schema change applies cleanly even if `schema_migrations` already erroneously marks `20261024090000` as applied, while preserving the original migration file untouched.
2. **Transitional Read Resilience & Explicit Write Safety:**
   - [`getDailyEntrySheetAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L387-L426), [`saveDailyEntryCellAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L620-L645), [`batchSyncDailyEntryAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1395-L1419), [`getOfflineStockHistorySyncAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1943-L1970), and [`getBatchDailyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L482-L520) select `req_no` and restrict fallback exclusively to `42703` / `req_no` errors, propagating all other SQL/network errors instead of swallowing them cleanly into empty states.
   - Explicit requisition mutations ([`updateSheetRequisitionNoAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1069-L1157) and [`updateRowRequisitionNoAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1163-L1254)) do **not** ignore missing-column errors: if `needle_daily_sheets.req_no` fails before SQL Package B is executed in production, they return `{ success: false }` cleanly.
3. **Data Preservation & Rollback:** Zero historical backfills, zero transaction modifications, and zero deletions were performed. During any future application rollback, the nullable `req_no TEXT` column remains harmlessly on `needle_daily_sheets` and must never be dropped automatically.

---

## 3. `SCHEMA-002` — Duplicate Migration Timestamp (`20261125000000`)

Both historical migrations remain **unrenamed and untouched**:
- `supabase/migrations/20261125000000_change_admin_employee_id.sql`
- `supabase/migrations/20261125000000_dashboard_general_settings.sql`

Because `supabase_migrations.schema_migrations` is not exposed through PostgREST REST APIs, owner execution of **SQL Package A** in Supabase SQL Editor is required to verify live recorded migration versions before any migration-history repair is considered.

---

## 4. `SUSP-004` — Legacy Assignment Tables & Invalid `.eq('active', true)` Removal

### Defect Verified
[`getOfflineStockHistorySyncAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1832-L1904) previously queried dropped tables (`needle_idle_floor_assignments` and `needle_floor_assignments`, returning HTTP `404` / `PGRST205` in production) and filtered by `.eq('active', true)` even though `normal_needle_floor_assignments` (`6` columns) and `idle_needle_floor_assignments` (`5` columns) contain no `active` column.

### Implemented Fix
- Replaced `needle_idle_floor_assignments` → `idle_needle_floor_assignments` and `needle_floor_assignments` → `normal_needle_floor_assignments`.
- Removed `.eq('active', true)` from all assignment queries.
- Loaded active master items once per run (`normal_needle_items` and `idle_needle_items` with `.eq('active', true)` and `.order('id', { ascending: true })`) and intersected assigned item IDs against the active master item sets, preserving existing active-item business filtering without invalid columns.
- Narrowed the `entry_type` missing-column fallback strictly to `42703` / `entry_type` errors and deduplicated per-floor item IDs cleanly.

---

## 5. `ERROR-001` — Elimination of False-Successful Database Operations

| File & Function | Previous Defect | Implemented Remediation |
|---|---|---|
| [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L670-L716) (`saveDailyEntryCellAction` BNR) | Ignored `{ error }` on `.upsert()` and `.delete()` | Checks `{ data, error }` with `.select('id')`; throws on error or zero affected rows |
| [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L780-L855) (`saveDailyEntryCellAction` Tx & Sheet req_no) | Empty `try/catch {}` on sheet & tx `req_no`; ignored `{ error }` on `.update()`, `.insert()`, `.delete()`; ignored failed `updatedSheetRes` reload | Checks `{ error }` on all writes (`42703`/`req_no` tolerated on header only until Package B); `.select('id')` verifies nonzero updated/deleted tx; fails if reload fails |
| [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1019-L1057) (`transferFloorStockAction` fallback) | Unchecked `TRANSFER_OUT` / `TRANSFER_IN` `.insert()` | Verifies `{ data, error }` on both inserts and compensates `TRANSFER_OUT` if `TRANSFER_IN` fails |
| [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1089-L1254) (`updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction`) | Unchecked `.update()`/`.insert()` returning `{ success: true }` | Checks `{ data, error }` and `.select('id')` on every query; rejects zero-match single-row `RECEIVE` updates |
| [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1464-L1629) (`batchSyncDailyEntryAction`) | Unchecked BNR upsert/delete and Tx update/insert/delete; empty `catch {}` on req_no | Checks `{ data, error }` + `.select('id')`; thrown errors mark individual operation `{ success: false }`, preventing client [`daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L356-L369) from dequeuing unconfirmed ops |
| [`needle.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/needle.ts#L372-L396) (`toggleNeedleFloorAction`), [`needle.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/needle.ts#L438-L492) (`bulkSetNeedleFloorsAction`) | Swallowed RPC error in empty `try/catch {}`; unchecked fallback `delete`/`insert` | Propagates unexpected RPC errors (`42883`/`PGRST202`/`42703` fallback only) and verifies `{ error }` on fallback delete/insert |

---

## 6. Daily Report Operator Attribution & Sheet Req Synchronization

In [`daily-report-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L482-L520), `getBatchDailyReportData()` now selects `req_no` alongside `profiles!needle_daily_sheets_created_by_fkey(name)` (with a `42703`-only fallback prior to production SQL Package B execution), populating `sheetInfo.req_no` and preferring the sheet creator profile name (`sheetInfo.operatorName`) consistently across single and batch daily report paths.

---

## 7. SQL Execution Packages (Owner Controlled Execution)

### Package A — Read-Only Pre-Check (Safe Anytime)
```sql
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version DESC;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'needle_daily_sheets'
ORDER BY ordinal_position;
```

### Package B — Phase 1B Schema Remediation (`SCHEMA-001`)
Execute [`supabase/migrations/20261215000001_phase1b_daily_sheets_req_no_ensure.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261215000001_phase1b_daily_sheets_req_no_ensure.sql):
```sql
ALTER TABLE public.needle_daily_sheets
  ADD COLUMN IF NOT EXISTS req_no TEXT;
```

### Package D — Post-Migration Verification
```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'needle_daily_sheets' AND column_name = 'req_no';

SELECT COUNT(*) AS total_sheets, COUNT(req_no) AS sheets_with_req_no
FROM public.needle_daily_sheets;
```

### Package E — Safe Rollback Guidance
Keep `needle_daily_sheets.req_no` in place during any application rollback; do **not** drop columns holding live operational requisition values.
