# GMS MCD ERP — Phase 1C Implementation Report: Security, RLS, RPC & Authorization Remediation

**Document ID:** `PHASE_1C_SECURITY_REMEDIATION_IMPLEMENTATION_REPORT`  
**Implementation Date:** 2026-12-15 (Asia/Dhaka, UTC+06:00)  
**Consolidated Roadmap Alignment:** **Phase 1C** of the Owner's Revised 16-Phase Implementation Roadmap  
**Execution Status Matrix:**
- **Application Security Fixes (`AUTH-004`, `RBAC-002`, `PRIV-001`):** Implemented in source code (`src/lib/auth/index.ts`, `src/lib/permissions/index.ts`, `src/lib/permissions/report-export.ts`, all `6` `/api/reports/*` routes, `src/app/actions/reports.ts`, `src/app/actions/daily-entry.ts`, `src/lib/reports/daily-report-service.ts`, `src/lib/reports/monthly-report-service.ts`)
- **Database Security Migration Prepared (`RLS-001`, `RLS-002`, `RPC-SEC-001`, `REALTIME-003`):** `supabase/migrations/20261215000002_phase1c_security_rls_rpc_hardening.sql` (created in repository; **NOT applied to live production**)
- **Automated Security & RBAC Tests:** Passed (`17/17` tests across `tests/phase1-regression.test.ts` and `tests/phase1-actions-integration.test.ts`)
- **Production Database Application:** Pending explicit owner execution of SQL Packages A → C → D

---

## 1. Executive Summary

Phase 1C closes confirmed application-layer authorization bypasses (`AUTH-004`, `RBAC-002`, `PRIV-001`), tightens `Site Admin` active-role enforcement in TypeScript authentication helpers, and prepares a fail-closed PostgreSQL migration locking down permissive `USING (true)` policies and `SECURITY DEFINER` RPC privileges (`RLS-001`, `RLS-002`, `RPC-SEC-001`, `REALTIME-003`).

---

## 2. Application Security & Authorization Fixes Implemented

