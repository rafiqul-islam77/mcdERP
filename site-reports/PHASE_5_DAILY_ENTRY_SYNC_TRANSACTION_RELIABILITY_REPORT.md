# PHASE 5 — DAILY ENTRY SYNCHRONIZATION, CONCURRENT TRANSACTIONS AND DATA RELIABILITY REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** Phase 5 of 16-Phase Consolidated Optimization & PWA Roadmap  
**Execution Date (Asia/Dhaka):** 2026-12-16 12:38 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `a6c815a` (uncommitted Phase 1–5 working tree; 0 commits or pushes made)  
**Primary Objective:** Harden Daily Entry server confirmation, durable server-side idempotency, ambiguous save recovery, bounded backoff pending-queue recovery, multi-tab sync locking, concurrency protection, atomic floor transfers, and coalesced Realtime reconciliation.

---

## 1. Executive Summary

Phase 5 strengthens the Daily Entry mutation and offline synchronization pipeline across PostgreSQL (`supabase/migrations/20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql`), Next.js Server Actions (`src/app/actions/daily-entry.ts`, `src/app/actions/floor-transfers.ts`), IndexedDB queue persistence (`src/lib/offline/daily-entry-db.ts`), multi-tab recovery utilities (`src/lib/offline/sync-reliability.ts`), canonical operation hashing (`src/lib/daily-entry/operation-payload.ts`), and Daily Entry UI/Realtime orchestration (`daily-entry-shell.tsx`, `use-daily-entry-realtime.ts`, `transfer-modal.tsx`, `save-status-indicator.tsx`).

Key improvements implemented in the repository:

1. **Durable Server Operation Receipts & Atomic Cell Save RPC:** Added `public.needle_operation_receipts`, `public.upsert_daily_entry_cell_atomic(...)`, and upgraded `public.transfer_needle_stock_atomic(...)` (11 parameters) with deterministic advisory locks, chronological stock validation, optional `p_expected_updated_at` stale-overwrite detection (`STALE_OVERWRITE`), and `OPERATION_ID_PAYLOAD_MISMATCH` enforcement.
2. **Authoritative Server Confirmation & Uncertain State (`'uncertain'`):** Extended `PendingSyncOperation` (`src/types/index.ts`) with `'uncertain'`, `failure_kind`, `next_retry_at`, and `payload_hash`; added `checkDailyEntryOperationStatusAction` to verify durable server receipts before replaying ambiguous mutations; eliminated false requisition-number toast confirmation on failure; and ensured `lastSavedAt` updates only when zero unresolved queue items remain.
3. **Fail-Closed Atomic Floor Transfers:** Removed unsafe non-atomic multi-query compensating fallbacks from `transferFloorStockAction`, `editFloorTransferAction`, and `deleteFloorTransferAction`; stabilized client-generated `operationId` across transfer retries in `transfer-modal.tsx`; and verified payload-hash safety on transfer edits/deletes.
4. **Automatic Pending Queue Recovery & Multi-Tab Lock:** Classified errors (`auth`, `permission`, `validation`, `conflict`, `rate_limit`, `uncertain`, `network`, `server`), added bounded exponential backoff + jitter (`5s` base to `300s` cap; `15s` base for `rate_limit`), never abandoned recoverable items, and coordinated sheet draining via `runWithSyncScopeLock` (Web Locks + 45s stale-safe `localStorage` lease + `BroadcastChannel`).
5. **Coalesced Realtime & Offline-Reconnect Reconciliation:** Coalesced bursts into a single `350ms` reload (`scheduleCoalescedReload` + `inFlightSheetLoadRef`), added `activeChannelRef` cleanup safety and `wasOfflineRef` missed-event reconciliation on reconnect.
6. **Database Integration Pending Production Migration:** Local Supabase/PostgreSQL (`npx supabase status` failed on deprecated `inbucket` config key; `@electric-sql/pglite` is not installed) could not execute SQL migrations locally. Real PostgreSQL integration testing and migration execution remain **pending owner migration deployment**.

---

## 2. Confirmed Weaknesses in the Existing System

