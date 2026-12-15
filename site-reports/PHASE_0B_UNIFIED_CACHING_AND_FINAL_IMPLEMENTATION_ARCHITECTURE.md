# GMS MCD ERP — Phase 0B Unified Caching, Historical Checkpoints, Incremental Synchronization and Final Implementation Architecture

**Document ID:** `PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE`  
**Audit & Architecture Date:** 2026-12-15 12:55 Asia/Dhaka (`2026-12-15T06:55Z` UTC)  
**Mode:** STRICTLY AUDIT & ARCHITECTURE PLANNING ONLY (Zero source, schema, migration, RLS, dependency, manifest, Service Worker, Worker, IndexedDB, or configuration modifications)  
**Target Repository:** `e:\PROJECT\htdocs\mcdERP` (`gms-erp` `v1.0.0`, branch `implement-1.00-PWA-switching-supabase-optimization`, HEAD `eac72e4`)  
**Reconciled Audit Baseline:** [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md), [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md), [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md), [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md), [`PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md), [`PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md)

---

## 1. Executive Summary

Phase 0B establishes the authoritative target technical architecture for optimizing **GMS MCD ERP** (`next@15.5.28`, `react@^18.3.1`, `@supabase/supabase-js@2.118.0`, Vercel, Supabase PostgreSQL) and converting it into an installable, local-first, cloud-synchronized Progressive Web App (PWA) while preserving all business calculations, stock accuracy, UI layouts, and authoritative server security.

Reconciling all six prior audit reports alongside the final owner mandates (`Section 4`) yields **Hybrid Authoritative Local-First PWA Architecture (`Arch-Final`)**:
1. **Safety & Security Gate First:** Immediate remediation of verified production schema mismatches (`SCHEMA-001` missing `needle_daily_sheets.req_no`, `SUSP-004` live dropped-table queries at `daily-entry.ts:1628,1643,1653`), false-success write masks (`ERROR-001`), unpaginated write paths (`DATA-001` — `FL-I=693` vs `1,000` cap), formula/timezone drifts (`STOCK-001`, `REPORT-001`, `DATE-001`), concurrency races (`CONCURRENCY-001`), and permission/RLS exposures (`RLS-001`, `RLS-002`, `RPC-SEC-001`, `AUTH-004`, `RBAC-002`, `CACHE-SEC-001`).
2. **Background & Polling Rationalization (`Section 4.1–4.3`):** Eliminate unnecessary sidebar RSC prefetches (`-85` cold calls), switch application heartbeat cleanly to **every 60 minutes** (`Web-Lock`-deduplicated, idle/stale-session safe, optional `'erp-presence'` WS retired), switch **Dashboard** and active **Digital Display** statistics cleanly to **every 60 minutes** with **NO fixed operating-hour restrictions**, decouple **Organogram** to **once per business day (`Asia/Dhaka`) or manual**, and restrict **Daily/Monthly/Studio Reports** to **on-demand**.
3. **Database Aggregation, Monthly Checkpoints & Sequence-Based Incremental Sync:** Replace multi-pass `500`-row historical scans (`481/919 = 52.34%` CSV GETs) with single-pass PostgreSQL RPCs backed by invalidated monthly closing checkpoints (`needle_stock_monthly_checkpoints`), sequence-ordered change journals + deletion tombstones (`sync_change_journal`), and a configurable ~`7`-day recent sync window without locking authorized historical edits.
4. **Installable Local-First PWA Foundation:** Add `@serwist/next` static/offline asset shell (strict `NetworkOnly` on `/api/*`, auth, RSC `?_rsc=`, and Server Actions), user-isolated IndexedDB `v6`, Web-Lock cross-tab coordinator, and Dedicated Web Workers (`ExcelJS`, batch `jsPDF`, IDB stock loops) to achieve reliable `10–20 KBps` Daily Entry operation.

### Explicit Answers to All 27 Mandatory Architecture Questions

| # | Question | Architectural Answer | Evidence, Conditions & Limitations |
|---:|---|---|---|
| 1 | **What is the final recommended application architecture?** | **Hybrid Authoritative Local-First PWA (`Next.js 15.5 + Serwist SW + User-Isolated IDB v6 + Dedicated Workers + Postgres Checkpoints/RPCs`)** (`Section 7`). | Reuses existing App Router, Server Actions, and `mcd_erp_daily_entry_v1`; avoids speculative rewrite (`ADR-01`). |
| 2 | **Can the existing ERP be converted without a complete rewrite?** | **YES** (`PHASE_0A` verified). | App Router natively handles `app/manifest.ts`; `DailyEntryShell` & `DisplayRotation` already run local client state + IDB `v5` (`12` stores). |
| 3 | **What data should remain on trusted servers?** | **Authoritative auth/session cookies, live `account_state`/`deleted_at`, `roles`/`role_permissions`, stock ledger commits, `FOR UPDATE` sufficiency locks, audit logs, and master USD pricing** (`Section 9–10`). | All `318` server `.from()` sites use `getAdminClient()`; client storage must never assert authorization (`CONCURRENCY-001`). |
| 4 | **What data should be cached locally?** | **Immutable static JS/CSS/logo (`CacheStorage`), user-scoped drafts/pending queue, `~7d` movements + `30d` snapshots + monthly checkpoints (`IDB v6`), hourly Dashboard & Display stats snapshots, daily Organogram JSON, and `?v=` avatars** (`Section 10, 30`). | Must wait for `CACHE-SEC-001` (`v6` per-user isolation) & `SCHEMA-001`/`ERROR-001` fixes. |
| 5 | **What data should be cached server-side?** | **Strictly request-scoped `ActorContext` (`React.cache()`), short revision-validated reference catalogs (`floors`, `normal/idle_needle_items`, `assignments`, `system_settings` tagged by revision), and persisted SQL checkpoints/reporting aggregates (`L5` Postgres)** (`Section 8, 20, 27`). | Vercel serverless RAM is ephemeral across instances; never cache user permissions with blind 5-min TTL (`ADR-03`, `ADR-04`). |
| 6 | **How should historical stock checkpoints work?** | **Monthly closing balance table (`needle_stock_monthly_checkpoints` per `(floor_id, category, checkpoint_month, needle_item_id)`) + subsequent current-month ledger delta**, rebuilt lazily when invalidated (`Section 11`). | Reduces lifetime scan growth (`7,231+ -> <=31d`) to ~`640` checkpoint rows/month (`~7.7k/yr`) with zero staleness races. |
| 7 | **How will older transaction changes invalidate dependent balances?** | **Same-transaction SQL triggers inspect `(floor_id, category, needle_item_id, earliest_date)` on INSERT/UPDATE/DELETE, mark downstream monthly checkpoints `is_valid = false`, and append `erp_change_seq` entries to `sync_change_journal`** (`Section 12`). | Dual-floor invalidation for transfers; preserves unrestricted authorized backdated edits without period locks (`Section 4.4`). |
| 8 | **How will incremental synchronization avoid missing updates and deletions?** | **Monotonic PostgreSQL `BIGINT` sequence (`erp_change_seq`) + `sync_change_journal` recording both `UPSERT` and `DELETE` tombstones, read under `REPEATABLE READ` initial snapshot watermark and committed to client `sync_cursors` strictly AFTER IndexedDB transaction commit** (`Section 14–16`). | Eliminates timestamp-tie (`updated_at > lastSync`), late-commit, clock-skew, and missed `DELETE`/transfer holes (`ADR-07`, `ADR-08`). |
| 9 | **How will stock calculations remain authoritative?** | **Atomic PostgreSQL write RPCs validate cumulative stock `[opening..today]` under row locks (`FOR UPDATE`), fixing `DATA-001`, `STOCK-001`, `DATE-001`, and `CONCURRENCY-001`** (`Section 19`). | Client/IDB stock math computes fast local previews using identical `Asia/Dhaka` & `ADJUSTMENT_*` rules (`PHASE_0D`). |
| 10 | **How will pending operations survive failures and updates?** | **Durable `pending_queue` + `drafts` segregated from replaceable read caches in IDB `v6`, explicit 9-state FSM differentiating `401`/conflict/`5xx`/ambiguous timeout + `client_operation_id` idempotency, and SW `waiting` update deferral while `pending_queue > 0`** (`Section 18, 36`). | Resolves `ERROR-001` (currently removes queue ops on silent update failures!) and `UPDATE-001`. |
| 11 | **How will multiple devices remain consistent?** | **Server atomic commits + PostgreSQL sequence cursor journal + scoped `daily-entry:{floor}:{cat}` Realtime notifications triggering delta pull (plus reconnect catch-up sync via `since_seq`)** (`Section 14, 19, 38`). | Browser `Web Locks`/`BroadcastChannel` only coordinate tabs on ONE device; Postgres handles cross-device truth. |
| 12 | **How will unauthorized cache access be prevented?** | **Per-`userId` IDB `v6` key partitioning + logout/user-switch read-cache purge (quarantining non-empty `pending_queue`), SW `NetworkOnly` on HTML/`?_rsc=`/auth/actions, `?v=` user-scoped image eviction, and Postgres `RLS-001`/`RPC-SEC-001` tightening** (`Section 21, 32, 34`). | Honest threat boundary (`Section 32`): browser JS cannot defeat physical OS/DevTools takeover without OS screen locks & bounded offline grace (`Section 33`). |
| 13 | **How will hourly heartbeat activity be optimized?** | **Single Web-Lock-elected coordinator tab fires lightweight `POST /api/auth/heartbeat` every `3,600s` ONLY when online & visible/active session exists, pausing immediately on `401`/redirect, and retiring `'erp-presence'` WS channel (`RENDER-001`)** (`Section 22`). | Drops healthy heartbeat requests from `60/hr/tab` to **`2–3/hr/device`** (`-95%+`) and eliminates `180s` `AUTH-002` `400` storms cleanly. |
| 14 | **How will Dashboard refresh hourly without repeated historical scans?** | **Remove unfiltered `useDashboardRealtime` & focus triggers; SSR/client invokes a single consolidated Checkpoint + SQL Aggregation RPC once on mount + every `3,600s` (or filter change/manual), retaining latest validated snapshot in `dashboard_snapshots_cache`** (`Section 23`). | Drops cold Dashboard loads from `180–188` (`88` warm × every tx) to `~4–6` Supabase queries cleanly. |
| 15 | **How will Digital Display statistics refresh hourly?** | **Decouple `/api/digital-display?mode=stats` (pure stats JSON, NO Organogram queries, NO operating-hour limits) polling every `3,600s` while mounted, preserving `1s` visual slide rotation & last snapshot fallback (`DisplayRotation.tsx`)** (`Section 24`). | Cuts active TV traffic from `5,700` req/hr/TV (`95/min`) down by **`-98.38%`** immediately on cadence, and **`~99.9%`** post-SQL-RPC (`Section 40`). |
| 16 | **How will the Organogram refresh independently once daily or manually?** | **Dedicated `/api/organogram` endpoint checked once per `Asia/Dhaka` business date (`YYYY-MM-DD`) on first Display/`/organogram` load, persisted in IDB `organogram_snapshots_cache` across same-day restarts, with manual Refresh control** (`Section 25`). | Removes `roles`, `profiles`, `system_settings` Organogram reads (`~3` DB + image fetches) from all subsequent hourly Display ticks. |
| 17 | **How will unchanged images be reused?** | **Preserve `20 MB` portrait + `128×128` thumbnail URLs (`?v=<filename>`, already `Cache-Control: private, max-age=31536000, immutable` at `avatar/route.ts:388`); diff daily Organogram `avatar_path` versions against private `CacheStorage`/`OPFS` so unchanged versions fetch `0 bytes`** (`Section 26`). | Evicts obsolete `?v=` keys on change and purges user private cache on employee deletion/logout. |
| 18 | **How will Daily Entry operate at 10–20 KBps?** | **Warm Serwist static shell (`0 KB` chunk download) + SSR props reused (fix `API-003`) + user-keyed IDB `v6` master/checkpoints + sequence-based `~7d` JSON delta sync (`~3–15 KB` wire) + single atomic cell RPC (`~1–2 KB`)** (`Section 17, 42`). | Uncached dev chunks = `5.19 MB` gz (maps incl.); staging `next build` HAR & throttled verification required before claiming target SLA. |
| 19 | **Which operations benefit from local CPU and storage?** | **Client stock grid previews, search/filter/sort, Organogram zoom/layout, `jsPDF` (already client-side), `ExcelJS` workbook build in Worker #1 from compact DTOs, and 30d IDB stock recomputation in Worker #2** (`Section 29, 39`). | Eliminates batch PDF mobile UI jank and Vercel ExcelJS ZIP/XML CPU/Base64 overhead (pending payload benchmark in staging). |
| 20 | **Which operations should remain server-side?** | **Token/session validation, `profiles` active-account & RBAC enforcement, Ledger `INSERT/UPDATE/DELETE`, floor transfers (`FOR UPDATE`), `audit_logs`, master price control, and checkpoint invalidation/rebuilds** (`Section 19–21, 28`). | Prevents security bypasses (`AUTH-004`, `RBAC-002`, `RLS-001`, `PRIV-001`) and double-spend stock bugs. |
| 21 | **What are the expected Supabase resource savings?** | **Modeled reductions of `~95%–99%` on Display/Dashboard/Heartbeat background API traffic and large drops in uncached historical egress (`3.57 GB`) & Log Ingestion (`1.352 GB` -> back well under `1 GB` allowance `[PROJECTED]`)** (`Section 40–41`). | Exact monthly GB reduction cannot be guaranteed from `20.11m` CSV alone until measured post-deployment across billing days. |
| 22 | **What assumptions remain unverified?** | **Live `pg_policies`, live `pg_proc` grants, `pg_publication_tables`, `schema_migrations`, Auth `400` JSON bodies, active Vercel commit SHA, production `next build` chunk sizes, avatar storage distribution, and physical factory browser/Smart TV telemetry** (`Section 51`). | Owner read-only SQL queries & browser diagnostic script provided cleanly without halting architecture design. |
| 23 | **What database changes are proposed?** | **1) Apply missing `20261024090000` (`req_no`), 2) Composite ledger indexes + dedupe redundant indexes, 3) Tightened RLS & `REVOKE` on Transfer RPCs, 4) `needle_stock_monthly_checkpoints`, `erp_change_seq` + `sync_change_journal`, 5) Atomic upsert & SQL aggregation/checkpoint RPCs** (`Section 43`). | **ZERO migrations executed during Phase 0B**; all proposed SQL is clearly unexecuted design. |
| 24 | **What source-code changes are proposed?** | **Scoped updates across `middleware.ts`, `auth/`, `permissions/`, `daily-entry.ts`, `floor-transfers.ts`, `reports/*`, `dashboard/*`, `digital-display/*`, `presence/`, `sidebar.tsx`, `daily-entry-db.ts` (`v6`), plus new `manifest.ts`, `sw.ts`, `offline/`, Workers, and SyncManager** (`Section 44`). | Sequenced across `21` independently reviewable phases (`Section 46`) preserving exact UI & report templates. |
| 25 | **What should be implemented first?** | **Phase 1: Critical Read-Only Production SQL Verification (`pg_policies`, `schema_migrations`, `pg_proc`, `stock ledger parity`) immediately followed by Phase 2 (`SCHEMA-001` & `SUSP-004`) and Phase 3 (`ERROR-001` & `DATA-001`)** (`Section 46, 54`). | Ensures zero silent data loss, fixes broken offline sync (`line 1724` + `1628`), and checks live DB security before optimizations. |
| 26 | **What owner decisions remain unresolved?** | **`11` specific architectural choices (`Section 50`): Offline auth grace policy, Offline export watermarking, Concurrent cell conflict UI (`reject/merge` vs `LWW`), IDB `v6` isolation structure, Checkpoint & journal retention TTL, Storage panel UI, WakeLock/Hardware options, and `Serwist` vs Native SW** | Already settled mandates (`60m` HB/Dash/Display, no TV hours, daily/manual Organogram, `~7d` sync, historical editing preserved, `10–20 KBps`) are NOT re-asked. |
| 27 | **What are the mandatory security and data integrity prerequisites?** | **`RLS-001`, `RLS-002`, `RPC-SEC-001`, `AUTH-004`, `RBAC-002`, `PRIV-001`, `SESSION-001`, `CACHE-SEC-001`, `PWA-SEC-001`, plus `SCHEMA-001`, `SUSP-004`, `DATA-001`, `PAGINATION-001`, `ERROR-001`, `STOCK-001`, `REPORT-001`, `DATE-001`, `CONCURRENCY-001`** (`Section 6, 46`). | Gated strictly before PWA offline/cache expansion (`ADR-18`, `ADR-19`). |

---

## 2. Audit Scope and Restrictions

| Boundary | Phase 0B Compliance State |
|---|---|
| Execution Mode | Architecture planning, multi-report reconciliation, contract specification, and read-only source verification |
| Existing Source / Config / Migration / Dependency Edits | **`0`** (`package.json`, `src/*`, `supabase/migrations/*`, `site-reports/*` untouched) |
| Remote Production Writes / Migrations / Load Tests | **`0`** (`0` mutations executed) |
| Manifests / Service Workers / Web Workers / IDB Schema Edits | **`0`** |
| Deliverable Created | Exclusively `site-reports/PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md` |

---

## 3. Previous Reports Reviewed and Reconciled

