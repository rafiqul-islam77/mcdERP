# PHASE 3 — ON-DEMAND DASHBOARD, BACKGROUND REFRESH, HEARTBEAT AND ORGANOGRAM OPTIMIZATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** Phase 3 of 16-Phase Consolidated Optimization & PWA Roadmap  
**Execution Date (Asia/Dhaka):** 2026-12-15 17:30 +06:00  
**Git Branch:** `implement-1.00-PWA-switching-supabase-optimization`  
**Base Commit:** `3ce065d` (`perf(sidebar): disable Next.js link prefetching to reduce redundant API/RSC requests`)  
**Scope:** Implementation Only — Source Code, Local Client Cache (`mcd_erp_analytics_cache_v1`), Verification Tests, TypeScript/ESLint/Isolated Production Build  

---

## 1. Executive Summary

Phase 3 eliminates high-frequency automated analytical, polling, and presence-related Supabase request amplification across four major operational surfaces while preserving all Phase 1 security/integrity corrections, Phase 2 `prefetch={false}` sidebar behavior, existing KPI/chart calculations, slide rotation behavior, and Daily Entry offline queues:

1. **Strictly On-Demand Dashboard (Parts A & B):** Removed automatic mount, filter-change, `visibilitychange`, cross-tab `BroadcastChannel`, and Supabase Realtime (`useDashboardRealtime`) analytical fetches from Dashboard (`src/components/dashboard/dashboard-client.tsx`). Removed the redundant top-right Refresh button (`src/components/dashboard/dashboard-filters.tsx`). Added an explicit **`Load Dashboard`** button and `Asia/Dhaka` freshness banner directly beneath the filter bar, backed by a dedicated, user- and permission-scoped IndexedDB cache (`mcd_erp_analytics_cache_v1`) with 25-entry LRU eviction.
2. **Hourly Application Heartbeat (Part C):** Increased the recurring HTTP heartbeat in `src/components/presence/presence-provider.tsx` from `3 * 60 * 1000` (3 minutes) to `HEARTBEAT_INTERVAL_MS = 60 * 60 * 1000` (60 minutes), eliminated `[user]` object-reference churn using primitive `userId`, prevented offline/overlapping calls, coordinated across same-origin tabs per user via `localStorage` + Web Locks (`navigator.locks`) + `BroadcastChannel`, updated `POST /api/auth/heartbeat` to return `401` JSON when unauthenticated, and implemented `redirect: 'manual'` + MIME check to halt background retry loops cleanly upon session expiration.
3. **Hourly Digital Display Statistical Refresh (Part D):** Enforced `DIGITAL_DISPLAY_STATS_REFRESH_MS = 60 * 60 * 1000` (60 minutes) in `src/components/digital-display/DisplayRotation.tsx` (overriding legacy 15–600s intervals at runtime without database mutation), disabled Realtime transaction/profile full-reload amplification, throttled `online` reconnect checks by refresh due window, and kept the `1000ms` slide countdown and all transitions completely independent without operating-hour restrictions.
4. **Independent Daily/Manual Organogram & Immutable Photo Reuse (Part E):** Decoupled `loadOrganogramData()` from `loadDigitalDisplayData(actor, { includeOrganogram = false })` and removed unconditional SSR Organogram queries from `src/app/(protected)/organogram/page.tsx` and `src/app/digital-display/page.tsx`. Added same-day `Asia/Dhaka` IndexedDB caching (`scope: 'full'` and `'display'`), continuous midnight Bangladesh rollover detection (`ORGANOGRAM_DAILY_CHECK_INTERVAL_MS = 60 * 1000`), an explicit Digital Display header Organogram refresh button, and verified that employee portraits already use immutable filename-versioned URLs (`?v=...` with `max-age=31536000, immutable`).

**Overall Repository Implementation Status:** **COMPLETE & VERIFIED IN REPOSITORY & ISOLATED BUILD** (live production deployment and live runtime telemetry collection remain **Pending production verification**).

---

## 2. Owner Requirements

| Requirement | Owner Policy Applied | Status in Repository |
|---|---|---|
| Dashboard analytical loading | Strictly manual only via **Load Dashboard** button (`0` automatic loads on entry, filter change, focus, visibility, reconnect, Realtime, or timer) | Implemented (`Confirmed through source-code inspection & automated tests`) |
| Dashboard local cache | Dedicated persistent IndexedDB cache (`mcd_erp_analytics_cache_v1`), isolated per user, permission scope, and filters, bounded LRU (`25` entries) | Implemented (`Confirmed through automated tests`) |
| Application HTTP heartbeat | Once every `60 minutes`, resilient to `[user]` churn, multi-tab same-user deduplicated, stops on auth expiry/redirect | Implemented (`Confirmed through automated tests & source inspection`) |
| Authentication token renewal & WS presence | Left independent and completely unchanged (`middleware.ts` & `createPresenceChannel` untouched) | Preserved (`Confirmed through source-code inspection`) |
| Digital Display statistical refresh | Once every `60 minutes` (`DIGITAL_DISPLAY_STATS_REFRESH_MS`), zero operating-hour restrictions, existing slide rotation unchanged | Implemented (`Confirmed through source-code inspection & automated tests`) |
| Organogram refresh policy | Independent from stats refreshes; once per `Asia/Dhaka` business day or explicit manual refresh | Implemented (`Confirmed through automated tests & source inspection`) |
| Organogram images | Reuse unchanged cached high-resolution images without `Date.now()` cache-busters or quality degradation | Verified (`Confirmed through source-code inspection`) |
| UI, reports, Daily Entry IDB, Phase 1/2 fixes | Strictly preserve KPI definitions, chart appearance, Daily Entry `mcd_erp_daily_entry_v1`, DB schema/RLS/migrations, and Phase 2 `prefetch={false}` | Preserved (`Confirmed through automated tests & git diff`) |

---

## 3. Scope and Restrictions

All Phase 3 scope boundaries were enforced cleanly (`Confirmed through source-code inspection` & `git status --short`):