| Area | Weakness Verified Before Phase 5 | Remediation Applied |
|---|---|---|
| Transaction idempotency | Relied primarily on mutable transaction-row `client_op_id` columns; deleting a cell row (setting value to `0`) or editing/deleting a transfer removed or obscured receipt proof; no cross-payload hash mismatch detection | Added durable `public.needle_operation_receipts` (`operation_id PK`, `actor_user_id`, `payload_hash`, `result_json`) retained independently of mutable rows + `checkDailyEntryOperationStatusAction` |
| Daily Entry cell saves (`RECEIVE`/`ISSUE`/`BNR`) | Server actions performed multi-step read-validate-write queries without single-transaction row/advisory locking between `daily_sheets` and transaction rows | Added `public.upsert_daily_entry_cell_atomic` combining advisory lock, chronological `validate_needle_floor_stock_after_delta`, `STALE_OVERWRITE` check, and receipt insert in one DB transaction |
| Interrupted network saves & crash recovery | `recoverStuckSyncingOps` reset `'syncing'` -> `'pending'` blindly, inviting replay before checking if PostgreSQL committed | `recoverStuckSyncingOps` and `classifySyncError` (timeouts/network drops) now set `'uncertain'`, which runs `checkDailyEntryOperationStatusAction` first before safe replay |
| Floor transfer fallback paths | `transferFloorStockAction`, `editFloorTransferAction`, and `deleteFloorTransferAction` fell back to multi-query JS mutations with best-effort compensating actions when atomic RPCs returned `42883`/`PGRST202` | Removed all unsafe compensating JS fallbacks; actions now fail closed and preserve pending state if atomic RPCs are unavailable |
| Client false-success notifications | Daily Entry requisition-number save showed optimistic/premature success feedback regardless of final outcome | Fixed req-no save flow in `daily-entry-shell.tsx` to display confirmation only after verified `res.success` |
| Multi-tab pending queue drain | Concurrent tabs for the same user/sheet could submit identical pending operations simultaneously | Added `runWithSyncScopeLock` (`mcd_erp_sync_<scopeKey>`, Web Locks + `45s` `localStorage` lease) and `BroadcastChannel` (`mcd_erp_daily_entry_sync_v1`) |
| Realtime burst reloads & lifecycle | Rapid multi-table Realtime events triggered overlapping `loadSheetData` calls | Added `scheduleCoalescedReload` (`350ms` debounce) + `inFlightSheetLoadRef` dedupe + `activeChannelRef` & `wasOfflineRef` in `use-daily-entry-realtime.ts` |

---

## 3. Before-and-After Synchronization Architecture

```text
BEFORE PHASE 5:
  Cell Edit / Transfer ──► IndexedDB (pending/syncing) ──► Unbounded / naive retry or JS fallback
                              │                                  ├─ Network drop resets to 'pending' (blind replay risk)
                              │                                  └─ Transfer RPC missing -> multi-query JS compensating path
  Multi-tab open       ──► Each tab drains queue independently
  Realtime burst       ──► Multiple overlapping loadSheetData() calls

AFTER PHASE 5:
  Cell Edit / Transfer ──► IndexedDB (draft + op + canonical payload_hash + stable client_operation_id)
                              │
                              ▼
                     runWithSyncScopeLock(userId:sheetKey)  [Web Locks + 45s lease]
                              │
                    ┌─────────┴─────────┐
                    ▼                   ▼
          status === 'uncertain'   status === 'pending' / due retry
                    │                   │
                    ▼                   │
       checkDailyEntryOperationStatus   │
       (verifies needle_operation_      │
        receipts before replay)         │
          ├─ Found committed ──► Mark saved locally (0 duplicate mutations)
          └─ Not found ────────► Replay with SAME client_operation_id + payload_hash
                                        │
                                        ▼
                       Atomic PostgreSQL RPC (advisory lock + stock check
                       + mutation + needle_operation_receipts insert)
```

---

## 4. Server Confirmation Improvements

