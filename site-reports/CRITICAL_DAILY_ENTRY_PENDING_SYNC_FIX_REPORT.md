# CRITICAL — DAILY ENTRY PENDING SYNCHRONIZATION FIX REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Date (Asia/Dhaka):** 2026-12-17 09:22 +06:00  
**Related Deep-Dive Report:** [`site-reports/CRITICAL_PHASE5_POSTGRES_RECORD_SYNC_HOTFIX.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/CRITICAL_PHASE5_POSTGRES_RECORD_SYNC_HOTFIX.md)

---

## 1. Confirmed Root Cause

1. **Primary Failure (PostgreSQL Runtime Error `55000`):** Production already had migration `20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` applied (`upsert_daily_entry_cell_atomic` present, `needle_operation_receipts` holding `9` committed BNR rows). Inside `public.upsert_daily_entry_cell_atomic`, `v_existing_tx RECORD;` was accessed (`v_existing_tx.id IS NULL`, `.quantity`, `.req_no`, `.updated_at`) before any row was assigned to it, raising:
   `record "v_existing_tx" is not assigned yet`.
   - BNR mutations succeeded because they exited earlier (lines 183–252), while **all** `RECEIVE` and `ISSUE` (delivery) saves threw `55000`, explaining both reported `EMB` (`2026-12-15`) symptoms (`NEW` `3 pending` delivery=7 and `RUNNING` `1 pending` SN-003=52).
2. **Secondary Client Retry & UI Friction:**
   - Re-reloading a mobile browser within 45–60s of an interrupted sync could leave a `localStorage` lease held (`SYNC_LEASE_TTL_MS = 45_000`) or an op stuck in `'syncing'` (ignored by `handleManualRetry` until 60s elapsed).
   - `loadSheetData` displayed `'syncing'` instead of `'error'` when `'failed'` ops were loaded, and Realtime `hasLocalPending` checked `'pending'/'syncing'/'failed'` while missing `'uncertain'`.

## 2. Why Phase 5 Migration Is Involved & What Changed

- `20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` **was already applied to production**, so modifying and re-running it is unsafe.
- Created a new non-destructive **forward-fix migration**:
  [`supabase/migrations/20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql)
  which replaces all unassigned `RECORD` fields (`v_existing_tx`, `v_existing_bnr`, `v_receipt`, `v_check`) with initialized typed scalars inside the exact 11-parameter signature while preserving `needle_operation_receipts`, advisory locks, chronological validation, pinned `search_path`, and `service_role`-only grants.
- Hardened [`src/lib/offline/sync-reliability.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/sync-reliability.ts) (`tabId` + `runtimeId` + `locksSupported` stale-lease reclamation) and [`src/components/needle/daily-entry/daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx) (immediate `'syncing'` -> `'uncertain'` promotion inside exclusive lock, `handleManualRetry` recovering `'syncing'` & calling `drainAllUserPendingOps({ force: true })` + `refreshQueueCounts()`, proper `'error'` status on load, and `'uncertain'`/`'conflict'` Realtime guard).

## 3. Existing Pending Operation Protection & Cross-Device Consistency

- Existing IndexedDB (`mcd_erp_daily_entry_v1`) drafts, `client_operation_id` UUIDs, payload hashes, and `needle_operation_receipts` are strictly preserved untouched.
- After the forward-fix SQL migration is applied in production, clicking **Retry** (or reconnecting/opening Daily Entry) verifies `'uncertain'` ops against `needle_operation_receipts`, commits remaining `NEW`/`RUNNING`/`IDLE` operations once atomically, updates `saveSheetSnapshotToCache` & `rows`, and broadcasts/triggers Realtime reconciliation on other devices (`loadSheetData` + `useDailyEntryRealtime`).

## 4. Verification Summary

- **Isolated PostgreSQL (`@electric-sql/pglite`):** Reproduced `record "v_existing_tx" is not assigned yet`, applied `20261217000001`, verified single 11-param `service_role`-only signature, and passed all 10 integration scenarios (first cell tx, update, delivery, receive, BNR, zero delete, duplicate `operation_id`, payload mismatch, concurrent same-op calls, chronological stock validation, `RUNNING`/`NEW`/`IDLE`, and Phase 6 aggregate parity).
- **Typecheck / Lint / App Tests:** `npm run typecheck` (`exit 0`), `npm run lint` (`exit 0`), `61/61` tests passed (`critical-sync-hotfix.test.ts`, `phase5-daily-entry-reliability.test.ts`, `phase6-analytics-reporting-pipeline.test.ts`, `daily-entry-*`, `floor-transfer-edit-delete.test.cjs`), and isolated `npx next build` verified cleanly.

## 5. Remaining Deployment Requirements

1. Owner review and controlled execution of `supabase/migrations/20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql` in production.
2. Deploy updated Next.js build containing `sync-reliability.ts` & `daily-entry-shell.tsx`.
3. Click **Retry** on pending mobile devices (`EMB` / `2026-12-15`) without clearing browser storage, and verify both devices match `Saved ✓`.