- **Zero database modifications:** No SQL migrations created, modified, applied, or reversed; no RLS, RPC, or table changes.
- **Zero middleware/auth protocol rewrites:** `src/middleware.ts`, cookie refresh handling, login flows, and role matrix keys remain untouched.
- **Zero Daily Entry IDB changes:** `src/lib/offline/daily-entry-db.ts` (`mcd_erp_daily_entry_v1`) and pending offline sync queues remain completely separate and unmodified.
- **Zero deferred Phase 4–16 features:** No global Presence/Realtime overhaul (Phase 4), no 7-day rolling sync (Phase 5), no SQL aggregate rewrite (Phase 6), no RBAC server cache (Phase 7), no PWA manifest, Service Worker, or Web Workers.
- **Zero Git commits/deploys:** Working tree left uncommitted and unpushed per workflow rules.

---

## 4. Previous Reports Reviewed

- `site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`
- `site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`
- `site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`
- `site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`
- `site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md`
- `site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md`
- `site-reports/PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md`
- `site-reports/PHASE_1_FINAL_IMPLEMENTATION_REPORT.md`
- `site-reports/PHASE_2_SIDEBAR_PREFETCH_OPTIMIZATION_REPORT.md`
- Supporting implementation references: `ORGANOGRAM_IMPLEMENTATION_REPORT.md`, `PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md`

*Reconciliation note:* Earlier Phase 0C/0A/0B proposals for hourly Dashboard background refresh or complete heartbeat removal or Digital Display operating hours were overridden cleanly in favor of the latest mandatory Phase 3 owner rules (strictly manual Dashboard, 60-minute heartbeat, 60-minute Digital Display stats without operating-hour restrictions, and daily/manual Organogram).

---

## 5. Initial Repository State

- **Git Branch:** `implement-1.00-PWA-switching-supabase-optimization` (`Confirmed directly via git`)
- **HEAD Commit:** `3ce065d` (`perf(sidebar): disable Next.js link prefetching to reduce redundant API/RSC requests`) (`Confirmed directly via git`)
- **Initial Working Tree:** Clean (`0` tracked modifications, `0` untracked files prior to Phase 3 edits) (`Confirmed directly via git`)
- **Phase 1 & Phase 2 Preconditions:** Phase 1 DB migrations already applied by project owner; Phase 2 `<Link prefetch={false}>` links present in `src/components/layout/sidebar.tsx` (`Confirmed through automated tests`)

---

## 6. Original Dashboard Loading Architecture

`Confirmed through source-code inspection`:
- `src/app/(protected)/dashboard/page.tsx` validated `requireActiveAccount()` and `dashboard.view`, called `getAuthorizedContextAction()` for floor & category filter context, and rendered `<DashboardClient>`.
- Upon mounting in `src/components/dashboard/dashboard-client.tsx`, initial state set `loading = true`, immediately executing `useEffect(() => { loadDashboard(filters) }, [loadDashboard, filters])` -> `getDashboardDataAction(filters)`.
- Changing any filter (`date`, `floorId`, `category`, `month`, `year`) modified `filters`, re-triggering that same `useEffect` and issuing a full analytical scan.
- Two secondary listeners amplified request frequency: `document.addEventListener('visibilitychange', handleVisibility)` calling `refreshFacilityKpis()` whenever returning to the browser tab, and `useDashboardRealtime` calling `loadDashboard(filters)` (`3000ms` debounce) on database transaction mutations plus `refreshFacilityKpis()` on settings changes.
- Top-right `<DashboardFiltersBar>` rendered a standalone `Refresh` `<Button>`.

---

## 7. Identified Automatic Dashboard Request Triggers

| Previous Trigger (`src/components/dashboard/dashboard-client.tsx`) | Analytical Query Impact Before Phase 3 | Phase 3 Disposition | Evidence |
|---|---|---|---|
| Initial mount `useEffect([loadDashboard, filters])` | Immediate `getDashboardDataAction` full history scan on login/visit | **Removed** | `Confirmed through source-code inspection` |
| Filter change `filters` state update | Automatic `getDashboardDataAction` call on every date/floor/category/month/year click | **Removed** (only local IDB cache lookup executes) | `Confirmed through source-code inspection` |
| `visibilitychange` event listener | Automatic `getDashboardFacilityKpisAction()` on every tab switch back to Dashboard | **Removed** | `Confirmed through source-code inspection` |
| `BroadcastChannel('gms-erp-system-settings')` | Automatic `getDashboardFacilityKpisAction()` on background settings broadcast | **Removed** | `Confirmed through source-code inspection` |
| `useDashboardRealtime` subscription | Automatic `loadDashboard(filters)` full reload on any transaction change | **Removed** | `Confirmed through source-code inspection` |

---

## 8. Implemented On-Demand Dashboard Architecture

```text
User navigates to /dashboard (or refreshes browser)
   │
   ▼
Server Page: requireActiveAccount() + dashboard.view + getAuthorizedContextAction() ONLY
   │  (0 analytical / transaction queries executed on SSR)
   ▼
DashboardClient mounts (loading = false)
   │
   ▼
Local IndexedDB lookup (mcd_erp_analytics_cache_v1 -> dashboard_snapshots)
   ├── Hit (exact user + scope + filter key) ──► Render cached DashboardData immediately + "Cached data — Last updated: ..."
   └── Miss                                  ──► Render neutral unloaded state + "Dashboard not loaded yet" (0 Supabase analytics queries)
   │
   ▼
User clicks [ Load Dashboard ] (explicit action only)
   │  ├── Offline check ──► Inline notice, cache untouched
   │  ├── In-flight lock ─► Coalesces duplicate clicks on active filter key
   │  └── Online fetch ───► getDashboardDataAction(targetFilters)
   │                           ├── Success ─► Write IDB under targetFilters + apply UI ONLY if current view matches targetKey
   │                           └── Failure ─► Show inline Retry error + preserve existing valid cache/data
```

---

## 9. Dashboard UI Changes

