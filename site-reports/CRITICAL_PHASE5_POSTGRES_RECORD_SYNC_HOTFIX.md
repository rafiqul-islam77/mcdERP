# CRITICAL HOTFIX — DAILY ENTRY POSTGRESQL RECORD SYNC FAILURE (`v_existing_tx`)

**Project:** GMS MCD ERP (`gms-erp`)  
**Date (Asia/Dhaka):** 2026-12-17 09:22 +06:00  
**Base Commit:** `d090ce3` (uncommitted hotfix working tree; zero commits/pushes/deploys executed)  
**Target Defect:** Daily Entry pending synchronization failure (`Sync failed • N pending`) caused by PostgreSQL runtime exception `record "v_existing_tx" is not assigned yet` (`SQLSTATE 55000`), plus client cross-tab lease/retry-state hardening.

---

## 1. Confirmed Root Cause

Read-only production metadata inspection confirmed that Phase 5 migration `20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` **was already applied in production**:
- `public.needle_operation_receipts` exists in production (`9` committed `DAILY_ENTRY_CELL` rows — exclusively BNR saves from `2026-12-16T17:17Z` through `2026-12-17T02:33Z`).
- `public.upsert_daily_entry_cell_atomic` (11-parameter signature) is present in production PostgREST OpenAPI.
- On Floor `EMB` (`0e9aab30-8d8d-44b0-ab31-d022cc373c81`) for `2026-12-15`, `SN-003` (`RUNNING`) had prior ledger history through `2026-12-14`, while `2026-12-15` had **zero** `RECEIVE`/`ISSUE` rows committed.

Inside `public.upsert_daily_entry_cell_atomic` (`20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql`):
- Line 108 declared `v_existing_tx RECORD;` with no initial row assignment.
- For `p_field = 'bnr'` (lines 183–252), the function returned early before touching `v_existing_tx`, which is why all 9 BNR saves succeeded.
- For every `p_field IN ('received', 'delivery')`:
  - Line 285 inside `FOR v_tx IN EXECUTE ... LOOP` evaluated `IF v_tx.transaction_type = v_target_type AND v_existing_tx.id IS NULL THEN` before `v_existing_tx` had ever been assigned -> raising **`record "v_existing_tx" is not assigned yet` (`SQLSTATE 55000`)**.
  - Lines 291, 314, 316, 337, 357, 363, 384, 385, 387, 396, and 398 also accessed `v_existing_tx.*` even when zero matching rows existed.
- Every `RECEIVE`/`ISSUE` batch sync failed per-operation inside `batchSyncDailyEntryAction`, stayed `'failed'` in IndexedDB (`Sync failed • N pending`), and repeated clicking **Retry** hit the same PostgreSQL exception.

---

## 2. Exact SQL & Client Corrections

### 2.1 Forward-Fix PostgreSQL Migration

- **New Migration File:** `supabase/migrations/20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql`
- Replaces the exact 11-parameter `public.upsert_daily_entry_cell_atomic` function **in place** via `CREATE OR REPLACE FUNCTION` (zero conflicting overloads, preserves all tables, existing `needle_operation_receipts`, advisory locks, chronological validation, `SET search_path = pg_catalog, public`, and `service_role`-only `EXECUTE` grants):
  - Replaced `v_existing_tx RECORD;` with initialized scalars: `v_existing_tx_id UUID := NULL;`, `v_existing_tx_qty NUMERIC := 0;`, `v_existing_tx_req_no TEXT := NULL;`, `v_existing_tx_updated_at TIMESTAMPTZ := NULL;`.
  - Replaced `v_existing_bnr RECORD;`, `v_receipt RECORD;`, and `v_check RECORD;` with explicit initialized typed scalar variables as well, leaving `v_tx RECORD;` strictly as the `FOR ... IN EXECUTE` cursor loop variable.

### 2.2 Client Retry & Cross-Tab Lease Hardening

- **`src/lib/offline/sync-reliability.ts` (`runWithSyncScopeLock`):** Added per-tab `mcd_erp_tab_id` (`sessionStorage`) + per-runtime `RUNTIME_INSTANCE_ID` + `locksSupported` tracking so a reloaded/crashed browser tab or granted Web Lock immediately reclaims dead `localStorage` leases without waiting 45 seconds, while still blocking active sibling tabs cleanly.
- **`src/components/needle/daily-entry/daily-entry-shell.tsx`:**
  - Inside `drainPendingQueue`'s exclusive scope lock, promoted orphaned `'syncing'` operations directly to `'uncertain'` (preserving `client_operation_id`) so `checkDailyEntryOperationStatusAction` verifies durable receipts before replaying.
  - Updated `handleManualRetry` to include `'syncing'` ops, drain other pending user sheets with `{ force: true }`, and always call `refreshQueueCounts()` so status never stalls at `'syncing'`.
  - Fixed `loadSheetData` queue-status restoration to show `'error'` when `failedOps.length > 0`, and updated `handleRealtimeTransactionChange` (`hasLocalPending`) to protect `'uncertain'` and `'conflict'` local edits from incoming Realtime overwrites.

---