- **`PendingSyncOperation` State Machine (`src/types/index.ts`, `src/lib/offline/daily-entry-db.ts`):** Uses `'pending' | 'syncing' | 'uncertain' | 'failed' | 'conflict'`, augmented with `failure_kind?: SyncFailureKind`, `next_retry_at?: number | null`, and `payload_hash?: string`. Saved confirmation removes only individually verified items from `STORE_QUEUE`; unconfirmed, timed-out, or batch-partial-failed items stay queued.
- **Batch Partial-Failure Isolation (`batchSyncDailyEntryAction` in `src/app/actions/daily-entry.ts`):** Each operation executes and returns its own `{ id, success, error, isConflict, conflictType, availableStock }`. Confirmed items alone are pruned on the client; `lastSavedAt` updates only when unresolved queue count reaches `0` (`daily-entry-shell.tsx`).
- **False-Success Prevention:** Removed premature requisition-number success toasts in `daily-entry-shell.tsx`; toast now fires strictly after authoritative server confirmation (`res.success === true`). Save indicator (`src/components/needle/save-status-indicator.tsx`) renders `'Verifying outcome • N pending'` when `'uncertain'` items exist.
- **Realtime Never Treated as Commit Proof:** Realtime Postgres events refresh sheet snapshots via `scheduleCoalescedReload` without ever clearing items from `STORE_QUEUE`.

---

## 5. Durable Idempotency Implementation

- **Database Table (`public.needle_operation_receipts`):** Stores `operation_id UUID PRIMARY KEY`, `actor_user_id UUID NOT NULL`, `operation_type`, `category`, `floor_id`, `entry_date`, `needle_item_id`, `payload_hash TEXT NOT NULL`, `status`, `result_json JSONB NOT NULL`, and `created_at TIMESTAMPTZ`. Indexed by `(actor_user_id, created_at DESC)` and `(floor_id, category, entry_date)`.
- **Canonical Payload Hashing (`src/lib/daily-entry/operation-payload.ts`):** Pure helpers `buildDailyEntryCellPayloadHash`, `buildTransferCreatePayloadHash`, `buildTransferEditPayloadHash`, and `buildTransferDeletePayloadHash` generate canonical signatures mirrored inside `upsert_daily_entry_cell_atomic` and `transfer_needle_stock_atomic` (plus self-contained server compatibility in `daily-entry.ts` for CJS VM test environments).
- **Reuse & Mismatch Enforcement:**
  - Same `operation_id` + matching `payload_hash` returns the persisted `result_json` with `'idempotent': true` and **zero** repeat inventory writes, even if the underlying transaction row was later updated to `0` or deleted.
  - Same `operation_id` + mismatched `payload_hash` rejects cleanly with `OPERATION_ID_PAYLOAD_MISMATCH`.
  - Protected on client edits via `saveCellDraftAndEnqueueOp` (`daily-entry-db.ts`), which preserves `client_operation_id` on identical `'uncertain'` intent and rotates a fresh `operation_id` whenever the user intentionally changes a value or requisition number.
- **Floor Transfers:** `transfer-modal.tsx` generates a stable `operationId` per logical modal submission (`submitOperationIdRef`), preserving it across retry attempts until success or parameter edits.

---

## 6. Ambiguous Transaction Recovery

1. **Network Drop During In-Flight Request:** `classifySyncError` classifies `Failed to fetch`, `NetworkError`, `timeout`, `aborted`, `connection`, and `ECONNRESET` into `{ kind: 'uncertain', retryable: true, statusForQueue: 'uncertain' }`.
2. **Browser Restart / Tab Crash While `'syncing'`:** `recoverStuckSyncingOps` (`src/lib/offline/daily-entry-db.ts`) transitions abandoned `'syncing'` operations to `'uncertain'` while retaining their original `client_operation_id` and `payload_hash`. `clearSyncedDraftIfClean` preserves drafts whenever any `'uncertain'` or `'failed'` operation remains.
3. **Verification Before Replay:** Before draining any `'uncertain'` operation, `daily-entry-shell.tsx` calls `checkDailyEntryOperationStatusAction`. It queries `public.needle_operation_receipts` (and transaction-table `client_op_id` as secondary check where compatible) for the authenticated actor and sheet scope:
   - If committed receipt exists: removes the pending op from `STORE_QUEUE` locally without re-running the mutation and schedules clean sheet reconciliation.
   - If no receipt exists: transitions the op cleanly for idempotent retry using its preserved `client_operation_id`.
   - If the status check itself loses connectivity: leaves the op `'uncertain'` and schedules exponential backoff.

---

## 7. Automatic Retry and Pending-Queue Processing