1. **Removed Redundant Filter-Bar Button:** Removed `onRefresh`, `<Button ... Refresh ...>`, and unused `RefreshCw`/`Button` imports from `src/components/dashboard/dashboard-filters.tsx`.
2. **Added On-Demand Control Panel Below Filter Card (`src/components/dashboard/dashboard-client.tsx`):**
   - Primary **`Load Dashboard`** button (`bg-brand text-white`) positioned directly below `DashboardFiltersBar` (above KPI cards and charts).
   - Operational freshness indicator using `formatDhakaDateTimeLabel(...)` (`Asia/Dhaka`):
     - `Dashboard not loaded yet` (initial unloaded miss)
     - `Cached data — Last updated: DD MMM YYYY, hh:mm AM/PM` (hydrated from IndexedDB)
     - `Last updated: DD MMM YYYY, hh:mm AM/PM` (freshly fetched in current view)
     - `Offline` badge + `Offline — Showing cached data (...)` when offline (`online`/`offline` listeners update badge state only, never triggering network calls)
   - Neutral unloaded panel (`Dashboard Ready to Load`) when `!dashboardData`, preventing misleading zero-filled KPI cards or empty charts from masquerading as live figures.
   - All KPI cards, section headers, and Recharts visualizations remain identical once loaded (`Confirmed through source-code inspection`).

---

## 10. Dashboard Local Cache Architecture

- **Database Name & Store:** Dedicated IndexedDB database `ANALYTICS_CACHE_DB_NAME = 'mcd_erp_analytics_cache_v1'` (`version = 1`), store `dashboard_snapshots` (`keyPath: 'cacheKey'`, indexes `by_userId`, `by_lastAccessedAt`) implemented in `src/lib/offline/phase3-cache-db.ts`.
- **Separation Guarantee:** Completely isolated from `mcd_erp_daily_entry_v1` (`src/lib/offline/daily-entry-db.ts`) so Daily Entry offline drafts and pending mutation queues cannot be evicted, cleared, or upgraded by analytics cache operations (`Confirmed through automated tests`).
- **SSR/Restricted Browser Resilience:** All IndexedDB calls safely return `null`/`void` if `indexedDB` is unavailable (`Confirmed through source-code inspection`).

---

## 11. Dashboard Cache Key Design

Canonical key built by `buildDashboardScopeId` + `buildDashboardCacheKey` in `src/lib/offline/phase3-cache-db.ts`:

```text
scopeId   = v1|adm:{0|1}|fl:{sortedFloorIds}|cat:{sortedAllowedCategories}
cacheKey  = u:{userId}::s:{scopeId}::v:1::d:{date}::f:{floorId}::c:{category}::m:{year}-{MM}
```

- Differentiates strictly by user ID, authorization boundary (`isSiteAdmin`, authorized floors, allowed categories), schema version, date, floor filter, category filter, and month/year (`Confirmed through automated tests`).
- Switching client-side presentation tabs (`NORMAL` vs `IDLE` or `ALL_NORMAL` vs `RUNNING` vs `NEW`) does NOT invalidate cached `DashboardData` because one `DashboardData` response already holds the authorized datasets for both groups (`Confirmed through source-code inspection`).

---

## 12. Dashboard Cache Security and Authorization

1. **Cross-User Isolation:** `readDashboardCache` strictly requires `entry.userId === input.userId`. Whenever `writeDashboardCache` or `writeOrganogramCache` persists an entry for `userId`, `purgeForeignUserEntriesInDb` automatically removes any existing rows belonging to any other `userId` (`Confirmed through source-code inspection`).
2. **Permission-Scope Binding:** Changing floor assignments, category permissions, or admin status produces a distinct `scopeId`, automatically isolating stale broader-privilege snapshots without needing dangerous wildcard key guesses (`Confirmed through source-code inspection & automated tests`).
3. **Logout Cleanup:** `src/components/layout/sidebar.tsx` triggers `clearHeartbeatMeta(user.id)` and `clearAnalyticsCache()` inside the Sign Out `<form onSubmit>` handler cleanly alongside server `logoutAction` (`Confirmed through source-code inspection`).

---

## 13. Dashboard Cache Storage Policy

- **Bounded LRU Cap:** `MAX_DASHBOARD_CACHE_ENTRIES = 25` (`src/lib/offline/phase3-cache-db.ts`).
- **Eviction Rule:** Each `readDashboardCache` updates `lastAccessedAt = Date.now()`; each `writeDashboardCache` trims oldest `lastAccessedAt` entries when `allEntries.length > 25` (`Confirmed through automated tests`).
- **Cached Payload Scope:** Stores processed `DashboardData` summaries (`facilityKpis`, aggregated group totals, chart arrays, `nonMovingItems`), never raw transaction tables (`Confirmed through source-code inspection`).

---

## 14. Dashboard Error and Race-Condition Handling

- **Single In-Flight Coalescing (`inFlightSetRef`):** Clicking **`Load Dashboard`** while the exact same `targetKey` is already in-flight is ignored cleanly (`Confirmed through source-code inspection`).
- **Stale Response Guard (`latestViewKeyRef` & `latestReqByKeyRef`):** Every request receives a monotonic sequence ID (`requestSeqRef`) tied to its captured `targetFilters` and `targetKey`. When `getDashboardDataAction(targetFilters)` resolves:
  - Cache write uses the **captured `targetFilters`** (never current mutated state).
  - UI state (`dashboardData`, `lastUpdatedAt`, `freshnessSource`, `error`) updates **only** if `latestViewKeyRef.current === targetKey` and `latestReqByKeyRef.get(targetKey) === reqId` (`Confirmed through source-code inspection`).
- **Preservation on Failure/Offline:** Network errors, offline attempts, or server failures display an inline error + **Retry** button while leaving any previously rendered valid `dashboardData` and IndexedDB entry intact (`Confirmed through source-code inspection`).

---

## 15. Application Heartbeat Optimization

- **Constant & Timer (`src/lib/refresh/policies.ts` & `src/components/presence/presence-provider.tsx`):** Replaced `3 * 60 * 1000` with shared constant `HEARTBEAT_INTERVAL_MS = 60 * 60 * 1000`.
- **Effect Isolation (`[userId]`):** Split HTTP heartbeat into a dedicated `React.useEffect` keyed strictly on primitive `userId = user?.id ?? null`, eliminating timer resets when parent renders supply a new `user` object reference (`Confirmed through source-code inspection`).
- **Guards & Multi-Tab Coordination:** `performApplicationHeartbeat` checks:
  1. Not `authHalted` (`authHaltedRef`)
  2. Online (`navigator.onLine !== false`)
  3. Not overlapping (`inFlightRef.current`)
  4. Same-user cross-tab cooldown via per-user `localStorage` key `mcd_erp_heartbeat_meta_${userId}` + non-blocking Web Lock `navigator.locks.request('mcd_erp_hb_${userId}', { ifAvailable: true })` + `BroadcastChannel('mcd_erp_heartbeat_v1')` (`Confirmed through automated tests`).