### `AUTH-004` — Enforcing Active Account & Active Role State Across API Report Routes
- Updated all report API route handlers to replace `getCurrentUserFull()` with `getActiveApiActor()`:
  - [`src/app/api/reports/regular-daily-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-daily-stock-excel/route.ts#L13-L16)
  - [`src/app/api/reports/regular-monthly-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-monthly-stock-excel/route.ts#L18-L21)
  - [`src/app/api/reports/monthly-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/monthly-stock-excel/route.ts) (re-exports `GET` from `regular-monthly-stock-excel`)
  - [`src/app/api/reports/present-balance-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/present-balance-excel/route.ts#L9-L12)
  - [`src/app/api/reports/regular-closing-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-closing-stock-excel/route.ts#L10-L13)
  - [`src/app/api/reports/stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/stock-excel/route.ts#L8-L11)
- Hardened [`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L28-L138) and [`src/lib/permissions/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L79-L103) so `roles.active` is queried and checked; inactive roles cannot retain `Site Admin` elevation (`role.active && role.is_system && role.name === 'Site Admin'`) or pass `getActiveApiActor()`.

### `RBAC-002` — Enforcing Per-Category Export & Requisition Permissions
- Created [`src/lib/permissions/report-export.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/report-export.ts) (`canExportDailyCategory`, `canExportMonthlyCategory`) requiring category-scoped view/export permissions even when `report_studio.regular.view` or global export keys are present.
- Enforced per-category rejection (`HTTP 403`) on unauthorized explicit `?categories=` parameters in `regular-daily-stock-excel`, `regular-monthly-stock-excel`, `present-balance-excel`, and `regular-closing-stock-excel`, and applied the same category helper in [`src/app/actions/reports.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/reports.ts#L246-L250).
- Added missing `canAccessCategory(actor.profile.id, actor.isSiteAdmin, params.category)` checks to [`updateSheetRequisitionNoAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1078-L1081) and [`updateRowRequisitionNoAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1173-L1176).

### `PRIV-001` — Removing Fail-Open Synthetic `Site Admin` Fallbacks
- Removed `{ profile: { name: 'System Operator' }, isSiteAdmin: true }` exception fallbacks from [`getDailyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L128-L135), [`getBatchDailyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L316-L320), and [`getBatchMonthlyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/monthly-report-service.ts#L156-L157).
- Ensured every server action and API route caller ([`src/app/actions/reports.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/reports.ts#L105-L212) and the bulk Excel API routes) passes verified `actor` explicitly.

---

## 3. Database Security Migration Prepared (`RLS-001`, `RLS-002`, `RPC-SEC-001`, `REALTIME-003`)

Prepared in [`supabase/migrations/20261215000002_phase1c_security_rls_rpc_hardening.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261215000002_phase1c_security_rls_rpc_hardening.sql) (**NOT yet applied to production**):

1. **Fail-Closed Helper `public.auth_can_access_floor_category(p_floor_id UUID, p_category TEXT)`:**
   - Rejects `NULL` `auth.uid()`, `p_floor_id`, `p_category`, soft-deleted profiles, `account_state <> 'active'`, and inactive roles.
   - Grants unrestricted bypass **strictly** when `r.active IS TRUE AND r.is_system IS TRUE AND r.name = 'Site Admin'` (**never** on `is_system` alone).
   - Enforces floor assignment (`floor_id` / `floor_ids`) and category permission key membership (`needle.*`, `broken.*`, `idle.*`).
2. **Table RLS Tightening:**
   - Drops permissive `authenticated_write_*` `FOR ALL` policies and replaces `SELECT` policies on `needle_daily_sheets`, `needle_new_transactions`, `needle_running_transactions`, `needle_idle_transactions`, `needle_bnr_records`, and `needle_floor_transfer_history` with `auth_can_access_floor_category(...)` (`REALTIME-003` preserved for authorized subscribers).
   - Drops `authenticated_write_system_settings` and limits `system_settings` `SELECT` to active, non-deleted accounts with active roles.
   - Replaces global `audit_logs` `SELECT USING (true)` with Site Admin or `admin.audit.view` role permission only.
3. **RPC Privilege Lockdown (`RPC-SEC-001`):**
   - Iterates `pg_proc` dynamically across all overloads of `transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic`, `validate_needle_floor_stock_after_delta`, `resolve_needle_transfer_pair_locked`, `get_needle_tx_table_name`, `set_normal_needle_floors`, and `set_idle_needle_floors`, revoking `PUBLIC`, `anon`, and `authenticated` `EXECUTE` and granting `EXECUTE` exclusively to `service_role`.

---

## 4. SQL Execution Packages (Owner Controlled Execution)

### Package A — Pre-Execution Live Policy & Privilege Inspection (Read-Only)
```sql
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'needle_daily_sheets', 'needle_running_transactions', 'needle_new_transactions',
    'needle_idle_transactions', 'needle_bnr_records', 'needle_floor_transfer_history',
    'system_settings', 'audit_logs'
  )
ORDER BY tablename, policyname;

SELECT p.oid::regprocedure AS fn, r.rolname
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) AS r(rolname)
WHERE n.nspname = 'public'
  AND p.proname IN (
    'transfer_needle_stock_atomic', 'edit_needle_floor_transfer_atomic',
    'delete_needle_floor_transfer_atomic', 'validate_needle_floor_stock_after_delta',
    'resolve_needle_transfer_pair_locked', 'get_needle_tx_table_name',
    'set_normal_needle_floors', 'set_idle_needle_floors'
  )
  AND has_function_privilege(r.rolname, p.oid, 'EXECUTE')
ORDER BY fn, r.rolname;
```

### Package C — Security Remediation SQL
Execute [`supabase/migrations/20261215000002_phase1c_security_rls_rpc_hardening.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261215000002_phase1c_security_rls_rpc_hardening.sql) in the Supabase SQL Editor (or via controlled CI migration once reviewed).

### Package D — Post-Execution Security Verification
Re-run **Package A** and verify:
- Zero `authenticated` policies with `cmd IN ('ALL', 'INSERT', 'UPDATE', 'DELETE')` on any needle ledger, sheet, BNR, audit, transfer history, or `system_settings` table.
- Zero `authenticated` or `anon` `EXECUTE` grants on the 8 locked-down functions.

### Package E — Recovery / Rollback
If an unexpected client query requires adjustment after applying Package C, check Postgres logs / browser console and add a narrowly scoped server route or strictly read-only policy rather than restoring `USING (true)` writes.