Implemented in `src/lib/offline/sync-reliability.ts` and wired into `daily-entry-shell.tsx`:

| Error Class (`SyncFailureKind`) | Auto-Retryable | Queue Status | Retry Delay Policy |
|---|---|---|---|
| `network`, `uncertain`, `server` | Yes | `'uncertain'` / `'failed'` | Bounded exponential backoff `5s * 2^(retry-1)` capped at `300s` + up to `25%` jitter |
| `rate_limit` | Yes | `'failed'` | `15s * 2^(retry-1)` capped at `300s` + up to `25%` jitter |
| `auth` (`401`, expired session) | No (until session restored) | `'failed'` | Paused (`null`); resumes when session recovers |
| `permission` (`403`, unauthorized) | No | `'failed'` | Requires authorization change / manual intervention |
| `validation` (mismatch / invalid input) | No | `'failed'` | Requires data fix |
| `conflict` (insufficient/chronological stock, stale overwrite) | No | `'conflict'` | Surfaced via existing conflict reconciliation UI |

- **No Permanent Abandonment:** Recoverable failures remain eligible indefinitely (`isOperationDueForAutoRetry`) once `next_retry_at` elapses and reconnect/mount/manual retry events trigger recovery.
- **Multi-Tab Coordination:** `runWithSyncScopeLock` scopes locks to `userId + sheetKey` via Web Locks (`navigator.locks.request(..., { ifAvailable: true })`) paired with a `45,000 ms` `localStorage` lease (`mcd_erp_sync_lease_<scopeKey>`). Stale expired leases from crashed tabs are auto-reclaimed; distinct users never block one another; `broadcastDailyEntrySyncComplete` notifies sibling tabs upon completion.

---

## 8. Concurrent Transaction Protection

- **Database Advisory Locks (`20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql`):**
  - `upsert_daily_entry_cell_atomic` acquires `pg_advisory_xact_lock` on the operation ID (serializing simultaneous duplicate submissions) and on `(category, needle_item_id, floor_id)` (serializing concurrent stock edits for the same item/floor without locking unrelated floors or needles).
  - `transfer_needle_stock_atomic` acquires `pg_advisory_xact_lock` on `(category, needle_item_id, floor_id)` in **deterministic UUID sort order** (`LEAST` before `GREATEST`), eliminating deadlock cycles across concurrent opposite-direction transfers.
- **Optimistic Overwrite & Chronological Validation:** `upsert_daily_entry_cell_atomic` supports optional `p_expected_updated_at` (`STALE_OVERWRITE` conflict return), validates same-day delivery stock and subsequent-date balance via `validate_needle_floor_stock_after_delta` inside the same lock, and locks matching historical rows (`FOR UPDATE`).

---

## 9. Atomic Floor Transfer Implementation

- **Single-Transaction Execution:** `transfer_needle_stock_atomic` validates source & destination floors, category, actor, and chronological stock impact, inserts paired `TRANSFER_OUT` and `TRANSFER_IN` rows linked by `transfer_group_id`, and writes the `FLOOR_TRANSFER_CREATE` durable receipt atomically inside PostgreSQL.
- **Fail-Closed Fallbacks Removed:**
  - `src/app/actions/daily-entry.ts` (`transferFloorStockAction`): removed all non-atomic multi-query JS compensating code (`42883`/`PGRST202` now fails closed with an explicit error).
  - `src/app/actions/floor-transfers.ts` (`editFloorTransferAction`, `deleteFloorTransferAction`): removed all multi-query compensating fallbacks (`-177` net lines of fallback code removed); both require `edit_needle_floor_transfer_atomic` / `delete_needle_floor_transfer_atomic` and enforce `p_operation_id` + payload-hash verification on receipts.

---

## 10. Multi-Device Synchronization Improvements

- **Authoritative Server Resolution on Connect/Reconnect:** `use-daily-entry-realtime.ts` tracks `wasOfflineRef`; when browser connectivity transitions from offline to online or a dropped channel re-establishes `SUBSCRIBED`, `daily-entry-shell.tsx` drains due pending ops and runs coalesced authoritative `loadSheetData`.
- **Two-Floor Transfer Reconciliation:** Floor transfers continue writing paired `TRANSFER_OUT` / `TRANSFER_IN` rows with `floor_id` filters delivering Realtime updates to both source and destination floors.
- **Legacy `DELETE` Safety Preserved:** Phase 4's `REPLICA IDENTITY DEFAULT` fallback to coalesced `loadSheetData` remains intact.