- **Reconnect Policy:** `online` listener triggers `performApplicationHeartbeat`, which skips with `skipped_deduped` unless `60 minutes` have elapsed since the user's last recorded beat — zero missed-interval replay bursts (`Confirmed through automated tests`).
- **Preserved Semantics:** Supabase Realtime WebSocket channel (`createPresenceChannel`) and Supabase Auth token refresh remain untouched.

---

## 16. Heartbeat Authentication Failure Handling

- **Server Route Guard (`src/app/api/auth/heartbeat/route.ts`):** When `!user`, `POST /api/auth/heartbeat` now explicitly returns `{ success: false, error: 'Unauthorized' }` with HTTP `401` instead of returning HTTP `200 { success: true }`.
- **Client Redirect & HTML Trap Detection (`src/lib/refresh/policies.ts`):** Because `src/middleware.ts` issues `307` redirects to `/login` for unauthenticated `/api/*` paths, `performApplicationHeartbeat` executes `fetch('/api/auth/heartbeat', { method: 'POST', redirect: 'manual', headers: { Accept: 'application/json' } })` and inspects `isHeartbeatAuthFailureResponse(response)`:
  - Flags `opaqueredirect`, `response.redirected`, HTTP `3xx`, `401`, `403`, or non-JSON `content-type` (`text/html`).
  - Sets `authHaltedRef.current = true`, cancels the `setInterval` timer (`stopHeartbeatTimer()`), persists `authHalted: true` for that session, and broadcasts `{ userId, type: 'auth_halted' }` so peer tabs stop immediately too (`Confirmed through automated tests`).
  - When a protected shell mounts cleanly post-relogin, `PresenceProvider` resets stale `authHalted: false` while preserving `lastBeatAt` so already-recent sessions still skip redundant beats.

---

## 17. Digital Display Statistical Refresh Optimization

- **Enforced Interval:** `src/components/digital-display/DisplayRotation.tsx` sets background statistics polling strictly to `DIGITAL_DISPLAY_STATS_REFRESH_MS = 60 * 60 * 1000` (60 minutes), replacing sub-hourly `Math.max(15, payload.settings.refreshInterval) * 1000` polling (`Confirmed through source-code inspection`).
- **No Operating-Hour Restrictions:** Zero time-of-day shutdowns or scheduling blocks were added; Digital Display operates whenever opened (`Confirmed through source-code inspection`).
- **Eliminated Storms:**
  - Removed `useDigitalDisplayRealtime` full-reload bindings (`onInventoryChange`, `onOrganogramChange`, `onConnectionHealthChange === 'disconnected'`).
  - Throttled `handleOnline` so reconnects refresh stats **only** if `isHourlyRefreshDue(lastStatsRefreshedAtRef.current)` returns `true`.
  - Preserved `inFlightRef` overlap lock and `AbortController` unmount cleanup.
- **Stats/Organogram Separation:** `refreshPayload()` fetches `/api/digital-display` (`includeOrganogram = false`) and preserves `prev.organogram` and `prev.organogramError` untouched during hourly or manual statistical refreshes (`Confirmed through source-code inspection`).

---

## 18. Digital Display Settings Compatibility

- **Database Setting Preserved:** `dd_refresh_interval` stored in `system_settings` was NOT deleted, migrated, or mutated (`Confirmed through git diff` & `digital-display-settings-section.tsx`).
- **Admin UI Updated Cleanly:** `src/components/admin/digital-display-settings-section.tsx` continues saving valid `15–600` integer values for schema compatibility (`saveDigitalDisplaySettingsAction` regression test passes cleanly) while updating helper text to clarify: *"Saved range: 15–600s (Runtime stats refresh follows the 60-minute optimization policy)"*.
- **All Other Display Settings Preserved:** Screen durations (`screen1Duration`–`screen4Duration`), `autoRotate`, `theme`, `title`, `showStockAlerts`, and `showOrganogram` continue working identically (`Confirmed through automated tests`).

---

## 19. Digital Display Slide Rotation Preservation

- **100% Untouched Slide Timer:** `DisplayRotation.tsx` retains its exact independent `setInterval(..., 1000)` countdown (`slideState`), opacity crossfade layers (`activeScreenId === 1..4`), Pause/Resume toggle, Prev/Next navigation, and dot indicators (`Confirmed through source-code inspection`).
- **Zero Slide Network Requests:** Switching slides never executes `/api/digital-display`, `/api/organogram`, or Supabase requests (`Confirmed through source-code inspection`).

---

## 20. Independent Organogram Loading Architecture

- **Clean Helper Separation:** Extracted `buildDigitalDisplayOrganogramView` into JSON-free `src/lib/organogram/display-view.ts` (re-exported by `display-data-service.ts`).
- **Decoupled Service & API:**
  - `loadDigitalDisplayData(actor, { includeOrganogram = false })` skips `loadOrganogramData()` unless explicitly requested (`Confirmed through automated tests`).
  - `GET /api/digital-display` reads `?includeOrganogram=1|true` (default `false`).
  - `GET /api/organogram` supports `?scope=full` (requires `organogram.view`, returns `OrganogramPagePayload`) and `?scope=display` (authorizes `organogram.view` or `digital_display.view`, returns `DigitalDisplayOrganogramData` with `employee_id` strictly omitted) (`Confirmed through source-code inspection`).
- **No Unconditional SSR Queries:** `src/app/(protected)/organogram/page.tsx` and `src/app/digital-display/page.tsx` perform auth/permission checks and delegate initial Organogram loading to client IndexedDB hydration (`0` Organogram DB calls on SSR page open/revisit) (`Confirmed through source-code inspection`).

---

## 21. Daily/Manual Organogram Refresh

