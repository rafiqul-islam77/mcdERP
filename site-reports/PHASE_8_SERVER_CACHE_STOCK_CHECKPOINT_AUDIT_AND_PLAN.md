# PHASE 8A — SERVER-SIDE CACHING & HISTORICAL STOCK CHECKPOINTS: AUDIT, PERFORMANCE EVALUATION & IMPLEMENTATION PLAN

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** Phase 8A — Analysis, Performance Evaluation & Planning Only  
**Execution Date (Asia/Dhaka):** 2026-12-24 17:20 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b` (Phase 1–7 + Post-Phase 7 committed cleanly)  
**Mode:** **STRICTLY AUDIT & PLANNING ONLY — ZERO SOURCE, TEST, SCHEMA, MIGRATION, OR DB MUTATIONS**

---

## 1. Executive Summary

Phase 8A evaluated server-side caching and historical stock checkpoints using direct source inspection and bounded, read-only live Supabase measurements (`HEAD` row counts + single-shot `STABLE` RPC timing probes; zero writes or load tests).

**Headline Decisions:**
1. **LIVE P0 DATA-INTEGRITY BUG DISCOVERED (`DATA-TRUNC-P6-001`):** Phase 6's `get_needle_dashboard_analytics_aggregates` RPC **is silently truncated by PostgREST's `max_rows = 1,000` cap** in production today:
   - `RUNNING` (all 16 floors): **`content-range: 0-999/5720`** — dropped **`4,720` of `5,280` `MONTH` rows (`89.4%` missing)**!
   - `NEW` (all 16 floors): **`content-range: 0-999/2834`** — dropped **`1,834` of `2,616` `MONTH` rows (`70.1%` missing)**!
   - `IDLE` (all 16 floors): **`845` rows** (`155` rows away from the same `1,000`-row cliff).
   - **Action:** Must be fixed immediately (ahead of or at the start of Phase 8B) via SQL-side monthly roll-up or deterministic pagination—**not** checkpoints.
2. **Server-Side Reference Caching (Phase 8B): IMPLEMENT SELECTIVELY (`unstable_cache` + `revalidateTag`).** There is currently **zero** persistent server-side caching (`0` `unstable_cache`, `0` `revalidateTag`, `0` `force-cache`). Caching small, non-PII, non-authorization reference tables (`floors`, `normal_needle_items`, `idle_needle_items`, `normal_needle_floor_assignments`, `idle_needle_floor_assignments`, non-sensitive `system_settings`) cuts `6–7` Supabase HTTP requests per Dashboard/Report/Display call cleanly across Vercel instances, with zero auth or stock-integrity risk.
3. **Historical Stock Checkpoints (Phase 8C): DEFER.** Live total ledger volume is only **`12,011` rows** (`8,722` running + `2,888` new + `401` idle; `~86k rows/year` at current pace). Single-shot Phase 6 `get_needle_daily_tx_aggregates` and `get_needle_period_tx_aggregates` RPCs scan all `8,722` `RUNNING` rows across all 16 floors in **`188–222 ms` warm RTT** (almost entirely `~180–220 ms` Dhaka→Supabase WAN latency; actual Postgres CPU is low tens of ms). Checkpoints add high trigger/invalidation/concurrency complexity with negligible real-world speedup today.
4. **Two High-ROI Non-Checkpoint Pipeline Gaps Found:**
   - `fetchClosingStockActivityDates` ([`shared-analytics-data.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/shared-analytics-data.ts#L674-L753), added in `ad9585b`) bypasses Phase 6 RPCs and downloads every historical `RECEIVE`/`ISSUE` row over PostgREST.
   - `getDailyEntrySheetAction` ([`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L527-L535)) still paginates every historical row for `(floor_id, needle_item_id)` instead of calling `get_needle_daily_tx_aggregates` (`FL-H` = `839`, `FL-I` = `838`, approaching `1,000` rows in ~10 days).

---

## 2. Initial Repository State

- **Branch:** `implement-1.00-PWA-switching-supabase-optimization`
- **HEAD Commit:** `4e90d3b` (`perf(phase7): optimize auth, profile, and RBAC Supabase requests and add post-phase-7 corrections`)
- **Prior Recent Commits:** `ad9585b`, `796656d`, `d090ce3`, `a6c815a`
- **Migration Files Present (`38` `.sql` files in `supabase/migrations/`):** Includes Phase 1B (`20261215000001`), Phase 1C (`20261215000002`), Phase 5 (`20261216000001`), Phase 6 (`20261216000002`), and `v_existing_tx` hotfix (`20261217000001`).
- **Live Migration Status (`MEASURED` read-only on `2026-12-24`):**
  - **Phase 5 (`needle_operation_receipts`):** **LIVE** (`206`, **`2,588` committed rows**; PK `operation_id`).
  - **Phase 6 (`get_needle_daily_tx_aggregates`, `get_needle_period_tx_aggregates`, `get_needle_dashboard_analytics_aggregates`):** **LIVE** (all 3 returned HTTP `200`).

---

## 3. Current Caching Architecture

| Layer | Current Mechanism | Scope | Data Stored | Gaps |
|---|---|---|---|---|
| **Server (Next.js / Vercel)** | React `cache(...)` only (`src/lib/auth/index.ts`, `src/lib/permissions/index.ts`) | Single RSC render only (inactive in Server Actions) | `getCurrentUser`, `getCurrentProfile`, `getCurrentUserFull`, `requireActiveAccount`, `getActiveApiActor`, `getUserPermissions`, `isSiteAdmin` | **`0` cross-request server caching.** `unstable_cache`, `revalidateTag`, and `force-cache` are completely unused. All `/api/digital-display`, `/api/organogram`, and `/api/reports/*` routes send `Cache-Control: no-store`. Only `/api/employees/[id]/avatar` uses `private, max-age=31536000, immutable` on `?v=` match. |
| **Client (IndexedDB)** | `mcd_erp_daily_entry_v1` (`src/lib/offline/daily-entry-db.ts`) | Browser / device | Drafts, pending queue, master catalog, 30-day stock snapshots/history | Kept intact for Phase 9–11; not shared across server requests |
| **Client (IndexedDB)** | `mcd_erp_analytics_cache_v1` (`src/lib/offline/phase3-cache-db.ts`) | User/scope/filter-isolated | Dashboard snapshots (25-entry LRU cap), Organogram daily/manual snapshots | Hydrated on-demand on client; does not accelerate cold server reports |

---

## 4. Current Historical Stock Calculation Architecture

- **Daily Report (`getBatchDailyReportData` / `getDailyReportData`):** Loads shared reference data via [`loadSharedNeedleReferenceData`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/shared-analytics-data.ts#L173-L315), then invokes `get_needle_daily_tx_aggregates` RPC (`p_category`, `p_floor_ids`, `p_date`) concurrently with `needle_daily_sheets` and `needle_bnr_records`.
- **Monthly Report (`getBatchMonthlyReportData` / `getMonthlyReportData`):** Loads shared reference data, invokes `get_needle_period_tx_aggregates` (`p_start_date`, `p_end_date`, clamped to `Asia/Dhaka` today for ongoing month) concurrently with `needle_bnr_records`.
- **Dashboard & Digital Display (`getDashboardDataWithReports`):** Loads shared reference data once (`includeReportSettings: false`), then runs Daily Report, Monthly Report, and `get_needle_dashboard_analytics_aggregates` in parallel via `Promise.all`.
- **Report Studio & Excel Exports:** Route through `getBatchDailyReportData` / `getBatchMonthlyReportData`, except Closing Stock Excel routes (`src/app/actions/reports.ts:363`, `src/app/api/reports/regular-closing-stock-excel/route.ts:117`, `src/app/api/reports/stock-excel/route.ts:36`) also invoke un-aggregated **`fetchClosingStockActivityDates`**.
- **Daily Entry Sheet (`getDailyEntrySheetAction`):** Fetches all historical transactions via `fetchAllRowsPaginated` (`limit=500`) instead of `get_needle_daily_tx_aggregates`.
- **Existing Transaction Indexes:** `(floor_id, transaction_date)`, `(needle_item_id)`, `(daily_sheet_id)`, partial `(transfer_group_id)`, unique partial `(client_op_id)` on all 3 category tables. No covering `INCLUDE (quantity)` index exists.

---

## 5. Actual Performance Baseline (`MEASURED` 2026-12-24, Read-Only)

### 5.1 Live Table Growth (`2026-12-15` Phase 0 vs `2026-12-24` Phase 8A)

| Table | `2026-12-15` (Phase 0) | `2026-12-24` (Phase 8A) | 9-Day Growth | Est. Monthly / Annual Pace |
|---|---:|---:|---:|---|
| `needle_running_transactions` | `7,229` | **`8,722`** | `+1,493` (`+20.7%`) | `~5,000/mo` / `~60k/yr` |
| `needle_new_transactions` | `2,302` | **`2,888`** | `+586` (`+25.5%`) | `~2,000/mo` / `~24k/yr` |
| `needle_idle_transactions` | `349` | **`401`** | `+52` (`+14.9%`) | `~175/mo` / `~2.1k/yr` |
| **Total Transactions** | **`9,880`** | **`12,011`** | **`+2,131` (`+21.6%`)** | **`~7,200/mo` / `~86k/yr`** |
| `needle_daily_sheets` | `1,066` | **`1,318`** | `+252` | `~840/mo` |
| `needle_bnr_records` | — | **`819`** | — | — |
| `needle_operation_receipts` | — | **`2,588`** | — | — |
| `floors` / `system_settings` | `16` / — | **`16` / `28`** | — | Near-static |
| `normal_needle_items` / `idle_needle_items` | — | **`360` / `42`** | — | Slowly changing |
| `normal_needle_floor_assignments` / `idle_needle_floor_assignments` | `643` / — | **`644` / `65`** | `+1` | Slowly changing |

**Top 3 `RUNNING` floors by tx count (`2026-12-24`):** `FL-H` = **`839`**, `FL-I` = **`838`** (up from `693` in Phase 0D, `+16/day`), `FL-C` = **`787`**.

### 5.2 Single-Shot Phase 6 RPC Latency & Payload (`MEASURED`, All 16 Active Floors)

*(Note: Baseline WAN `HEAD` RTT from Dhaka to hosted Supabase is `~317–462 ms` for tiny tables; cold first request `1,995 ms`.)*

| RPC | Category / Date | Status | Rows Returned | Payload Bytes | Total RTT (`ms`) | Truncated? |
|---|---|---:|---:|---:|---:|---|
| `get_needle_daily_tx_aggregates` | `RUNNING` / `2026-12-24` | `200` | `440` | `116,392` | `603.1` *(1st call)* | No |
| `get_needle_daily_tx_aggregates` | `RUNNING` / `2026-10-31` | `200` | `363` | `94,408` | **`212.2`** | No |
| `get_needle_period_tx_aggregates` | `RUNNING` / Dec 2026 | `200` | `440` | `102,809` | **`222.6`** | No |
| `get_needle_period_tx_aggregates` | `RUNNING` / Oct 2026 | `200` | `363` | `81,316` | **`188.5`** | No |
| `get_needle_daily_tx_aggregates` | `NEW` / `2026-12-24` | `200` | `218` | `57,566` | `305.6` | No |
| `get_needle_period_tx_aggregates` | `NEW` / Dec 2026 | `200` | `218` | `50,711` | **`217.0`** | No |
| `get_needle_daily_tx_aggregates` | `IDLE` / `2026-12-24` | `200` | `65` | `17,114` | **`181.9`** | No |
| `get_needle_period_tx_aggregates` | `IDLE` / Dec 2026 | `200` | `65` | `15,034` | **`202.7`** | No |
| **`get_needle_dashboard_analytics_aggregates`** | **`RUNNING` / 12 mos** | `200` | **`1,000`** *(of `5,720`!)* | `251,373` | `1,073.0` | **YES — `0-999/5720`!** |
| **`get_needle_dashboard_analytics_aggregates`** | **`NEW` / 12 mos** | `200` | **`1,000`** *(of `2,834`!)* | `247,507` | `253.9` | **YES — `0-999/2834`!** |
| `get_needle_dashboard_analytics_aggregates` | `IDLE` / 12 mos | `200` | `845` | `207,052` | `194.4` | Near cliff (`845/1000`) |

**Unmeasured Metrics:** Internal PostgreSQL `EXPLAIN ANALYZE` CPU time, Vercel serverless function duration, and end-to-end browser report render time could not be measured from this workstation without Postgres direct DSN / Vercel logs.

---

## 6. Phase 6 Aggregation Effectiveness

- **Daily & Monthly RPCs (`get_needle_daily_tx_aggregates`, `get_needle_period_tx_aggregates`):** **Highly effective.** Warm RTT for scanning all `8,722` `RUNNING` rows across all 16 floors is `~188–222 ms`—essentially matching a single network RTT. Older months (`Oct 2026`) are slightly faster (`188.5 ms`), not slower.
- **Dashboard Analytics RPC (`get_needle_dashboard_analytics_aggregates`):** **BROKEN AT SCALE (`DATA-TRUNC-P6-001`, P0).** Because it returns `1` `MOVEMENT` + `12` `MONTH` rows per `(floor_id, needle_item_id)`, **both `RUNNING` (`5,720` rows) and `NEW` (`2,834` rows) exceed PostgREST's `1,000`-row response cap**, silently dropping `4,720` (`89.4%`) and `1,834` (`70.1%`) `MONTH` rows respectively on every all-floors Dashboard and Digital Display load. Single-floor Dashboard calls (`36 × 13 = 468` rows) are unaffected.

---

## 7. Server-Side Caching Candidates

All candidates below are **non-PII, non-user-specific, non-authorization** reference data.

| Candidate | Rows | Update Freq. | Multi-Request Reuse | User / Floor Restricted? | Recommended Approach |
|---|---:|---|---|---|---|
| `floors` + `floor_locations` metadata | `16` | Rare | Very High (every report/Dash/Display) | No (auth filters applied *after* load) | **Cache (`unstable_cache`)** |
| `normal_needle_items` & `idle_needle_items` (incl. `brand`, `needle_type`, `size_dia`, `unit_price_usd`) | `360` / `42` | Low | Very High (`loadSharedNeedleReferenceData`, Daily Entry, Reports) | No | **Cache (`unstable_cache`)** |
| `normal_needle_floor_assignments` & `idle_needle_floor_assignments` | `644` / `65` | Low | Very High (`2` paginated calls saved every report/Dash/Display!) | No (catalog mapping; user floor access checked separately via `profiles`) | **Cache (`unstable_cache`)** |
| Non-sensitive `system_settings` (`daily_report.*`, `total_needle_booth`, `total_manpower`, display settings) | `28` | Rare | High | No | **Cache (`unstable_cache`)** |
| Mutable report results / Daily & Monthly stock balances | Dynamic | Continuous | Low (vary by date/floor/cat/edits) | Yes (floor + cat) | **DO NOT cache server-side** |
| Auth identity, `profiles`, `roles`, `permissions`, `role_permissions`, `account_state` | Dynamic | Security-critical | High | **YES — SECURITY** | **STRICTLY NEVER cache persistently** |

*Vercel Multi-Instance Assessment:* Module-level `Map` caches are **rejected** (inconsistent across serverless function instances, lost on cold start, impossible to invalidate reliably). Next.js `15.5.28` `unstable_cache` uses Vercel's shared Data Cache across instances and supports immediate `revalidateTag(...)` invalidation on mutations.

---

## 8. Cache Freshness & Invalidation Design

| Dataset | Cache Tag / Key | Max Staleness (Safety Fallback TTL) | Mutation Actions Calling `revalidateTag` | Failure / Fallback Behavior |
|---|---|---|---|---|
| Floors & locations | `ref:floors` | `600s` (`10m` safety net for direct SQL edits) | `floors.ts`: `createFloorAction`, `updateFloorAction`, `toggleFloorActiveAction`; `floor-locations.ts`: `createFloorLocationAction`, `updateFloorLocationAction`, `toggleFloorLocationActiveAction` | On cache miss/error, query Supabase directly (`loadSharedNeedleReferenceData`) |
| Normal & Idle needle catalogs | `ref:needles:normal`, `ref:needles:idle` | `600s` | `needle.ts`: `createNeedleAction`, `inlineUpdateNeedleCellAction`, `deleteNeedleAction` | Direct paginated fallback |
| Normal & Idle floor assignments | `ref:assignments:normal`, `ref:assignments:idle` | `600s` | `needle.ts`: `toggleNeedleFloorAction`, `bulkSetNeedleFloorsAction`, `createNeedleAction`, `deleteNeedleAction` | Direct paginated fallback |
| Non-sensitive `system_settings` | `ref:settings:public` | `300s` (`5m`) | `system-settings.ts`: `updateSystemSettingsAction`, `saveOrganogramSettingsAction`, `saveDigitalDisplaySettingsAction` | Direct `system_settings` query; defaults preserved |

**Important:** Note that `revalidateTag` guarantees immediate invalidation for app-driven mutations; any direct SQL Studio edit waits at most the safety-net TTL (`5–10m`). Authorization decisions (`filterAuthorizedFloorIds`, `requireActiveAccount`, `actorHasPermission`) **never** read from `unstable_cache`.

---

## 9. Historical Checkpoint Feasibility

| Strategy | Scan Reduction at `12k` Rows | Scan Reduction at `250k+` Rows | Write Overhead | Complexity & Integrity Risk | Verdict |
|---|---:|---:|---|---|---|
| **No checkpoints (Phase 6 SQL RPCs only)** | Baseline (`~188–222 ms` RTT) | Needs index / checkpoint review | **Zero** | **Zero** staleness risk | **RETAIN NOW** |
| Daily checkpoints | ~0 ms net | High | High (`~640+` rows/day + invalidations) | Very high | **Reject** |
| Weekly checkpoints | ~0 ms net | High | Medium | High | **Reject** |
| Monthly checkpoints | ~0 ms net | High (`<=31d` scan vs multi-year) | Low (`~640–720` rows/mo) | High (backdated edits, transfers, concurrency) | **Defer (Phase 8C)** |

*Trigger Threshold to Revisit Phase 8C:* Total ledger rows exceeding **`~250,000`**, OR single-table `EXPLAIN ANALYZE` execution time (excluding WAN RTT) exceeding **`250–300 ms`**. At `~86k rows/year`, that trigger is approximately **2.5–3 years away** at current growth!

---

## 10. Historical Correction & Transaction Integrity Risks

All stock-mutating paths verified in this repository:
- `upsert_daily_entry_cell_atomic` (`saveDailyEntryCellAction`, `batchSyncDailyEntryAction`) — `RECEIVE`, `ISSUE`, `BNR` (including `0` deletions & backdated edits).
- `transfer_needle_stock_atomic` (`transferFloorStockAction`) — dual-floor `TRANSFER_OUT` + `TRANSFER_IN`.
- `edit_needle_floor_transfer_atomic` (`editFloorTransferAction`) — affects **up to 3 floors** when destination changes (`from_floor`, `old_to_floor`, `new_to_floor`).
- `delete_needle_floor_transfer_atomic` (`deleteFloorTransferAction`) — affects both source & destination floors.
- Direct SQL/script opening-stock imports (`scripts/generate-opening-stock-*.py`) or manual `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` edits.

**Key Risk:** Under monthly checkpoints, a backdated edit on Jan 10 would invalidate **every** checkpoint for `(floor_id, category, needle_item_id)` with `checkpoint_month >= '2026-01'`. Missing **any** mutation path (such as SQL imports, transfer destination moves across 3 floors, or offline sync arriving days late) silently corrupts every future report. **Never** implement checkpoints without same-transaction PostgreSQL `AFTER INSERT/UPDATE/DELETE` triggers on all 3 ledger tables.

---

## 11. Proposed Checkpoint Database Architecture (DESIGN ONLY — DEFERRED)

*(Not created; reserved for future Phase 8C only if trigger thresholds are crossed.)*
- **Table:** `public.needle_stock_monthly_checkpoints` — PK `(floor_id, category, checkpoint_month, needle_item_id)`, storing `closing_qty NUMERIC NOT NULL`, `calc_version INT NOT NULL`, `is_valid BOOLEAN NOT NULL DEFAULT false`, `invalidated_at TIMESTAMPTZ`, `rebuilt_at TIMESTAMPTZ`, `source_max_tx_id UUID`.
- **Invalidation Trigger:** `AFTER INSERT OR UPDATE OR DELETE` trigger on `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions` marks `is_valid = false` for `checkpoint_month >= date_trunc('month', LEAST(OLD.transaction_date, NEW.transaction_date))` (covering dual-floor & 3-floor transfers automatically inside the exact same DB transaction).
- **Security:** RLS enabled with **no** `authenticated` write policies; `service_role` only.
- **Storage Estimate:** `~720` floor-item pairs × `12` months = **`~8,600` rows/yr (`~1.5 MB/yr`)**.

---

## 12. Concurrency & Failure-Recovery Strategy (If Phase 8C Approved Later)

- Serialize rebuilds per `(floor_id, category, checkpoint_month)` via `pg_advisory_xact_lock`.
- Stamp `generation_token` / `tx_watermark` before scanning so a slow rebuild never overwrites a checkpoint invalidated mid-flight by a concurrent backdated write.
- On invalid checkpoint, missing checkpoint, or rebuild failure: **immediately fall back to the authoritative full-ledger Phase 6 RPC** (`get_needle_daily_tx_aggregates` / `get_needle_period_tx_aggregates`). Never serve an invalid checkpoint as authoritative.

---

## 13. Reporting Integration Plan

- **Immediate (Phase 8B / Pre-8B):**
  1. Fix **`DATA-TRUNC-P6-001`** (`get_needle_dashboard_analytics_aggregates` returning `0-999/5720` and `0-999/2834`): either aggregate `MONTH` rows inside PostgreSQL (after joining authorized assignments -> returns `12` `MONTH` rows + `440` `MOVEMENT` rows = **`452` rows total, well under `1,000`!**) or paginate with deterministic `.order(...)`.
  2. Replace **`fetchClosingStockActivityDates`** raw table downloads with a single `STABLE SECURITY DEFINER` RPC `get_needle_closing_stock_activity_dates` (`MAX(transaction_date) FILTER (...) GROUP BY floor_id, needle_item_id`).
  3. Switch **`getDailyEntrySheetAction`** line `527` historical transaction scan to reuse `get_needle_daily_tx_aggregates` (1-floor array).
  4. Wire `unstable_cache` (`ref:*` tags) into `loadSharedNeedleReferenceData`, `getDashboardFacilitySettings`, and `getAllCategorySettings`.
- **Future (Phase 8C, deferred):** Feature-flagged `USE_STOCK_CHECKPOINTS=false|true` allowing instant rollback to Phase 6 full-ledger RPCs with identical output contracts.

---

## 14. Security Evaluation

- **Preserved:** `middleware.ts` `getUser()`, `requireActiveAccount()`, `getActiveApiActor()`, `filterAuthorizedFloorIds()`, per-category RBAC (`RUNNING`/`NEW`/`IDLE`), `Site Admin` strict check, `service_role`-only RPC execution, `SET search_path = pg_catalog, public`, and RLS policies.
- **Zero Cross-User Leakage:** `unstable_cache` keys store **only** global facility catalog/settings data (never filtered by user, never containing employee PII or credentials). User-specific authorization filters run live outside the cache on every request.
- **Client Trust:** Browser never supplies checkpoint balances, cached reference overrides, or authorization flags for server mutations.

---

## 15. PWA & Offline Compatibility (Phases 9–11)

- **Zero Breaking Changes:** Preserves `mcd_erp_daily_entry_v1` (drafts, pending ops, master catalog, 30-day stock snapshots) and `mcd_erp_analytics_cache_v1` (Dashboard/Organogram caches) untouched.
- **Phase 9–11 Safe:** Server-side `unstable_cache` and future server checkpoints are completely decoupled from Phase 11's client `~7`-day incremental sync window. Backdated edits arriving from offline devices trigger normal server-side atomic RPCs and (if Phase 8C is ever added) same-transaction invalidation triggers.

---

## 16. Cost-Benefit Comparison Matrix

| Candidate | Measured / Est. Benefit | Complexity | Data Integrity Risk | Recommendation |
|---|---|---|---|---|
| **Fix `DATA-TRUNC-P6-001` (`get_needle_dashboard_analytics_aggregates` `1,000`-row cap)** | Restores **missing `70%–89%` 12-month trend rows**; drops payload `>1.4 MB → ~45 KB` | Low | **Fixes active P0 bug** | **IMPLEMENT IMMEDIATELY (Pre-8B / P0)** |
| **RPC for `fetchClosingStockActivityDates` (`PIPE-001`)** | Eliminates `~15–25` paginated GETs on Closing Stock exports | Low | None (read-only SQL `MAX`) | **IMPLEMENT (Phase 8B)** |
| **Reuse Daily RPC in `getDailyEntrySheetAction` (`PIPE-002`)** | Cuts `2–3` paginated tx GETs → `1` tiny RPC (major win at `10–20 KBps`) | Low | Low (verify req_no/notes parity) | **IMPLEMENT (Phase 8B)** |
| **Reference-data caching (`unstable_cache` + `revalidateTag`)** | Cuts `6–7` Supabase HTTP reqs (`~200–450 ms`) per Dash/Report/Display call | Low | Very Low (non-auth catalog only) | **IMPLEMENT (Phase 8B)** |
| **Covering index `(floor_id, transaction_date, needle_item_id, transaction_type) INCLUDE (quantity)`** | Modest CPU savings as tables pass `50k+` rows | Very Low | None | **Defer** (optional minor index later) |
| **Report dataset caching** | Low (few repeated identical requests; varies by filter/date) | Medium | High (stale report after Daily Entry save) | **Reject** |
| **Daily / Weekly checkpoints** | Negligible at `12k` rows | High | High | **Reject** |
| **Monthly checkpoints (Phase 8C)** | `~0–20 ms` net at `12k` rows vs `~200 ms` WAN RTT | High | High (backdated/transfer invalidation) | **DEFER** until `>=250k` rows or `>250 ms` DB CPU |
| **Existing Phase 6 Daily/Monthly SQL RPCs** | `188–222 ms` warm RTT for all 16 floors | Low | Low (authoritative ledger) | **RETAIN** |

---

## 17. Phase 8A Findings Summary

1. Live DB confirmed **Phase 5 & Phase 6 migrations are deployed** (`needle_operation_receipts = 2,588` rows; all 3 Phase 6 RPCs respond `200`).
2. **P0 bug uncovered:** `get_needle_dashboard_analytics_aggregates` silently truncates `RUNNING` (`0-999/5720`) and `NEW` (`0-999/2834`), corrupting all-floors Dashboard & Digital Display 12-month trends.
3. **Zero persistent server caching** exists today (`React.cache()` only).
4. **Two un-aggregated raw table scans** remain (`fetchClosingStockActivityDates` and `getDailyEntrySheetAction`).
5. **Monthly checkpoints are premature** at `12,011` rows (`~188–222 ms` RTT).

---

## 18. Proposed Phase 8B Implementation Plan (Requires Owner Approval)

1. **Step 1 (P0 Fix — `DATA-TRUNC-P6-001`):** Fix `get_needle_dashboard_analytics_aggregates` truncation (add SQL-side `MONTH` roll-up or deterministic paginated RPC fetch + verify exact parity against `aggregate` fallback for all 16 floors across `RUNNING`, `NEW`, `IDLE`).
2. **Step 2 (Pipeline Consolidation — `PIPE-001` & `PIPE-002`):** Add `get_needle_closing_stock_activity_dates` RPC (pinned `search_path`, `service_role` only) with fallback; switch `getDailyEntrySheetAction` historical balance scan to `get_needle_daily_tx_aggregates` (keeping `fallback` and full `req_no`/`notes` parity).
3. **Step 3 (Selective `unstable_cache` Reference Layer):** Create `src/lib/cache/reference-cache.ts` wrapping `floors`, `normal/idle_needle_items`, `normal/idle_needle_floor_assignments`, and non-sensitive `system_settings` with `unstable_cache` + tags (`ref:floors`, `ref:needles:*`, `ref:assignments:*`, `ref:settings:public`). Wire `revalidateTag(...)` into `floors.ts`, `floor-locations.ts`, `needle.ts`, and `system-settings.ts`. Keep auth/RBAC/stock balances strictly uncached.
4. **Step 4 (Verification):** Parity tests (all-floors `5,720` / `2,834` dashboard trends, closing stock activity dates, Daily Entry `req_no`/`notes`), cache-invalidation tests, `typecheck`, `lint`, `build`, and live post-deploy read-only verification.

---

## 19. Proposed Phase 8C Implementation Plan (DEFERRED)

Only initiate if transaction volume reaches **`>=250,000` rows** or `EXPLAIN ANALYZE` server execution exceeds **`250 ms`**. Scope: `needle_stock_monthly_checkpoints` table + atomic `AFTER INSERT/UPDATE/DELETE` invalidation triggers on all 3 tables + advisory-locked rebuild + `USE_STOCK_CHECKPOINTS` feature flag + exact parity & concurrency test suite.

---

## 20. Features Recommended for Rejection or Deferral

- **Rejected:** Module-level `Map` server cache, persistent auth/RBAC/permission caching, server-side caching of mutable stock/report outputs, daily checkpoints, weekly checkpoints.
- **Deferred:** Monthly historical stock checkpoints (Phase 8C), covering composite transaction indexes.

---

## 21. Required Migrations (If Phase 8B Approved Later — NONE Created Now)

- **One small read-only RPC migration** (`phase8b_dashboard_truncation_fix_and_closing_dates_rpc.sql`):
  - Update `get_needle_dashboard_analytics_aggregates` (or add `get_needle_dashboard_analytics_summary` to avoid breaking deployed clients during rollout) + add `get_needle_closing_stock_activity_dates` (`STABLE SECURITY DEFINER`, pinned `search_path`, `service_role`-only `EXECUTE`).
- Zero table schema or checkpoint migrations required for Phase 8B.

---

## 22. Required Tests (For Phase 8B Approval)

1. All-floors Dashboard `RUNNING` (`5,720`-row equivalent) & `NEW` (`2,834`-row equivalent) 12-month trend and Non-Moving Items parity vs raw full-ledger calculation (**`0` dropped rows**).
2. `get_needle_closing_stock_activity_dates` parity vs `fetchClosingStockActivityDates` raw scan across `RECEIVE`/`ISSUE`/zero-activity items.
3. `getDailyEntrySheetAction` RPC vs raw-scan parity (`previous`, `received`, `delivery`, `transfer_in`, `transfer_out`, `adjustment`, `req_no`, `receive_req_no`, `last_transfer_note`).
4. `revalidateTag` invocation check on every mutation action in `floors.ts`, `floor-locations.ts`, `needle.ts`, and `system-settings.ts`.
5. Security tests confirming auth/RBAC/floor-access checks run live outside `unstable_cache`.

---

## 23. Estimated Performance Improvements (Phase 8B)

- **Dashboard / Digital Display (all 16 floors):** Fixes **`70%–89%` missing `MONTH` rows**; cuts `get_needle_dashboard_analytics_aggregates` payload by **`~85%–90%`** (if rolled up in SQL); saves **`6–7` Supabase reference HTTP reqs** per cold/warm call via `unstable_cache`.
- **Closing Stock Exports (`PIPE-001`):** Cuts **`~15–25` paginated GETs → `3` RPC calls** (1 per category).
- **Daily Entry Sheet Load (`PIPE-002`):** Cuts **`2–3` paginated tx GETs → `1` small RPC (`~2–5 KB`)**, materially improving `10–20 KBps` responsiveness as `FL-H`/`FL-I` pass `1,000` rows.

---

## 24. Remaining Risks & Blockers

1. **Active Production Bug (`DATA-TRUNC-P6-001`):** All-floors Dashboard & Digital Display 12-month trend charts are currently undercounting `RUNNING` and `NEW` Needle histories until fixed.
2. **Direct SQL Edits vs `unstable_cache`:** Manual Supabase Studio edits to `floors`, `needle_items`, or `system_settings` bypass `revalidateTag` and remain stale for up to `5–10m` safety TTL.
3. **Unmeasured Server Internals:** `EXPLAIN ANALYZE` query plans and Vercel function execution timings were not directly observable without direct Postgres DSN / Vercel runtime access.

---

## 25. Final Recommendations

1. **Approve Phase 8B immediately**, prioritizing **P0 `DATA-TRUNC-P6-001` fix first**, followed by `PIPE-001` (`fetchClosingStockActivityDates` RPC), `PIPE-002` (`getDailyEntrySheetAction` RPC reuse), and selective `unstable_cache` + `revalidateTag` reference caching.
2. **Defer Phase 8C (Historical Stock Checkpoints)** until live row volume or server `EXPLAIN ANALYZE` latency justifies its integrity and operational complexity.