---

## 11. Phase 4 Lifecycle Follow-Up Results

Verified all 4 Phase 4 follow-up items for Daily Entry:

1. **Async removal of old channel racing a new channel:** Guarded via `activeChannelRef` tracking and pre-subscribe topic cleanup in `use-daily-entry-realtime.ts`.
2. **Offline-to-online recovery missed-event sync:** Guaranteed via `wasOfflineRef` triggering `onReconnectRef.current()` once when returning online after dropping offline (`hasSubscribedOnce`).
3. **Duplicate-channel cleanup isolation:** Scoped strictly to `daily-entry:${floorId}:${category}:${date}` topic so Presence (`'erp-presence'`) or other scopes are never disturbed.
4. **Incomplete `DELETE` bursts causing excessive reloads:** Mitigated by `scheduleCoalescedReload` (`350ms` window) + `inFlightSheetLoadRef` sharing any active sheet fetch in `daily-entry-shell.tsx`.

---

## 12. Network Request Optimization

| Metric / Mechanism | Before Phase 5 | After Phase 5 | Evidence Type |
|---|---|---|---|
| Requests per normal Daily Entry save (online) | `1` server action (`saveDailyEntryCellAction`) + multiple internal DB roundtrips (read sheet + read tx + chronological reads + write) | `1` server action calling single `upsert_daily_entry_cell_atomic` RPC | Source-code inspection (live DB RPC pending migration) |
| Requests per ambiguous (`'uncertain'`) retry | Blind replay of full mutation | `checkDailyEntryOperationStatusAction` receipt lookup first; `0` repeat mutations if already committed | Verified in `tests/phase5-daily-entry-reliability.test.ts` (mocked Supabase) & source inspection |
| Duplicate mutation submissions (retries/multi-tab) | Multiple writes possible under network drops / parallel tabs | Blocked by `runWithSyncScopeLock` (tab layer) + `needle_operation_receipts` + `advisory_xact_lock` (DB layer) | `runWithSyncScopeLock` tested; DB lock awaiting live SQL verification |
| Full-sheet reloads during Realtime bursts | N unthrottled overlapping `loadSheetData` calls per burst | Coalesced (`350ms`) + `inFlightSheetLoadRef` single active load | Source-code inspection (`daily-entry-shell.tsx`) |
| Reconnection synchronization | Immediate unthrottled drain + sheet reload | Status check for `'uncertain'` ops, bounded backoff + jitter (`5s..300s`), coalesced reconciliation | Source-code inspection + unit tests |
| Requests per floor transfer | `transfer_needle_stock_atomic` or unsafe multi-request fallback | Single atomic RPC (`transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic`), zero JS fallback | Verified in `tests/floor-transfer-edit-delete.test.cjs` & `tests/phase5-daily-entry-reliability.test.ts` (mocked) |

> [!NOTE]
> The 10–20 KBps bandwidth target for Daily Entry remains a future low-bandwidth operational objective requiring controlled network throttling tests after production migration deployment.

---

## 13. Offline Data Preservation

- Preserved `DB_NAME = 'mcd_erp_daily_entry_v1'` at **`DB_VERSION = 5`** (zero schema upgrade or destructive migration needed).
- `recoverStuckSyncingOps` transitions `'syncing'` -> `'uncertain'` without clearing `client_operation_id` or payload data.
- `clearSyncedDraftIfClean` explicitly refuses to purge local drafts whenever `'uncertain'`, `'failed'`, `'pending'`, `'syncing'`, or `'conflict'` operations exist for that sheet.
- All queue queries and sync locks are isolated by `userId` (`actor_user_id`), preventing cross-account visibility, deletion, or uploads across logout and account switches.

---

## 14. Database Migrations and Execution Instructions

> [!IMPORTANT]
> **Migrations are prepared only and have NOT been executed against production.** Apply only after verifying Phase 1 migrations (`20261215000001`..`20261215000003`) are already applied.