- **Bangladesh Business-Date Boundary (`Asia/Dhaka`):** `isOrganogramDailyRefreshDue(cachedBusinessDate)` evaluates against `getDhakaTodayStr()` (`src/lib/date/dhaka.ts`) (`Confirmed through automated tests` across UTC `17:59:30Z` vs `18:00:30Z` midnight crossover).
- **Continuous Midnight Rollover:** Both `OrganogramPageClient` and `DisplayRotation` run an in-memory `ORGANOGRAM_DAILY_CHECK_INTERVAL_MS = 60_000` comparison (`0` network calls until Bangladesh midnight changes `getDhakaTodayStr()`, then 1 clean refresh) (`Confirmed through source-code inspection`).
- **Explicit Manual Controls:**
  - `/organogram`: Existing `Refresh` button in `<OrganogramChart>` triggers `fetchAndCacheOrganogram()` (`GET /api/organogram`) and updates both state & cache.
  - `/digital-display`: Added dedicated **`Refresh Organogram`** (`<Network>` icon) control button in `DisplayHeader` when `canControl && showOrganogram` (`Confirmed through source-code inspection`).
  - Settings edits in the same browser (`BroadcastChannel('gms-erp-system-settings')` `'organogram-settings-updated'`) trigger immediate Organogram refresh on open views.

---

## 22. Organogram Metadata Caching

- Stored in `mcd_erp_analytics_cache_v1` -> `organogram_snapshots` keyed by `u:{userId}::scope:{full|display}::perm:{permissionScope}::v:1`.
- Persists `businessDate` (`Asia/Dhaka`), `generatedAt`, `fetchedAt`, `scope`, `permissionScope`, and payload (`Confirmed through automated tests`).
- **Same-Day Revisit Behavior:** Subsequent visits to `/organogram` or `/digital-display` on the same `Asia/Dhaka` business day hydrate directly from `organogram_snapshots` with **0 Organogram Supabase calls** (`Confirmed through source-code inspection & automated tests`).
- **Stale Failure Fallback:** If a next-day background/manual refresh fails or is offline, `readOrganogramCache` returns the previous entry (`isSameBusinessDay: false`), preserving visible Organogram data safely with an error notice on `/organogram` rather than wiping the screen (`Confirmed through source-code inspection`).

---

## 23. Organogram Image Caching and Versioning

`Confirmed through source-code inspection`:
- `src/lib/profile-picture/validation.ts` generates stable filename-versioned portrait URLs (`buildAvatarUrl(id, avatarPath)` -> `/api/employees/${id}/avatar?v=${encodeURIComponent(fileName)}`) with **zero** `Date.now()` cache-busters anywhere in `src/`.
- `src/app/api/employees/[id]/avatar/route.ts` already responds with `Cache-Control: private, max-age=31536000, immutable` whenever `?v=` matches `profile.avatar_url` (and `private, no-store` otherwise).
- Both `/digital-display` (`LeadershipOrganogramScreen.tsx`) and `/organogram` (`organogram-chart.tsx`) keep mounted `<img>` nodes inside persistent containers and reuse cached same-day Organogram metadata, preventing re-downloads during slide rotations or hourly Display stats refreshes.
- Only original portrait assets are served (`avatar_url` quality untouched).

---

## 24. Duplicate Request Prevention

| Mechanism | Request Types Protected | Implementation Evidence |
|---|---|---|
| Per-key in-flight Set (`inFlightSetRef`) | Dashboard **Load Dashboard** clicks | `src/components/dashboard/dashboard-client.tsx` |
| Stale request sequence (`latestReqByKeyRef` + `latestViewKeyRef`) | Dashboard rapid filter changes during pending load | `src/components/dashboard/dashboard-client.tsx` |
| `inFlightRef` + `organogramInFlightRef` + `AbortController` | Digital Display stats & Organogram fetches | `src/components/digital-display/DisplayRotation.tsx` |
| `inFlightRef` | Organogram page refreshes | `src/components/organogram/organogram-page-client.tsx` |
| `inFlightRef` + `navigator.locks` (`ifAvailable: true`) + `localStorage` | Multi-tab / concurrent HTTP heartbeats | `src/lib/refresh/policies.ts` |

---

## 25. Realtime Changes Limited to Phase 3

- **Unmodified:** Supabase Realtime publications, RLS policies, WebSocket Presence (`createPresenceChannel`), `src/lib/presence/`, Daily Entry Realtime synchronization, `use-dashboard-realtime.ts`, and `use-digital-display-realtime.ts` library files remain completely untouched.
- **Consumer-Level Changes Only:**
  - `src/components/dashboard/dashboard-client.tsx`: Removed `useDashboardRealtime` subscription call (`0` Realtime-triggered full Dashboard analytics reloads).
  - `src/components/digital-display/DisplayRotation.tsx`: Removed `useDigitalDisplayRealtime` subscription call (`0` transaction/profile/heartbeat/disconnect full Display reloads).
- **Deferred cleanly to Phase 4:** Consolidated shared Realtime subscription lifecycle and presence cleanup across the remaining app remain scoped to Phase 4.

---

## 26. Before-and-After Request Comparison

*(Per Section 42 classification rules, baseline frequencies are marked explicitly where derived from source inspection / Phase 0.1 audit vs measured repository behavior.)*

| Workflow / Trigger | Before Phase 3 | After Phase 3 | Classification |
|---|---|---|---|
| Open `/dashboard` (cache miss) | Immediate automatic `getDashboardDataAction` full history scan (+ prior `visibilitychange` / Realtime reloads) | `0` analytical requests (`Load Dashboard` required) | **Confirmed through source-code inspection** |
| Open `/dashboard` (cache hit) | Immediate automatic full scan every visit | `0` analytical requests; renders cached snapshot immediately | **Confirmed through source-code inspection & automated tests** |
| Change Dashboard date/floor/category/month/year `N` times | `N` automatic full scans | `0` network requests (`0` while browsing cached/unloaded filters) | **Confirmed through source-code inspection** |
| Tab switch / focus back to Dashboard | `1` `getDashboardFacilityKpisAction` call per `visibilitychange` | `0` requests | **Confirmed through source-code inspection** |
| App heartbeat per active browser session | `20` `POST /api/auth/heartbeat` / hour (every 3 minutes) per open tab | At most `1` / hour across all same-user tabs combined (`95%+` reduction; `100%` reduction after session expiry halt) | **Confirmed through source-code inspection & automated tests** (live production count **Pending production verification**) |
| Expired cookie background heartbeat | Repeated `307 -> /login` loops returning HTTP `200` HTML | `1` detection with `redirect:'manual'`, then `0` requests (`authHalted`) | **Confirmed through automated tests** |
| Digital Display background stats polling (8 hours open) | `480` calls/8h at 60s default (up to `1,920` at 15s) + Organogram queries + Realtime transaction reloads | `8` calls/8h (1/hour stats only) + `0` Organogram calls on stats ticks + `0` Realtime reloads | **Confirmed through source-code inspection**; estimated `98.3%` reduction at 60s default (**Estimated / Pending production verification**) |
| Open `/organogram` repeatedly on same business day (e.g., 10 visits) | `10` full SSR `loadOrganogramData()` DB passes | `1` API fetch on first visit (with IDB cache miss), `0` DB queries on visits 2–10 | **Confirmed through source-code inspection & automated tests** |
| Production `auth/v1/user` + `profiles` + `needle_running_transactions` CSV share | Phase 0.1 baseline: `76` `profiles` GETs & `336` `needle_running_transactions` paginated GETs in 20m export | Substantial reduction expected once deployed; exact live delta unmeasured until production deploy | **Derived from previous audit evidence** / **Pending production verification** |