All artifacts inside [`site-reports/`](file:///e:/PROJECT/htdocs/mcdERP/site-reports) were reconciled alongside direct verification of live codebase files (`daily-entry.ts`, `reports.ts`, `display-data-service.ts`, `display-settings.ts`, `organogram/server.ts`, `avatar/route.ts`, `supabase/migrations/*.sql`):

1. [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md) — `15` baseline static findings (`API-001..005`, `REALTIME-001..002`, `AUTH-001`, `RBAC-001`, `POLL-001`, `CACHE-001`, `CLIENT-001`, `RENDER-001..004`, `SYNC-001`), `6` suspected items (`SUSP-001..006`).
2. [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) — Live DB `HEAD` metadata, `ES256` JWKS verification, `95` req/TV & `88` req/Dashboard derivations, `85`-call Sidebar prefetch verification, `BL-001..BL-030`.
3. [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) — Usage metrics (`1.352 GB` Log Ingestion vs `1 GB`, `3.57 GB` Egress vs `5 GB`, `52.262 GB` Log Query, `0.039 GB` DB Size, `9` RT conn, `11,882` RT messages, `25` MAU), forensic parsing of [`supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv) (`945` app Edge / `919` app GETs over `20.11m`, `481/919` paginated tx GETs, `5× SCHEMA-001`, `7× AUTH-002`, `1` active TV `AnonUser_4`), arithmetic corrections (`156,832`/`187,232`), `BL-031..BL-042`.
4. [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md) — Floor × category matrix (`7,231` running, `2,306` new, `349` idle; max slice `693` on `FL-I`), `SCHEMA-001/002`, `DATA-001`, `PAGINATION-001`, `STOCK-001`, `REPORT-001`, `DATE-001`, `ERROR-001`, `CONCURRENCY-001`, `PRICE-001`, `BL-043..BL-055`.
5. [`PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md) — Auth/RBAC edge-vs-node trace, `AUTH-002` `180s` `400` trace, `AUTH-004`, `RBAC-002`, `PRIV-001`, `RLS-001/002`, `RPC-SEC-001`, `REALTIME-003`, `SESSION-001`, `CACHE-SEC-001`, `PWA-SEC-001`, `BL-056..BL-074`.
6. [`PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md) — Next 15.5 + Serwist compatibility, MDN platform capabilities, `ExcelJS` vs `jsPDF` split, Dedicated Workers vs `SharedWorker`, IDB `v5` schema (`12` stores), `?v=` avatar caching, `BL-075..BL-100`.
7. Supporting reports: `EMPLOYEE_SYSTEM_UPGRADE_REPORT.md`, `ORGANOGRAM_IMPLEMENTATION_REPORT.md`, `ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md`, `PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md`.

### Explicit Code-vs-Report Reconciliation Note (`SUSP-004`)
Direct re-inspection of [`src/app/actions/daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1626-L1658) during Phase 0B confirms that **while `getAuthorizedNeedleMasterCacheAction()` (`lines 207, 216, 242`) queries `normal_needle_floor_assignments` and `idle_needle_floor_assignments`, `getOfflineStockHistorySyncAction()` (`lines 1628, 1643, 1653`) STILL explicitly queries the dropped legacy table names `needle_idle_floor_assignments` and `needle_floor_assignments`**! Thus `PHASE_0D`'s statement claiming `1628` had already been updated is corrected here: **`SUSP-004` remains an active `P1` defect inside `getOfflineStockHistorySyncAction()` (`daily-entry.ts:1628,1643,1653`)** alongside `SCHEMA-001` at `line 1724`.

---

## 4. Final Owner Requirements

1. **Background Refresh Policy (`4.1`):** Heartbeat **`1× / 60 min`** (lightweight, deduplicated); Dashboard **`1× / 60 min`** auto-refresh (+ initial/manual/filter); Digital Display statistics **`1× / 60 min`** auto-refresh while active (+ initial/manual, slide rotation unchanged); Organogram **`1× / business day` or manual**; Daily Entry essential targeted sync; Daily/Monthly/Studio Reports **`on demand`**; Auth renewal & authoritative permissions unchanged; zero auto full reloads on tx events, focus, or presence.
2. **Digital Display — NO Operating Schedule Restrictions (`4.2`):** Explicitly **rejects** fixed operating-hour restrictions (`08:00–20:00`), scheduled startup/shutdown timers, time-based polling suspension, device power scheduling, and fixed operating-hour update schedules. Display operates identically whenever opened!
3. **Organogram Independence (`4.3`):** Uses application business date (`Asia/Dhaka`) for once-daily eligibility (no fixed clock time), supports manual refresh, reuses daily cache across same-day restarts if authorized, excludes Organogram DB queries from hourly Display stats, and avoids re-downloading unchanged employee portraits (`?v=`).
4. **Historical Transaction Stability (`4.4`):** ~`7`-day configurable recent sync window + historical checkpoints + incremental sync, **without period locking** and keeping authorized historical editing/deletes working cleanly.
5. **Low-Bandwidth Daily Entry (`4.5`):** Reliable operation at **10–20 KBps** upload & download speeds.
6. **Existing App Preservation (`4.6`):** Preserve all modules, formulas, report formats (`Excel`/`PDF`), RBAC rules, and UI appearance.

---

## 5. Superseded Recommendations

| Earlier Report Item | Prior Proposal | Superseded By (Phase 0B Final Mandate) | Impact on Design |
|---|---|---|---|
| **Phase 0C `H6` (`REQ-OPT-003`)** | Complete removal of `/api/auth/heartbeat` & `updateLastSeen()` | **Owner `4.1` & `Sec 19`: Hourly (`3,600s`) Heartbeat** | Retain lightweight `POST /api/auth/heartbeat` on a `3,600s` Web-Lock-deduplicated cadence; continuous `'erp-presence'` WS channel remains unapproved/optional to retire (`RENDER-001`). |
| **Phase 0A `Sec 4.3` / `DISPLAY-001` (`BL-093`)** | `08:00–20:00` schedule gating & wake suppression + OS TV power scripts | **Owner `4.2`: ZERO Operating-Hour Restrictions** | Remove all `08:00–20:00` gating, OS boot/sleep scripts, & scheduled off-hours update timing. Model active hours parametrically (`8h`/`12h`/`24h`). |
| **Phase 0A Organogram `08:00` Trigger** | Fixed `08:00 AM` startup refresh | **Owner `4.3`: Business-Date (`Asia/Dhaka`) Daily Eligibility** | Refresh once on first load of a new `Asia/Dhaka` `YYYY-MM-DD` (regardless of hour opened) or manually; reuse cache across same-day restarts. |
| **Phase 0C `30m` Display Default** | `1,800s` (`30m`) Digital Display default | **Owner `4.1`: `3,600s` (`60m`) Digital Display Stats** | Default stats refresh interval becomes `60m` (`1×/hr`) while open, cutting hourly stats refreshes another `50%` vs `30m`. |
| **Phase 0 Recommendation (`15m` Visible HB + RT-Gated `600s` Display)** | Early Dec-14 baseline targets | **Owner `4.1` (`60m` HB / `60m` Dash / `60m` Display)** | All old pre-`0A`/`0B` cadence defaults retired cleanly. |

---

## 6. Consolidated Findings and Dependencies Register

Reconciling all finding IDs across Phases `0`, `0.1`, `0D`, `0C`, and `0A`:

### 6.1 Data Integrity (`11` Findings)

| ID | Status | Sev | Root Cause & Exact Evidence | Deps | Recommended Resolution | Impl. Phase | Mandatory Tests | Blocker? |
|---|---|---|---|---|---|---|---|---|
| **`SCHEMA-001`** | **Confirmed in Prod** | **P1** | `needle_daily_sheets.req_no` missing (`20261024090000` unapplied; `5× 42703` CSV; blocks `daily-entry.ts:1724`, degrades `daily-report-service.ts:185`). | Phase 1 (`schema_migrations` check) | Apply `20261024090000` + verify live OpenAPI. | **Phase 2** | `REG-DATA-08`, `09` | **Blocks Offline Sync & `1724`** |
| **`SCHEMA-002`** | **Confirmed Static** | **P2** | Duplicate `20261125000000` timestamp prefix on `2` migrations (`change_admin_employee_id`, `dashboard_general_settings`). | None | Verify `schema_migrations` before future `db push`. | **Phase 1–2** | Check CLI diff | Advisory deploy guard |
| **`DATA-001`** | **Confirmed Risk (Max `693/1,000`)** | **P0** | Unpaginated `.select()` at `daily-entry.ts:386,676,886,1343,207,216` & `floor-transfers.ts:192`; `FL-I` `693`, `FL-H` `691` vs `max_rows=1,000`. | None | Paginate all unbounded reads immediately (`Phase 4`), later replace w/ SQL checkpoint RPCs (`Phase 11–12`). | **Phase 4** / **11–12** | `REG-DATA-05` (`999/1000/1001`) | **Blocks safe scaling** |
| **`PAGINATION-001`** | **Confirmed Static** | **P1** | `daily-entry.ts:1488` duplicates `fetchAllRowsPaginated` (`pageSize=1000`) omitting `.order('id')` across `1626–1766`; `needle.ts:14` wastes empty terminal round-trip. | None | Single deterministic ordered pagination helper; fix `needle.ts` loop. | **Phase 4** | `REG-DATA-05` | Blocks >1k offline sync |
| **`SUSP-004`** | **Confirmed Active in `src/` & `404` in DB** | **P1** | `getOfflineStockHistorySyncAction()` (`daily-entry.ts:1628,1643,1653`) still queries dropped `needle_idle_floor_assignments` & `needle_floor_assignments` (`404` verified). | None | Replace table names w/ `idle_needle_floor_assignments` & `normal_needle_floor_assignments` + remove dead `SCHEMA-003` branches safely. | **Phase 2** | `REG-DATA-06`, `REG-SYNC-07` | **Blocks Offline Stock Sync & Transfer Reconcile** |
| **`ERROR-001`** | **Confirmed Prod (`req_no`) & Static (`update`)** | **P1** | `14` mutations in `daily-entry.ts` & `3` in `needle.ts` ignore `{ error }`; `daily-entry.ts:375` masks `42703`; dequeues `pending_queue` items on silent DB write failure (`~20` client `.catch(() => {})`). | Phase 2 | Enforce strict `{ error }` propagation; classify transient vs permanent errors; never remove unconfirmed queue ops. | **Phase 3** | `REG-SYNC-05`, `06`, `REG-DATA-01` | **Blocks Offline Queue Safety** |
| **`STOCK-001`** | **Confirmed Static (`0` live adj rows)** | **P1** | Client `daily-entry-shell.tsx` & IDB `resolveDayValues()` (`daily-entry-db.ts:1716-1790`) omit `ADJUSTMENT_IN/OUT`; `906` clamps `prev >= 0`. | Phase 3 | Include signed adjustments across types, React shell, & IDB; remove invalid `prev>=0` clamp. | **Phase 4** | `REG-DATA-01`, `03` | Blocks parity |
| **`REPORT-001`** | **Confirmed Static** | **P1** | `dashboard-data-service.ts` 12-mo trend omits `assignedItems`, uses `monthEnd` instead of `today`, clamps category balances. *(Also `PRICE-001`: `59` NULL USD prices `-> $0`).* | Phase 4 (`DATE-001`) | Align Dashboard trend logic to Monthly Report dataset & `today` rules; flag unpriced item count cleanly. | **Phase 4** / **11** | `REG-DATA-10` | Blocks reporting trust |
| **`DATE-001`** | **Confirmed Static** | **P1** | Mixed `toISOString().slice(0,10)` (UTC), local `Date` (`getDate()`), and `Asia/Dhaka` (`Intl.DateTimeFormat`) diverges `00:00–05:59 BST`. | None | Standardize `getDhakaTodayStr()` across server & client boundaries. | **Phase 4** | `REG-DATA-04` | Blocks checkpoint cutoffs |
| **`CONCURRENCY-001`** | **Confirmed Static** | **P1** | Cell save & batch sync use unlocked TS read-then-write stock validation (`daily-entry.ts:676,1343`), lack future-date cumulative check (`> D`), and lack optimistic version checks on `UPDATE`. | Phases 2–4 | Transactional Postgres upsert RPCs w/ item-floor advisory/row lock, future negative guard, & `expected_updated_at` conflict detection. | **Phase 5** | `REG-SYNC-02`, `03`, `06` | **Blocks Safe Multi-Device Writes** |

### 6.2 Authentication & Security (`10` Findings)

| ID | Status | Sev | Root Cause & Exact Evidence | Deps | Recommended Resolution | Impl. Phase | Mandatory Tests | Blocker? |
|---|---|---|---|---|---|---|---|---|
| **`RLS-001`** | **Confirmed in Migrations (Live `pg_policies` Unverified)** | **P0** | `20261023100000` grants `ALL TO authenticated USING(true) WITH CHECK(true)` on `5` Daily Entry tables (`sheets`, `3×tx`, `bnr`), exposing cross-floor CRUD & RT reads if live DB matches migrations. | Phase 1 SQL inspection | Check live `pg_policies`, revoke direct authenticated `INSERT/UPDATE/DELETE`, narrow `SELECT` to authorized floors/categories safely alongside Realtime. | **Phase 1, 6** | `REG-SEC-07`, `09` | **Blocks Expanded Local/RT** |
| **`RLS-002`** | **Confirmed in Migrations (Live Unverified)** | **P1** | `20241001000005` grants `SELECT USING(true)` on `audit_logs` to `authenticated`; `needle_floor_transfer_history` also lacks floor-scoped policy if granted. | Phase 1 SQL inspection | Drop broad `authenticated_select_audit_logs`; enforce `service_role` access only (`audit/page.tsx` already uses `getAdminClient()`). | **Phase 1, 6** | `REG-SEC-07` | **Security Prerequisite** |
| **`RPC-SEC-001`** | **Confirmed in Migrations (Live `pg_proc` Unverified)** | **P0** | `transfer_needle_stock_atomic`, `edit_*`, `delete_*` (`SECURITY DEFINER`) execute as `authenticated` (`20261023100000:411` & omitted `REVOKE` in `20261111000000`), accepting raw `p_actor_id`. | Phase 1 SQL inspection | `REVOKE EXECUTE FROM PUBLIC, anon, authenticated; GRANT TO service_role;` on all privileged transfer/checkpoint RPCs. | **Phase 1, 6** | `REG-SEC-08` | **P0 Direct Exploit Surface** |
| **`AUTH-004`** | **Confirmed Static** | **P1** | All `6` `/api/reports/*/route.ts` endpoints call `getCurrentUserFull()` instead of `getActiveApiActor()`, failing to reject `disabled`/`pending`/`reset` states cleanly. | None | Switch all `6` report routes to `getActiveApiActor()`. | **Phase 6** | `REG-SEC-01`, `02`, `06` | **Security Prerequisite** |
| **`RBAC-002`** | **Confirmed Static** | **P1** | `regular-daily-stock-excel/route.ts:62-81` & `regular-monthly-stock-excel/route.ts:73-92` forward raw `?categories=`; `updateSheet/RowRequisitionNoAction` (`daily-entry.ts:997,1073`) omit `canAccessCategory()`. | None | Filter requested categories by category view/export perms & add `canAccessCategory()` to requisition actions. | **Phase 6** | `REG-SEC-03`, `04`, `06` | **Security Prerequisite** |
| **`PRIV-001`** | **Confirmed Static** | **P2** | `daily-report-service.ts:138,354` & `monthly-report-service.ts:160` silently synthesize `{ isSiteAdmin: true }` when `actor` omitted. | None | Require mandatory verified `CurrentUser` actor on all domain service signatures. | **Phase 6** | Static type check | Defense-in-depth |
| **`AUTH-001`** | **Confirmed Prod (`83` in `20m` CSV)** | **P0** | Middleware Edge (`middleware.ts:51`) and Node RSC/Actions (`auth/index.ts:14`) invoke separate `getUser()` calls per HTTP request (`ES256` JWKS live). | Phase 6, 7 | Consolidate Node `ActorContext` (`Phase 10`) + evaluate Edge `getClaims()` w/ session/state safety (`ADR-03`). | **Phase 10** | `REG-SEC-01`, `REG-PERF-04` | Latency / Cost reducer |
| **`RBAC-001`** | **Confirmed Prod (`76` `profiles`, `49` `role_perms`)** | **P1** | `getUserPermissions` re-queries `profiles` (`permissions/index.ts:14`); `getAuthorizedContextAction` re-queries `floors` (`daily-entry.ts:99`). | None | Join `roles.active` in `getCurrentProfile()` + unify single request `ActorContext` (`React.cache()`). | **Phase 10** | `REG-SEC-03`, `05` | Quick zero-risk server savings |
| **`AUTH-002`** | **Confirmed Prod (`7×` `400` @ `180s` CSV)** | **P1** | Orphaned session + Middleware `307 -> /login` + `PresenceProvider` (`presence-provider.tsx:44`) ignoring redirect/error causes infinite token refresh loop. | Phase 8 (`60m` HB) | Return `401` JSON on `/api/*` in `middleware.ts` + enforce `401`/redirect auth-pause & login prompt across background fetchers & hourly heartbeat. | **Phase 8** | `REG-BG-01`, `REG-SYNC-05` | Blocks clean background loop |
| **`SESSION-001`** | **Confirmed Static** | **P1** | Expired offline session triggers Middleware `307` HTML during Server Action queue sync, risking silent errors/retry loops without explicit queue pause. | Phase 3, 6 | Dedicated session-expired structured result + pause queue without deleting `pending_queue` (`Sec 18`). | **Phase 15** | `REG-SYNC-05`, `REG-PWA-05` | Blocks Offline Queue UX |

### 6.3 Network, Realtime & Background Activity (`14` Findings)

| ID | Status | Sev | Root Cause & Exact Evidence | Deps | Recommended Resolution | Impl. Phase | Mandatory Tests | Blocker? |
|---|---|---|---|---|---|---|---|---|
| **`API-001`** | **Confirmed Static (`85` calls)** | **P0** | `sidebar.tsx:81-89,272,334,366` lacks `prefetch={false}` on `16` links -> `15` parallel `? _rsc=` bursts firing `85` Supabase calls cold. | None | Add `prefetch={false}` on Sidebar `<Link>`s (`Phase 7` immediate zero-risk win). | **Phase 7** | `REG-PERF-01`, `04` | **Blocks `10–20 KBps` Cold/Warm** |
| **`API-002`** | **Confirmed Prod (`481/919 = 52.34%` GETs)** | **P0** | Dashboard (`3×`) & Digital Display (`4×`) repeatedly scan full historical `limit=500` ledgers ordered by UUID (`daily/monthly/trend/transfers`). | Phase 4 (`STOCK/DATE-001`) | Single-pass SQL aggregation RPCs + monthly checkpoints (`Phase 11–12`). | **Phase 11–12** | `REG-PERF-05`, `REG-DATA-01` | **Primary `Egress`/`Log` Fix** |
| **`API-003`** | **Confirmed Static (`36` DE mount calls)** | **P1** | `DailyEntryShell` (`daily-entry-shell.tsx:232,254,601`) ignores SSR `initialFloors`/`initialAllowedCategories`, calling 3 serial Server Actions on mount. | Phase 2–4 | Hydrate context from SSR props + delta sync cursor instead of triple mount actions. | **Phase 13, 18** | `REG-PERF-03` | Blocks `10–20 KBps` DE |
| **`API-004`** | **Confirmed Static** | **P2** | `getDailyReportData()` (`daily-report-service.ts:144-233`) re-queries `floors`, `sheets`, `items`, `settings` redundantly (`getBatch*` separate too). | Phase 2, 10 | Shared report data service & consolidated single-pass RPCs. | **Phase 11** | `REG-DATA-10` | Moderate report speedup |
| **`API-005`** | **Confirmed Static** | **P2** | `daily-entry.ts` / `floor-transfers.ts` call `revalidatePath` `5×–11×` per mutation on client-driven views. | Phase 8–13 | Prune redundant `revalidatePath` calls where client state / sequence delta handles updates. | **Phase 11** | `REG-SYNC-02` | Reduces SSR churn |
| **`POLL-001` & `DISPLAY-001`** | **Confirmed Prod (`7` `60s` TV ticks CSV)** | **P0** | `DisplayRotation.tsx:220` polls `60s` (`95` req/tick = `5,700/hr/TV`) continuously regardless of activity; `useDigitalDisplayRealtime` reloads on `8` tables/disconnects. | None | Change Dashboard & Display statistical refresh to **`60m` (`3,600s`) while active** (zero operating-hour cutoff!) + manual refresh; drop full-reload RT. | **Phase 8** | `REG-BG-02`, `03`, `08` | **Highest Quick Request Cut** |
| **`HEARTBEAT-001` & `PRESENCE-001` & `RENDER-001`** | **Confirmed Prod (`12` `PATCH` CSV)** | **P1** | `PresenceProvider` polls `/api/auth/heartbeat` every `180s` per tab + `[user]` dep churns `'erp-presence'` WS; `header.tsx:116` hardcodes `'live'`. | Phase 6 | Change heartbeat to **once every `60 min` (`3,600s`)**, `Web-Lock`-deduplicated per browser; fix `header.tsx` & drop `'erp-presence'` WS (`Sec 22`). | **Phase 8** | `REG-BG-01`, `REG-CACHE-06` | **Stops `AUTH-002` + Churn** |
| **`REALTIME-001`** | **RLS Isolated on `profiles`, Over-Bundled on Org** | **P1** | `20261207000000` added `profiles`, `roles`, `designations` to `supabase_realtime`, triggering full `95`-call Display reload when own `profiles` updates (`use-digital-display-realtime.ts`). | Phase 8 | Remove `profiles`/`roles`/`designations`/tx listeners from Display & Dashboard; decouple Organogram (`1×/day`). | **Phase 8–9** | `REG-BG-04`, `05`, `09` | **Eliminates Self-Reload Loop** |
| **`REALTIME-002`** | **Confirmed Static** | **P1** | `useDashboardRealtime` (`use-dashboard-realtime.ts:64`) triggers full `88`-req reload on every tx edit anywhere (`3s` debounce) + focus `refreshFacilityKpis`. | Phase 8 | Remove Dashboard tx Realtime & focus spam; switch cleanly to `60m` + manual/filter refresh. | **Phase 8** | `REG-BG-02`, `09` | **Removes Shift Reload Storm** |
| **`REALTIME-003`** | **Confirmed in Migrations (Critical w/ `RLS-001`)** | **P0** | Broad `USING(true)` `SELECT` RLS allows any JWT opening raw `postgres_changes` to sniff all `16` floors/categories WAL (`REPLICA IDENTITY FULL`). | Phase 1 (`pg_policies`), Phase 6 | Tighten tx `SELECT` RLS (preserve authorized floor scopes for Daily Entry RT!) or move RT notifications to authorized broadcast topics. | **Phase 6** | `REG-SEC-09` | **Critical Security/RT Gate** |
| **`RENDER-002`** | **Confirmed Static** | **P1** | `DailyEntryShell` (`1001,1077,1109,1117,1142`) doubles sheet reload on `online`+`onReconnect`, overlaps `visibility`+`focus` drains, & rebinds global listeners on `pendingCount`. | Phase 3, 15 | Consolidate triggers inside `UnifiedSyncCoordinator` (`Web Locks` + mutex + refs). | **Phase 15** | `REG-SYNC-03`, `REG-CACHE-06` | Stops reconnect bursts |
| **`SYNC-001`** | **Confirmed Static** | **P2** | `30s` `retryInterval` resets permanent errors (`'failed'`) to `'pending'` indefinitely. | Phase 3 | Exponential backoff (`5s→15s→30s→60s→300s`), pause on `401`/offline, segregate `'conflict'`/`'rejected'`. | **Phase 15** | `REG-SYNC-05`, `06` | Prevents endless retry noise |
| **`CLIENT-001`** | **Confirmed Static** | **P1** | Unstable WS lifecycle via `PresenceProvider` + missing `removeAllChannels()` cleanup on `logoutAction()`. | Phase 8 | Drop `'erp-presence'` churn + call explicit client channel teardown & cache wipe on logout. | **Phase 8, 14** | `REG-SEC-09`, `10` | Clean socket teardown |

### 6.4 PWA, Storage & Device Caching (`13` Findings)

| ID | Status | Sev | Root Cause & Exact Evidence | Deps | Recommended Resolution | Impl. Phase | Mandatory Tests | Blocker? |
|---|---|---|---|---|---|---|---|---|
| **`CACHE-001`** | **Confirmed Prod (`20%` ref GETs)** | **P1** | Reference tables (`floors`, `items`, `assignments`, `settings`) fetched uncached per request on Vercel. | Phase 10, 12 | Revision-checked / `singleflight` short-TTL server cache keyed cleanly + client IDB version check. | **Phase 10, 13** | `REG-CACHE-01`, `05` | Cuts Vercel + DB overhead |
| **`CACHE-SEC-001`** | **Confirmed Static (`7/12` stores shared)** | **P1** | `normal/idle_master`, `floor_assignments`, `stock_baselines`, `stock_movements`, `daily_sheet_headers`, `daily_stock_snapshots` omit `user_id` partitioning; `clearStaleMasterCacheForUser` (`2191`) has `0` callers. | Phase 3 | Upgrade IDB to `v6` user-partitioned stores + safe user-switch/logout cleanup quarantining pending ops. | **Phase 14** | `REG-SEC-10`, `REG-PWA-05` | **Blocks Multi-User Offline** |
| **`PWA-SEC-001`** | **Architectural Gate** | **P1** | Next.js HTML (`/(protected)/*`), RSC `?_rsc=`, Server Action POSTs, & private avatars leak across users if cached blindly in Service Worker `CacheStorage`. | Phase 14 | Strict `NetworkOnly` rules for auth/HTML/RSC/POSTs; private user-scoped image store (`Sec 34`). | **Phase 17** | `REG-SEC-10`, `REG-PWA-08` | **Blocks SW Release** |
| **`PWA-001`** | **Missing** | **P1** | Zero manifest (`demo/manifest.json` inactive) or multi-size maskable PNG icons (`public/` only `logo.webp`). | Phase 14–15 | Create `src/app/manifest.ts` + `192×192`, `512×512`, & Apple icons. | **Phase 16** | `REG-PWA-01` | Blocks Installability |
| **`SW-001`** | **Missing** | **P1** | Zero Service Worker files in `src/` or `public/` (`0%` static caching). | Phase 14–16 | Integrate `@serwist/next` (`src/app/sw.ts`) caching hashed static assets + offline shell. | **Phase 17** | `REG-PWA-02`, `07` | Blocks Offline Boot |
| **`PWA-002`** | **Missing** | **P1** | `middleware.ts` blocks offline page loads (`/(protected)/*`) cleanly failing navigation. | Phase 14, 17 | Add static `/offline` fallback shell hydrating authorized user's IDB + grace check (`Sec 33, 35`). | **Phase 18** | `REG-PWA-02`, `03` | Blocks Offline Daily Entry |
| **`STORAGE-001`** | **Confirmed Static** | **P1** | `daily-entry-db.ts:1636` loads all snapshots via `getAll()`; `1296` overcounts `record_count`; missing composite user indexes. | Phase 4 | Fix `record_count`, replace unbounded `getAll()` with indexed range cursors + `v6` schema (`Sec 30`). | **Phase 14** | `REG-PWA-09`, `REG-PERF-09` | Memory & multi-user stability |
| **`STORAGE-002`** | **Confirmed Static** | **P2** | `0` `navigator.storage.estimate()` / `persisted()` telemetry or warnings; Safari 7d idle tab eviction risk. | Phase 14–17 | Optional Storage Diagnostics & guarded `persist()` prompt (`Sec 37`); never treat as guaranteed durability. | **Phase 20** | `REG-PWA-05` | Storage visibility |
| **`WORKER-001`** | **Confirmed Static** | **P2** | `ExcelJS` runs 100% on Vercel CPU; batch `jsPDF` runs synchronous main-thread on client; 30d IDB stock chain runs main-thread. | Phase 11, 14 | Add Dedicated Worker #1 (`ExcelJS`/`jsPDF` export from authorized DTOs) + Worker #2 (`IDB` stock calc). | **Phase 19** | `REG-PERF-10`, `REG-DATA-10` | UX smoothness on Android |
| **`ORGANOGRAM-CACHE-001`** | **Confirmed Static** | **P1** | `display-data-service.ts` co-queries Organogram on every stats cycle; `avatar/route.ts` images lack daily persistent IDB/Cache version reuse across TV restarts. | Phase 8 | Split `/api/organogram` daily cache (`Asia/Dhaka` date) + `?v=` private image diffing (`Sec 25–26`). | **Phase 9** | `REG-BG-04`, `05`, `06`, `07` | Eliminates repeat `profiles`/image fetches |
| **`BANDWIDTH-001`** | **Confirmed (`5.19 MB` dev `.next` / `~150–400 KB` full 30d sync)** | **P1** | 30-day full sync & uncached bundles cannot reliably load within target SLA at `10–20 KBps`. | Phase 7, 12, 13, 17 | Warm SW chunks + SSR prop reuse + `7`-day sequence delta sync (`~3–15 KB`). | **Phase 13, 17, 18** | `REG-PERF-01..04` | **Blocks `10–20 KBps` SLA** |
| **`UPDATE-001`** | **Confirmed Static** | **P1** | Zero Vercel Deployment Skew / SW update coordination (`skipWaiting` mid-sync risks losing Server Action IDs / dirty edits). | Phase 17 | Deferred `waiting` SW prompt gated on `pending_queue === 0` + idle form state (`Sec 36`). | **Phase 20** | `REG-PWA-07`, `08` | **Prevents Update Data Loss** |

---

## 7. Final Target Architecture

```mermaid
flowchart TB
    subgraph Client["Device / Browser Runtime (Local-First PWA)"]
        UI["React 18 UI<br/>Daily Entry / Dashboard / Digital Display / Organogram / Reports"]
        COORD["Tab Coordinator<br/>Web Locks + BroadcastChannel<br/>• 60m Deduplicated Heartbeat<br/>• Single Queue Sync Drain<br/>• 60m Dash/Display Stats + Daily Org"]
        WK["Dedicated Web Workers<br/>• ExportWorker: ExcelJS + Batch jsPDF<br/>• SyncWorker: IDB Stock Calc + Delta Diff"]
        IDB[("IndexedDB v6 (User-Isolated)<br/>• drafts / pending_queue<br/>• 7d delta + 30d snaps + checkpoints<br/>• hourly Dash/Display + daily Org<br/>• sync_cursors (committed seq_id)")]
        CS["Service Worker (@serwist/next)<br/>• CacheStorage: /_next/static, icons, /offline<br/>• Private ?v= Avatar Cache<br/>• NetworkOnly: auth, HTML, ?_rsc=, POST"]
    end

    subgraph EdgeNode["Vercel Next.js 15.5 (Stateless Server Boundary)"]
        MW["Edge Middleware<br/>• ES256 getClaims() (opt) / Cookie Refresh<br/>• 401 JSON on /api/* (NO 307 loop!)"]
        CTX["Request ActorContext (React.cache())<br/>• Verified active profile + floors + RBAC"]
        SVC["Consolidated Domain Services & L4 Tagged Ref Cache<br/>• Single-pass Report DTOs / Incremental Sync API<br/>• /api/digital-display?mode=stats | /api/organogram"]
    end

    subgraph Cloud["Supabase Cloud (Authoritative Source of Truth)"]
        AUTH["GoTrue Auth (ES256 + Sessions)"]
        RPC["Privileged PL/pgSQL RPCs (service_role only)<br/>• Atomic Cell/Batch Upsert + Transfer Locks<br/>• SQL Aggregators + Monthly Checkpoint Reader<br/>• Cursor Delta Reader (seq_id + tombstones)"]
        PG[("PostgreSQL Ledger + Checkpoints + sync_change_journal<br/>Hardened RLS & Triggers")]
        RT["Scoped Realtime (daily-entry:{floor}:{cat} ONLY)"]
        ST["Private Storage (employee-avatars)"]
    end

    UI <--> COORD
    UI <--> WK
    WK <--> IDB
    COORD <--> IDB
    UI --> CS
    CS -->|"HTTPS (Delta / Atomic RPC / Reports / Heartbeat)"| MW --> CTX --> SVC --> RPC --> PG
    SVC --> AUTH
    SVC --> ST
    UI <-->|"Scoped WS (DE only)"| RT
```

---

## 8. Multi-Level Caching Architecture

| Level | Technology | Data Owned | Key Pattern | Lifetime & Freshness | Invalidation Triggers | Auth / Security | Concurrency & Recovery | Limits |
|---|---|---|---|---|---|---|---|---|
| **L0** | React State & Memory (`Promise` singleflight) | Active UI form, charts, slide timer, in-flight dedupe | `route + params` | Component mount / singleflight duration | Action completion, RT patch, logout | Inherits mounted route session | In-process Map prevents double click/mount races | Evicted on tab close; cap `<50 MB` |
| **L1** | SW Cache Storage (`@serwist/next`) | Hashed `/_next/static/*`, `/logo.webp`, `/icons/*`, `/offline` shell; private user `?v=` avatars | Build-versioned URL / `userId:avatarPath:v` | Assets: immutable per deploy; Avatars: persistent across days until `?v=` changes | New deploy hash; avatar upload/delete; **explicit logout wipe on private avatar cache** | Public assets zero-PII; **NEVER cache HTML/`?_rsc=`/POST/auth** | `waiting` SW activates only when `pending_queue=0`; corrupted cache falls back to network | Keep private avatars capped (`150 MB` LRU on TV) |
| **L2** | IndexedDB (`mcd_erp_daily_entry_v1` `v6`) | `drafts`, `pending_queue`, `~7d` tx deltas, `30d` snapshots, client checkpoints, Dash/Display/Org JSON, `sync_cursors` | Strict `${userId}:...` partitioning | `drafts`/`pending_queue`: permanent until confirmed; stats: `60m` hint; Org: `Asia/Dhaka` business date; checkpoints/delta: monotonic `seq_id` | Server change journal seq (`DELETE`/backdated invalidation), manual refresh, auth epoch bump, logout read wipe | User-partitioned keys; quarantined queues locked behind re-auth (`Sec 32–33`) | `Web Locks` single writer per tab; cursor advances strictly *after* IDB commit | Monitor via `storage.estimate()`; `~2–60 MB` typical (`Sec 42`) |
| **L3** | Next.js `React.cache()` | Request `ActorContext`, request `system_settings`, parsed filters | Async render / Action invocation | Strictly **1 HTTP request** (zero cross-request stale RBAC risk!) | Auto-GC end of request | Authoritative live `profiles` (`account_state`, `deleted_at`) + live RBAC | Isolated per request context by React | Zero persistence memory leak |
| **L4** | Safe Server-Side Reference Cache *(Optional Vercel `unstable_cache` / tag)* | Strictly shareable reference metadata (`floors`, `floor_locations`, `designations`, public `needle` catalog codes without restricted scopes, non-secret `system_settings`) | `ref:{table}:{scope}:rev_{seq}` | Short safety fallback (`5m–15m`) + explicit `revalidateTag` on Admin mutations & `rev` check | Any admin save on `needle.ts`, `floors.ts`, `designations.ts`, `system-settings.ts` | **NEVER cache per-user permissions blindly (`ADR-03`); ALWAYS intersect authorized `floorIds`/`categories` AFTER cache read!** | Stateless across Vercel Lambdas via Next.js Data Cache / Postgres `rev`; DB rollback safe | Vercel serverless RAM is NOT shared reliably—never use module globals! |
| **L5** | Postgres Materialized Checkpoints & SQL RPCs | `needle_stock_monthly_checkpoints`, `sync_change_journal`, SQL aggregates | `(floor_id, category, checkpoint_month, needle_item_id)` | Indefinite until downstream historical write sets `is_valid = false` | **Same-transaction SQL triggers** on any ledger/assignment change | Executed exclusively via `service_role` inside `PL/pgSQL` (`SECURITY DEFINER` revoked from client!) | Single Postgres `READ COMMITTED` / `REPEATABLE READ` snapshot; `is_valid=false` rebuilt lazily on next read | `~7.7k` rows/yr (`~1 MB/yr`) |
| **SoT** | Supabase PostgreSQL | `needle_*_transactions`, `needle_bnr_records`, `needle_daily_sheets`, `profiles`, `role_permissions`, `floors`, `audit_logs` | UUID PK + natural unique keys | Authoritative permanent ledger | Direct ACID transactions | Hardened RLS (`RLS-001/002`) + RPC guards (`RPC-SEC-001`) | Authoritative row locks (`FOR UPDATE`) + `client_operation_id` | `0.039 GB` / `0.500 GB` (`7.8%`) |

---

## 9. Application Data Classification

Complete classification separating **Security / Auth State** from **Data Freshness**:

1. **Tier S1 — Authoritative Identity & Security State:** User identity (`auth/v1/user` or verified JWT claims), `profiles.account_state`, `profiles.deleted_at`, `roles.active`, `role_permissions`, `profiles.floor_ids` (`assigned_floors`), and Category Permissions. *Security Rule:* **Never** rely on browser caches or cross-request TTL caches to grant writes, exports, or admin actions.
2. **Tier S2 — Restricted Audit & Transfer Security Logs:** `audit_logs`, `needle_floor_transfer_history`, `user_access_tokens`. *Security Rule:* Strictly online, server-only (`service_role`), zero local persistence.
3. **Tier O1 — Transactional Inventory Ledgers:** `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_daily_sheets`, `needle_bnr_records`, Floor Transfers. *Rule:* Offline edits allowed cleanly into user-scoped `drafts` + `pending_queue` (`Daily Entry` only; Transfers strictly online), synced via `seq_id` delta + `7d` active window; server RPC holds ground truth.
4. **Tier O2 — Derived Stock & Analytical Aggregates:** `needle_stock_monthly_checkpoints`, `daily_stock_snapshots`, `MonthlyReportData`, `DashboardData`, `DigitalDisplayStatsPayload`. *Rule:* Derived deterministically from `Tier O1`; cached across L2/L5 with strict revision & invalidation links to `[affected_date, today]`.
5. **Tier R1 — Shareable Reference Metadata (Non-Sensitive vs Permission-Filtered):** `floors`, `floor_locations`, `designations`, `system_settings` (display/report metadata), `normal_needle_items`, `idle_needle_items`, `normal/idle_needle_floor_assignments`. *Distinction:* Public item specs/codes differ from **Valuation (`unit_price_usd`)** and **Restricted Floor Mappings** — valuation fields & unassigned floor specs must only be delivered/rendered to authorized scopes (`Sec 27`).
6. **Tier P1 — Private Employee Visual Assets & Org Tree:** Organogram hierarchy JSON (`roles`, non-sensitive `profiles`), full-res portraits (`<= 20 MB`), header thumbnails (`<= 50 KB`). *Rule:* Daily business-date cache for authenticated authorized viewers; purge on employee soft-delete or user logout.
7. **Tier A1 — Public Static App Shell:** Next.js JS/CSS chunks, `logo.webp`, icons, `/offline` page. *Rule:* Public immutable Service Worker precache (`CacheFirst`).

---

## 10. Complete Cache Policy Matrix

| Dataset | Authoritative Source | Local Cache (L1/L2) | Server Cache (L3/L4/L5) | Refresh / Validation Policy | Invalidation Triggers | Security Scope | Offline Suitability |
|---|---|---|---|---|---|---|---|
| **User Identity & Session** | Supabase GoTrue Auth | Cookie / IDB `master_cache_meta` (`grace`) | L3 `React.cache()` (Edge `getClaims()` optional) | Re-verify live every server req (`Middleware`/Action) | Logout, token expiry, `401` revoke | Strict single-session | Grace-limited (`Sec 33`) for cached Daily Entry read/drafts; **online mandatory** for commits/admin |
| **`account_state` & `deleted_at`** | `public.profiles` | Mirror last active check time (`grace`) | **L3 ONLY (`0` cross-req TTL!)** | Re-checked in SQL/Action on every live HTTP req | Account disable / delete immediately rejects API (`401`) | Authoritative Server | Same as above |
| **Role Permissions & Floor/Cat Scope** | `role_permissions`, `profiles.floor_ids` | UI metadata inside user-scoped `meta` | **L3 (`ActorContext`)** (L4 only if keyed by `role_auth_rev`!) | Refreshed per live server request / page load | Role matrix save, profile floor edit | Server authorizes every action/export | Offline read limited to cached authorized floors (`CACHE-SEC-001`) |
| **Needle Master Items (`unit_price_usd` excl.)** | `normal_needle_items`, `idle_needle_items` | IDB `v6` (`normal_master`, `idle_master`, user-keyed) | L4 short tag + Postgres `ref_rev` | Validate `ref_rev` on Daily Entry connect / 1× daily | Item create / edit / toggle in `needle.ts` | Exclude `unit_price_usd` unless report/master admin | **High** (enables instant offline search) |
| **Floors & Assignments** | `floors`, `floor_locations`, `*_floor_assignments` | IDB `v6` (`floor_assignments_cache`, user-keyed) | L4 short tag + filter by `actor.floors` **after** read | Validate `ref_rev` on sheet open / connect | Floor or assignment RPC save | Strictly sliced to `actor.authorizedFloors` | **High** |
| **System Settings (Display / Report / KPI)** | `public.system_settings` | Embedded inside Display/Dash/Org snapshots | L4 short tag by `setting_rev` | Fetched w/ Display (`60m`), Dash (`60m`), Org (`daily`), Reports (`on-demand`) | Admin `system-settings` save | Authenticated role view (`digital_display.view` / `admin.*`) | **High** (viewable) |
| **Regular / New / Idle Tx + Daily Sheets + BNR** | `needle_*_transactions`, `needle_daily_sheets`, `needle_bnr_records` | IDB `v6`: `stock_movements_cache` (`~7d` sync + `30d` retain), `daily_sheet_headers_cache` | L3 single-pass / **L5 Checkpoints** | Initial snapshot (`seq_id`) → incremental delta (`since_seq`); Daily Entry scoped RT triggers delta pull | Any write RPC, backdated edit/del, transfer | **Floor + Category scoped** | **High (`Daily Entry` drafts + queued commits)** |
| **Floor Transfers (`transfer_group_id`)** | `needle_*_transactions` + `needle_floor_transfer_history` | Snapshot reflect + offline note read-only | L5 RPC (`FOR UPDATE`) | On open transfer modal / transfer edit/del + Daily Entry delta pull | Paired transfer RPC commit | Both `from_floor` & `to_floor` perms | **NO (`Online Mandatory`)** |
| **Historical Stock Checkpoints** | L5 Postgres (`needle_stock_monthly_checkpoints`) | IDB `v6` `stock_checkpoints_cache` (monthly closing per floor/cat) | **L5 Postgres Table** (recomputed lazily when `is_valid=false`) | Validated via `source_revision` / `seq_id` | Same-transaction Postgres trigger for `[affected_month..current]` | **Filtered per `actor.floors` + `allowedCategories`!** | **High** |
| **Daily Stock Snapshots (`30d` view)** | Derived on Server / IDB Worker | IDB `v6` `daily_stock_snapshots` (worker-computed) | None (derived on demand) | Recomputed locally from checkpoint + delta on change | Movement delta / adjustment / checkpoint update | User + Floor + Cat scoped | **High** |
| **Dashboard Payload** | L5 SQL Aggregation + Checkpoints | IDB `v6` `dashboard_snapshots_cache` (`[userId:filterKey]`) | L3 / Optional short (`60s`) tagged by `erp_change_seq`? Better: direct fast L5 RPC (`~5ms`) | **Once every `60 min` auto** (+ load, manual, filter change) | Manual / timer / filter / auth change | `dashboard.view` + authorized scope | **Viewable Read-Only** (`Last Validated`) |
| **Digital Display Stats** | L5 SQL Aggregation (`/api/digital-display?mode=stats`) | IDB `v6` `display_snapshots_cache` (`[userId:'stats']`) | Direct fast L5 RPC | **Once every `60 min` auto while mounted** (+ load, manual) — **NO Org!** | Manual / 60m tick / display setting change | `digital_display.view` + authorized scope | **Viewable Read-Only (`1s` slides continue!)** |
| **Organogram Metadata** | `loadOrganogramData()` (`/api/organogram`) | IDB `v6` `organogram_snapshots_cache` (`[userId:dhakaDate]`) | L4 short tag on `org_rev` | **1× per `Asia/Dhaka` date** (on startup) OR manual Refresh; reused across same-day restarts | Date rollover (`YYYY-MM-DD`), manual click, employee delete/role edit (`org_rev`), logout | `organogram.view` or `digital_display.view` | **Viewable Read-Only** |
| **Org Portraits (`<=20MB`) & Thumbs (`<=50KB`)** | Private Storage `employee-avatars` | L1 Private `CacheStorage` / OPFS keyed by `(userId, targetId, variant, v)` | Proxy `/api/employees/[id]/avatar?v=...` (`private, immutable`) | Reuse locally whenever `?v=<filename>` matches daily Org JSON | `?v=` filename change, employee soft-delete, **logout wipe** | Private authenticated; zero cross-user leakage | **High (cached local blob)** |
| **Daily / Monthly / Studio Reports & Audit** | Server RPCs / `audit_logs` | Optional transient cached DTO view (watermark if offline); **`audit_logs` NEVER offline** | L5 SQL Aggregator + Checkpoints | **Strictly On-Demand** | Live server read each request | `*.daily/monthly_report.*`, `admin.audit.*` | Official export **Online Recommended** (`Sec 33`) |
| **Offline Drafts & Pending Queue** | Client → Server Commit RPC | IDB `v6`: `drafts` & `pending_queue` (`user_id` keyed) | Idempotency index (`client_operation_id`) | Local instant draft; queue drains when online + active session | Confirmed DB acknowledgement ONLY (`ERROR-001` fixed!) | Strict `user_id` isolation & quarantine | **Core Offline Target (`100%` Durable)** |
| **Static Assets (`/_next/static`, logo, `/offline`)** | Vercel Build CDN | L1 SW `CacheStorage` (`Cache-First`) | CDN | Versioned per Vercel deploy hash | New SW build (`waiting -> activate`) | Zero PII | **100% Offline** |

---

## 11. Historical Stock Checkpoint Design

### 11.1 Comparison of Checkpoint Granularities

Evaluated against GMS MCD ERP (`16` floors, `359` normal + `42` idle items, `~643+65=708` active assignments, `~185` total txs/day today, unrestricted authorized historical edits):

| Strategy | Storage Growth (`5 Yrs`) | Read Scan Bound | Historical Edit Invalidation Cost | Recommended? |
|---|---|---|---|---|
| **Current (No Checkpoints)** | `0` extra | `O(lifetime)` (`9,886 → ~335,000` rows in Yr 5!) | None (re-scans forever) | **NO** |
| **Daily Precomputed Checkpoints** | `708 × 365 × 5 ≈ 1.29M` rows (~`180 MB`!) | `O(1)` (`1` row/item) | Up to `1,825` rows invalidated per item per old edit (`high write amplification!`) | **NO (Overkill & heavy write churn)** |
| **Rolling `30`-Day Checkpoint Only** | Low | `O(days since moving window)` | Tricky cursor coordination if baseline date slides daily | **NO (Unnecessary sliding state)** |
| **Monthly Closing Checkpoints *(Recommended — `ADR-05`)*** | **`~650–708 rows/month` = `~7.8k–8.5k/yr` (~`42k` rows / `~6 MB` over 5 Yrs!)** | **`O(days in active period <= 31 days)`** (`<= ~300–500` rows on busiest floor, `< 5ms` in Postgres!) | **At most `12 × (Yrs)` rows marked `is_valid=false` (`<= 60` rows in Yr 5!)** in one lightweight indexed `UPDATE`! | **YES — Optimal Balance of Simplicity, Speed & Write Safety** |

### 11.2 Exact Proposed Checkpoint Table Schema (`public.needle_stock_monthly_checkpoints`)

```sql
-- UNEXECUTED DESIGN SPEC — Phase 12
CREATE TABLE IF NOT EXISTS public.needle_stock_monthly_checkpoints (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  floor_id            UUID NOT NULL REFERENCES public.floors(id) ON DELETE CASCADE,
  category            TEXT NOT NULL CHECK (category IN ('NEW', 'RUNNING', 'IDLE')),
  needle_item_id      UUID NOT NULL,
  checkpoint_month    DATE NOT NULL, -- Always last calendar day of completed month e.g. '2026-11-30'
  closing_qty         NUMERIC(12,2) NOT NULL,
  opening_qty         NUMERIC(12,2) NOT NULL DEFAULT 0, -- Month start / carry
  month_receive_qty   NUMERIC(12,2) NOT NULL DEFAULT 0,
  month_issue_qty     NUMERIC(12,2) NOT NULL DEFAULT 0,
  month_transfer_in   NUMERIC(12,2) NOT NULL DEFAULT 0,
  month_transfer_out  NUMERIC(12,2) NOT NULL DEFAULT 0,
  month_adj_in        NUMERIC(12,2) NOT NULL DEFAULT 0,
  month_adj_out       NUMERIC(12,2) NOT NULL DEFAULT 0,
  month_bnr_qty       NUMERIC(12,2) NOT NULL DEFAULT 0,
  calculation_version INTEGER NOT NULL DEFAULT 1,
  source_seq_id       BIGINT NOT NULL DEFAULT 0,
  is_valid            BOOLEAN NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  recalculated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_needle_monthly_chk UNIQUE (floor_id, category, checkpoint_month, needle_item_id)
);

CREATE INDEX idx_nmc_lookup
  ON public.needle_stock_monthly_checkpoints (floor_id, category, checkpoint_month, is_valid);
CREATE INDEX idx_nmc_invalidation
  ON public.needle_stock_monthly_checkpoints (floor_id, category, needle_item_id, checkpoint_month)
  WHERE is_valid = true;
```

- **Why keep component sums (`opening`, `receive`, `issue`, `transfer_in/out`, `adj_in/out`, `bnr`) alongside `closing_qty`?** Because **Monthly Reports (`getBatchMonthlyReportData`)** and **Dashboard 12-Month Trends** can read **directly from completed valid monthly checkpoints** without scanning a single historical transaction row from prior months!
- **Formula Parity Guarantee (`STOCK-001` fixed):**
  `closing_qty = month_opening + month_receive + month_transfer_in + month_adj_in - month_issue - month_transfer_out - month_adj_out`.
  - When computing **Previous Balance** for target date `D` (say `2026-12-15`), Postgres looks up the latest completed month `M = '2026-11-30'` (`is_valid = true`, or lazily rebuilds `[first_tx_month .. M]` sequentially for `(floor_id, category, needle_item_id)` if invalid/missing), then adds net movements over `[2026-12-01 .. D - 1]`!
  - Preserves existing **`OPENING`** row semantics (`'OPENING'` inside month or earlier adds to stock balance identically to current ledger math), adjustments, and date bounds (`< D` for previous, `= D` for current day).

---

## 12. Historical Change Invalidation Protocol

Because **no period locking is allowed (`Section 4.4`)**, backdated inserts/updates/deletes, transfer edits/deletions, adjustments, or master assignment updates must propagate deterministically:

```mermaid
flowchart TD
    MUT["Historical Tx Commit / Delete / Transfer / BNR / Assignment Edit<br/>(Inside PostgreSQL Write Transaction)"] --> SEQ["1. Advance erp_change_seq (nextval)<br/>Append Row to sync_change_journal<br/>(UPSERT or DELETE Tombstone)"]
    SEQ --> SCOPE{"Tx Affects Stock Before<br/>Current Incomplete Month?"}
    SCOPE -->|Yes (`business_date <= latest_closed_month_end`)| INV["2. Same-Tx Trigger Marks Downstream Checkpoints:<br/>UPDATE needle_stock_monthly_checkpoints<br/>SET is_valid = false<br/>WHERE floor_id = f AND category = c AND needle_item_id = i<br/>  AND checkpoint_month >= date_trunc('month', business_date) + '1 month - 1 day'"]
    SCOPE -->|No (Current month / 7d window)| REV["2b. Scope Checkpoint Valid; Current Month Delta Only"]
    INV --> RT["3. Emit Scoped Daily Entry Realtime Notification (floor_id, cat)<br/>(Dashboard & Display update at next 60m cycle or manual refresh)"]
    REV --> RT
    RT --> LAZY["4. Next Read / RPC Query Checks `is_valid = true`:<br/>If Missing/Invalid -> Advisory-Locked Lazy Rebuild of Missing Months<br/>+ Recomputes Server & Client `[affected_date .. today]`!"]
```

### Operation-by-Operation Scope Matrix

| Mutation Operation | Scope Affected (`Floor`, `Cat`, `Item`, `Date`) | Same-Tx Checkpoint Invalidation | Journal Action | Device / Server Cache Impact | Immediate vs Lazy Rebuild |
|---|---|---|---|---|---|
| **Backdated `RECEIVE` / `ISSUE` / `ADJ_*`** (`date = T`) | `(floor, cat, item)`, `[T .. today]` | Mark `is_valid = false` for `checkpoint_month >= end_of_month(T)` | Insert `UPSERT` journal `(seq, floor, cat, T, item)` | Clients pull delta `since_seq` → recompute local `[T .. today]` balances in SyncWorker | **Mark invalid in-tx (Instant); Lazy rebuild on next SQL read** |
| **Tx Delete** (`date = T`) | `(floor, cat, item)`, `[T .. today]` | Mark `is_valid = false` `>= end_of_month(T)` | Insert **`DELETE` Tombstone** `(seq, entity='tx', entity_id, floor, cat, T, item)` | Clients drop local row + recompute `[T .. today]` | Same |
| **Transfer Create / Edit / Delete** | **BOTH** `from_floor_id` & `to_floor_id`, `(cat, item)`, `[MIN(old_date, new_date) .. today]` | Dual-floor `is_valid = false` across both floors from earliest affected month | Two/three journal entries (`TRANSFER_OUT`, `TRANSFER_IN`, old-row `DELETE` if edited/cancelled) | Both floors reconcile cleanly on next delta sync even if user only views `to_floor`! | Same (writes must lock `FOR UPDATE`, rebuild runs if balance check needs month) |
| **BNR Change** (`record_date = T`) | `(floor, cat, item)`, `[T .. T]` (`month_bnr_qty` only) | Mark `month_bnr_qty` / `is_valid = false` ONLY for `end_of_month(T)` *(note: BNR never cascades into subsequent days' opening balance!)* | Insert `UPSERT`/`DELETE` journal `(entity='bnr')` | Single-day & monthly BNR total updated | Lazy rebuild of single month only (`1` month!) |
| **Sheet / Row `req_no` Edit** | `(floor, cat, T)` (`sheet` / `RECEIVE` `req_no`) | **NONE** (`req_no` does not change stock math!) | Insert journal `(entity='sheet'|'tx')` | Updates `daily_sheet_headers_cache` & row `req_no` | No checkpoint rebuild needed (`O(0)` SQL) |
| **Assignment Toggle (`normal`/`idle`)** | `(floor, cat, item)` | **NONE** (historical transactions stay intact; report filters use active assignments + non-zero balances) | Insert journal `(entity='assignment')` + bump `ref_rev` | Invalidates client `floor_assignments_cache` & L4 ref tag | Instant lightweight `ref_rev` bump |
| **Master Item / Price Edit** | Global `item_id` (`unit_price_usd`, `code`) | **NONE** (monthly checkpoints store physical needle quantities, NOT prices!) | Insert journal `(entity='master_item')` + bump `ref_rev` | Updates client `master_cache` & server ref tag | Zero checkpoint invalidation! |

**Preventing Check-vs-Write Race:** Checkpoint validation and rebuild RPC (`rebuild_missing_checkpoints_for_scope`) executes under `pg_advisory_xact_lock(hashtext(floor_id || ':' || category))` AND validates `source_seq_id <= max_committed_seq_in_snapshot`, ensuring two concurrent readers/writers never overwrite a newer transaction's `is_valid = false` mark with an older balance (`ADR-09`)!

---

## 13. Database-Side Aggregation Architecture

Comparing all retrieval options (`PHASE_0D` `Options A–F`) against our `1,000`-row PostgREST limit, `3.57 GB` Egress, and `1.352 GB` Log Ingestion:

| Approach | Dashboard (`16` Flrs) Supabase Calls | Monthly Payload (`JSON`) | Database CPU | Vercel Server CPU | Stock Accuracy | Recommendation |
|---|---|---|---|---|---|---|
| **Existing Repeated `500`-row Scans** | `88` (Dash) / `95` (Display) | `~2.5–4.0 MB` raw across `3×–4×` passes | High (`15` UUID sorts × `4` passes!) | High (repeats `for` loops in JS) | Prone to `DATA-001`, `REPORT-001` | **Replace** |
| **Corrected Pagination (`1B`) Only** | `~90` (worse once `>1k` floor rows!) | Same huge lifetime payload | High | High | Fixes truncation only | **Bridge Only (`Phase 4`)** |
| **Consolidated Single-Pass JS** | `~30–32` | `~0.9–1.4 MB` | Medium (`15` page sorts) | High | Unifies datasets | Intermediate (`Phase 11`) |
| **SQL Aggregation + Checkpoints (`Hybrid Arch-Final`)** | **`3–5`** (`1` auth/context + `1` settings/ref + **`1` SQL RPC!**) | **`~15–45 KB`** (pre-aggregated summary DTOs!) | **Low** (reads `<=31d` index + checkpoints; `0` UUID sorting!) | **Very Low** | **Highest (`100%` single SQL statement snapshot)** | **Recommended Final (`Phase 11–12`)** |

### Proposed Privileged PostgreSQL RPC Interfaces (`SECURITY DEFINER`, `service_role` ONLY)

1. **`rpc_get_needle_sheet_with_stock(p_floor_id UUID, p_category TEXT, p_entry_date DATE)`**
   - **Purpose:** Replaces unpaginated lifetime scans in Daily Entry (`daily-entry.ts:386`) and Daily Report (`getDailyReportData`).
   - **Behavior:** Reads valid/lazily rebuilt monthly checkpoint `M <= end_of_prior_month(p_entry_date)` + aggregates `SUM` `[month_start(p_entry_date) .. p_entry_date - 1]` for `previous_stock` + fetches day `= p_entry_date` `RECEIVE`/`ISSUE`/`TRANSFER`/`ADJUSTMENT`/`BNR`/`sheet_req_no` rows.
   - **Payload:** `<= ~100` compact item summary rows (`~5–12 KB` uncompressed / `~2 KB` gzipped!), even in Year 5!
2. **`rpc_get_dashboard_and_display_aggregates(p_floor_ids UUID[], p_categories TEXT[], p_date DATE, p_month INT, p_year INT, p_mode TEXT)`**
   - **Purpose:** Powers Dashboard (`'dashboard'`) and `/api/digital-display?mode=stats` (`'display_stats'`, strictly **excluding** Organogram tables!).
   - **Behavior:** Reads monthly closing checkpoints for all `12` trailing trend months + current-month daily movements `[month_start .. p_date]` + `p_date` deduplicated transfers + `60`-day non-moving items (`getDhakaTodayStr`) in **one Postgres snapshot**, returning exact KPI totals, per-floor summaries, alert shortages, and 12-month series.
   - **Payload:** `~15–40 KB` (eliminates `~95%` of current `3.57 GB` PostgREST JSON egress!).
3. **`rpc_get_monthly_report_aggregates(p_floor_ids UUID[], p_categories TEXT[], p_month INT, p_year INT, p_today DATE)`**
   - **Purpose:** Replaces `getBatchMonthlyReportData()` / `monthly-report-service.ts` multi-page scans cleanly, preserving exact `<= MIN(monthEnd, today)` rules and USD/item metadata.
4. **Strict Security Rule:** Every RPC revokes execution from `PUBLIC`, `anon`, and `authenticated`, is runnable **strictly by `service_role`** inside Server Actions/API routes **after** Node `ActorContext` intersects client inputs with `actor.authorizedFloors` and `actor.allowedCategories` (`Section 20–21`).

---

## 14. Incremental Synchronization Protocol

Instead of naive `updated_at > lastSyncTime` (which misses concurrent commits sharing identical timestamps, late-committing PostgreSQL transactions, `DELETE`s, and edits older than `7` days), GMS MCD ERP adopts **PostgreSQL Sequence + Snapshot-Safe Change Journal (`sync_change_journal`)**:

```mermaid
sequenceDiagram
    participant C as Device Client (SyncManager / IDB v6)
    participant API as Next.js Sync Route (/api/needle/sync)
    participant PG as Postgres (REPEATABLE READ tx)

    alt Initial Sync or Expired Cursor
        C->>API: GET ?scope=daily_entry&floors=...&cats=...&mode=snapshot
        API->>PG: BEGIN ISOLATION LEVEL REPEATABLE READ
        PG-->>API: Reads max(seq_id) -> high_watermark, valid Checkpoints + 7d Tx/BNR/Sheets
        PG-->>API: COMMIT
        API-->>C: { sync_mode: "snapshot", watermark_seq: 1042, checkpoints, recent_7d_rows, active_window }
        Note over C: Writes all stores + sync_cursors=1042<br/>in ONE atomic IDB tx!
    else Incremental Delta Sync (since_seq = 1042)
        C->>API: GET ?scope=daily_entry&since_seq=1042&floors=...&cats=...
        API->>PG: Fetch sync_change_journal WHERE seq_id > 1042 (limit 500/page)<br/>AND (floor_id IN authorized OR global ref)
        alt Gap > Retention Window or Too Many Changes (>2,000)
            API-->>C: { sync_mode: "resnapshot_required", reason: "cursor_expired" }
        else Bounded Delta Available
            API-->>C: { sync_mode: "delta", next_seq: 1068, has_more: false,<br/>upserts: { txs, sheets, bnr }, deletes: [tombstones],<br/>invalidated_checkpoints: [{floor, cat, from_month}] }
            Note over C: Atomic IDB tx:<br/>1. Apply upserts & delete tombstones<br/>2. Invalidate local monthly checkpoints >= from_month<br/>3. Set sync_cursors.last_seq_id = 1068 ONLY AFTER commit!
        end
    end
```

### How Every Synchronization Edge Case Is Solved
1. **Identical Timestamps & Late-Committing Transactions:** Under `REPEATABLE READ`, PostgreSQL only sees committed transactions as of snapshot start; wait — what about an earlier uncommitted `seq_id = 1040` that commits slightly *after* a `seq_id = 1041` reader checks `seq_id > 1039`?
   - **Standard Postgres Solution (`pg_snapshot` Safe Floor):** Do NOT advance `high_watermark` past active uncommitted write transactions! Query `LEAST(COALESCE(MAX(seq_id), 0), COALESCE((SELECT MIN(seq_id) - 1 FROM sync_inflight_guard), 999999999))` OR cleanly simpler and lock-free: store `txid_xip` / compute **`pg_snapshot_xmin(pg_current_snapshot())`** in `sync_change_journal` (`xmin_xid BIGINT DEFAULT pg_snapshot_xmin(pg_current_snapshot())` or simply **`xid8` `pg_current_xact_id()`**!) and filter strictly by committed `xid8 < pg_snapshot_xmin(pg_current_snapshot())` during incremental reads! Because **`pg_current_xact_id()`** + `pg_snapshot_xmin()` is built natively into PostgreSQL 13+ with **ZERO locks**, a late-committing transaction with `xid < current_xmin` is impossible once `xmin` passes it—eliminating lost mid-flight commits permanently!
2. **Deletions & Edited Transfers:** `BEFORE DELETE` / `AFTER DELETE` triggers emit `{ op: 'DELETE', entity_type, entity_id, floor_id, category, business_date, needle_item_id }` directly into `sync_change_journal`. Clients delete the exact UUID from `stock_movements_cache` cleanly.
3. **Edits Older Than `7` Days (`Section 12 / 4.4`):** Even though initial download covers only monthly checkpoints + rolling ~`7`-day transaction rows (for tiny `10–20 KBps` payloads), **`sync_change_journal` indexes by `seq_id`, NOT `transaction_date`**! If an admin edits a `45`-day-old transaction today, it receives today's new `seq_id = 1068`: the client downloads that updated record (or affected invalidated monthly checkpoint summary) in the next tiny delta pull cleanly!
4. **Clock Skew & Interrupted Multi-Page Paging:** `seq_id` is `100%` server-issued (device clock ignored!). Multi-page deltas use deterministic `.order('seq_id', ascending)` and **do not** persist the final `next_seq` until all `has_more` pages commit atomically (or persist page-by-page safe sub-watermarks cleanly).

---

## 15. Deletion and Tombstone Handling

Because Supabase/PostgreSQL `DELETE` operations (e.g., clearing a `0`-entry cell row or deleting/cancelling a floor transfer via `delete_needle_floor_transfer_atomic`) remove rows from `needle_*_transactions` and `needle_bnr_records`:
- **Database Trigger (`sync_change_journal`):** `AFTER DELETE` captures `OLD.id`, `OLD.floor_id`, `category`, `OLD.transaction_date` (`record_date`), and `OLD.needle_item_id` into `sync_change_journal` with `op = 'DELETE'`, AND marks downstream `needle_stock_monthly_checkpoints` invalid if `OLD.transaction_date <= latest_closed_month_end`.
- **Realtime `DELETE` Constraint Guard (`Section 18` rule):** Remember Supabase `postgres_changes` `DELETE` payloads under narrowed `RLS` may only carry PK (`id`) unless `REPLICA IDENTITY FULL` is set, OR narrowed RLS denies `DELETE` delivery if columns aren't evaluated cleanly. Under Phase 0B, Realtime is **a lightweight wake-up signal only** on Daily Entry (`{ floor_id, category }`): when triggered (or on reconnect), the client pulls `sync_change_journal WHERE seq_id > last_seq` over authenticated HTTP, receiving complete authorized `DELETE` tombstones with full date/item context!
- **Retention & Pruning:** Prune `sync_change_journal` rows older than **`30` days** (configurable, e.g. `pg_cron` or scheduled admin maintenance). Any offline device returning after `> 30` days sees `since_seq < oldest_retained_seq`, receives `{ sync_mode: "resnapshot_required" }`, and cleanly pulls a fresh monthly-checkpoint + `7d` baseline snapshot without error.

---

## 16. Data Revision Architecture

To prevent a single global counter from invalidating unrelated floors/modules while avoiding thousands of hot row-lock counters:

| Revision / Cursor | Granularity | Stored / Derived From | When It Advances | Purpose & Consumers |
|---|---|---|---|---|
| **`tx_seq` (`sync_change_journal`)** | Sequence `BIGINT` tagged by `(floor_id, category)` | `erp_change_seq` on tx / sheet / BNR / transfer triggers | Every committed ledger write or delete | Incremental Daily Entry delta sync (`since_seq`) + checkpoint invalidation check |
| **`ref_rev` (`system_revisions`)** | Coarse per-domain counters: `'needles_normal'`, `'needles_idle'`, `'floors'`, `'settings'`, `'organogram'` (`5` tiny rows only!) | Updated by triggers or admin Server Actions (`needle.ts`, `floors.ts`, `system-settings.ts`, `employees.ts`/`roles.ts`) | Only when low-frequency Admin Master/Org data edits (`~few times/week`) | Replaces blind master downloads: Daily Entry/Organogram/L4 cache pass `known_ref_rev` → **`304 / { unchanged: true }`** in `<200 bytes`! |
| **`auth_epoch` (`profiles.auth_epoch` optional / updated on role/floor/state edit)** | Per-user `INT` (on `profiles`) + per-role `INT` (on `roles`) | Advanced automatically when admin edits employee `account_state`, `deleted_at`, `floor_ids`, `role_id`, or saves Role Matrix | Role/user privilege mutations only | Immediately detects privilege/floor downgrades on offline resume or local IDB grace checks! |
| **`app_build_id` & `idb_schema_v`** | Vercel build SHA / `NEXT_PUBLIC_BUILD_ID` + IDB `v6` | Next.js build manifest & SW precache | Vercel deployment | Coordinates safe `UPDATE-001` upgrades & Server Action Skew detection |

---

## 17. Daily Entry Local-First Architecture

### Eliminating Current Mount Overhead (`36` calls → `0–2` calls warm)
1. **Cold Startup (`/needle/daily-entry` navigation):** SSR (`page.tsx`) computes `ActorContext` (`requireActiveAccount()`), passes `initialUser`, `initialFloors`, `initialAllowedCategories`, `initialRefRev`, and **optional SSR preloaded sheet** for the default active floor/category/today directly as serialized initial props (`0` redundant client calls on mount — eliminates `getAuthorizedContextAction` + `getAuthorizedNeedleMasterCacheAction`!).
2. **Warm Startup / Offline Startup / Return Visit:**
   - Service Worker serves `/_next/static/*` from L1 (`0 KB`, `0ms` network).
   - Client checks `userId`-partitioned IDB `v6` `sync_cursors`:
     - Validates `master_cache_meta.ref_rev` cleanly; skips downloading `359` normal items + `643` assignments unless `ref_rev` advanced (`1` lightweight delta endpoint `/api/needle/sync` returns `{ masterUnchanged: true, next_seq, delta }`).
     - Reads monthly checkpoint (`M`) + `[month_start .. today - 7d]` cached ledger + `7d` incremental `seq_id` delta (`~3–15 KB` wire!), computes grid `previous` / `present` inside Dedicated Worker #2 (`STOCK-001` fixed!), and renders immediately!
3. **Floor / Category / Date Switch:**
   - **Cached Floor + Date within `30d` retained IDB window:** Instant local render from `stock_checkpoints_cache` + `stock_movements_cache` + non-blocking incremental `since_seq` verification!
   - **Historical Date Beyond `30d` Local View Window (`e.g., 6 months ago`):** On-demand single call to `rpc_get_needle_sheet_with_stock(floor, cat, oldDate)` (`~5–12 KB`), cached transiently without overwriting the active `7d` sync window.
4. **Online / Offline Cell Save:**
   - Input saves optimistically in `0ms` to IDB `drafts` + updates visible `present` (`ADJUSTMENT_*` parity!).
   - Enqueues `PendingSyncOperation` with `client_operation_id` + `expected_row_updated_at` (`CONCURRENCY-001`) into `pending_queue`.
   - When online, **Unified SyncManager** submits slim batch to `rpc_upsert_daily_entry_batch_atomic`, awaits **verified DB commit ACK**, removes **only confirmed ops** (`ERROR-001` fixed), updates local cache & `sync_cursors`, and shows `"Saved"`.

---

## 18. Unified Synchronization Manager

Consolidates `daily-entry-shell.tsx`'s scattered `online`, `focus`, `visibilitychange`, `onReconnect`, manual retry, and `30s` `setInterval` (`RENDER-002`, `SYNC-001`) into one state machine coordinated across tabs via `Web Locks`:

```mermaid
stateDiagram-v2
    [*] --> Draft: Cell Edit
    Draft --> Pending: Commit / Debounce
    Pending --> Syncing: Coordinator Lock Acquired (Online + Active Auth)
    Syncing --> Confirmed: Server Atomic RPC OK -> Dequeue & Update IDB
    Syncing --> AuthBlocked: HTTP 401 / AUTH_EXPIRED -> Pause Queue! Prompt Login
    Syncing --> RetryableFailure: 5xx / Network Drop / Uncertain Timeout -> Exponential Backoff (5s..300s)
    Syncing --> Conflict: Row Updated Elsewhere (updated_at mismatch) / Negative Future Stock -> Conflict Modal
    Syncing --> Rejected: 403 Permission / Invalid Validation -> User Action Required
    Pending --> Quarantined: User Signs Out w/ Queue > 0 (Hidden from User B!)
    Quarantined --> Pending: Original User Re-logs In
    AuthBlocked --> Syncing: Re-authentication Succeeds
    RetryableFailure --> Syncing: Backoff / Online Trigger (reuses same client_operation_id!)
    Conflict --> Pending: User Chooses Overwrite / Accept Server Value
```

### Key Reliability Rules
- **Ambiguous Network Timeouts (`10–20 KBps` drops):** Server RPC checks `client_operation_id` idempotency FIRST; client keeps op in `pending_queue` (`RetryableFailure`) and safely retries with **exact same `client_operation_id`** — never creating duplicate rows and never silently discarding unconfirmed data (`ERROR-001`).
- **Partial Batch Acknowledgements:** Server batch RPC processes operations atomically per operation/savepoint (or single batch returning per-`client_operation_id` status `{ id, status: 'confirmed' | 'conflict' | 'rejected', updated_at, error }`), so 1 conflict on item X never causes item Y to falsely vanish or fail silently.
- **No Unbounded Retry Storms:** `AuthBlocked`, `Rejected`, and `Conflict` states **stop automatic retry polling immediately** until user action/re-login (`0` idle `400`/`403` loops!).

---

## 19. Atomic Transactions and Concurrency Design

Resolving `CONCURRENCY-001` and `ERROR-001` via transactional PostgreSQL RPCs (`Phase 5`):
1. **Unique `(transaction_date, floor_id, needle_item_id, transaction_type)` Safety Check:** First run Phase 1 read-only duplicate SQL query (`Phase 0D Query #5`). Once clean, evaluate optional partial/unique constraint or `SELECT ... FOR UPDATE` lock keyed deterministically by `(floor_id, category, needle_item_id)` inside `rpc_upsert_daily_entry_cell_atomic`.
2. **Deterministic Lock Ordering (Deadlock Prevention):** Single-floor Daily Entry batches sort items strictly by `(floor_id, needle_item_id)` ASCII/UUID order before acquiring advisory/row locks; dual-floor transfers already sort `(LEAST(from_floor, to_floor), GREATEST(...))` in `resolve_needle_transfer_pair_locked`.
3. **Cumulative Stock & Future-Date Validation (`>= D`):** Inside the locked transaction:
   - Validate cumulative balance at `transaction_date = D` (`>= 0` after net delta).
   - **Also validate `MIN(running_cumulative_balance)` across `[D .. MAX(transaction_date)]`** so an offline or backdated `ISSUE` / `RECEIVE` reduction cannot drive a **future date (`D + 3`)** negative!
4. **Optimistic Concurrency & Conflict Policy (`updated_at` check):** When editing an existing transaction row (`RECEIVE` / `ISSUE` / `BNR`), client sends `expected_updated_at` (server `updated_at` seen when sheet loaded). If the server row's `updated_at` changed since then (`two devices edited same cell simultaneously`), **do NOT blindly overwrite (no silent LWW!)** — return `{ status: 'conflict', serverQty, serverUpdatedBy, serverUpdatedAt }` so the operator sees `conflict-resolution-modal.tsx` (`Keep Mine` / `Accept Server` — `Decision #3`). *(Zero-row first entry where both users type into an empty cell triggers same `expected_updated_at IS NULL` check!)*

---

## 20. Authentication and Authorization Consolidation

Solving `AUTH-001` (`83` calls/20m) and `RBAC-001` without compromising security boundaries:

```mermaid
flowchart LR
    REQ["HTTP / RSC / API Request"] --> MW["Edge Middleware (src/middleware.ts)<br/>1. Check Public Route<br/>2. Verify JWT w/ getClaims() (ES256 JWKS)<br/>   (Call getUser() ONLY if expired & needs cookie refresh!)<br/>3. API route unauth -> Return 401 JSON (NO 307 HTML!)"]
    MW --> NODE["Node Request Boundary: getActorContext() [React.cache()]<br/>1. Call supabase.auth.getUser() (or verified token user_id)<br/>2. Single consolidated query: profiles + roles(id,name,is_system,active) + floors<br/>3. Enforce account_state === 'active' & deleted_at IS NULL<br/>4. Single role_permissions lookup (skip query if isSiteAdmin!)"]
    NODE --> GUARD["Route / Action Guard<br/>requirePermission() + isUserAuthorizedForFloor() + canAccessCategory()"]
```

### Specific Design Rules
1. **Middleware `getClaims()` (`ES256` Confirmed Live):** Using `supabase.auth.getClaims()` at Edge Middleware avoids the duplicate `GET /auth/v1/user` network round-trip on every non-expired SSR/RSC/Action request (`~50%` immediate auth call cut!), falling back cleanly to `getUser()` ONLY when `exp` approaches expiry so `@supabase/ssr` still rotates session cookies transparently! And **never** trust raw unsigned middleware headers (`ADR-03`: reject custom HMAC header complexity).
2. **`middleware.ts` `401` JSON Fix (`AUTH-002` / `SESSION-001`):** For `/api/*` requests (`pathname.startsWith('/api/')`), unauthenticated/refresh-failed callers MUST receive **`HTTP 401 { error: 'session_expired' }`**, never `307 Redirect -> /login` (`DisplayRotation` & `Presence` background callers immediately detect `401`, stop loops, and preserve local queues!).
3. **Unified Request-Scoped `ActorContext` (`React.cache()`):**
   - Fix [`src/lib/auth/index.ts:32`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L32) by joining `roles:role_id(id, name, is_system, active)` in `getCurrentProfile()`, removing the duplicate `profiles` read inside `getUserPermissions()` (`permissions/index.ts:14`)!
   - Remove redundant `getAuthorizedContextAction()` floor re-queries (`daily-entry.ts:99`) by reusing `actor.assignedFloors` / filtered `floors` from `ActorContext`.
   - Switch all `6` `/api/reports/*` handlers to `getActiveApiActor()` (`AUTH-004`), filter `?categories=` per-permission (`RBAC-002`), add `canAccessCategory()` to requisition actions (`daily-entry.ts:997,1073`), and remove `{ isSiteAdmin: true }` defaults (`PRIV-001`).

---

## 21. RLS and RPC Security Architecture

Closing `RLS-001`, `RLS-002`, `RPC-SEC-001`, and `REALTIME-003` (`Phase 1` live check → `Phase 6` SQL migration):
1. **Direct Client Writes Revoked (`RLS-001`):** Replace `ALL TO authenticated USING(true) WITH CHECK(true)` on `needle_daily_sheets`, `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records` with `FOR ALL TO service_role` ONLY for writes (`INSERT`, `UPDATE`, `DELETE`), because **100% of app mutations execute through authenticated Next.js Server Actions (`getAdminClient()`)**!
2. **Scoped `SELECT` RLS (Preserving Daily Entry Realtime!):** Narrow `FOR SELECT TO authenticated` on those `5` operational tables via a fast `SECURITY DEFINER` SQL helper `public.auth_can_access_floor_category(p_floor_id UUID, p_category TEXT)` checking `profiles.deleted_at IS NULL AND account_state = 'active'` and `(isSiteAdmin OR p_floor_id = ANY(COALESCE(floor_ids, ARRAY[floor_id])))` AND role category permission!
   - Wait: validate performance & `DELETE` behavior on `supabase_realtime` (`postgres_changes`) first! Even better: **keep Realtime purely for scoped Daily Entry change signals (`floor_id` match via RLS `SELECT`), or Supabase Broadcast via trigger/edge if WAL RLS proves heavy**, and always verify via `since_seq` HTTP delta pull so missed/restricted `DELETE` payloads never leave stale UI state!
3. **Audit & Transfer History Lockdown (`RLS-002`):** Drop `authenticated_select_audit_logs USING (true)`; restrict `audit_logs`, `needle_stock_monthly_checkpoints`, and `sync_change_journal` reads strictly to `service_role` (or Site-Admin/floor-scoped checks).
4. **RPC Privileges Lockdown (`RPC-SEC-001`):** Issue `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;` across `transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic`, `validate_needle_floor_stock_after_delta`, `resolve_needle_transfer_pair_locked`, and **all future** checkpoint/sync/aggregation RPCs!

---

## 22. Hourly Heartbeat Design

Satisfying **Owner Requirement `4.1` (`60m` cadence)** and **`Section 19`**, replacing Phase 0C's complete-removal proposal while eliminating all `3m` noise and `'erp-presence'` WS churn:
1. **Execution Cadence (`3,600,000 ms` = `60` minutes):**
   - Controlled cleanly by a **Tab Coordinator Lease** (`navigator.locks.request('gms-erp-heartbeat-lock')` + shared IDB timestamp `last_heartbeat_at`): **multiple open tabs on one browser share ONE `60m` heartbeat (`1×/hr/device`, NOT `N×/hr`)**!
   - **No Immediate Heartbeat on Every Navigation/Mount:** Mounting `<AppShell>` checks `last_heartbeat_at` in IDB/sessionStorage — only fires `POST /api/auth/heartbeat` if online, valid session, `document.visibilityState === 'visible'` *(when first tick due)*, and `now - last_heartbeat_at >= 3_600_000`.
   - **Lightweight DB Write & Zero Broadcast Loop:** `POST /api/auth/heartbeat` stamps `profiles.last_seen_at` **strictly cleanly with `public.profiles` REMOVED from `supabase_realtime` publication** (`REALTIME-001` fixed!). Thus `1` heartbeat never causes Realtime WAL broadcasts.
   - **Clean Failure Handling (`AUTH-002` fixed):** Check `if (res.status === 401 || res.redirected)` -> immediately stop interval, suspend background sync cleanly preserving `pending_queue`, and route to `/login`! On `5xx`/offline, skip cleanly until next `60m` interval (never tight-loop retries!).
2. **`PresenceProvider` & `'erp-presence'` WebSocket Channel (`RENDER-001`, `PRESENCE-001`):**
   - Retiring `'erp-presence'` WebSocket subscription drops idle protected-page WS connections (`0` idle WS channels on non-Daily-Entry tabs!) and removes the `[user]` object-identity teardown churn in `PresenceProvider`!
   - Fix [`header.tsx:116`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/header.tsx#L116) hardcoded `'live'` ternary cleanly (show accurate online/offline network status from `navigator.onLine`, preserving existing UI badge design!), and keep `last_login_at` + `last_seen_at` columns untouched in `profiles` (`audit_logs` & `employee-table.tsx` continue displaying recorded `last_login_at` / `last_seen_at` without needing an idle presence WebSocket!).

---

## 23. Dashboard Hourly Snapshot Architecture

1. **Initial Load:** SSR `(protected)/dashboard/page.tsx` checks `getActorContext()` (`dashboard.view` + Dhaka date `getDhakaTodayStr()`), optionally reads initial aggregated snapshot via `rpc_get_dashboard_and_display_aggregates` **only on actual page navigation (zero runs during Sidebar prefetches because `prefetch={false}`)**!
2. **Client L2 Cache & `60m` Auto-Refresh:**
   - Stores `{ userId, filterKey, seqId, cachedAt, data: DashboardPayload }` in IDB `v6` `dashboard_snapshots_cache`.
   - Removes `useDashboardRealtime` (`use-dashboard-realtime.ts`) and `window.focus` / `visibilitychange` `refreshFacilityKpis()` reloads completely!
   - Sets a single Web-Lock-deduplicated **`3,600,000 ms` (`60m`) interval** while Dashboard is mounted (`0` overlapping refreshes via `AbortController` / `inFlightRef`).
   - Preserves **manual "Refresh" button** and **user filter changes** (`date`, `floorId`, `category`, `month`, `year`). *(Bonus future CPU saving: when `actor` holds an all-floor/all-category aggregated payload with floor breakdown already inside `data`, toggling local floor sub-filters can filter in browser memory cleanly OR request filtered L5 RPC on month/date changes!)*
   - **Outage Resilience:** If `60m` poll fails offline (`!navigator.onLine` or network error), preserves the latest validated IDB snapshot with a subtle `"Cached Snapshot (HH:mm BST)"` indicator until network recovery or manual refresh.

---

## 24. Digital Display Hourly Statistical Architecture

Strictly complying with **Section 4.2 (NO Operating-Hour Restrictions)**:
1. **Five Independently Decoupled Subsystems:**
   - **Display Settings (`broadcast` / initial load):** Preserves administrator-configured theme, title, slide durations (`screen1Duration..4Duration`), `showStockAlerts`, `showOrganogram`, and configurable polling setting (`recommended default updated cleanly to 3600s / 60m`).
   - **Statistical Data (`/api/digital-display?mode=stats`):** Calls `rpc_get_dashboard_and_display_aggregates(..., 'display_stats')` — **zero Organogram queries (`loadOrganogramData` removed from here!)**, **zero Realtime transaction/profile/role/designation full-reload listeners**. Runs once on initial mount (or restores valid `<60m` local IDB snapshot across sudden browser reloads!) and once every **`3,600s` (`60m`) while the Display page is open**, regardless of time of day (`00:00–23:59`).
   - **Organogram Data (`/api/organogram`):** Managed independently (`Section 25`).
   - **Static Visual Assets (`/_next/static`, `/logo.webp`):** Served from L1 Service Worker `CacheFirst`.
   - **Slide Rotation (`DisplayRotation.tsx:136`):** Local `1s` countdown timer rotates enabled screens smoothly even if network is temporarily down (`0` API coupling!).
2. **Restart, Session & Update Resilience:**
   - **Same-hour browser/TV restart:** If IDB `display_snapshots_cache` is valid for `(userId, current_dhaka_date)` and `< 60m` old (or offline), renders immediately from IDB (`0ms` blank screen!), refreshing silently only when elapsed `>= 60m` or user clicks Refresh.
   - **Session Expiry (`401`):** Fixed via `middleware.ts` JSON `401` response -> clears timer & redirects cleanly to `/login`.
   - **Permission Revocation:** Every live HTTP `/api/digital-display` or `/api/organogram` call enforces live `getActiveApiActor()` + `digital_display.view` (`403` invalidates local TV snapshot immediately!).

---

## 25. Independent Daily Organogram Architecture

Satisfying **Section 4.3 (Business-Date `Asia/Dhaka` Daily or Manual Refresh, No Fixed Clock Time)**:
1. **Dedicated `/api/organogram` Contract (Already Exists at `src/app/api/organogram/route.ts`):**
   - Extend cleanly to accept optional query `?known_org_rev=<number>`: if server `system_revisions['organogram'] === known_org_rev` AND user's `auth_epoch` matches, server can return **`{ success: true, unchanged: true, orgRev }`** (`~100 bytes`, saving `3` DB reads / payload!). Otherwise returns full sanitized `{ payload: OrganogramPagePayload, orgRev, businessDate }`.
2. **Client Business-Date Eligibility (`Asia/Dhaka YYYY-MM-DD`, NO fixed clock time):**
   - Store `{ userId, businessDate, orgRev, cachedAt, payload }` inside IDB `v6` `organogram_snapshots_cache`.
   - On Digital Display mount OR `/organogram` page visit:
     - Compute `todayDhaka = getDhakaTodayStr()`.
     - Check IDB: **if `cached.businessDate === todayDhaka` and authorized (`authEpoch` matches)** → reuse immediately (`0` network calls, including after same-day PC/browser restarts!).
     - **If `cached` is missing OR `cached.businessDate !== todayDhaka`** → fetch `/api/organogram` once, update IDB `organogram_snapshots_cache` + sync portrait cache (`Section 26`).
   - All subsequent hourly statistical refreshes (`60m` Display ticks during the same `businessDate`) skip Organogram completely (`0` Organogram queries!).
   - Dedicated **"Refresh Organogram"** button (and `BroadcastChannel` settings notification from Admin `/system-settings` on same device) forces immediate `/api/organogram` bypass when an operator wants instant mid-day visibility without needing Realtime subscriptions.

---

## 26. Employee Image Caching Architecture

Protecting high-resolution Organogram aesthetics (`<= 20 MB` upload cap preserved) and `128×128` header thumbnails (`<= 50 KB`) while hitting `0 KB` repeat downloads:
1. **Leverage Existing `?v=<filename>` Versioning (`profile-picture/validation.ts:20`, `avatar/route.ts:388`):**
   - Both `/api/employees/[id]/avatar?v=<avatar_path>` and `?variant=thumbnail&v=<avatar_thumbnail_path>` already emit `Cache-Control: private, max-age=31536000, immutable` when `?v=` matches the database filename!
2. **Private User-Scoped Image Cache (`CacheStorage` / `OPFS` Keyed by `userId`):**
   - Because browser HTTP private cache cannot reliably purge another user's cached URLs on logout in JS alone (`Sec 26`), store downloaded Organogram portraits cleanly inside a Service-Worker / Client-managed **private origin store keyed logically by `erp-avatars-${userId}`** (storing `targetEmployeeId`, `variant`, `version: v`, `blob` / `Response`, `lastUsedAt`).
   - **Diff-Only Sync on Daily Organogram Refresh:** Extract active `(employee.id, avatar_path, avatar_thumbnail_path)` from the refreshed `OrganogramPagePayload`.
     - If `(employee.id, v)` already exists in `erp-avatars-${userId}` → **`0 bytes` downloaded!** Touch `lastUsedAt`.
     - Only missing or new `v` versions are fetched via `/api/employees/[id]/avatar?v=...`.
     - Obsolete `v` versions and deleted/disabled employees absent from `OrganogramPagePayload` are immediately evicted (`cache.delete(...)`).
   - **Low-RAM & Shared-Device Protections:**
     - Display portraits using `decoding="async"`, explicitly calling `URL.revokeObjectURL()` on unmount/slide teardown, and enforce an LRU cap (`150 MB` on Digital Display / Admin, thumbnails-only `<=50 KB` on mobile phones unless zoomed — **`Decision #5`**).
     - On explicit **logout** or account switch (`User A -> User B`) or permission revocation (`401`/`403` on `/api/organogram`): immediately `caches.delete('erp-avatars-' + userId)` (zero cross-user image leakage!).

---

## 27. Reference Data Caching

Separating non-sensitive structural reference metadata from permission/valuation-sensitive records:
1. **Non-Sensitive Reference Tables (`floors`, `floor_locations`, `designations`, `roles` labels, public display/report `system_settings`):**
   - Server Layer (`L4`): Cached cleanly via short safety tag keyed by `system_revisions` (`ref_rev`), **immediately invalidated** inside `floors.ts`, `floor-locations.ts`, `designations.ts`, `roles.ts`, and `system-settings.ts` mutations.
   - Local Layer (`L2`): Held inside IDB `v6` (`master_cache_meta`, `organogram_snapshots_cache`), checked lightly via `ref_rev` comparison (`<200 bytes` header/payload metadata).
2. **Valuation & Assignment Scoping (`normal_needle_items`, `idle_needle_items`, `normal/idle_needle_floor_assignments`):**
   - **Crucial Security Split:** `normal_needle_items` contains `unit_price_usd`. Daily Entry caches (`normal_master_cache`) MUST **omit `unit_price_usd`** (already clean in `daily-entry.ts:230` which selects `id, item_code, needle_type, size_dia, brand, active` only!). Valuation columns are returned strictly by authorized Valuation/Stock Report actions/DTOs.
   - **Assignment Size Vigilance (`DATA-001`):** `normal_needle_floor_assignments` sits at **`643 / 1,000`** (`64.3%`). All server loads of assignments MUST paginate deterministically (`ORDER BY id`) before caching, and L4 / L2 must filter strictly against `actor.authorizedFloors` and `actor.allowedCategories` *after* reading any shared catalog!

---

## 28. Unified Reporting Architecture

Consolidating [`daily-report-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts), [`monthly-report-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/monthly-report-service.ts), [`dashboard-data-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts), and `display-data-service.ts` so every web table, chart, PDF, and Excel export consumes **identical calculations** from one shared engine (`Phase 11–12`):
- **Single Source of Math (`Phase 4` + `Phase 11`):**
  - Standardized `getDhakaTodayStr()` cutoff (`DATE-001` resolved).
  - Unifying `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` (`STOCK-001` resolved).
  - Fixing Dashboard 12-month trend (`REPORT-001` resolved: respects `assignedItems`, uses `MIN(monthEnd, today)`, removes erroneous per-category clamping).
  - Surfacing `PRICE-001` unpriced item count (`59/359` null USD) gracefully in valuation summaries without changing numeric Excel column formatting.
- **Strictly On-Demand Execution:** Daily Report, Monthly Report, and Report Studio **never** run periodic background timers or pre-generation jobs; clicking Generate / Export queries `rpc_get_daily_report_aggregates` / `rpc_get_monthly_report_aggregates` (backed by monthly checkpoints + `<=31d` ledger scan) **once**, cutting a `36–66`-query Report Studio batch export down to **`3–5` Supabase requests** cleanly while guaranteeing 100% layout, formula, filename, and sheet-naming preservation (`QA/03/310`, floor tab names `_R`/`_N`/`_IDLE`, omitted Monthly REQ column rules)!

---

## 29. Local Report Generation and Web Workers

Carrying forward Phase 0A verification (`exceljs@^4.4.0` currently **100% server-side**, `jspdf@^4.2.1` + `jspdf-autotable@^5.0.9` **already client-side**):

| Pipeline | Current Location | Target Future Architecture (`Phase 19`) | Payload & Performance Reality Check |
|---|---|---|---|
| **Single/Multi Daily PDF & Monthly PDF** (`pdf-generator.ts`, `pdf-monthly-generator.ts`, `pdf-multi-generator.ts`) | Client **Main Thread** (`daily-report-client.tsx:417`, `monthly-report-client.tsx:323`) | Move intensive multi-floor `pdf-multi-generator.ts` into **Dedicated Worker #1 (`export-worker`)** | Eliminates `100–500ms+` UI thread freezes during 16-floor PDF compilation on low-end Android phones while preserving exact PDF column formatting. |
| **Daily / Monthly / Closing Stock Excel** (`excel-present-balance.ts`, `excel-monthly-report.ts`, `excel-stock-report.ts`, `excel-summary-sheet.ts`) | **100% Vercel Server** (`actions/reports.ts` & `/api/reports/*/route.ts`, Base64/Buffer) | Trusted Server generates **Authorized JSON Report DTO** (from L5 SQL RPC) → optional **Dedicated Worker #1 (`export-worker`)** executes pure-JS `ExcelJS` `writeBuffer()` in browser | **Honest Tradeoff Note:** `.xlsx` is already ZIP-compressed binary (`~50–150 KB`), whereas uncompressed JSON DTOs can be larger than `.xlsx` unless gzip-compressed (`Content-Encoding: gzip` on JSON DTO)! Thus Excel Worker offload MUST NOT be assumed to shrink network bytes vs `.xlsx` without staging gzipped DTO measurement (`Sec 48 REG-PERF-11`). Its clearer benefit is relieving Vercel Serverless CPU & avoiding Base64 `+33%` bloat (`actions/reports.ts:385`). |
| **30-Day IDB Stock Recomputation (`resolveDayValues`)** | Browser **Main Thread** (`daily-entry-db.ts:1636-1790`) | **Dedicated Worker #2 (`sync-stock-worker`)** (`IndexedDB` + `OPFS` synchronous handles natively supported inside Dedicated Workers!) | Keeps scrolling/typing smooth during delta application & checkpoint rollups. |
| **Main Thread Only** | DOM, React 18 UI, Recharts `<svg>`, `1s` Display slide countdown | Unchanged | Recharts requires DOM (`chart-label-collision.tsx`). |

*(Note: Reject `SharedWorker` permanently due to missing Android Chrome support; use `Web Locks` + `BroadcastChannel` for tab coordination.)*

---

## 30. Final Proposed IndexedDB Schema (`mcd_erp_daily_entry_v1` v5 → v6)

**Design Decision (`ADR-10`):** Extend the existing single IndexedDB database (`mcd_erp_daily_entry_v1`) from **`v5` to `v6`** rather than splitting into dynamic per-user databases or deleting old stores. Why: (1) `onupgradeneeded` (`v5 -> v6`) atomically migrates existing `drafts` and `pending_queue` in place without losing unsynced factory entries or relying on `indexedDB.databases()`; (2) prefixing **all operational, read-cache, and snapshot keys cleanly with `${userId}:`** enables targeted logout cleanup (`IDBKeyRange.bound(`${userId}:`, `${userId}:\uffff`)`) per user without touching any other user's quarantined `pending_queue`!

| # | Object Store (`v6`) | Purpose | Primary `keyPath` | Indexes | User Scope | Retention | Migration Source (`v5` → `v6`) | Cleanup Rules |
|---:|---|---|---|---|---|---|---|---|
| 1 | `drafts` | Uncommitted cell edits | `sheet_key` (`${userId}:${date}:${floorId}:${cat}`) | `user_id` *(new)* | **Strict User** | Until synced clean | Copy `v5` untouched + backfill `user_id` | Clear synced draft only (`clearSyncedDraftIfClean`) |
| 2 | `pending_queue` | Outbound queued mutations | `id` (UUID) | `user_id` *(new)*, `sheet_key`, `status`, `cell_lookup` | **Strict User** | **Permanent until server ACK!** | Copy `v5` 100% untouched | **NEVER bulk-wiped**; quarantine on logout if `count > 0` |
| 3 | `normal_master_cache` | Active `normal_needle_items` (NO `unit_price_usd`!) | `id` (`${userId}:${itemId}`) | `user_id`, `item_code` | **Strict User** | Valid while `ref_rev` matches | Migrate / Clear legacy unkeyed rows safely (re-fetch via `ref_rev`) | Purge for `userId` on logout (`queue === 0`) or account switch |
| 4 | `idle_master_cache` | Active `idle_needle_items` | `id` (`${userId}:${itemId}`) | `user_id`, `item_code` | **Strict User** | Same | Same | Same |
| 5 | `floor_assignments_cache` | Authorized floor-needle links | `id` (`${userId}:${floorId}:${cat}:${needleId}`) | `user_id`, `floor_category`, `floor_id` | **Strict User** | Same | Re-populate after `v6` upgrade cleanly (`CACHE-SEC-001` fix!) | Purge for `userId` on logout / role floor change |
| 6 | `sheet_snapshots_cache` | Active Daily Entry sheet UI snapshots | `sheet_key` (`${userId}:${date}:${floorId}:${cat}`) | `user_id` | **Strict User** | Rolling `30d` | Copy user-keyed entries (`userId:` already present!) | Prune `> 30d` unless queued ops reference date; purge on logout |
| 7 | `master_cache_meta` | Authorized floors, `ref_rev`, `auth_epoch`, `verified_at` | `user_id` | None | **Strict User** | Per active session / grace | Preserve valid user meta, enforce `auth_epoch` | Purge on clean logout / `401` revoke |
| 8 | `stock_baselines_cache` | Prior opening balance before local window | `id` (`${userId}:${floorId}:${cat}:${needleId}`) | `user_id`, `floor_category` | **Strict User** | Rebuilt cleanly on snapshot | Drop unkeyed `v5` shared baselines (stale/broken via `SCHEMA-001` anyway!) | Purge for `userId` on logout / cursor reset |
| 9 | `stock_movements_cache` | Rolling tx movements (`7d` delta + retained `30d` window) | `id` (`${userId}:${txId}`) | `user_id`, `floor_category_date`, `floor_cat_item_date` | **Strict User** | Rolling `30d` (older edits update via `seq_id`) | Clear shared `v5` entries during `v6` upgrade (zero unconfirmed ops here!) | Prune `< windowStartDate`; delete tombstones immediately; logout wipe |
| 10 | `daily_sheet_headers_cache` | Daily sheet `id`, `status`, `req_no` | `id` (`${userId}:${floorId}:${cat}:${date}`) | `user_id`, `floor_category`, `lookup` | **Strict User** | Rolling `30d` | Drop shared `v5` read cache during `v6` | Prune `> 30d` / logout wipe |
| 11 | `stock_cache_coverage` | Cached floor/cat window completeness & fix `record_count` | `id` (`${userId}:${floorId}:${cat}`) | `user_id`, `floor_category` | **Strict User** | Aligned w/ snapshots | Preserve / reset read-coverage flag (`is_complete: false` until verified!) | Logout wipe |
| 12 | `daily_stock_snapshots` | Precomputed daily `prev`/`rec`/`iss`/`adj`/`present`/`bnr` | `id` (`${userId}:${floorId}:${cat}:${date}:${needleId}`) | `user_id`, `floor_cat_date`, `floor_cat_needle`, `date` | **Strict User** | Rolling `30d` | Drop unkeyed `v5` read cache cleanly | Cursor-range delete (NEVER `getAll()`!) / logout wipe |
| **13** *(New)* | `stock_checkpoints_cache` | Server monthly closing balances (`closing_qty`, `source_seq_id`) | `id` (`${userId}:${floorId}:${cat}:${month}:${needleId}`) | `user_id`, `floor_cat_month` | **Strict User** | Latest completed month (`+` queried months) | New store | Invalidate on journal `invalidated_checkpoints`; logout wipe |
| **14** *(New)* | `sync_cursors` | Committed `last_seq_id`, `ref_rev`, `retention_floor_seq` | `id` (`${userId}:${scope}`) | `user_id` | **Strict User** | Permanent across reloads | New store (`starts 0` -> forces clean verified snapshot) | **Update ONLY AFTER IDB write tx commits!** |
| **15** *(New)* | `dashboard_snapshots_cache` | Cached hourly Dashboard summary payloads | `id` (`${userId}:${filterKey}`) | `user_id`, `cached_at` | **Strict User** | Replace on `60m` tick / filter / manual | New store | Purge on logout / `auth_epoch` change |
| **16** *(New)* | `display_snapshots_cache` | Cached hourly Digital Display stats JSON (**NO Organogram**) | `id` (`${userId}:display_stats`) | `user_id`, `cached_at` | **Strict User** | Replace on `60m` tick / manual | New store | Purge on logout / permission loss |
| **17** *(New)* | `organogram_snapshots_cache` | Daily `Asia/Dhaka` Organogram JSON + `org_rev` | `id` (`${userId}:${dhakaDate}`) | `user_id`, `business_date` | **Strict User** | Retain current Dhaka day; purge prior days | New store | Purge on logout / `401`/`403` |
| **18** *(New)* | `tab_coordination_leases` | Fallback lease store (`heartbeat`, `sync`) if `navigator.locks` absent | `lease_key` | None | Origin-wide lock | Ephemeral (`TTL <= 60s`) | New store | Auto-expires on lease TTL |

---

## 31. IndexedDB Migration and Recovery (`v5 → v6`)

1. **Zero-Loss Atomic `onupgradeneeded` (`v5 -> v6`):**
   - Step A: Migrate **all** existing records in `drafts` and `pending_queue` (`user_id` preserved on each `PendingSyncOperation`; backfill missing `user_id` from `sheet_key.split(':')[0]` on `drafts`), asserting `migratedCount === preUpgradeCount` inside the transaction before letting upgrade complete!
   - Step B: Add indexes (`user_id`) and create Stores `13–18`.
   - Step C: Clear ONLY legacy *unpartitioned read-cache stores* (`stores 3,4,5,8,9,10,12`) rather than blindly deleting `drafts`/`pending_queue`, setting `stock_cache_coverage.is_complete = false` so the very first online session populates fresh `user_id`-isolated checkpoints + `seq_id` cursors cleanly!
2. **Interrupted Upgrade / Corruption Recovery:** If `onupgradeneeded` aborts or throws `QuotaExceededError`, catch cleanly, **never** call `indexedDB.deleteDatabase()` while `pending_queue` might exist — instead fall back cleanly to online Server Actions while offering an explicit admin/user **Export Pending Ops JSON** emergency recovery tool before any cache repair!
3. **Safe Rollback:** Schema changes are additive/key-scoped; reverting deployed app code only requires ensuring older code doesn't open an older DB version (`v5` vs `v6` mismatch triggers `VersionError` in browser if rollback skips DB compat — therefore keep `getDB()` resilient to handle `VersionError` read-only fallback cleanly without wiping queues!).

---

## 32. Shared-Device Cache Isolation

Resolving `CACHE-SEC-001` & `PWA-SEC-001` cleanly for shared factory PCs:
- **Threat Model Explicit Statement:** Browser IndexedDB and CacheStorage live inside the browser OS profile. User-keyed IDB rows protect against **accidental UI/app cross-user leakage across normal account switches**, NOT against an attacker sitting physically at an unlocked OS profile with Chrome DevTools open! Thus technical isolation must pair with **explicit logout discipline, OS screen lock, and server session expiry**.
- **Account Switch & Logout Protocol (`User A → User B`):**
  1. When **User A** triggers Logout (`logoutAction` client wrapper):
     - Call `supabase.removeAllChannels()`.
     - Delete User A's L1 private image cache (`caches.delete('erp-avatars-' + userA)`).
     - Purge User A's **replaceable L2 read caches** (`stores 3–10, 12–17` scoped by `IDBKeyRange` `${userA}:`).
     - Inspect User A's `pending_queue` + `drafts`:
       - **If `0` unsynced ops:** delete User A's `master_cache_meta` completely (`0` trace of User A left in IDB!).
       - **If `> 0` unsynced ops:** **DO NOT DELETE**! Mark `pending_queue` ops `status = 'quarantined'` under `userA`, display explicit modal *"You have N unsynced entries — they are safely held for your Employee ID until you reconnect; sign out anyway?"*, and keep them invisible & inaccessible to **User B**!
  2. When **User B** logs in on that device:
     - Checks `activeUserId = B`. All IDB queries filter strictly by `${userB}:`. If User A's quarantined ops remain on that browser (`count > 0`), optionally show a neutral non-revealing banner *"Device holds N unsynced entries from another employee account — ask them to sign in when online to sync"* (no item codes or quantities exposed!).
  3. **Permission Downgrade (`Floor`/`Category` Revoked or Account Disabled while Offline):** When online session verifies `auth_epoch` mismatch or `401`/`403`, immediately freeze/clear revoked floor read caches (`stores 5, 8–17` for revoked floor), leaving only unconfirmed `pending_queue` quarantined cleanly for server rejection/audit reconciliation.

---

## 33. Offline Authorization Policy *(Tradeoff Matrix & Recommendation)*

Because Phase 0A/0C's proposed `12–24`-hour grace window is **NOT yet owner-approved (`Section 29`)**, here is the exact decision evaluation:

| Policy Option | Access Allowed Offline | Security & Stale-Privilege Risk | Continuity on Factory ISP Outages | Recommended Audience |
|---|---|---|---|---|
| **Opt 1: Online Auth Mandatory (`0h` offline access)** | Zero offline reads or drafts without live `/auth/v1/user` | Minimal (`0m` stale exposure) | **Fails `10–20 KBps` / offline Daily Entry goal completely!** | Admin, Settings, Roles, Audit, Transfers (`Always Online`) |
| **Opt 2: Existing Cookie `exp` Only (`~1h`)** | Offline permitted only up to JWT `exp` (~60 min) | Very Low | Insufficient for 2–8h ISP dropouts during factory shifts | Insufficient |
| **Opt 3: Configurable Shift Grace Window (`e.g. 8h / 12h / 24h`)** | View cached authorized floors/snapshots + edit drafts/queue (`User ID` verified at last online login + `clock rollback tamper guard`) | Bounded window if employee is deactivated mid-shift (local view persists until window expires; **server STILL blocks all DB commits on sync!**) | **High** across full shift outages | Daily Entry, Digital Display, Organogram |
| **Opt 4: Hybrid Tiered Policy *(Recommended Default — Pending Owner Approval)*** | **Daily Entry (cached/draft/queue) + Cached Display Stats + Cached Daily Organogram**: permitted within configurable `Grace Window` *(e.g. `12h`)* if `now >= last_verified_at` (rejects clock rollback!); **Admin / Employees / Roles / Transfers / Official Exports / Audit**: **Strict Online Only (`Opt 1`)**! | Strictest server protection (`0` unauthorized DB commits, `0` admin offline access); stale local read bounded | **Optimal factory balance** | **GMS MCD ERP Recommended (`Decision #1`)** |

**Mandatory Invariants Regardless of Grace Window:**
1. Every queued mutation MUST pass live `requireActiveAccount()` + `account_state === 'active'` + `deleted_at IS NULL` + `isUserAuthorizedForFloor` + `canAccessCategory` upon server sync (`batchSyncDailyEntryAction`).
2. Store monotonic `last_seen_monotonic_ms` alongside wall clock `verified_at` to detect device clock rollback tampering offline; expiration locks cached UI into `/login` cleanly while keeping `pending_queue` quarantined!

---

## 34. Service Worker Architecture (`@serwist/next` Config Mode / Webpack)

Verified `next@15.5.28` compatibility (`PHASE_0A` verified `2026-12-15`; **DO NOT enable default `defaultCache` catch-all rules blindly!**):

```mermaid
flowchart TD
    FETCH["SW fetch(event)"] --> MATCH{"URL Pattern Classification"}
    MATCH -->|"/_next/static/*, /logo.webp, /icons/*"| CF["CacheFirst (Versioned Precache / Static Store)"]
    MATCH -->|"/offline shell HTML + Manifest"| PC["Precache First -> Network fallback"]
    MATCH -->|"/api/auth/*, /auth/v1/*, Next-Action POST"| NO1["Strict NetworkOnly (NEVER cache tokens/mutations!)"]
    MATCH -->|"/api/* (reports, sync, display, organogram, heartbeat)"| NO2["NetworkOnly (Data persisted cleanly in User IDB v6, NOT HTTP SW cache!)"]
    MATCH -->|"?_rsc=* (RSC Prefetch / Client Navigation)"| NO3["NetworkOnly (Prevents cross-user serialized actor/RBAC leaks!)"]
    MATCH -->|"Navigation GET /(protected)/* or /digital-display"| NAV{"NetworkFirst / Online?"}
    NAV -->|Online| SSR["Live SSR HTML (NetworkOnly persisted - never shared across users!)"]
    NAV -->|Offline NetworkError| FALLBACK["Serve Static Unauthenticated /offline Shell<br/>-> Boots Authorized User Client IDB v6 UI"]
    MATCH -->|"/api/employees/[id]/avatar?v=..."| AV["Private User-Keyed Image Cache (erp-avatars-{userId})<br/>Serve matching v= -> Evict on Logout!"]
```

### Critical Default-Rule Audit Warnings
- Generic Serwist/Workbox presets (`defaultCache`) often match `cross-origin` API calls, RSC `?_rsc=` payloads, and generic GET `/api/*` via `NetworkFirst`/`StaleWhileRevalidate`. **Strictly disable those generic matchers!** Leaving generic `StaleWhileRevalidate` on `/api/digital-display` or `/api/reports/*` would trigger background duplicate calls (`violating 60m policy`), risk caching `401`/redirect pages, or leak PII across user switches (`PWA-SEC-001`).
- Also remind cleanly: **Service Workers reduce static chunk downloads & offline navigation failures, NOT Vercel-to-Supabase internal calls** — internal reductions come from **Phases 7–13** (`ActorContext`, `60m` cadence, SQL RPCs, checkpoints).

---

## 35. Offline Application Startup

Mapping every startup state cleanly via static unauthenticated `/offline` shell + client `IDB` boot controller:

| Startup State | Execution & Routing Behavior | Data Shown & Guard |
|---|---|---|
| **1. First-Ever Visit While Offline** | Uninstalled / no SW yet -> native browser offline error *(expected before first install)*; if SW cached without IDB session -> `/offline` shows `"Connect to Internet to Sign In"` (no data!). | Zero user data. |
| **2. Installed / Cached User Within Grace Window (`Daily Entry`)** | Navigation offline intercepts in SW -> serves cached static `/offline` shell + loads JS chunks from L1 → checks IDB `v6` `master_cache_meta` (`user_id`, `verified_at`, `grace_ok`) → mounts offline `DailyEntryShell` cleanly against cached floors/categories! | Banner: `"Offline Mode — Last Synced HH:mm BST"`. |
| **3. Installed Display / Organogram Offline** | `/digital-display` or `/organogram` offline fallback reads `display_snapshots_cache` / `organogram_snapshots_cache` + cached `?v=` images (`1s` slides keep rotating!) with `"Cached Snapshot"` badge. | Auto-recovers silently when connectivity returns! |
| **4. Expired Offline Authorization (`grace expired`)** | `/offline` shell sees expired window -> locks cached business UI, preserves quarantined `pending_queue`, displays *"Offline session expired — connect to internet and sign in to sync N pending entries"*. | Prevents unbounded unauthenticated reads on lost devices. |
| **5. Incomplete Stock Cache (`No floor history synced`)** | Opening an uncached floor/date offline detects `stock_cache_coverage.is_complete !== true` -> shows `'—'` (`needs_sync`) instead of `0` balances (`never misleads operator with fake 0 stock!`). | Preserved existing `coverage_incomplete` guard cleanly. |
| **6. Build Version Mismatch Offline** | Precached SW static bundle aligns strictly to its paired `/offline` HTML build hash -> zero runtime chunk-hash `ChunkLoadError`! | Safe atomic precache revision. |

---

## 36. Application Update and Cache Version Management (`UPDATE-001`)

Preventing Next.js Vercel Deployment Skew (`Failed to find Server Action`) and active-entry data loss:
1. **No Unconditional `skipWaiting()` + `clients.claim()`:** New Service Worker transitions into **`waiting`** on deploy.
2. **Queue-Safe Deferred Activation:** Client checks every tab (`BroadcastChannel` + IDB `pending_queue.count()`):
   - If **`pending_queue > 0` OR dirty `drafts` unsaved in active editor**: suppress forced activation, keep v1 static assets matching v1 client running (pair with **Vercel Skew Protection** header/cookie if enabled so v1 Server Actions hit v1 deployment!), display non-blocking *"Update ready after sync finishes"* subtle pill.
   - If **`pending_queue === 0` AND no active form typing** (e.g. Digital Display between hourly ticks or clean idle tab): prompt *"New Version Available — Reload Now"* (or auto-apply cleanly across page reloads without interrupting input!).
3. **Never Trap Updates Permanently on Unreachable Errors:** If a user holds permanent `'rejected'`/`'conflict'` ops unable to sync for days, warn explicitly + allow update once ops sit safely durable inside `pending_queue` (`v6` survives SW swaps untouched!), prompting resolution after reload.

---

## 37. Storage and Synchronization Management *(Optional Admin / Operator Drawer)*

Candidate read-only + safe control drawer (`Phase 20`, requires approval — `Decision #7`):
- **Diagnostics Surfaced:** Total origin usage vs quota (`navigator.storage.estimate()`), `persisted()` status, breakdown estimates (L1 assets/avatars vs L2 operational cache), `pending_queue` count (grouped cleanly: Pending / Conflicts / Rejected), `drafts` count, `lastSyncedSeqId`, last refresh timestamps (Dashboard / Display Stats / Organogram), and `appVersion`.
- **Safe User Controls:** `Sync Pending Queue Now`, `Refresh Organogram Now`, `Refresh Display / Dashboard`, `Check App Update`, `Request Persistent Storage` (explicit user action on supported platforms), `Clear Replaceable Read Caches` (**strictly skips `drafts`, `pending_queue`, and any other user's quarantined entries!**).

---

## 38. Multi-Tab Coordination and Request Deduplication

Single-device browser-origin synchronization via **`Web Locks API` + `BroadcastChannel`** (supported 100% across Chrome, Edge, Safari `15.4+`, Samsung Internet — zero `SharedWorker` reliance!):

| Coordinated Workload | Mechanism | Lock Name / Channel | Behavior Across `N` Open Tabs |
|---|---|---|---|
| **Hourly Heartbeat (`60m`)** | `navigator.locks.request('erp:hb:' + userId, { ifAvailable: true })` + IDB timestamp check | `erp-coord-${userId}` Broadcast | Only `1` tab executes `POST /api/auth/heartbeat` per `60m` per device! |
| **Pending Queue Drain** | Exclusive blocking `navigator.locks.request('erp:sync:' + userId)` (fallback IDB lease TTL `30s`) | `erp-coord-${userId}` | Coalesces `focus` + `online` + Tab B triggers cleanly into **1 sequential `batchSyncDailyEntryAction` call** (`RENDER-002` solved!). Broadcasts `SYNC_COMPLETED` so all open Daily Entry tabs refresh view immediately from IDB! |
| **Dashboard (`60m`) / Display (`60m`) / Organogram (`Daily`)** | Non-blocking `ifAvailable: true` Web Lock + IDB `cachedAt` check | `erp-coord-${userId}` | If Tab A just refreshed Display/Dashboard/Organogram <60m ago (or same Dhaka day), Tab B reads L2 IDB snapshot immediately with **`0` duplicate API requests!** |
| **Auth Expiry (`401`) / Logout Wipe** | Immediate Broadcast message | `erp-auth-${userId}` | All open tabs tear down timers/sockets and redirect to `/login` cleanly (`AUTH-002` stopped across all tabs!). |

*(Explicit Guard: Every lock & BroadcastChannel name includes `${userId}` so differently authorized sessions on the same origin never cross-pollinate, and browser locks NEVER pretend to replace PostgreSQL locks across separate physical devices!)*

---

## 39. Local Hardware Utilization (`Phase 0A` Final Priority)

| Capability | Adopted Target Use (`Phase 19–20`) | Guardrail / Graceful Fallback |
|---|---|---|
| **Local CPU & Workers** | Worker #1 (`ExcelJS` / multi-floor `jsPDF`), Worker #2 (IDB stock chain), client grid search/sort, client `1s` TV rotation | Preserve server stock validation; only offload proven heavy work |
| **Local RAM** | Lazy image decoding (`decoding="async"`), `revokeObjectURL()`, thumbnails (`<=50 KB`) in mobile Organogram/headers, IDB cursor queries instead of `getAll()` | Avoid crashing `2–3 GB` RAM factory Android phones |
| **Local Storage (`IDB v6` + `CacheStorage` / `OPFS`)** | Checkpoints, `7d` sync + `30d` view, hourly snapshots, daily Organogram + `?v=` portraits, static chunks | Best-effort `storage.persist()`; never treat as guaranteed on Safari/iOS (`Sec 42` budget) |
| **GPU / Compositing** | Keep existing DOM SVG (`Recharts`) & CSS transforms cleanly | Zero WebGL/OffscreenCanvas complexity needed |
| **Screen Wake Lock *(Optional)*** | Scoped **only** to `/digital-display` while visible (`visibilitychange` reacquire) if owner enables (`Decision #9`) | Falls back gracefully; OS kiosk required if locked unattended TV demanded |
| **USB/Bluetooth HID Barcode Scanners** | Works **universally today (`0` code, `0` perms)** via focused `<input>` elements | Standard manual filter always available |
| **Camera `BarcodeDetector` / WebUSB / Serial / File System Access** | **Deferred (`Not Requested Now`):** Only pursue if owner later confirms physical hardware scanning/scale workflow (`Option E` native escalation if iOS BLE/Serial ever needed) | Never implement unnecessary hardware prompts (`Sec 35` rule) |

---

## 40. Network Request Budget *(Evidence-Backed Model — Zero Double Counting)*

**Methodology Note:** Because Phase 0.1's production CSV covered `20.11` minutes (`945` app Edge requests, `1` active TV `AnonUser_4`, `481` paginated tx GETs) and not a full 24h billing cycle, per-operation request budgets below compare verified Phase 0/0.1 code-path query counts (`95` TV, `88` Dashboard, `36–42` DE mount, `11` DE switch, `15–66` Reports, `3` Heartbeat) against each isolated optimization stage (`NO fixed Digital Display hours — modeled parametrically across 8h, 12h, and 24h active display sessions!`).

### 40.1 Per-Operation Supabase Request Comparison

| Operation | Current Code-Path Reqs | Stage A: Cadence, Prefetch & Org Split Only (`Ph 7–9`) | Stage B: + Consolidated `ActorContext` & Edge `getClaims` (`Ph 10`) | Stage C: + SQL Checkpoints, Aggregation & Incremental Sync (`Ph 11–13`) |
|---|---:|---:|---:|---:|
| **Cold `/dashboard` Nav (`14` Sidebar Links)** | `180–188` (`85` prefetch + Dash) | `95` (`-85` prefetches!) | `~89` | **`~4–5`** (`1` getUser/claims + `1` Actor + `1` RPC) |
| **Dashboard Load / 60m Refresh** | `88` *(× every factory tx RT!)* | `88` (`0` RT reloads!) | `~83` | **`~4`** (`1` Actor + `1` settings + `1` checkpoint/agg RPC) |
| **Digital Display Stats Cycle (`60m` Active)** | `95` *(× every 60s + RT!)* | **`92`** *(`-3` Organogram split)* | `~88` | **`~4`** (`1` active actor + `1` scope/settings + `1` stats RPC) |
| **Organogram Daily Load (`1×/Dhaka Day` or Manual)** | `9` (`/organogram`) / bundled in `95` (`/digital-display`) | **`5–6`** (`0` during hourly TV ticks; `0` on same-day restart!) | `~4–5` | **`2–4`** (`org_rev` 304 fast-check or 1 load; `?v=` img `0 KB` cached!) |
| **Application Heartbeat (`1` Active Tab / `2` Tabs)** | **`60` / `120` req/hr** (`3m` un-locked) | **`3` req/hr/device** (`60m` Web Lock!) | **`2` req/hr/device** | **`2` req/hr/device** (`-96.7%` 1-tab / **`-98.3%` 2-tab**!) |
| **Daily Entry Initial Open (`SSR → Interactive`)** | `36–42` (`3` serial mount actions) | `36` | `~25` | **`~3–5`** *(SSR props hydrated + 1 lightweight `since_seq` delta!)* |
| **Daily Entry Floor/Date Switch (Warm / Cached)** | `11` (`+1` bug `SCHEMA-001` = `14`!) | `11` | `~8` | **`0–2`** *(Reads local IDB v6 + `seq` sync check if stale!)* |
| **Daily Entry Single Cell Save** | `10–14` *(incl. `3×` `400/409` retries!)* | `10` (`SCHEMA-001` fixed in Ph 2!) | `~6` | **`~3`** (`getUser` + `Actor` + **1 atomic upsert RPC**!) |
| **Daily Report / Monthly Report / Report Studio Batch** | `15–22` / `12–20` / `36–66` (`On-Demand`) | `15–66` *(Zero bg)* | `~10–55` | **`~3–4`** (`Actor` + `1` consolidated checkpoint report RPC!) |

### 40.2 Parametric Digital Display Active-Session Comparison (`1` TV, Zero Schedule Restrictions)

| Active TV Session Duration | Current (`60s` Poll Only = `95/min` + RT) | Stage A (`60m` Stats `1 + (H-1)` × `92` + `1×3` Org) | Savings vs Current *(Stage A Cadence Alone)* | Stage C (`Actor` + SQL Agg/Checkpoints: `4` req/stats cycle + `3` Org) | Savings vs Current *(Full Arch — Calculated Pre-Measurement)* |
|---|---:|---:|---:|---:|---:|
| **8 Hours Active** | `45,600` reqs | `8 × 92 + 3 = ` **`739`** reqs | **`-98.38%`** | `8 × 4 + 3 = ` **`35`** reqs | **`-99.92%`** |
| **12 Hours Active** | `68,400` reqs | `12 × 92 + 3 = ` **`1,107`** reqs | **`-98.38%`** | `12 × 4 + 3 = ` **`51`** reqs | **`-99.93%`** |
| **24 Hours Continuous Active** | `136,800` reqs | `24 × 92 + 3 = ` **`2,211`** reqs | **`-98.38%`** | `24 × 4 + 3 = ` **`99`** reqs | **`-99.93%`** |

### 40.3 Decomposition of Distinct Savings Mechanisms (No Double Counting)
1. **Prefetch, Background & Refresh Cadence (`Ph 7–9`):** Removes `85` cold Sidebar prefetch calls, reduces Heartbeat `20×` (`3m → 60m`) + Web-Lock cross-tab dedupe, reduces Display stats `60×` (`1m → 60m`) while active, eliminates Display & Dashboard unfiltered Realtime reload bursts, eliminates `180s` `AUTH-002` error loop, and separates `1×/day` Organogram cleanly.
2. **Auth & Reference Consolidation (`Ph 10`):** Eliminates intra-request duplicate `profiles`/`floors` reads (`ActorContext`) + Middleware `GET auth/v1/user` (`getClaims()`) + revision-validated `L4` reference tags.
3. **Database Aggregation & Monthly Checkpoints (`Ph 11–12`):** Collapses `15`-page + `5`-page + `1`-page multi-pass table scans (`481/919` GETs in CSV) down to **`1` RPC call** reading compact SQL monthly checkpoints + `<=31d` deltas.
4. **Incremental Sequence Sync & Local L1/L2 Caching (`Ph 13–18`):** Eliminates repeat static asset downloads, eliminates unchanged `?v=` Organogram image fetches, replaces full 30-day Daily Entry sync payloads (`~150–400 KB`) with tiny `since_seq` deltas (`~3–15 KB`), and keeps UI interactions local-first.

*(Note: Do NOT guarantee an aggregate `95.8%` billing Log Ingestion drop before measuring live Supabase Usage Dashboard across a full post-optimization week!)*

---

## 41. Supabase Resource Consumption Model (`Yr 0 → Yr 5` & Scaling Scenarios)

Projected effects across current measured usage (`1.352 GB` Log Ingestion vs `1 GB`, `3.57 GB` Egress vs `5 GB`, `0.039 GB` DB Size vs `500 MB`, `11,882` RT messages vs `2M`, `9` RT peak conn vs `200`, `25` MAU vs `50k`):

| Resource / Scenario | Current Observed |Yr 0 Post-Opt (`15–25` Active Users) | Mod. Growth (`50` Users, `2×` Floors, Yr 1) | High Growth (`120` Users, Yr 3) | Year 5 Maturity (`~335k` Ledger Rows) | Tradeoffs, Overhead & Retention Guardrails |
|---|---|---|---|---|---|---|
| **API Gateway Requests** | `156k–187k`/day *(model)*; `47`/min *(CSV)* | Expected **`O(hundreds–low thousands/day)`** `[ESTIMATED]` | Scales linearly w/ active human ops ONLY (`60m` TV flat!) | Same (near-constant TV/Dash bg!) | Same (`O(1)` checkpoints prevent pagination explosion!) | Without Phase 11–12, Yr 5 `running` tx table (`~250k` rows) would hit `500` pages (`1,500` GETs per Display tick!!). |
| **Log Ingestion (`1 GB` Free Cap)** | **`1.352 GB` (OVER)** | Expected well below `1 GB` cap *(driven down by eliminating `500`-row pages + `60s` TV + `3m` HB + `400/409` retries)* | Manageable w/ SQL RPCs | May evaluate Pro plan telemetry | Same | Exact MB/GB correlation requires post-deploy Studio check (`Sec 36` rule). |
| **Network Egress (`5 GB` Cap)** | **`3.57 GB` (`71.4%`)** | **Sharp drop `[ESTIMATED]`**: raw tx scan payloads (`~2–4 MB/tick`) replaced by `~15–45 KB` SQL aggregates & `~3–15 KB` `seq` deltas | Low (`<1 GB/mo` est.) | Proportional to real PDF/Excel/Sync ops | Flat per-view (`checkpoints`) | Avoid putting `20 MB` unresized portraits on auto-refresh; `?v=` local cache keeps Storage egress low! |
| **Database Size (`500 MB` Cap)** | **`0.039 GB` (`7.8%`)** | **`+~1–2 MB`** (`monthly checkpoints` + `30d` journal) = **`~0.041 GB`** | `~0.055 GB` | `~0.095 GB` | **`~0.14–0.18 GB`** (`~335k` ledger + `~42k` checkpoints `< 6 MB`!) | **Journal Cleanup Mandatory:** Prune `sync_change_journal` rows `> 30 days` automatically so WAL & table stay `< 2 MB`! |
| **DB CPU / Writes / WAL** | `15`-page UUID `Sort`s + `12` HB `PATCH`/20m + `42703/23505` errors | **Net WAL DROP** (`HB writes -95%`, `23505` errors gone); tiny `+1` append journal insert per real business save | Very low | Low (`(floor, item, date)` composite indexes eliminate full scans!) | Sub-`10ms` index scans | Journal INSERT is append-only (`0` row-lock contention!). Lazy checkpoint rebuild avoids write amplification! |
| **Realtime Conns / Msgs** | `9` conn / `11,882` msgs | **`1`–`3` conn idle drop** (`'erp-presence'` retired, `Dash`/`Display` RT removed); keeps `daily-entry:*` only | Drops sharply (`0` broad `postgres_changes` fans) | Healthy headroom under `200` / `2M` | Same | **Avoid switching all KPI updates to global RT** — keeps WAL CPU/msgs tiny! |
| **Auth Requests** | `83` `/user` + `7` `400` in 20m | Eliminates Edge `getUser()` via `getClaims()` + stops `180s` `400` loop | Minimal (`sign-in` / `token` refresh / active checks) | Same | Same | Preserves full security checks. |

---

## 42. Device Storage and Payload Budgets (`5 KBps → Unrestricted`)

Reconciled across [`PHASE_0A` Section 19 & 32](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md):
*(Note: `.next` on disk is a dev build (`5.19 MB` gz incl. `.map`); exact production gzipped chunk sizes await isolated staging `next build` measurement `[ESTIMATED PROD]`.)*

### 42.1 Device Storage Footprint Matrix (`IDB v6 + SW L1`)

| User Profile Scenario | L1 Static SW Cache (`Prod Est.`) | Master + Checkpoints + `30d` Snapshots | Display / Dash Snapshots | Organogram + Images (`23` Active Emp) | **Yr 0 Total** | **Yr 5 Total** *(Checkpoints Cap Growth!)* |
|---|---|---|---|---|---:|---:|
| **Operator (`1–2` Floors Daily Entry, No Org)** | ~`1.5–2.5 MB` | ~`0.4–1.0 MB` (`7d` delta + `30d` view) | `0 MB` | `0 MB` | **~`2–4 MB`** | **~`3–6 MB`** |
| **Supervisor / Report Viewer (`4–16` Floors)** | ~`2.5 MB` | ~`1.5–4.0 MB` | ~`0.3 MB` | ~`1 MB` *(thumbnails)* | **~`5–8 MB`** | **~`12–25 MB`** |
| **Digital Display Device** | ~`2.5 MB` | `0 MB` | ~`0.3 MB` *(stats JSON)* | `~50 KB` JSON + **`5–15 MB`** typ. (`<=150 MB` LRU cap vs `460 MB` worst-case) | **~`8–18 MB`** typ. | **~`10–25 MB`** typ. |
| **Site Admin Full Local** | ~`3.0 MB` | ~`4–6 MB` | ~`1–2 MB` | ~`5–15 MB` | **~`12–25 MB`** | **~`25–60 MB`** |

### 42.2 Network Payload & End-to-End Time Model (`Transfer Time` Separated from `RTT / SQL / Render`)

*Reference rates: `5 KBps` (extreme degradation), `10 KBps` (80 kbps min SLA), `20 KBps` (160 kbps pref SLA), `50 KBps`, `100 KBps`.*

| Flow Scenario | Target Wire Payload (Gzipped) | Pure Wire Transfer @ `5 / 10 / 20 / 50 / 100 KBps` | Expected Additive Latency *(TLS/TCP RTT + Vercel Node + Postgres SQL + UI Parse)* | Acceptance SLA Target (`@ 10–20 KBps`) |
|---|---|---|---|---|
| **Cold PWA First Install** *(First visit ever)* | `~900–1,600 KB` `[ESTIMATED PROD]` | `180–320s` / **`90–160s`** / **`45–80s`** / `18–32s` / `9–16s` | `+1.5–4s` RTT/SQL/hydration | Acceptable **once** per device install (`<= 90s` @ `20 KBps`) |
| **Warm PWA Startup (Cached SW Assets)** | `~10–25 KB` (SSR HTML + props) | `2–5s` / **`1.0–2.5s`** / **`0.5–1.25s`** / `0.2–0.5s` / `0.1–0.25s` | `+0.4–1.0s` Edge/Node/SQL | **Interactive `< 3.5s` @ `10 KBps`** |
| **Daily Entry Initial Full Sync (`1` Floor Checkpoint + `7d`)** | `~25–60 KB` (first sync w/ master) | `5–12s` / **`2.5–6.0s`** / **`1.25–3.0s`** / `0.5–1.2s` / `0.3s` | `+0.5–1.2s` + IDB commit | **First sync `< 8s` @ `10 KBps`** |
| **Daily Entry Warm / Incremental `seq_id` Sync** | **`~2–10 KB`** (`master unchanged`) | `0.4–2s` / **`0.2–1.0s`** / **`0.1–0.5s`** / `<0.2s` / `<0.1s` | `+0.3–0.8s` + Worker stock calc (`<50ms`) | **Warm DE interactive `< 2.5s` @ `10 KBps`!** |
| **Daily Entry Cell Save / Small Batch (`1–5` ops)** | **`~1–3 KB`** (slim RPC JSON) | `0.2–0.6s` / **`0.1–0.3s`** / `0.05–0.15s` / `<0.1s` | Instant `0ms` UI draft; server ACK `+0.3–0.8s` | **Zero UI blocking (`0ms` local feedback)** |
| **Dashboard / Display Hourly Stats Fetch** | **`~10–30 KB`** *(down from `2–4 MB` raw!)* | `2–6s` / **`1–3s`** / **`0.5–1.5s`** / `0.2–0.6s` | `+0.4–1.0s` SQL agg RPC | **Clean background load `< 4s` @ `10 KBps`** |
| **Offline Startup (`/offline` Shell)** | **`0 KB`** | `0s` / `0s` / `0s` | **`~0.15–0.4s`** (local SW + IDB v6 boot) | **`< 1s` offline boot** |

---

## 43. Proposed Database Changes Inventory *(UNEXECUTED DESIGN ONLY)*

*(Zero migrations created or executed during Phase 0B.)*

| # | Proposed Migration / Object | Purpose & Findings Addressed | Security Model | Growth / Write Overhead | Retention / Cleanup | Backfill & Rollback Strategy |
|---|---|---|---|---|---|---|
| **M1** | Apply existing `20261024090000_daily_sheets_req_no.sql` | Adds nullable `req_no TEXT` to `needle_daily_sheets` (`SCHEMA-001`, `ERROR-001`) | Existing table RLS | `0` write overhead (stops `42703` & `23505` storms!) | Permanent | Optional backfill from latest `RECEIVE.req_no`; inspect `schema_migrations` first (`SCHEMA-002`). Reversible (`DROP COLUMN` if unused). |
| **M2** | Composite Ledger Indexes & Redundant Index Cleanup (`Phase 4 / 12`) | Add `CREATE INDEX idx_{nrt,nnt,nit}_floor_item_date ON ... (floor_id, needle_item_id, transaction_date)` for single-item checks & checkpoints; drop duplicate `idx_nds_date_floor_cat` & `idx_system_settings_key` | N/A | Tiny B-tree insert cost (~1%) vs huge scan speedup | Permanent | Safe `DROP INDEX IF EXISTS` rollback. |
| **M3** | RLS, Transfer History & RPC Privilege Hardening (`Phase 6`) | Replace `USING(true)` writes on `5` Daily Entry tables w/ `service_role`; narrow `SELECT` via `auth_can_access_floor_category(floor_id, cat)`; drop `audit_logs` `USING(true)`; `REVOKE EXECUTE` on all `5` transfer RPCs from `PUBLIC, authenticated`; remove `profiles`, `roles`, `designations` from `supabase_realtime` (`RLS-001/002`, `RPC-SEC-001`, `REALTIME-001/003`) | Strict least privilege | Zero runtime cost (`service_role` bypasses RLS cleanly) | Permanent | Test Daily Entry Realtime in staging before production cutover; re-grant previous policy SQL on rollback. |
| **M4** | Revision, Journal & Checkpoint Schema (`Phase 12–13`) | 1) `CREATE SEQUENCE public.erp_change_seq;` <br>2) `public.system_revisions (scope_key PK, revision BIGINT, updated_at)` <br>3) `public.sync_change_journal (seq_id PK, xmin_xid xid8, entity_type, entity_id, op, floor_id, category, business_date, needle_item_id, changed_at)` <br>4) `public.needle_stock_monthly_checkpoints` (`Sec 11.2`) + `AFTER INSERT/UPDATE/DELETE` triggers | **RLS Enabled, `service_role` ONLY** (`0` direct client access!) | `+1` append insert per business write (~`5.5k/mo`); `~650` checkpoint rows/mo (`<1 MB/yr`) | Scheduled cleanup prunes `sync_change_journal` older than `30 days`; checkpoints kept indefinitely | Backfill historical closed months once via batched read-only/admin generator; drop triggers/tables cleanly for full rollback without touching ledger data! |
| **M5** | Privileged Aggregation, Sync & Atomic Write RPCs (`Phase 5, 11–13`) | 1) `rpc_upsert_daily_entry_cell_atomic(...)` / `rpc_upsert_daily_entry_batch_atomic(...)` (`CONCURRENCY-001`: deterministic locks + `>= D` negative check + `expected_updated_at` conflict return) <br>2) `rpc_get_needle_sheet_with_stock(...)` <br>3) `rpc_get_dashboard_and_display_aggregates(...)` <br>4) `rpc_get_monthly_report_aggregates(...)` <br>5) `rpc_get_sync_changes_since(p_floor_ids, p_cats, p_since_seq, p_limit)` | `SECURITY DEFINER`, `SET search_path = public`, **`REVOKE FROM PUBLIC, anon, authenticated; GRANT TO service_role`** | Eliminates `95%` full-table reads & UUID sorts | Code objects | Drop functions + revert TS callers to paginated helpers (`Phase 4`) in 1 commit! |

---

## 44. Proposed File Modification Inventory *(Exact Repository Paths — Zero Files Touched Now)*

### 44.1 Existing Repository Files Scheduled for Update
- **Auth, Middleware & Permissions (`Ph 6, 8, 10`):**
  - `src/middleware.ts` — Return `401` JSON for `/api/*`, evaluate `getClaims()` w/ expiry refresh fallback.
  - `src/lib/auth/index.ts` — Join `roles.active` inside `getCurrentProfile()`, consolidate `ActorContext`, keep `updateLastLogin()` & `updateLastSeen()` (`60m` HB only), add optional `auth_epoch`.
  - `src/lib/permissions/index.ts` — Remove duplicate `profiles` read at `line 14`; skip redundant query cleanly when `ActorContext` supplies role/active state.
  - `src/app/actions/auth.ts` — Integrate logout telemetry cleanup signals cleanly.
- **Core Operational Actions & Transfer Concurrency (`Ph 2–6, 10–13`):**
  - `src/app/actions/daily-entry.ts` — Fix `SUSP-004` (`lines 1628,1643,1653`), fix `DATA-001` (`lines 207,216,386,676,886,1343`) & `PAGINATION-001` (`line 1488`, `.order('id')` `1626–1766`), fix `ERROR-001` (`lines 375,727..1439`), fix `RBAC-002` (`lines 997,1073`), integrate `ActorContext` & atomic upsert / `seq_id` sync RPCs, prune redundant `revalidatePath`s (`API-005`).
  - `src/app/actions/floor-transfers.ts` — Paginate `line 192` fallback (`DATA-001`), prune redundant `revalidatePath`s.
  - `src/app/actions/needle.ts`, `floors.ts`, `floor-locations.ts`, `designations.ts`, `roles.ts`, `employees.ts`, `system-settings.ts` — Fix `needle.ts:14` loop & `:475-476` unchecked errors; bump `system_revisions` / `auth_epoch` & `revalidateTag` cleanly on admin mutations.
- **Reports, Dashboard, Digital Display & Organogram Services (`Ph 4, 6, 8, 9, 11–12`):**
  - `src/lib/reports/daily-report-service.ts`, `monthly-report-service.ts`, `report-utils.ts` — Unify `getDhakaTodayStr()`, fix `PRIV-001` mandatory actor, consolidate queries / wire to L5 SQL RPCs, preserve `excel-*.ts` / `pdf-*.ts` templates cleanly.
  - `src/app/actions/reports.ts` & `src/app/api/reports/{monthly-stock-excel,present-balance-excel,regular-closing-stock-excel,regular-daily-stock-excel,regular-monthly-stock-excel,stock-excel}/route.ts` — Enforce `getActiveApiActor()` (`AUTH-004`), enforce per-category filtering (`RBAC-002`), support authorized JSON Report DTO export for Worker #1 (`Ph 19`).
  - `src/lib/dashboard/dashboard-data-service.ts`, `dashboard-aggregations.ts`, `src/app/actions/dashboard.ts`, `src/app/(protected)/dashboard/page.tsx`, `src/components/dashboard/dashboard-client.tsx` — Fix `REPORT-001` & `DATE-001`, switch to `60m` snapshot poll, hydrate SSR cleanly.
  - `src/lib/digital-display/display-data-service.ts`, `display-settings.ts`, `src/app/api/digital-display/route.ts`, `src/components/digital-display/DisplayRotation.tsx` — Remove `loadOrganogramData` from stats mode, default refresh to `3600s` (`60m`), keep `1s` slides & **zero** operating-hour caps, restore IDB stats snapshot on reload, check `401`/`res.redirected`.
  - `src/app/api/organogram/route.ts`, `src/lib/organogram/server.ts`, `src/components/organogram/organogram-page-client.tsx`, `src/components/digital-display/LeadershipOrganogramScreen.tsx` — Add `org_rev` lightweight check, cache daily (`Asia/Dhaka` date) in IDB + `?v=` private image cache (`Sec 25–26`).
- **Layout, Sidebar, Presence & Client Daily Entry (`Ph 3–4, 7–8, 14–18`):**
  - `src/components/layout/sidebar.tsx` — Add `prefetch={false}` (`API-001`) + wire client-side logout cache/channel cleanup.
  - `src/components/layout/header.tsx` & `app-shell.tsx` — Fix `header.tsx:116` `'live'` bug; coordinate `60m` Web-Lock heartbeat cleanly (`RENDER-001`, `PRESENCE-001`).
  - `src/components/employee-table.tsx` & `employee-detail-client.tsx` — Preserve `last_login_at`/`last_seen_at`, remove live `'erp-presence'` channel dependency if retired (`Sec 22`).
  - `src/app/(protected)/needle/daily-entry/page.tsx`, `regular-needle/daily-entry/page.tsx`, `new-needle/daily-entry/page.tsx`, `idle-needle/daily-entry/page.tsx` — Pass SSR props/revision tokens cleanly (`API-003`).
  - `src/types/index.ts`, `src/components/needle/daily-entry/daily-entry-shell.tsx` — Add `adjustment` fields (`STOCK-001`), remove `line 906` `prev>=0` clamp, reuse SSR props, integrate `UnifiedSyncCoordinator` (`RENDER-002`, `SYNC-001`), handle conflicts & `AUTH_EXPIRED`.
  - `src/lib/offline/daily-entry-db.ts` — Add `adjustment` parity, fix `record_count` & `getAll()` cursor reads, upgrade safely `v5 → v6` (`18` stores, strict `user_id` partitioning).
  - `next.config.ts` & `package.json` — Configure `@serwist/next` (`Ph 17`) & optional Deployment Skew protections cleanly.

### 44.2 Proposed New Files & Potentially Obsolete Files
- **New Infrastructure Files (`Ph 4, 13–20`):**
  - `src/lib/date/dhaka.ts` (`getDhakaTodayStr()` universal helper), `src/lib/supabase/pagination.ts` (single ordered `fetchAllRowsPaginated`).
  - `src/app/api/needle/sync/route.ts` (snapshot + `since_seq` delta endpoint), `src/app/manifest.ts`, `src/app/sw.ts` (`@serwist/next`), `src/app/offline/page.tsx` (static fallback shell), `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`.
  - `src/lib/offline/tab-coordinator.ts` (`Web Locks` + `BroadcastChannel`), `src/lib/offline/sync-manager.ts` (`UnifiedSyncCoordinator` + `heartbeat` coordinator), `src/lib/offline/avatar-cache.ts` (private `?v=` CacheStorage/OPFS), `src/lib/offline/storage-manager.ts`.
  - `src/workers/export.worker.ts` (ExcelJS / multi-floor jsPDF), `src/workers/stock-sync.worker.ts` (IDB stock chain / diffing), `src/components/pwa/update-banner.tsx`.
- **Potentially Obsolete / Retired Files (`Ph 8, 9` — Verify Zero Import Before Deletion):**
  - `src/components/dashboard/use-dashboard-realtime.ts` *(retired by `60m` policy)*, `src/components/digital-display/use-digital-display-realtime.ts` *(retired by `60m` + daily Org policy)*, `src/lib/presence/index.ts` & `src/components/presence/presence-provider.tsx` *(replaced cleanly by lightweight `HourlyHeartbeatCoordinator` without `'erp-presence'` WS)*, unused `demo/` *(keep ignored / outside bundle)*.

---

## 45. Architecture Decision Records (`ADR-01` – `ADR-20`)

| ADR | Problem | Alternatives Considered | Recommended Decision | Key Tradeoff & Verification | Approval |
|---|---|---|---|---|---|
| **`ADR-01`** | Next.js ERP vs Full SPA Rewrite | Full React SPA rewrite vs Keep Next.js 15.5 App Router | **Keep Next.js 15.5 App Router (`Hybrid PWA`)** | Preserves SSR security/RBAC & existing code (`0` rewrite risk); requires strict SW exclusion of RSC/SSR HTML. | Pending |
| **`ADR-02`** | PWA Tooling (`next@15.5`) | `next-pwa` (broken/unmaintained) vs Pure Hand-Rolled SW vs `@serwist/next` | **Serwist (`@serwist/next` Config Mode / Webpack) + Native `manifest.ts`** | Automatic hashed precaching + clean App Router `NetworkOnly` control; verify `--turbopack`/webpack build clean in `Ph 17`. | Pending |
| **`ADR-03`** | Double Auth / RBAC Reads | Custom HMAC MW header vs Cross-req 5m Auth TTL vs `ActorContext` + Edge `getClaims()` | **Unified Request `ActorContext` (`cache()`) + Optional Edge `getClaims()` (Node keeps live `profiles` check)** | Cuts auth/RBAC round-trips cleanly with **zero** stale account revocation risk & zero custom HMAC attack surface! | Pending |
| **`ADR-04`** | Reference Server Caching | Vercel Lambda module global RAM (unreliable) vs Redis (new infra) vs Next `unstable_cache`/tags + Postgres `ref_rev` | **Postgres `system_revisions` + Short `unstable_cache` / `revalidateTag` (`auth` filtered *after* read)** | Zero external Redis cost; never caches permission gates blindly across instances. | Pending |
| **`ADR-05`** | Lifetime Ledger Scans | Daily checkpoints (`1.3M` rows/5y) vs Sliding `30d` baseline vs **Monthly Closing Checkpoints** | **`needle_stock_monthly_checkpoints` (`is_valid` flag) + `<=31d` ledger scan** | Bounded `O(31d)` reads forever with tiny `~7.8k rows/yr` DB storage! | Pending |
| **`ADR-06`** | Historical Analytics Scans | Client downloads raw rows for JS math vs JS multi-pass vs **SQL Aggregation RPCs** | **Privileged Postgres `SECURITY DEFINER` Aggregation RPCs (`service_role` only)** | Shrinks Dashboard/Display JSON from `2–4 MB` down to `15–45 KB`; must pass 100% SQL↔Report parity (`Ph 11`). | Pending |
| **`ADR-07`** | Server-to-Device Delta Sync | `updated_at > T` (misses ties/late commits/deletes) vs Polling full snapshot vs **Sequence + `xid8` Watermark Journal** | **`erp_change_seq` + `sync_change_journal` filtered by `pg_snapshot_xmin()`** | Cannot miss concurrent timestamps or late commits; requires `30d` journal pruning + `resnapshot` fallback. | Pending |
| **`ADR-08`** | Missed Deletions Offline | Soft-delete `tx` tables vs **Journal `DELETE` Tombstones** | **Append `DELETE` tombstones into `sync_change_journal` via triggers** | Leaves transaction ledger schema (`CHECK`/`UNIQUE`) cleanly normalized while guaranteeing offline deletes sync! | Pending |
| **`ADR-09`** | Historical Edit Invalidation | Period locking (REJECTED!) vs TTL-only cache vs **Same-Tx Trigger Invalidates Downstream Checkpoints (`Lazy Rebuild`)** | **Same-Tx `is_valid=false` + Advisory-Locked Lazy Rebuild on Read** | Supports authorized backdated edits/transfers safely without blocking operator saves (`Sec 12`). | Pending |
| **`ADR-10`** | Shared-PC IDB Leakage | Per-user dynamic DB creation vs Blanket logout wipe (loses offline queue!) vs **`v6` User-Keyed Stores inside `mcd_erp_daily_entry_v1`** | **`v6` `${userId}:` partitioning + Queue Quarantine on Logout** | Migrates `v5` `drafts`/`pending_queue` atomically in `onupgradeneeded` with zero data loss (`Sec 30–32`). | Pending |
| **`ADR-11`** | Pending Op Survival | Blind `30s` retry + current `ERROR-001` fire-and-forget vs Strict Sync FSM | **9-State Sync FSM + Queue Segregation + ACK-Only Removal** | Eliminates silent loss on DB errors/network drops (`ERROR-001` fixed!). | Pending |
| **`ADR-12`** | Cell Write Concurrency | Unlocked TS checks vs Optimistic `LWW` vs **Atomic Postgres Upsert RPC + `expected_updated_at` Conflict Detection** | **Atomic RPC (`FOR UPDATE` + future-date negative check + conflict modal)** | Prevents negative future stock & silent overwrites (`CONCURRENCY-001`). | Pending |
| **`ADR-13`** | Multi-Tab Duplication | `SharedWorker` (unsupported on Android Chrome!) vs Uncoordinated tabs vs **`Web Locks` + `BroadcastChannel`** | **`navigator.locks` (`+ IDB lease` fallback) + `BroadcastChannel`** | Works across 100% of target desktop & mobile browsers cleanly (`Sec 38`). | Pending |
| **`ADR-14`** | Realtime Scope | Keep 4 unfiltered RT channels vs Remove all RT vs **Keep Scoped `daily-entry:{floor}:{cat}` ONLY** | **Scoped Daily Entry Signal Only (`Dash` & `Display` RT retired!)** | Eliminates RT broadcast storms on Wallboards/Dashboards while keeping live collaborative Daily Entry fast! | Pending |
| **`ADR-15`** | Background Refresh Policy | Old `3m` HB / `60s` TV / RT Dash vs Scheduled TV hours (`Rejected!`) vs **60m HB / 60m Dash / 60m Display (Unrestricted Hours)** | **Strict `60m` (`3,600s`) Active Refresh + Web Lock Dedup (`4.1` & `4.2`)** | Respects `100%` of owner requirements with `~95–98%` cadence savings alone. | **Approved Policy (`4.1–4.2`)** |
| **`ADR-16`** | Organogram Refresh | Bundled inside hourly Display stats vs Realtime vs **Independent Business-Date Daily / Manual Cache** | **Separate `/api/organogram` cached per `(userId, dhakaDate)` (`4.3`)** | Reused across same-day restarts; excludes `profiles`/`roles` from hourly TV ticks. | **Approved Policy (`4.3`)** |
| **`ADR-17`** | Report Generation | All-Server Excel vs Rewrite PDF vs **Server DTO + Dedicated Worker ExcelJS/Batch jsPDF** | **Dedicated Export Worker (`#1`) Fed by Validated Server DTOs (`Sec 29`)** | Frees mobile UI thread & Vercel CPU cleanly without altering report pixels/formulas. | Pending (`Benchmark Gzip`) |
| **`ADR-18`** | Service Worker Security | Library `defaultCache` vs Aggressive SW HTML caching vs **Strict Allowlist Static-Only + Private `?v=` Images** | **CacheOnly Hashed Assets + `/offline`; `NetworkOnly` Auth/HTML/RSC/POST** | Eliminates cross-user SSR/RSC privilege caching cleanly (`PWA-SEC-001`). | Pending |
| **`ADR-19`** | Offline Auth Startup | Online-always (`0h`) vs Unlimited offline vs **Hybrid Tiered Grace Policy (`Online Mandatory` Admin/Transfers)** | **Recommended Hybrid (`Sec 33`): Configurable Grace on Cached DE/TV + Mandatory Server Auth on Commits** | Needs owner pick on exact grace duration (`Decision #1`). | Pending (`Decision #1`) |
| **`ADR-20`** | App Updates & Skew | Unconditional `skipWaiting()` vs Hard maintenance lock vs **Queue-Gated `waiting` Update Prompt** | **Defer Activation Until `pending_queue === 0` + Idle Input (`Sec 36`)** | Zero dropped sync queues & zero broken Server Action hashes (`UPDATE-001`). | Pending |

---

## 46. Final Consolidated Implementation Roadmap (`21` Sequential Phases)

Reconciling all prior audit phase labels (`1A–1G`, `S1–S5`, `PWA Found. 1–15`) into **one authoritative numbered implementation sequence (`Phase 1`–`Phase 21`)**. Each phase is self-contained, reviewable, and gated on owner approval:

| Phase | Title & Scope | Findings Addressed | Prereqs | Primary Files / DB Touched | Key Implementation Steps & Preserved Behavior | Verification & Acceptance Gate | Risk / Benefit / Rollback |
|---|---|---|---|---|---|---|---|
| **1** | **Read-Only Live Production SQL & Build Verification** | `RLS-001/002`, `RPC-SEC-001`, `SCHEMA-002`, `CONCURRENCY-001`, `BL-084` | None | **0 changes** *(SQL Editor + staging `next build` inspect)* | Run `Phase 0D Sec 43` + `Phase 0C Sec 44` read-only SQL queries + isolated staging `next build` bundle/HAR check. | 100% live policy, RPC grant, duplicate-row, negative-balance, & prod bundle metrics documented. | **Zero Risk** / Clears all verification blockers |
| **2** | **Verified Schema Mismatch & Legacy Table Fixes** | `SCHEMA-001`, `SCHEMA-002` check, `SUSP-004`, cleanup of verified `SCHEMA-003` | Ph 1 (`schema_migrations`) | `20261024090000_daily_sheets_req_no.sql` (apply), `daily-entry.ts:1628,1643,1653` (+ dead `42703` checks) | Apply nullable `req_no` on `needle_daily_sheets`; fix legacy `needle_*_floor_assignments` names in `getOfflineStockHistorySyncAction`. Preserve existing tx `req_no`. | `0` HTTP `400/42703`, `0` `23505`, `0` HTTP `404` on offline sync; Daily Report `createdByName` accurate (`REG-DATA-06,08,09`). | **Low** / Stops `400/409` retries + fixes `1724` / Revert col if empty |
| **3** | **False-Success Prevention & Error Handling Hardening** | `ERROR-001`, `SYNC-001` basic permanent guard | Ph 2 | `daily-entry.ts` (`375, 727–1439`), `needle.ts:475`, `daily-entry-shell.tsx` | Inspect `{ error }` on all `14+3` DB writes; stop masking errors at `375`; surface IDB failures; only dequeue confirmed items. | Simulated SQL failure leaves op inside `pending_queue` + shows user error toast (`REG-SYNC-05,06`). | **Low** / Eliminates silent queue/save loss / Code revert |
| **4** | **Deterministic Pagination, Stock & Timezone Parity** | `DATA-001`, `PAGINATION-001`, `STOCK-001`, `REPORT-001`, `DATE-001`, `PRICE-001` | Ph 2 | `daily-entry.ts`, `needle.ts`, `floor-transfers.ts`, `reports/*`, `dashboard/*`, `daily-entry-db.ts:1716`, `daily-entry-shell.tsx`, new `lib/date/dhaka.ts`, `lib/supabase/pagination.ts` | Paginate all tx/assign queries (`ORDER BY id`); fix `needle.ts:14`; add `adjustment` math & remove `prev>=0` clamp (`906`); unify `getDhakaTodayStr()`; align Dashboard 12m trend. | `100%` parity across `999/1000/1001` seeded floor tests, Dhaka `00:15` boundary, & adjustment fixtures (`REG-DATA-01..05,10`). | **Low–Med** / Prevents imminent `FL-I` truncation & calc drift / Code revert |
| **5** | **Atomic Daily Entry Concurrency & Future-Stock RPCs** | `CONCURRENCY-001` | Ph 1, 3, 4 | Migration (`M5` upsert cell/batch RPCs), `daily-entry.ts`, `conflict-resolution-modal.tsx` | Validate cumulative stock across `[D .. MAX(date)]` under item-floor row locks + `expected_updated_at` conflict detection (`Sec 19`). Preserve transfers (`FOR UPDATE`) & `client_operation_id`. | Concurrent `ISSUE` race & backdated negative reduction blocked cleanly; conflict modal fires cleanly (`REG-SYNC-02,03`). | **Med** / Stops double-spend & lost updates / Revert TS to paginated helper |
| **6** | **Security, RLS, RPC & Route Authz Remediation** | `RLS-001`, `RLS-002`, `RPC-SEC-001`, `REALTIME-003`, `AUTH-004`, `RBAC-002`, `PRIV-001` | Ph 1 (`pg_policies`), Ph 2 | `M3` SQL migration, `/api/reports/*/route.ts`, `daily-entry.ts:997,1073`, `reports/*-service.ts` | Switch report routes to `getActiveApiActor()`; filter bulk `?categories=`; add `canAccessCategory()` on req-no actions; require `actor`; revoke client writes/RPC exec & scope tx `SELECT` RLS (verify Daily Entry RT!). | Direct JWT PostgREST writes & `/rpc/*` calls return `401/403`; unauthorized category exports & disabled accounts blocked (`REG-SEC-01..09`). | **Low–Med** / Closes `P0` DB & report authz gaps / Revert policy SQL |
| **7** | **Quick Win: Eliminate Sidebar Prefetch Fan-Out** | `API-001` | None *(Independent early win!)* | `src/components/layout/sidebar.tsx` | Add `prefetch={false}` cleanly across Sidebar `<Link>` items; verify no route visual/UI regression. | Cold `/dashboard` load triggers `0` speculative `_rsc` prefetch calls (`-85` immediate calls! `REG-PERF-01`). | **Very Low** / Huge immediate cold startup & bandwidth cut / 1-line revert |
| **8** | **Hourly Heartbeat, Dashboard & Display Polling + RT Pruning** | `HEARTBEAT-001`, `PRESENCE-001`, `RENDER-001`, `POLL-001`, `DISPLAY-001`, `REALTIME-001`, `REALTIME-002`, `AUTH-002`, `CLIENT-001` | Ph 6 (`M3` `profiles` RT drop) | `middleware.ts` (`401` on `/api/*`), `app-shell.tsx`, `header.tsx:116`, `presence-provider.tsx` (replace w/ `60m` HB), `dashboard-client.tsx`, `DisplayRotation.tsx`, `display-settings.ts`, `employee-*` | Set heartbeat, Dashboard, & active Display stats cleanly to **`60m` (`3,600s`, NO operating-hour limits!)**; handle `/api/*` `401`; drop `'erp-presence'`, `useDashboardRealtime`, & `useDigitalDisplayRealtime`; keep `1s` slides & manual/filter refresh. | TV polls `1×/hr` while open (`-98.38%`), HB runs `1×/hr` on `401`-safe timer, `0` RT full reloads (`REG-BG-01..09`). | **Low** / Biggest API & Log Ingestion cut right away / Config/code revert |
| **9** | **Independent Daily / Manual Organogram Split** | `ORGANOGRAM-CACHE-001` | Ph 8 | `display-data-service.ts`, `api/organogram/route.ts`, `DisplayRotation.tsx`, `LeadershipOrganogramScreen.tsx`, `organogram-page-client.tsx` | Remove `loadOrganogramData` from `?mode=stats`; add `org_rev` 304/unchanged fast path & business-date (`Asia/Dhaka`) cache eligibility + manual Refresh button (`Sec 25`). | Hourly TV stats emit `0` `roles`/`profiles` queries; same-day reload reuses cached Organogram (`REG-BG-04..07`). | **Low** / Eliminates repeat Organogram & image loads / Code revert |
| **10** | **Auth, RBAC & Reference Data Request Consolidation** | `AUTH-001`, `RBAC-001`, `CACHE-001` (Server) | Ph 6, 7 | `middleware.ts` (`getClaims()`), `lib/auth/index.ts`, `lib/permissions/index.ts`, `daily-entry.ts:99`, `floors/needle/settings` actions | Join `roles.active` in `getCurrentProfile()`; unify `ActorContext`; evaluate Edge `getClaims()` w/ refresh fallback; add `system_revisions`-tagged `L4` ref cache filtered post-read by `actor`. | Middleware executes `0` network `getUser()` on valid JWT; intra-req `profiles`/`floors` duplicates drop to `0` (`REG-CACHE-01,05`). | **Low–Med** / ~`50–70%` auth/ref DB reduction / Flag toggle `getClaims()` |
| **11** | **Consolidated SQL Aggregation & Single Report Services** | `API-002`, `API-004`, `API-005` | Ph 4, 6, 10 | `M5` aggregation RPCs, `daily-report-service.ts`, `monthly-report-service.ts`, `dashboard-data-service.ts`, `display-data-service.ts`, `reports.ts` | Move `getBatchDaily`, `getBatchMonthly`, `preloadedTransactions`, `transfers` to single-pass SQL RPCs; prune redundant `revalidatePath` calls; preserve exact Excel/PDF UI. | Dashboard/Display stats cycle drops from `~88–92` queries to **`~4`** (`0` `limit=500` UUID sorts!); Reports match `Ph 4` baseline `100%` (`REG-DATA-10`, `REG-PERF-05`). | **Med** / Eliminates `52.34%` tx scan storm & `3.57 GB` egress / Revert to TS aggregator |
| **12** | **Historical Stock Checkpoints & Change Invalidation** | `API-002` (multi-year `O(31d)` scale), `REQ-OPT-001` | Ph 4, 5, 11 | `M4` SQL migration (`needle_stock_monthly_checkpoints`, `erp_change_seq`, `sync_change_journal`, triggers) + backfill + `M5` checkpoint reads | Build monthly closing checkpoints + same-tx invalidation triggers (`UPSERT` / `DELETE` tombstones / dual-floor transfer triggers) + advisory-locked lazy rebuild (`Sec 11–12`). | Backdated edit (`<=`/`>` `7d`) & transfer delete invalidate downstream checkpoints cleanly & recompute parity `100%` (`REG-CACHE-04`, `REG-DATA-02,07`). | **Med–High** / Caps ledger reads to `<=31d` forever / Disable checkpoint read path cleanly |
| **13** | **Incremental `since_seq` Synchronization Protocol** | `BANDWIDTH-001`, `API-003`, `REALTIME-003` fallback | Ph 12 | `M5` `rpc_get_sync_changes_since`, new `/api/needle/sync/route.ts`, `page.tsx` DE routes | Implement `REPEATABLE READ` initial snapshot (`checkpoints + ~7d window + watermark_seq`) & bounded `since_seq` delta w/ `pg_snapshot_xmin` + tombstones + SSR prop hydration (`Sec 14–17`). | Warm DE payload `~2–10 KB`; missed deletions/edits `>7d` caught cleanly without timestamp gaps (`REG-SYNC-07,08,09`). | **Med–High** / Enables `10–20 KBps` wire efficiency / Fallback to Ph 11 full sheet RPC |
| **14** | **User-Isolated IndexedDB `v6`, Avatar Cache & Tab Coordinator** | `CACHE-SEC-001`, `STORAGE-001`, `SESSION-001` prep, client `CLIENT-001` | Ph 3, 4, 13 | `daily-entry-db.ts` (`v6`), new `tab-coordinator.ts`, `avatar-cache.ts`, `sidebar.tsx` logout wrapper | Upgrade `mcd_erp_daily_entry_v1` `v5 -> v6` (`18` user-keyed stores, cursor reads, atomic `drafts`/`pending_queue` preservation); add `Web Locks` + `BroadcastChannel`; add logout cleanup & `?v=` private image cache. | `v5` queues survive `100%`; User B sees `0` User A caches; multi-tab heartbeat = `1×/hr/device` (`REG-SEC-10`, `REG-PWA-05,09`). | **Med** / Fixes shared-device isolation & tab multiplication / Keep `v5` reader compat notes |
| **15** | **Unified Synchronization Manager** | `RENDER-002`, `SYNC-001`, `SESSION-001` | Ph 3, 5, 13, 14 | New `sync-manager.ts`, `daily-entry-shell.tsx` | Replace scattered listeners & `30s` retry loop with 9-state FSM, exponential backoff, `401` queue pause/quarantine, conflict modal handling, & Web-Lock mutex (`Sec 18`). | Zero duplicate drains on `focus`+`online`; ambiguous timeouts retry safely w/ same UUID; `0` lost ops (`REG-SYNC-01..06`). | **Med** / Production-grade offline sync reliability / Revert shell hooks |
| **16** | **Web App Manifest & Installability Icons** | `PWA-001` | Ph 6, 14, 15 | `src/app/manifest.ts`, `public/icons/icon-{192,512,maskable}.png` | Create `App Router` `manifest.ts` (`display: 'standalone'`, theme `#...`, start URL) & optimized PNG icons. | Passes Chrome/Edge/Android installability audit & iOS Home Screen launch (`REG-PWA-01`). | **Low** / Installable desktop & mobile ERP / Delete manifest |
| **17** | **Service Worker & Strict Security Asset Caching** | `SW-001`, `PWA-SEC-001`, `BANDWIDTH-001` (static) | Ph 14, 16 | `package.json` (`@serwist/next`), `next.config.ts`, `src/app/sw.ts` | Precache hashed `/_next/static/*`, icons, `/offline` shell ONLY; enforce strict `NetworkOnly` on auth, `/(protected)/*` HTML, `?_rsc=`, `/api/*`, & Server Action `POST`s (`Sec 34`). | Warm static load transfer = `0 KB`; audit confirms `0` cached SSR/RSC/auth tokens (`REG-PWA-02,08`). | **Med** / Fast warm boot & offline asset core / Unregister SW (`kill-switch`) |
| **18** | **Safe Offline Application Startup &Grace Enforcement** | `PWA-002`, `OFFLINE-002` | Ph 13–17 | `src/app/offline/page.tsx`, `DailyEntryShell` / `DisplayRotation` / `Organogram` / `Dashboard` offline loaders | Implement `/offline` shell routing authorized cached users (within approved grace window `Decision #1`) into cached IDB Daily Entry, Display stats (`1s` slides!), & Daily Organogram (`Sec 33, 35`). | App opens cleanly offline after device restart into Daily Entry/Display without Next.js network crash (`REG-PWA-02,03,04`). | **Med** / Full offline resilience / Redirect `/offline` to online prompt |
| **19** | **Dedicated Web Workers & Client Report Offload** | `WORKER-001` | Ph 11, 14 | `src/workers/{export,stock-sync}.worker.ts`, `reports/*`, `api/reports/*` (gzip DTO), `daily-entry-db.ts` | Move 30d stock IDB loops to Worker #2; move batch `jsPDF` & optional DTO-backed `ExcelJS` workbook builds to Worker #1 (`Sec 29`). Benchmark gzipped DTO vs `.xlsx`! | Long Tasks (`>50ms`) eliminated on mobile PDF & IDB calc; Excel byte-for-byte structure preserved (`REG-PERF-10,11`, `REG-DATA-10`). | **Low–Med** / Low-end Android responsiveness & Vercel CPU drop / Toggle client vs server Excel |
| **20** | **Storage Diagnostics, Safe Updates & Optional Hardware** | `STORAGE-002`, `UPDATE-001`, `HARDWARE-001` | Ph 14–19 | `src/components/pwa/update-banner.tsx`, `storage-manager.ts`, `DisplayRotation.tsx` (optional `WakeLock`) | Add `waiting` SW update toast gated on `pending_queue === 0` (`Sec 36`), optional Settings Storage Status drawer (`Decision #7`), guarded `persist()`, & Display `WakeLock` (`Decision #9`). | Deploy build skew never drops pending ops or dirty cells; `Storage` drawer never clears pending queues (`REG-PWA-06,07`). | **Low** / Clean zero-loss deploy updates / Disable banner/WakeLock |
| **21** | **Full End-to-End Staging Security, PWA & `10–20 KBps` Verification** | All (`BL-075`–`BL-120` Targets) | Ph 1–20 | Staging suite only (**0 repo runtime bloat**) | Execute complete `Section 48` Master Regression Test Plan under Chromium/Android/iOS, shared-PC, Vercel skew, & `10–20 KBps` DevTools throttling before production rollout. | `100%` pass on `REG-DATA`, `REG-SEC`, `REG-SYNC`, `REG-CACHE`, `REG-BG`, `REG-PWA`, `REG-PERF` gates! | **Zero Risk** / Final Production Sign-Off Gate |

---

## 47. Implementation Dependency Graph

```mermaid
flowchart LR
    P1["Ph 1: Live SQL & Prod Build Inspect"] --> P2["Ph 2: SCHEMA-001 & SUSP-004"]
    P1 --> P6["Ph 6: Security, RLS & RPC Fixes"]
    P2 --> P3["Ph 3: ERROR-001 Write Checks"]
    P3 --> P4["Ph 4: DATA-001, STOCK-001, DATE-001"]
    P4 --> P5["Ph 5: CONCURRENCY-001 Atomic RPCs"]

    P7["Ph 7: Sidebar prefetch=false (Early Win!)"] --> P10["Ph 10: ActorContext & Edge getClaims()"]
    P6 --> P8["Ph 8: 60m HB / 60m Dash & Display + RT Drop"]
    P8 --> P9["Ph 9: Daily/Manual Organogram Split"]
    P6 --> P10
    P4 --> P11["Ph 11: SQL Aggregations & Reports"]
    P10 --> P11
    P5 --> P12["Ph 12: Monthly Checkpoints & Triggers"]
    P11 --> P12
    P12 --> P13["Ph 13: Incremental seq_id Sync"]

    P3 --> P14["Ph 14: IDB v6 Isolation & Web Locks"]
    P13 --> P14
    P5 --> P15["Ph 15: Unified SyncManager FSM"]
    P14 --> P15
    P15 --> P16["Ph 16: Web App Manifest"]
    P16 --> P17["Ph 17: Serwist SW & Security Rules"]
    P17 --> P18["Ph 18: Offline /offline Shell & Grace"]
    P11 --> P19["Ph 19: Export & Stock Web Workers"]
    P14 --> P19
    P18 --> P20["Ph 20: Update Deferral & Storage UI"]
    P19 --> P20
    P20 --> P21["Ph 21: Master 10-20 KBps & Security QA"]
```

---

## 48. Master Regression Test Plan *(Staging Verification Gates)*

| Domain & ID | Preconditions & Environment | Execution Steps | Expected Result & Measurable Acceptance Criteria | Owner Phase |
|---|---|---|---|---|
| **`REG-DATA-01..04`** (`Formula & TZ Parity`) | Staging w/ `OPENING`, `RECEIVE`, `ISSUE`, `TRANSFER_*`, `ADJUSTMENT_*` across `00:15 Asia/Dhaka` (`18:15Z` prev UTC) & month rollover | Compare SQL ledger sum vs Daily Entry Server vs React UI vs IDB Worker vs Daily/Monthly Report & Dashboard trend. | Difference across all quantities = **`0` (`STOCK-001`, `DATE-001`, `REPORT-001` fixed)**. | Ph 4, 11, 12 |
| **`REG-DATA-05..07`** (`>1k Rows & Backdated Edits`) | Seed `1,001`–`2,505` rows on `FL-I` (`max_rows=1000`); create closed-month checkpoints | 1) Load DE `FL-I`; 2) Edit `45`-day-old `RECEIVE` down cleanly; 3) Cancel historical transfer. | Zero `1,000`-row truncation; affected monthly checkpoints invalidated & rebuilt identically (`closing_qty` exact). | Ph 4, 12 |
| **`REG-DATA-08..10`** (`SCHEMA-001` & Report Parity) | Clean staging post-`20261024090000`; `Excel`/`PDF` templates | Open DE sheet, update sheet/row `req_no`, run offline sync (`1724`), export single & batch Daily/Monthly Excel + PDF. | Zero `400/42703` & `409/23505`; `createdByName` accurate; visual Excel sheet names/formulas & PDF layouts pixel-identical. | Ph 2, 11, 19 |
| **`REG-SEC-01..06`** (`Auth, State & RBAC`) | Accounts: `active`, `disabled`, `pending_activation`, `deleted_at != null`, `RUNNING`-only, `FL-A`-only | Hit all `6` `/api/reports/*` routes (`?categories=NEW,IDLE`), req-no actions, `/api/digital-display`, `/api/organogram`, Server Actions. | `disabled`/`deleted` get `401` JSON (`0` `307` API HTML leaks); unauthorized category/floor receives `403`/excluded (`AUTH-004`, `RBAC-002` fixed). | Ph 6, 8 |
| **`REG-SEC-07..10`** (`RLS, RPC, RT & IDB Isolation`) | User A (`FL-A`) JWT & User B (`FL-B`) on shared Chrome workstation | Attempt direct PostgREST `INSERT/SELECT` on tx/`audit_logs`, call `/rpc/transfer_*`, open RT on `FL-B`, User A logs out w/ `1` pending op -> User B opens app. | PostgREST mutations & `/rpc/*` return `401/403`; User A's read/avatar caches purged; pending op quarantined safely & invisible to User B. | Ph 6, 14 |
| **`REG-SYNC-01..07`** (`Concurrency, Drops & Deletions`) | 2 concurrent tabs/devices + Chromium offline / throttled packet drop | Trigger dual `ISSUE` exceeding stock; disconnect mid-RPC timeout; delete historical tx & edit backdated transfer while Device 2 offline; reconnect. | Overspend blocked cleanly; timeout retries w/ same `client_operation_id` (`0` duplicates); Device 2 applies `DELETE` tombstone via `since_seq` cleanly. | Ph 5, 13, 15 |
| **`REG-CACHE-01..06`** (`Revisions & Web Locks`) | Multiple open browser tabs (`3` tabs) + Master Price/Floor edit | Trigger Admin floor assignment edit; test `60m` heartbeat & `focus`+`online` drain across 3 tabs. | `ref_rev` invalidates stale `L4` & IDB caches immediately; `3` tabs emit only **`1` heartbeat/hr** and `1` queue drain call (`0` overlap). | Ph 10, 14, 15 |
| **`REG-BG-01..09`** (`60m Policy, TV Unscheduled, Daily Org`) | Mounted Dashboard, Digital Display (tested across daytime AND late night!), Organogram, expired session tab | Leave open `2.5` hours; save `FL-A` transaction; test expired cookie tab; reload Display same day vs simulated next Dhaka day. | **0** heartbeat calls under `60m`; **0** `AUTH-002` repeating loops; Dashboard/Display poll **`1×/60m`** regardless of clock hour (`0` tx RT reloads!); `1s` slides unbroken; **0** Organogram DB/image downloads on hourly TV ticks or same-day restarts! | Ph 8, 9 |
| **`REG-PWA-01..09`** (`Install, Offline, Updates, Memory`) | Win Edge/Chrome, Android Chrome (`3 GB RAM`), iOS Safari + Vercel Deploy v1->v2 | Install PWA; close & open offline within grace & expired grace; deploy v2 while `pending_queue > 0`; measure `v5->v6` IDB migration & Android heap. | Standalone launch passes; offline boots `/offline` -> Daily Entry/Display; v2 SW waits cleanly (`pending_queue=0` gate); `v5` ops preserved `100%`; `storage.estimate()` healthy. | Ph 14, 16–20 |
| **`REG-PERF-01..11`** (`10–20 KBps`, Bundles & Egress`) | Production `next build && next start` + Playwright / Chrome DevTools (`10 KBps` & `20 KBps`, `200ms` RTT) | Measure HAR bytes & TTFB/LCP/TTI for Cold install, Warm startup, Warm DE `7d` delta, `ExcelJS` DTO gzip vs `.xlsx` binary, and Dashboard RPC. | **Targets:** Warm DE `< 2–3.5s` @ `10 KBps`, wire delta `< 15 KB`, `0` Sidebar cold prefetches, `Excel` DTO size regression explicitly checked! | Ph 1, 7, 13, 17–21 |

---

## 49. Updated Master Baseline Metrics (`BL-101` – `BL-120`)

Preserving **`BL-001` through `BL-100`** unchanged (`Ph 0 / 0.1 / 0D / 0C / 0A`, noting `BL-093` and `BL-074` were explicitly refined cleanly by Owner Sections `4.1–4.2`), Phase 0B adds architecture verification targets `BL-101`–`BL-120`:

| Metric ID | Architecture Metric | Current Baseline (`Verified`) | Target (`Post-Arch Implementation`) | Evidence / Baseline Class | Confidence | Verification Method (`Phase 21`) |
|---|---|---|---|---|---|---|
| **`BL-101`** | Historical ledger rows scanned per stock sheet / dashboard load | Up to **`693`** (`DE` unpag.) / **`9,886`** × `3–4` passes (`Dash`/`TV`) | **`<= 31` days** since valid monthly checkpoint (`O(1)` mo scan) | `MEASURED` (`Phase 0D`) / `CALCULATED` | **High** | `EXPLAIN ANALYZE` on staging checkpoint RPCs |
| **`BL-102`** | Historical checkpoint lookup cost | N/A *(None exists)* | **`1`** indexed read per `(floor, cat, month)` | `UNAVAILABLE` (New SQL) | **High** (Spec) | SQL timing (`< 5ms`) |
| **`BL-103`** | Server monthly checkpoint storage (`Yr 0 → Yr 5`) | **`0` MB** | **`~0.5–1.0 MB/yr`** (`~5–6 MB` cumulative @ Yr 5) | `CALCULATED` (`~650–708` rows/mo) | **High** | `pg_total_relation_size()` |
| **`BL-104`** | Historical edit invalidation write scope | Uncoordinated (`BL-055`) | **`1`–`N_months`** (`is_valid=false` flags in tx + lazy rebuild) | `STATIC TRACE` | **High** | Historical edit test (`REG-DATA-07`) |
| **`BL-105`** | Incremental sync wire payload (`Warm DE`) | **`~150–400 KB`** (`30d` full sync blocked by `SCHEMA-001`) | **`~2–15 KB`** gzipped (`since_seq` `7d` delta) | `ESTIMATED` (`UNAVAILABLE` live) | **Med** | Staging Chrome DevTools HAR (`REG-PERF`) |
| **`BL-106`** | Change journal (`sync_change_journal`) storage (`30d` TTL) | **`0` MB** | **`< 2 MB`** rolling steady-state (`~5.5k` rows/`30d`) | `CALCULATED` (`~185` tx/d) | **High** | `pg_total_relation_size()` after prune |
| **`BL-107`** | Sync cursor expiry (`resnapshot_required`) rate | N/A | **`< 1%`** of sessions (devices offline `> 30d` only) | Architectural target | **High** | Client telemetry check |
| **`BL-108`** | Daily Entry warm startup Supabase requests | **`36–42`** (`API-003` + SSR) | **`0–5`** (`0` if clean IDB delta cached; `<=5` w/ sync check) | `CALCULATED` | **High** | Staging server/DB request trace |
| **`BL-109`** | Daily Entry batch save Supabase requests | **`~10–14+`** (`req_no` `400/409` retries) | **`~3–4`** (`Auth + Actor + 1 atomic batch RPC`) | `CALCULATED` | **High** | Request counter (`REG-SYNC`) |
| **`BL-110`** | Dashboard hourly request budget (`1` tab, `8h`) | **`~704`** poll/init + **`88 × RT bursts` + focus** | `1 init + 7 hourly = ` **`8 × ~4 = ~32`** total Reqs/`8h`! | `CALCULATED` | **High** | Idle Dashboard log count (`REG-BG-02`) |
| **`BL-111`** | Digital Display hourly stats budget (`1` TV, `12h` active / **unscheduled**) | **`68,400`** (`60s × 95` + RT reloads) | `12 × 92 = 1,104` (Ph 8) → **`12 × ~4 = ~48`** stats Reqs (`Ph 11–12`)! | `CALCULATED` | **High** | `Display` trace (`REG-BG-03`) |
| **`BL-112`** | Organogram daily Supabase request budget | **`~720+`/day** (inside Display `60s`) | **`1` startup cycle/Dhaka-day (`~3–5` Reqs + `0` if `?known_org_rev`)** | `CALCULATED` | **High** | `Display` + `/organogram` trace (`REG-BG-04..07`) |
| **`BL-113`** | Hourly heartbeat budget per device (`2` tabs) | **`120` req/hr** (`+ 40` `400`s if stale!) | **`2–3` req/hr/device** (`60m` Web Lock, `0` `400` loop!) | `MEASURED` baseline / `CALC.` target | **High** | `supabase_logs` 1h trace (`REG-BG-01`) |
| **`BL-114`** | Master-data validation check (`ref_rev`) | **`~12–36`** uncached queries (`API-003`/reports) | **`1` tiny `ref_rev` check** (`0` full download if unchanged) | `CALCULATED` | **High** | `/api/needle/sync` trace |
| **`BL-115`** | Report generation Supabase requests (`Daily`/`Monthly`/`Studio`) | **`15–66`** multi-pass `limit=500` scans | **`~3–4`** (On-demand `Actor` + SQL checkpoint RPC) | `CALCULATED` | **High** | Report action trace (`REG-DATA-10`) |
| **`BL-116`** | Local cache hit ratio (Static + Org `?v=` + Warm DE) | **`0%`** SW / `0%` Org persistent | Target **`> 90–95%`** on warm navigation & repeat TV/DE visits | Architectural target | **Med** | DevTools Cache/Network HIT inspection |
| **`BL-117`** | Server L4 reference cache hit ratio (`floors`/`settings`/`items`) | **`0%`** (`CACHE-001`) | Target **`> 95%`** across `ref_rev` lifetimes | `STATIC` baseline / target | **Med** | Staging cache hit counter |
| **`BL-118`** | Estimated Vercel Serverless CPU & execution reduction | Baseline (`SSR + 85 prefetches + ExcelJS + 3× JS loops`) | **Substantial expected reduction `[UNVERIFIED LIVE]`** (ExcelJS Worker + `-85` prefetches + `-98%` Display + SQL agg!) | `QUALITATIVE / PROJECTED` | **Med** | Vercel Analytics Usage comparison post-deploy |
| **`BL-119`** | Estimated Supabase API & Quota Impact (`1.352 GB` Log / `3.57 GB` Egress) | `1.352 GB` Log Ingestion (`135.2%`), `3.57 GB` Egress (`71.4%`) | **Projected return cleanly below `1 GB` Log & low Egress `[NOT GUARANTEED BEFORE MEASUREMENT]`** | `PROJECTED` | **Med** | Live Billing Dashboard `7–30d` post-cutover |
| **`BL-120`** | Pre-PWA Integrity & Security Blocker Completion | **`0 / 18`** remediated (`Ph 1–6` open) | **`18 / 18` (`100%`) verified** prior to `Ph 17` SW activation | `STATIC + MEASURED` | **High** | Security & Parity sign-off (`Ph 6`) |

---

## 50. Final Owner Decision Matrix *(ONLY Genuinely Unresolved Choices)*

*(Already approved mandates — hourly heartbeat, hourly Dashboard, hourly Display statistics with NO operating-hour restrictions, once-daily/manual Organogram, ~7-day sync preserving unrestricted historical editing, `10–20 KBps` Daily Entry, & full UI/feature preservation — are NOT re-asked.)*

| # | Unresolved Decision | Options | Recommended Default | Benefits / Risks | Implementation Impact | Blocks Which Phase? |
|---:|---|---|---|---|---|---|
| **1** | **Offline Authorization Grace Period (`Sec 33`)** | **A)** Online always (`0h`) <br>**B)** Hybrid Tiered w/ **`12h` shift grace** <br>**C)** Hybrid w/ **`24h` grace** | **Option B (`12h` Hybrid Tiered Grace)** — Daily Entry/Display/Org cached offline (`12h`); Admin/Transfers strictly online! | Balances factory shift outages vs lost-device exposure; server STILL validates all commits! | Minimal (`config env / meta field`) | **Blocks Phase 18** |
| **2** | **Offline Cached Report Exports (`Sec 28, 33`)** | **A)** Official exports Online-Only <br>**B)** Allow exporting cached IDB range w/ mandatory **`"OFFLINE CACHED SNAPSHOT"`** watermark | **Option A (Online Mandatory for Official Sheets)** *(or B w/ clear watermark)* | Eliminates risk of printing/signing stale offline accounting figures (`A`); `B` aids emergencies. | Medium (`export guard`) | **Blocks Phase 19–20** |
| **3** | **Simultaneous Cell Edit Conflict Rule (`Sec 19`)** | **A)** Interactive Conflict Modal (`expected_updated_at` check — `Keep Mine / Accept Server`) <br>**B)** Silent Last-Write-Wins | **Option A (Conflict Modal — No Silent Overwrites!)** | Prevents Device B offline queue from silently overwriting newer verified factory entries (`CONCURRENCY-001`). | Built cleanly on existing `conflict-resolution-modal.tsx` | **Blocks Phase 5** |
| **4** | **Continuous Presence WebSocket (`'erp-presence'`) (`Sec 22`)** | **A)** Retire `'erp-presence'` WS channel completely (keep `60m` `last_seen_at` HTTP + `last_login_at`, fix `header.tsx` `'live'`) <br>**B)** Fix `[user]` churn & retain idle `'erp-presence'` WS | **Option A (Retire `'erp-presence'` WS)** | Eliminates idle WS connections/churn while keeping hourly `last_seen_at` & real login times (`Sec 4.1`). | Low (`employee-table` removes `'LIVE'` filter or maps `last_seen_at`) | **Blocks Phase 8** |
| **5** | **Organogram Mobile Portrait Policy (`Sec 26`)** | **A)** Cache `20 MB`-cap originals on TV/Desktop + **`128×128` thumbnails ONLY (`<=50 KB`)** on Mobile Phones <br>**B)** Cache capped originals everywhere (`150 MB` LRU) | **Option A** *(TV/PC full-res; Mobile thumbs unless tapped)* | Protects 2–3 GB RAM Android phones from decoding multiple `20 MB` portraits while TVs stay sharp! | Low (`avatar` variant selector) | **Blocks Phase 9 / 14** |
| **6** | **Change Journal Retention TTL (`Sec 15`)** | **A)** `14` days <br>**B)** **`30` days** <br>**C)** `60` days | **Option B (`30` days)** | Keeps journal `< 2 MB` (`~5.5k` rows) while letting operators offline for up to a month sync smoothly. | `1` constant in cleanup job | **Blocks Phase 12–13** |
| **7** | **Settings "Storage & Sync Manager" UI (`Sec 37`)** | **A)** Include compact Storage & Sync status modal <br>**B)** Minimal status pill only | **Option A (Compact Panel)** | Gives operators/admins clean `Sync Now` / `Refresh Org` / pending queue inspection safely. | Low–Med | Optional (`Phase 20`) |
| **8** | **Excel Worker Strategy (`Sec 29`)** | **A)** Server generates JSON DTO + Client Worker #1 builds `.xlsx` (`ExcelJS`) <br>**B)** Keep ExcelJS on Server, Worker #1 for heavy client PDF only | **Validate compressed DTO size vs `.xlsx` in Ph 19 staging (`Decision B safe fallback`)** | Avoids unexpected transfer regressions on `10–20 KBps` if `.xlsx` ZIP beats gzipped JSON! | Clean DTO adapter | **Blocks Phase 19** |
| **9** | **Optional Display Wake Lock & Hardware (`Sec 39`)** | **A)** Scoped `WakeLock` on `/digital-display` only <br>**B)** Defer WakeLock / Camera QR (`USB-HID works already`) | **Option A (`WakeLock` on TV only; defer Camera QR)** | Helps prevent TV display sleep without extra permissions on operator phones. | Very Low (`DisplayRotation.tsx`) | Optional (`Phase 20`) |
| **10** | **Update Activation UX (`Sec 36`)** | **A)** Show toast banner when `waiting` + `pending_queue === 0` <br>**B)** Auto-reload Display cleanly on clean `0`-queue reload only | **Option A** *(Toast on ERP + clean idle refresh on Display)* | Guarantees `0` lost drafts across Vercel deployments (`UPDATE-001`). | Low | **Blocks Phase 20** |
| **11** | **Final PWA Tooling (`Sec 34`)** | **A)** `@serwist/next` (`Option B`) <br>**B)** Hand-rolled `public/sw.js` | **Option A (`@serwist/next`)** *(fallback B if Turbopack build flag conflicts cleanly)* | Automated Next 15.5 chunk hashing prevents `404` precache breaks. | Low | **Blocks Phase 17** |

---

## 51. Remaining Evidence and Implementation Blockers

| Missing Evidence Item | Findings Affected | Blocks `0B` Plan? | Blocks Impl. Phase | Safe Verification Method |
|---|---|---|---|---|
| **Live `pg_policies`, `table_privileges`, `pg_proc` grants & `pg_publication_tables`** | `RLS-001`, `RLS-002`, `RPC-SEC-001`, `REALTIME-001/003` | No | **Blocks Ph 6** (`Ph 1` check!) | Owner runs [`PHASE_0C` Sec 44 SQL queries](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md#L704-L746) in Studio SQL Editor |
| **Live `supabase_migrations.schema_migrations` rows** | `SCHEMA-001`, `SCHEMA-002` | No | **Blocks Ph 2** (`Ph 1` check!) | `SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;` (`PHASE_0D` Query #1) |
| **Live duplicate `(date, floor, item, type)` & cumulative SQL parity check** | `CONCURRENCY-001`, `STOCK-001` | No | **Blocks Ph 5** (`Ph 1` check!) | [`PHASE_0D` Sec 43 Queries #4–#6](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md#L752-L792) |
| **Auth `/token` `400` log JSON error code** | `AUTH-002` exact error sub-code | No | Advisory (`Ph 8`) | Supabase Studio → Logs → Auth (`status:400 /token`) |
| **Actual Production Vercel Deployment Commit SHA & `next build` Prod Chunk Sizes** | `BL-084/085`, `BANDWIDTH-001` | No | **Blocks Ph 17 / `10–20 KBps` SLA sign-off** | Check Vercel Dashboard commit + run isolated staging `next build && next start` HAR capture |
| **Physical Browser Quotas & Smart TV Engine Identity** | `BL-079..083`, `BL-089`, `HARDWARE-001` | No | **Blocks Ph 20–21** | Run [`PHASE_0A` Sec 43 Console Snippet](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md#L615-L643) on actual TV/Android/PC |
| **Employee Portrait File Size Distribution** (`employee-avatars`) | `BL-095`, `Decision #5` | No | Advisory (`Ph 9 / 14`) | Supabase Storage bucket size summary (`0 GB` displayed `<0.5 MB` rounded? check file list) |

---

## 52. Rollback and Recovery Strategy

Every implementation phase (`Ph 2`–`Ph 20`) preserves reversible deployment seams:
- **Source Phases (`Ph 3, 4, 7, 8, 9, 10, 11, 15, 19, 20`):** Pure stateless Next.js/React code — instant `git revert` / Vercel Instant Rollback restores prior behavior without DB/storage damage.
- **Database Schema/SQL Phases (`Ph 2, 5, 6, 12, 13`):**
  - Pre-migration `pg_dump` schema snapshot mandatory before any DDL.
  - `M1` (`req_no`), `M2` (indexes), `M4` (checkpoints & journal), and `M5` (RPCs) are strictly **additive** to core ledger tables (`needle_*_transactions` columns/balances untouched!) — rolling back TS code immediately switches reads back cleanly without migrating ledger data!
  - Security tightening (`M3`) tests Daily Entry Realtime in staging before production cutover and keeps exact rollback `POLICY` statements ready.
- **Service Worker Emergency Kill Switch (`Ph 17–18`):** Ship lightweight `kill-switch` flag or serve clean un-registering `sw.js` if a deployment bug stalls static caching, while **never deleting IndexedDB `pending_queue`**.
- **IndexedDB `v6` Emergency Recovery (`Ph 14`):** Upgrade `v5 -> v6` preserves all `pending_queue`/`drafts` inside a single IDB upgrade transaction with count assertions + JSON export contingency if corrupted.

---

## 53. Phase 0B Completion Assessment

**Status: `COMPLETE WITH LIMITATIONS`**

All six prior audit reports (`Optimization Audit`, `Phase 0`, `Phase 0.1`, `Phase 0D`, `Phase 0C`, `Phase 0A`), the production log CSV (`supabase_logs.csv`), codebase actions/migrations (`daily-entry.ts` `SUSP-004` line verification!), and **every updated owner mandate** (`60m` heartbeat/Dashboard/Display stats, **zero** Digital Display operating-hour restrictions, business-date `1×/day` + manual Organogram, `~7`-day recent sync w/ historical editability & checkpoints, `10–20 KBps` Daily Entry target, full functionality preservation) are fully reconciled into an actionable `56`-section target architecture and `21`-phase roadmap. Live `pg_policies`, `pg_proc` privileges, `schema_migrations`, production `next build` HAR measurements, and factory device capability outputs remain `UNAVAILABLE` without SQL Editor / staging execution (`Section 51`).

---

## 54. Recommended First Implementation Task

**Recommended First Task (Upon Owner Approval): Execute Phase 1 (`Read-Only Live Production SQL & Prod Bundle Inspection`) Immediately Paired With Phase 2 (`SCHEMA-001` & `SUSP-004`)**:
1. Run the read-only SQL Editor verification queries (`Section 51` / `PHASE_0D Sec 43` & `PHASE_0C Sec 44`) + isolated staging `next build` asset audit (`0` risk, resolves all live policy/migration uncertainties).
2. With `schema_migrations` confirmed, apply `20261024090000_daily_sheets_req_no.sql` (`SCHEMA-001`) and update `daily-entry.ts:1628,1643,1653` (`SUSP-004`), immediately eliminating live `400/409` retries and unblocking `getOfflineStockHistorySyncAction()` ahead of Phases 3–6 and Phase 7 (`prefetch={false}` quick win).

---

## 55. Repository Integrity Verification

| Verification Check | Pre-Phase 0B State | Post-Phase 0B Verified State |
|---|---|---|
| Git Branch | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** *(re-verified post-write)* |
| Git HEAD Commit | `eac72e4` | **Unchanged (`0` commits)** |
| Tracked Source / Config / Migration / `package.json` Files | `0` modified | **`0` modified** |
| Existing Reports in `site-reports/` & `supabase_logs.csv` | Untouched | **Untouched (`0` modifications)** |
| Database / RLS / RPC Grants / Realtime / Heartbeat / IDB / Deps | Untouched | **Untouched (`0` remote calls, `0` mutations)** |
| Service Workers / Manifests / Web Workers Created | `0` | **`0`** |
| Permitted New File | — | `site-reports/PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md` |

---

## 56. Implementation Approval Status

- **IMPLEMENTATION STATUS:** NOT STARTED
- **SOURCE CODE MODIFICATIONS:** NONE
- **DATABASE MODIFICATIONS:** NONE
- **INDEXEDDB MODIFICATIONS:** NONE
- **EXISTING REPORT MODIFICATIONS:** NONE
- **PWA IMPLEMENTATION:** NOT STARTED
- **AWAITING USER REVIEW AND EXPLICIT IMPLEMENTATION APPROVAL**