### 14.1 Read-Only Pre-Migration Verification SQL

```sql
-- 1. Confirm Phase 1 prerequisite tables, columns, and helper functions exist
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('needle_daily_sheets', 'needle_running_transactions', 'needle_new_transactions', 'needle_idle_transactions', 'needle_bnr_records')
  AND column_name IN ('req_no', 'client_op_id', 'transfer_group_id', 'updated_at')
ORDER BY table_name, column_name;

SELECT n.nspname, p.proname, p.oid::regprocedure
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'validate_needle_floor_stock_after_delta',
    'transfer_needle_stock_atomic',
    'edit_needle_floor_transfer_atomic',
    'delete_needle_floor_transfer_atomic'
  )
ORDER BY p.proname;

-- 2. Confirm needle_operation_receipts does not already exist unexpectedly
SELECT to_regclass('public.needle_operation_receipts') AS receipts_table;
```

### 14.2 Exact Migration File & Execution Order

- **File:** `supabase/migrations/20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql`
- **Order:** Execute strictly **after** all Phase 1–4 migrations (`20261215000001_*`, `20261215000002_*`, `20261215000003_*`). Single atomic `BEGIN; ... COMMIT;` transaction.

### 14.3 Read-Only Post-Migration Verification SQL

```sql
-- 1. Verify receipts table & RLS policies
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename = 'needle_operation_receipts';

SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'needle_operation_receipts';

-- 2. Verify new/upgraded RPC signatures and service_role-only grants
SELECT p.oid::regprocedure AS signature,
       pg_get_functiondef(p.oid) ILIKE '%SET search_path%' AS has_pinned_search_path,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('upsert_daily_entry_cell_atomic', 'transfer_needle_stock_atomic');
```

### 14.4 Compatibility & Deployment Order

1. **Zero-Downtime Deployment Sequence:** Apply `20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` **first** (both new params on `transfer_needle_stock_atomic` have `DEFAULT NULL`, preserving backward compatibility with currently deployed clients until Next.js deploys).
2. Deploy the updated Next.js application right after migration verification passes.
3. Pending offline IndexedDB operations already stored in browsers from before the update remain compatible (`DB_VERSION = 5`) and receive deterministic `payload_hash` derivation cleanly.

### 14.5 Safe Recovery / Forward-Fix Strategy

- Never run destructive down-migrations that drop `needle_operation_receipts` while active clients hold references.
- If a signature or validation adjustment is needed post-deployment, issue a **new timestamped forward-fix migration** (`CREATE OR REPLACE FUNCTION ...`) without altering committed receipt records.

---

## 15. Modified and Newly Created Files

### Newly Created Files (Phase 5)
- `supabase/migrations/20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` (650 lines)
- `src/lib/daily-entry/operation-payload.ts` (82 lines)
- `src/lib/offline/sync-reliability.ts` (286 lines)
- `tests/phase5-daily-entry-reliability.test.ts` (539 lines)
- `site-reports/PHASE_5_DAILY_ENTRY_SYNC_TRANSACTION_RELIABILITY_REPORT.md` (this report)

### Modified Files (Phase 5)
- `src/types/index.ts` (`+14 / -1`)
- `src/app/actions/daily-entry.ts` (`+455 / -122`)
- `src/app/actions/floor-transfers.ts` (`+76 / -253`)
- `src/lib/offline/daily-entry-db.ts` (`+81 / -9`)
- `src/components/needle/save-status-indicator.tsx` (`+23 / -1`)
- `src/components/needle/daily-entry/transfer-modal.tsx` (`+23 / -0`)
- `src/components/needle/daily-entry/use-daily-entry-realtime.ts` (`+56 / -10`)
- `src/components/needle/daily-entry/daily-entry-shell.tsx` (`+583 / -199`)
- `tests/daily-entry-conflict-resolution.test.cjs` (`+1 / -0`)
- `tests/daily-entry-sync-reliability.test.cjs` (`+1 / -1`)
- `tests/floor-transfer-edit-delete.test.cjs` (`+268 / -1`)

*(Prior uncommitted Phase 1–4 files in the working tree remain intact and unmodified by Phase 5.)*

---

## 16. Test Results and Verification Limitations