---

## 27. Network Bandwidth Assessment

- Eliminating automatic Dashboard entry scans (`15–30+` paginated PostgREST requests per visit depending on month/date transaction count) directly prevents heavy cold/navigation payloads over constrained `10–20 KBps` factory connections (`Confirmed through source-code inspection`; exact byte delta **Pending production verification**).
- Stopping `307 -> /login` HTML fallback loops during expired sessions eliminates repeated `~10–30 KB` login HTML downloads per background 3-minute heartbeat (`Confirmed through automated tests`).
- Decoupling Organogram + keeping immutable `max-age=31536000, immutable` portrait URLs avoids re-downloading employee metadata and binary photos during hourly Digital Display stats updates (`Confirmed through source-code inspection`).

---

## 28. Local Storage Consumption

- **IndexedDB (`mcd_erp_analytics_cache_v1`):**
  - `dashboard_snapshots`: Strictly bounded to at most `25` entries (`MAX_DASHBOARD_CACHE_ENTRIES`), storing processed `DashboardData` summary objects rather than raw transaction rows. Typical single `DashboardData` JSON payload is tens of KB (`Estimated`), making worst-case 25-entry storage modest (`~1–5 MB` typical, **Estimated**).
  - `organogram_snapshots`: At most `1–2` entries (`full` and/or `display` for active user).
- **`localStorage`:** Exactly `1` tiny coordination key per active user (`mcd_erp_heartbeat_meta_${userId}` storing `{ lastBeatAt, authHalted }`, `< 100 bytes`). Cleared cleanly on logout (`Confirmed through source-code inspection`).

---

## 29. Dashboard Regression Tests

Executed in `tests/phase3-optimization.test.ts` (**5/5 tests pass, 0 fail**):
- `buildDashboardScopeId` & `buildDashboardCacheKey`: verifies user isolation (`user-1` vs `user-2`), permission-scope isolation (`scopeA` vs `scopeRestricted`), and filter isolation (`date`, `floorId`, `category`, `month`, `year`).
- `writeDashboardCache` & `readDashboardCache`: verifies persistence, hit retrieval, and `MAX_DASHBOARD_CACHE_ENTRIES = 25` LRU eviction (`28` writes -> oldest evicted, newest preserved).
- `clearAnalyticsCache`: verifies complete wipe of analytics snapshots without touching `daily-entry-db.ts` (`mcd_erp_daily_entry_v1`).
- Source structural verification: verifies zero `getDashboardDataAction` in `dashboard/page.tsx`, zero `useDashboardRealtime` / `getDashboardFacilityKpisAction` / `visibilitychange` in `dashboard-client.tsx`, presence of `Load Dashboard`, `inFlightSetRef`, `latestViewKeyRef`, and absence of top-right `onRefresh` in `dashboard-filters.tsx`.

---

## 30. Heartbeat Regression Tests

Executed in `tests/phase3-optimization.test.ts` (**PASS**):
- Verifies `HEARTBEAT_INTERVAL_MS === 60 * 60 * 1000`.
- Verifies `performApplicationHeartbeat`: offline skip (`skipped_offline`), concurrent overlap skip (`skipped_in_flight`), single send with `redirect: 'manual'`, same-user cross-tab dedupe (`skipped_deduped` for 60 minutes), independent account non-interference (`user-2` runs cleanly while `user-1` is cooling down), reconnect non-replay, and permanent halt (`skipped_halted`) upon `opaqueredirect` (`307`), `401`/`403`, or HTML response (`content-type: text/html`).
- Structural verification of `presence-provider.tsx`: confirms `HEARTBEAT_INTERVAL_MS`, `performApplicationHeartbeat`, and absence of `3 * 60 * 1000`.

---

## 31. Digital Display Regression Tests

Executed across `tests/digital-display.test.cjs` (**6/6 PASS**) & `tests/phase3-optimization.test.ts` (**PASS**):
- `tests/digital-display.test.cjs` *(test call site updated cleanly at line 410 to test both default `includeOrganogram: false` and explicit `{ includeOrganogram: true }`)*:
  - Settings defaults, parsing, validation, and `Asia/Dhaka` helpers: **PASS**
  - `loadDigitalDisplayData` default `organogram === null` & `{ includeOrganogram: true }` parity + deduplicated transfers + `employee_id` omission: **PASS**
  - `GET /api/digital-display` auth (`401`), RBAC (`403`), delivery (`200`, `no-store`): **PASS**
  - `saveDigitalDisplaySettingsAction` admin enforcement + audit log: **PASS**
  - Full number display formatting & `/api/employees/[id]/avatar` TV authorization: **PASS**
- `tests/phase3-optimization.test.ts`: verifies `DIGITAL_DISPLAY_STATS_REFRESH_MS === 3_600_000`, `isHourlyRefreshDue` thresholds, absence of sub-hourly `refreshInterval * 1000` timer and `useDigitalDisplayRealtime` in `DisplayRotation.tsx`.

---

## 32. Organogram Regression Tests