## 3. Database Compatibility Checks (Read-Only Production Probe)

Read-only inspection of live Supabase (`cuadzcoslojqdbawrnwr.supabase.co`):
- Verified `needle_operation_receipts` exists (`9` rows, BNR receipts intact).
- Verified `needle_daily_sheets` includes `req_no`.
- Verified Phase 5 (`upsert_daily_entry_cell_atomic`, `transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic`, `validate_needle_floor_stock_after_delta`) and Phase 6 (`get_needle_daily_tx_aggregates`, `get_needle_period_tx_aggregates`, `get_needle_dashboard_analytics_aggregates`) RPCs are present.
- Confirmed zero mutations were executed against production.

---

## 4. Isolated PostgreSQL (`PGlite`) Integration Test Results

Executed `verify_pg_hotfix.mjs` against an isolated in-memory `@electric-sql/pglite` PostgreSQL database seeded with production migrations (`20261023100000` through `20261216000002`):

1. **Bug Reproduction:** Calling `upsert_daily_entry_cell_atomic` from `20261216000001` for EMB `RUNNING` `SN-003` delivery `52` threw `record "v_existing_tx" is not assigned yet`; `bnr` succeeded beforehand.
2. **Signature & Security Verification:** Applied `20261217000001`; confirmed overload count = `1`, `SET search_path` present, `anon/authenticated EXECUTE = false`, `service_role EXECUTE = true`.
3. **All 10 Real PostgreSQL Scenarios Passed:**
   - First `delivery` (`52`) & `received` (`20`, `REQ-EMB-15`) for an item on Dec 15 (`RUNNING`)
   - Existing transaction update (`52 -> 60`)
   - Pre-hotfix BNR receipt idempotent replay (`idempotent: true`)
   - Repeated `operation_id` replay & `OPERATION_ID_PAYLOAD_MISMATCH` rejection (`60 -> 61`)
   - `NEW` Needle (`delivery = 7`) and `IDLE` Needle (`received = 10`, `REQ-IDLE-1`) saves
   - Over-delivery `INSUFFICIENT_STOCK` conflict rejection
   - Subsequent-date `CHRONOLOGICAL_STOCK` conflict validation
   - Zero-quantity deletion (`60 -> 0`) + post-delete idempotent receipt replay, no-op zero `IDLE` delivery, and zero-quantity `BNR` deletion
   - Concurrent parallel submissions on identical `operation_id` (`pg_advisory_xact_lock`, exactly `1` `idempotent: true` and `1` commit)
   - Phase 6 `get_needle_daily_tx_aggregates` parity check on `IDLE` (`previous: 30, received: 10, delivery: 12`)

---

## 5. Automated App Tests, Typecheck, Lint & Build

- **`npm run typecheck` (`tsc --noEmit`):** Exit `0`.
- **`npm run lint` (`next lint`):** Exit `0`.
- **Targeted Tests (`tests/critical-sync-hotfix.test.ts`, `phase5-daily-entry-reliability.test.ts`, `phase6-analytics-reporting-pipeline.test.ts`, `daily-entry-actions.test.cjs`, `daily-entry-sync-reliability.test.cjs`, `daily-entry-offline-sync.test.cjs`, `daily-entry-realtime-sync.test.cjs`, `daily-entry-conflict-resolution.test.cjs`, `floor-transfer-edit-delete.test.cjs`):** **`61/61` passed (`TEST_EXIT=0`)**.

---

## 6. Safe Deployment Instructions

1. **Pre-check (Read-Only SQL):**
   ```sql
   SELECT p.oid::regprocedure, pg_get_functiondef(p.oid) ILIKE '%v_existing_tx_id%' AS fixed
   FROM pg_proc p
   JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'upsert_daily_entry_cell_atomic';
   ```
2. **Apply `supabase/migrations/20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql`** in Supabase SQL Editor / controlled migration pipeline. **Do not drop `needle_operation_receipts` or any transaction table.**
3. **Post-check (Read-Only SQL):** Confirm single overload count = `1`, `fixed = true`, `anon/authenticated = false`, `service_role = true`.
4. **Deploy updated frontend (`sync-reliability.ts`, `daily-entry-shell.tsx`)** to Vercel / hosting.

---

## 7. Pending-Operation Recovery Procedure (Affected Mobile Devices)

1. **Do NOT clear browser site data, IndexedDB (`mcd_erp_daily_entry_v1`), or pending queues** on affected devices.
2. After deploying `20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql`, refresh the page or open Daily Entry (Floor `EMB`, Date `2026-12-15`, `NEW` and `RUNNING`).
3. Click **Retry** in the status indicator (or let automatic reconnect/visibility recovery run):
   - Any interrupted `'syncing'` item transitions safely to `'uncertain'`, checks `needle_operation_receipts` via `checkDailyEntryOperationStatusAction` with its preserved `client_operation_id`, and submits atomically via `batchSyncDailyEntryAction`.
   - Upon server commit, confirmed items clear from IndexedDB, `Sync failed • N pending` transitions to `Saved ✓`, and other authorized devices reconcile updated totals via Supabase Realtime or sheet refresh.