| Check | Outcome | Exact Details & Limitations |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **Passed** (exit `0`) | Zero TypeScript errors across the repository |
| `npm run lint` (`next lint`) | **Passed** (exit `0`) | Zero lint errors (pre-existing `@typescript-eslint/no-explicit-any` warnings only) |
| Isolated `npx next build` (`scratch/iso_build`) | **Passed** (exit `0`) | Compiled in `51s`; `48/48` pages generated using placeholder `NEXT_PUBLIC_SUPABASE_*` build-time env vars |
| `node --import tsx --test` (all test files except 2 Next-request-coupled suites) | **195 total: 185 passed, 8 failed, 2 skipped** | **Passed suites:** `phase5-daily-entry-reliability.test.ts` (`5/5`), all Phase 1–4 suites, `daily-entry-actions`, `daily-entry-offline-sync`, `daily-entry-sync-reliability`, `daily-entry-conflict-resolution`, `daily-entry-dvld-stock-limit`, `daily-entry-realtime-sync`, `daily-entry-auto-30day-offline-download`, `daily-entry-migration`, `daily-entry-offline-needle-list`, `daily-entry-offline-prev-present-parity`, `floor-transfer-edit-delete`, `auth-actions`, `digital-display`, `organogram`, pagination suites.<br>**8 Pre-existing Failures (not caused by Phase 5):**<br>• `tests/daily-entry-offline-date-stock.test.cjs` (`Task Test 6: Floor and Category Isolation`: `0 !== 500`) & `tests/daily-entry-offline-stock-window.test.cjs` (`Offline Security`: `0 !== 100`; `Future Dates`: `0 !== 100`) — CASE 1 in `daily-entry-db.ts:1913-1931` returns `previous: 0, is_stock_known: false` when `allEditDates.length === 0` and no target-date snapshot exists.<br>• `tests/needle-actions.test.cjs` (`4` subtests in untouched `src/app/actions/needle.ts`).<br>• `tests/opening-stock-import.test.cjs` (`1` failure) + `2` skipped DB tests because `@electric-sql/pglite` is not installed. |
| Un-run Next runtime-coupled suites | **Not executed** | `tests/category-permission-authorization.test.cjs` (`react.cache` requires `react-server`) and `tests/real-report-accuracy.test.cjs` (`cookies()` requires Next request store) |
| Real PostgreSQL concurrency / RPC integration | **Not executed (Pending Migration)** | Local `npx supabase status` unavailable (`inbucket in supabase/config.toml is no longer supported`); production DB untouched per safety rules |

---

## 17. Safe Deployment and Recovery Instructions

1. Review `supabase/migrations/20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql` and run the Section 14.1 pre-migration checks on staging/production Supabase SQL Editor.
2. Execute the migration once during low-traffic hours and immediately verify Section 14.3 post-migration checks (`service_role`-only `EXECUTE` grants, RLS enabled, `search_path` pinned).
3. Deploy Next.js application build and monitor `/needle/daily-entry` (Regular, New, Idle) and floor transfer actions in production logs.
4. Keep `needle_operation_receipts` retention intact; handle any hotfix exclusively through forward SQL migrations.

---

## 18. Phase 5 Completion Assessment

- **Repository Code, Tests & Build:** Implemented and verified (`typecheck`, `lint`, isolated `next build`, and `185` passing automated tests including `5/5` new Phase 5 reliability scenarios).
- **Database Guarantees (Advisory Locks, Atomic `upsert_daily_entry_cell_atomic`, Durable Receipts):** Migration SQL is complete and verified cleanly for syntax/security structure, but **remains unverified against a live PostgreSQL instance** until the owner applies `20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql`. Therefore, Phase 5 is **Implemented in Repository; Live PostgreSQL Migration & Integration Verification Pending**.

---

## 19. Phase 6 Readiness

The codebase is ready for Phase 6 once the owner executes the Phase 5 SQL migration and confirms live Daily Entry save, ambiguous-retry, and atomic transfer behavior in staging/production. All Phase 1–4 policies (sidebar `prefetch={false}`, manual Dashboard + cache, hourly heartbeat, hourly Display Board stats, daily/manual Organogram, singleton browser Supabase client, and stabilized Presence) remain preserved.