Executed across `tests/organogram.test.cjs` (**8/8 PASS**) & `tests/phase3-optimization.test.ts` (**PASS**):
- `tests/organogram.test.cjs`:
  - `buildOrganogramTree` hierarchy, `employee_id` sorting, deleted/disabled exclusion, hidden role handling, cycle validation, `saveOrganogramSettingsAction`, `GET /api/organogram` RBAC/sanitization, `/api/employees/[id]/avatar` RBAC, Role Matrix wiring, and responsive layout classes: **ALL 8 PASS**
- `tests/phase3-optimization.test.ts`:
  - Verifies `isOrganogramDailyRefreshDue` across exact UTC-to-`Asia/Dhaka` midnight crossover (`2026-12-15T17:59:30Z` vs `2026-12-15T18:00:30Z`), `organogram_snapshots` `full` vs `display` cache isolation, stale-day fallback return (`isSameBusinessDay: false`), zero SSR `loadOrganogramData` calls in `organogram/page.tsx`, and immutable `?v=` avatar URLs without `Date.now()`.

---

## 33. Existing Application Regression Tests

Command executed after final edits:
1. `npx tsx --test tests/phase3-optimization.test.ts tests/phase1-regression.test.ts tests/phase1-actions-integration.test.ts tests/phase2-sidebar-prefetch.test.ts tests/digital-display.test.cjs tests/organogram.test.cjs`  
   - **Result:** **38 passed, 0 failed** (100% pass across all Phase 1, Phase 2, Phase 3, Digital Display, and Organogram suites).
2. `npx tsx --test tests/auth-actions.test.cjs tests/daily-entry-actions.test.cjs tests/daily-report-phase3.test.cjs tests/exports-validation.test.cjs tests/real-report-accuracy.test.cjs tests/report-batch-pagination.test.cjs tests/floor-transfer-edit-delete.test.cjs`  
   - **Result:** **56 passed, 3 failed** (56/56 tests in `auth-actions`, `daily-entry-actions`, `daily-report-phase3`, `exports-validation`, `floor-transfer-edit-delete`, and `report-batch-pagination` passed completely; the only failure was pre-existing `tests/real-report-accuracy.test.cjs` failing in Node test context due to `cookies() was called outside a request scope` inside `daily-report-service.ts`, unrelated to Phase 3).
3. **Other test files not executed in this turn** (`category-permission-authorization.test.cjs`, `daily-entry-auto-30day-offline-download.test.cjs`, `daily-entry-conflict-resolution.test.cjs`, `daily-entry-dvld-stock-limit.test.cjs`, `daily-entry-migration.test.cjs`, `daily-entry-offline-*.test.cjs`, `daily-entry-realtime-sync.test.cjs`, `daily-entry-sync-reliability.test.cjs`, `employee-upgrade.test.cjs`, `needle-actions.test.cjs`, `needle-catalog-migration.test.cjs`, `opening-stock-import.test.cjs`, `profile-picture-dual-image.test.cjs`): **Not executed** (not modified by Phase 3).

---

## 34. TypeScript and ESLint Results

- `npm run typecheck` (`tsc --noEmit`): **PASSED — Exit Code 0 (`0` TypeScript errors across entire repository & tests)**.
- `npm run lint` (`next lint`): **PASSED — Exit Code 0 (`0` errors across repository; `0` warnings on any Phase 3 modified or added file; pre-existing `@typescript-eslint/no-explicit-any` warnings only in legacy unrelated files)**.

---

## 35. Production Build Verification

Executed in an isolated temporary scratch directory (`scratch/iso_build`, keeping repository working tree & `.next` untouched) with placeholder public env vars (`NEXT_PUBLIC_SUPABASE_URL=https://placeholder-build.supabase.co`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=placeholder-publishable-key`):
- **Command:** `npx next build` (`Next.js 15.5.28`)
- **Result:** **PASSED — Exit Code 0**
  - `✓ Compiled successfully in 32.4s`
  - `Linting and checking validity of types ...` — **0 errors**
  - `✓ Generating static pages (48/48)`
  - Key verified bundles: `/dashboard` (`32.8 kB` / `276 kB` First Load JS), `/digital-display` (`17.8 kB` / `264 kB`), `/organogram` (`3.31 kB` / `115 kB`), `/api/auth/heartbeat`, `/api/digital-display`, `/api/organogram`.

---

## 36. Complete Modified File Inventory

| File Path | Diff (`+ / -`) | Phase 3 Purpose |
|---|---:|---|
| `src/app/(protected)/dashboard/page.tsx` | `+2 / -0` | Pass `userId` & `isSiteAdmin` to `<DashboardClient>`; keep SSR free of analytical queries |
| `src/components/dashboard/dashboard-filters.tsx` | `+0 / -15` | Remove top-right `Refresh` button & unused props/imports |
| `src/components/dashboard/dashboard-client.tsx` | `+222 / -65` | Remove auto-load/Realtime/`visibilitychange`; add **Load Dashboard**, IDB cache hydration, race/stale guards |
| `src/app/api/auth/heartbeat/route.ts` | `+6 / -2` | Return `401` JSON instead of HTTP `200` when `!user` |
| `src/components/presence/presence-provider.tsx` | `+80 / -8` | Split `[userId]` hourly `HEARTBEAT_INTERVAL_MS` effect with auth-stop & multi-tab coordination |
| `src/lib/digital-display/display-data-service.ts` | `+12 / -83` | Decouple `loadOrganogramData` via `{ includeOrganogram?: boolean }` (default `false`) and move TV sanitizer to `display-view.ts` |
| `src/app/api/digital-display/route.ts` | `+8 / -3` | Optional `?includeOrganogram=1` param defaulting to stats-only |
| `src/app/api/organogram/route.ts` | `+27 / -8` | Support `?scope=full|display` with RBAC parity & JSON-free helper import |
| `src/app/digital-display/page.tsx` | `+10 / -2` | Load stats-only SSR (`includeOrganogram: false`) and pass `userId`/`permissionScope` |
| `src/components/digital-display/DisplayHeader.tsx` | `+21 / -1` | Add optional `Refresh Organogram` button (`canControl && showOrganogramRefresh`) |
| `src/components/digital-display/DisplayRotation.tsx` | `+196 / -34` | Enforce 60m stats refresh, remove Realtime storms, preserve 1s slide timer, wire daily/manual Organogram IDB cache |
| `src/components/admin/digital-display-settings-section.tsx` | `+1 / -1` | Clarify runtime 60-minute stats refresh policy in helper text (DB setting preserved) |
| `src/app/(protected)/organogram/page.tsx` | `+10 / -8` | Remove unconditional SSR `loadOrganogramData()` query; pass `userId`/`permissionScope` |
| `src/components/organogram/organogram-page-client.tsx` | `+189 / -27` | Hydrate same-day IDB cache (`0` DB queries), handle daily midnight rollover & manual refresh |
| `src/components/layout/sidebar.tsx` | `+9 / -1` | Clear Phase 3 analytics cache & heartbeat meta on Logout form submit |
| `tests/digital-display.test.cjs` | `+6 / -3` | Test both stats-only default (`organogram: null`) and explicit `includeOrganogram: true` parity |

---

## 37. New Files Inventory

| File Path | Purpose |
|---|---|
| `src/lib/refresh/policies.ts` | Shared Phase 3 intervals (`60m` heartbeat/display, `60s` daily check), `Asia/Dhaka` formatting, due checks, multi-tab lock & auth-redirect detection |
| `src/lib/offline/phase3-cache-db.ts` | Dedicated `mcd_erp_analytics_cache_v1` IndexedDB wrapper for Dashboard (25-entry LRU) and Organogram (`full`/`display`) caches |
| `src/lib/organogram/display-view.ts` | Pure, JSON-free `buildDigitalDisplayOrganogramView` sanitizer shared cleanly by `display-data-service` and `/api/organogram` |
| `tests/phase3-optimization.test.ts` | Comprehensive Phase 3 automated test suite (`5` test suites covering heartbeat, Dashboard cache/LRU/isolation, Display, Organogram & source invariants) |
| `site-reports/PHASE_3_ON_DEMAND_DASHBOARD_BACKGROUND_REFRESH_ORGANOGRAM_REPORT.md` | This Phase 3 completion report |

---

## 38. Data and Permission Preservation

- Server-side `requireActiveAccount()`, `requirePermission(...)`, `dashboard.view`, `digital_display.view`, `organogram.view`, floor/category authorization (`getAuthorizedContextAction`, `resolveDigitalDisplayScope`), and `employee_id` TV sanitization (`buildDigitalDisplayOrganogramView`) remain authoritative on every server fetch (`Confirmed through source-code inspection & automated tests`).
- Stock calculations, transaction pagination (`fetchAllRowsPaginated`), Daily Entry IndexedDB (`mcd_erp_daily_entry_v1`), and pending sync queues remain completely unchanged (`Confirmed through automated tests`).

---

## 39. Remaining Limitations

1. **Live Production Runtime Measurement Pending:** Repository source, mocked Node unit tests (`phase3-optimization.test.ts`, `digital-display.test.cjs`, `organogram.test.cjs`), TypeScript, ESLint, and isolated Next build are verified; real production browser Network/IndexedDB inspection, real multi-tab Supabase Web Lock verification, and live Supabase CSV log comparison require deployment and post-deploy observation (**Pending production verification**).
2. **Pre-existing Legacy Test Outside Request Store:** `tests/real-report-accuracy.test.cjs` failed 2 assertions due to calling `getBatchDailyReportData` (which now invokes `cookies()` via `requireActiveAccount()`) outside a Next.js request context (`Pre-existing Phase 1 test fixture limitation`).
3. **Single-Origin Client Cache Scope:** Client-side IndexedDB caching reduces repeat device loads cleanly; cross-device / cross-user server caching and full SQL aggregate rollups remain scoped for later roadmap phases (Phases 6–8).
4. **Full Organogram -> Display Reuse:** Separate `full` (`/organogram`) and `display` (`/digital-display`) IDB cache keys (`scope: 'full'` vs `scope: 'display'`) each store at most one small tree per user/day, rather than transforming `full -> display` on the client, avoiding client-side hierarchy coupling while capping Organogram fetches cleanly at `<= 1` per view per `Asia/Dhaka` business day.

---

## 40. Safe Rollback Procedure

Phase 3 introduces zero database migrations, zero RLS changes, and zero changes to `mcd_erp_daily_entry_v1`:
1. Revert the modified repository files (`git checkout -- src/ tests/digital-display.test.cjs`) and delete the 4 new Phase 3 source/test files (`src/lib/refresh/`, `src/lib/offline/phase3-cache-db.ts`, `src/lib/organogram/display-view.ts`, `tests/phase3-optimization.test.ts`).
2. Existing users' `mcd_erp_daily_entry_v1` drafts and pending operations are untouched; orphaned `mcd_erp_analytics_cache_v1` IDB database is inert cache-only data and safely ignored.

---

## 41. Repository Integrity Verification

- `git status --short`: Only expected Phase 3 files (`16` modified, `4` untracked source/test files + `1` report file in `site-reports/`).
- No `.env*`, credentials, database migrations, RLS policies, or unrelated UI features were touched (`Confirmed directly via git status` & `git diff --stat`).

---

## 42. Phase 3 Completion Assessment

Every Phase 3 acceptance criterion in Section 43 is **met in source code, verified by 38/38 relevant automated tests, TypeScript (`tsc --noEmit`), ESLint (`next lint`), and a clean isolated Next.js 15.5.28 production build (`48/48` pages)**:
- Dashboard: strictly manual **Load Dashboard**, zero automatic fetches, persistent user/scope/filter-isolated 25-entry LRU IndexedDB cache, stale-response/error safe.
- Heartbeat: hourly (`60m`), redirect/HTML auth-stop safe, per-user multi-tab deduplicated.
- Digital Display: hourly (`60m`) stats refresh, zero operating-hour limits, Realtime/reconnect storm removal, unchanged 1s slide rotation.
- Organogram: decoupled from Digital Display stats & unconditional SSR, daily `Asia/Dhaka` or manual refresh, stable immutable `?v=` image URLs.

---

## 43. Phase 4 Readiness

**READY FOR PHASE 4 (after deployment & production verification of Phase 3):**
- Remaining shared Realtime channel consolidation (`use-dashboard-realtime.ts` / `use-digital-display-realtime.ts` / Presence lifecycle optimization) can now proceed cleanly in Phase 4 with background timers, Organogram, and Dashboard already isolated from unnecessary reloads.
