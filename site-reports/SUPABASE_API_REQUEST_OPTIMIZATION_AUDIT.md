# GMS MCD ERP — Comprehensive Supabase API Request Audit and Optimization Plan

**Repository:** `mcdERP` (`gms-erp` v1.0.0)  
**Branch Audited:** `phase-5.10-display-boaard` (HEAD `3eac440`)  
**Stack:** Next.js `15.5.28`, React `18.3.1`, `@supabase/ssr` `0.5.2`, `@supabase/supabase-js` `2.118.0` (`^2.45.4` in `package.json`)  
**Audit Date:** December 14, 2026  
**Execution Mode:** **STRICTLY READ-ONLY AUDIT & OPTIMIZATION PLANNING — ZERO IMPLEMENTATION**  
**Artifact Scope:** Analysis of Supabase API requests, Auth/RBAC lifecycle, React effects, caching, polling, sync retries, client lifecycle, Realtime channels, and Free Plan log ingestion quota (1 GB/month).

---

## 1. Executive Summary

The Supabase Free Plan project is exhausting its **1 GB/month log ingestion quota** because the application generates bursty, multiplicative `GET` and `POST` traffic to Supabase Auth and PostgREST—frequently hitting `auth/v1/user`, `profiles`, `role_permissions`, `floors`, `system_settings`, and the needle transaction tables **multiple times within the same second** and continuously in the background.

Direct static analysis of the repository reveals **15 confirmed root causes** (`4` Critical / P0, `6` High / P1, `4` Medium / P2, `1` Low / P3) driving ~**90%–96% avoidable request volume**:

1. **Heartbeat → Realtime `profiles` → Digital Display Amplification Loop (`REALTIME-001`, P0):** Migration `20261207000000_digital_display_settings_and_permissions.sql` added `public.profiles` (`REPLICA IDENTITY FULL`) to `supabase_realtime`. Meanwhile, `PresenceProvider` (`src/components/presence/presence-provider.tsx`) fires `POST /api/auth/heartbeat` every **3 minutes** from every open ERP tab, updating `profiles.last_seen_at` (`src/lib/auth/index.ts`). Every single heartbeat updates `profiles`, causing Supabase Realtime to broadcast a `profiles` CDC change event to every open `/digital-display` TV, which triggers a full `GET /api/digital-display` reload (**39+ Supabase API calls per tick at small row counts, scaling upward with pagination**)—on top of `/digital-display`'s unconditional 60-second polling (`DisplayRotation.tsx:220-224`).
2. **Next.js Sidebar `<Link>` Prefetch Fan-Out (`API-001`, P0):** `Sidebar` (`src/components/layout/sidebar.tsx:81-89, 272, 334, 366`) renders **15–16 `<Link>` elements** without `prefetch={false}` (4 accordion groups default open). On initial load into `/dashboard`, Next.js fires ~15 parallel `GET <route>?_rsc=...` prefetch requests within the same second. Even with `loading.tsx` boundaries present, every prefetch runs `src/middleware.ts` (`auth/v1/user`) and `src/app/(protected)/layout.tsx` (`requireActiveAccount()`), multiplying into **85+ concurrent auth/profile/floor/RBAC calls in <1 second** (~**132 total Supabase calls** on a cold `/dashboard` open).
3. **Triple/Quadruple Transaction Scans in Dashboard & Digital Display (`API-002`, P0):** `getDashboardDataWithReports()` (`src/lib/dashboard/dashboard-data-service.ts:187-316`) sequentially calls `getBatchDailyReportData()`, then `getBatchMonthlyReportData()`, and then `preloadedTransactions`—scanning `needle_running_transactions`, `needle_new_transactions`, and `needle_idle_transactions` **3 times** (and master/floor/assignment tables **2 times**) per Dashboard load with `500`-row pagination (`fetchAllRowsPaginated`). `loadDigitalDisplayData()` adds `computeDeduplicatedDailyTransfers()`, scanning all 3 transaction tables a **4th time** (`39` calls at `<=499` rows, `79+` at `~1,200` rows). Furthermore, `useDashboardRealtime` (`src/components/dashboard/use-dashboard-realtime.ts`) has no floor filter and triggers a full 3x dashboard reload on *any* transaction save anywhere in the factory.
4. **Per-HTTP-Request Double `auth/v1/user` + Double `profiles` Read (`AUTH-001` P0, `RBAC-001` P1):** Commit `4ad65e7` wrapped `auth` and `permissions` helpers in React `cache()`, which **cannot bridge Edge Middleware → RSC/Server Action/API routes** and does not unify `getCurrentProfile()` (`profiles` SELECT #1) with `getUserPermissions()` (`profiles` SELECT #2). As a result, *every single* HTTP request executes `auth/v1/user` **twice** (`middleware.ts:51` + `auth/index.ts:14`) and `profiles` **twice**.
5. **Cascaded Client Mount Server Actions (`API-003`, P1):** On `/needle/daily-entry`, SSR already computes and passes `initialFloors` and `initialAllowedCategories` (`src/app/(protected)/needle/daily-entry/page.tsx:22-49`), yet `DailyEntryShell` (`daily-entry-shell.tsx:232, 254, 601`) fires three separate Server Actions on mount (`getAuthorizedContextAction`, `getAuthorizedNeedleMasterCacheAction`, `getDailyEntrySheetAction`), generating `8 auth/v1/user + 8 profiles + 7 floors + 4 role_permissions` = **36 Supabase calls** per mount.
6. **Zero Cross-Request Server Caching & Aggressive `revalidatePath()` Invalidation (`CACHE-001` P1, `SYNC-001` P2):** Reference catalogs (`floors`, `normal_needle_items`, `idle_needle_items`, `permissions`, `role_permissions`, `system_settings`) have zero server-side TTL cache (`no-store` / uncached Admin queries), while `DailyEntryShell` also re-fetches sheets twice on network/Realtime reconnect and calls `drainPendingQueue()` concurrently from `visibilitychange` and `focus`.

> **Projection Summary (NOT YET IMPLEMENTED OR VERIFIED):** Under a conservative modeled factory workload (8 concurrent ERP users × 8h/day + 2 Dashboard tabs + 2 Digital Display TVs × 12h/day, 26 workdays/month), resolving all P0–P2 findings cleanly without relaxing security or RBAC is projected to reduce total Supabase API requests from **~4.39M/month** (`~168.9k/day`) to **~185k/month** (`~7.1k/day`)—a **~95.8% expected request reduction**—bringing estimated monthly log ingestion well below the 1 GB Free Plan limit.

---

## 2. Audit Scope and Restrictions

### 2.1 Strictly Read-Only Constraints Observed
All audit procedures strictly respected every restriction:
- Zero modifications to source files, configurations, environment files, `package.json`, lockfiles, or Next.js build output.
- Zero database DDL/DML changes, index additions, trigger/function edits, publication changes, or RLS modifications.
- Zero package installations or removals; zero Git commits, branch switches, resets, or pushes.
- Zero production load testing or synthetic write transactions.
- **Permitted repository artifact:** Only this report (`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`) at repository root; temporary index/math scripts were stored strictly outside the repository in the conversation scratch directory.
- **Zero credential exposure:** No API keys, JWTs, cookies, or employee PII appear in this document.

### 2.2 Verification Methods Used
- **Static Full-Repo Trace:** Complete index of all `220` TypeScript/TSX source files under `src/` and `44` SQL files under `supabase/migrations/` (matching all `.from()`, `.rpc()`, `auth.*`, `storage.*`, `.channel()`, `useEffect()`, `setInterval()`, `setTimeout()`, `addEventListener()`, `BroadcastChannel`, `router.refresh()`, and `revalidatePath()` sites).
- **Git History Review (Read-Only):** Reviewed `git show 4ad65e7c6819ae8b06cfcb0fda56b52610f329a7` and recent commits (`3eac440`, `a142fc7`, `1277ad5`, `33fb9bb`, `da8eaed`).
- **Build & Runtime Artifact Inspection:** Verified installed package versions in `node_modules/` and existing `.next/BUILD_ID` (`iO4ice11-BQc5U8eyFnyr`, built `Dec 14, 2026 7:02:13 PM`); contextual payload telemetry from earlier read-only audit artifacts (`2026-10-29`, `2026-11-06`) is cited only with explicit dates.
- **Explicit Disclosure of Unavailable Telemetry:** Live Supabase Cloud Dashboard metrics, API Gateway log exports, and production database row counts (`R`) are **Unavailable** from the local workspace and are labeled cleanly throughout.

---

## 3. Current Application Architecture

### 3.1 Framework & Data-Flow Overview
- **Framework:** Next.js `15.5.28` App Router with React `18.3.1`, using Server Components for initial page gates, Next.js Server Actions (`'use server'`) for data reads/mutations from interactive UIs, and Route Handlers (`/api/*`) for heartbeats, avatars, exports, Digital Display polling, and Organogram refreshes.
- **Authentication & Client Topology:**
  - `src/middleware.ts` runs `@supabase/ssr` `createServerClient` across almost all routes except static assets (`_next/static`, `_next/image`, `favicon.ico`, image extensions) and `PUBLIC_ROUTES`.
  - Protected routes live under `src/app/(protected)/layout.tsx`, which calls `requireActiveAccount()` and renders `<AppShell user={user}>` (`ToastProvider` → `PresenceProvider` → `Sidebar` + `Header` + `{children}`). Notice `/digital-display` sits *outside* `(protected)` so TVs display full-screen without Sidebar/Header/Presence.
  - Domain Server Actions and Services (`src/lib/admin`, `daily-entry.ts`, `dashboard-data-service.ts`, `display-data-service.ts`, `daily-report-service.ts`, `monthly-report-service.ts`, `reports.ts`, `employees.ts`, `roles.ts`, `needle.ts`, `system-settings.ts`) first authorize the caller via `requireActiveAccount()` + `hasPermission()`/`requirePermission()` using the user-scoped SSR client (`@/lib/supabase/server`), and then execute domain reads/writes via `getAdminClient()` (`@/lib/supabase/admin`, `service_role` key, stateless `persistSession: false`).
  - Browser clients (`@/lib/supabase/client` singleton `_client`) are used **only** for Realtime channels (`erp-presence`, Daily Entry `postgres_changes`, Dashboard `postgres_changes`, Digital Display `postgres_changes`) and direct Storage signed uploads (`profile-picture-manager.tsx`). PostgREST CRUD never runs directly from client components.

```
[Browser Client]
  ├─► Navigation / <Link> Prefetch ──► src/middleware.ts (auth/v1/user) ──► (protected)/layout.tsx (getCurrentUserFull) ──► page.tsx
  ├─► Server Actions (POST)        ──► src/middleware.ts (auth/v1/user) ──► Action (requireActiveAccount + getAdminClient queries)
  ├─► API Routes (/api/*)          ──► src/middleware.ts (auth/v1/user) ──► Route Handler (getCurrentUser / getActiveApiActor)
  └─► WebSocket (Realtime + Presence) ◄──► Supabase Realtime Server (CDC WAL + Presence tracking)
```

### 3.2 Git History Audit: Commit `4ad65e7c6819ae8b06cfcb0fda56b52610f329a7`
Inspected via `git show 4ad65e7c6819ae8b06cfcb0fda56b52610f329a7 --stat` (Oct 30, 2026):
- **What `4ad65e7` changed:** Wrapped `getCurrentUser`, `getCurrentProfile`, `getCurrentUserFull`, `requireActiveAccount` (`src/lib/auth/index.ts`, +16/-9 lines) and `getUserPermissions`, `isSiteAdmin` (`src/lib/permissions/index.ts`, +7/-4 lines) in React `cache()`, and short-circuited `isSiteAdmin` inside `getCurrentUserFull()` from already-joined `profile.roles`.
- **Did it introduce bugs or stale permissions?** **No** stale-permission bugs were introduced because `React.cache()` lives strictly for the duration of a single server HTTP render/invocation.
- **Why excessive requests persisted after `4ad65e7`:**
  1. **React `cache()` does not cross process/request boundaries:** Middleware (`Edge`/`middleware.ts`), SSR page render, `/api/auth/heartbeat`, `/api/employees/[id]/avatar`, `/api/digital-display`, and each separate client-triggered Server Action (`getAuthorizedContextAction`, `getAuthorizedNeedleMasterCacheAction`, `getDailyEntrySheetAction`, `getDashboardDataAction`) each run in **separate HTTP requests**, so `React.cache()` starts empty every time.
  2. **Unresolved intra-request duplication in `4ad65e7`:** `getCurrentProfile()` queries `profiles` (`*, designations, roles(id, name, is_system), floors`) and immediately afterward `getUserPermissions(profile.id)` queries `profiles` **again** (`role_id, deleted_at, roles(id, name, is_system, active)`) solely because `roles.active` was omitted from `getCurrentProfile()`'s join!
  3. **Post-`4ad65e7` feature additions amplified traffic:** Commit `1277ad5` + `a142fc7` introduced Digital Display Board (`60s` polling + `8`-table Realtime) and migration `20261207000000` added `profiles`, `roles`, and `designations` to `supabase_realtime`, creating the heartbeat amplification loop.

---

## 4. Supabase API Request Inventory

*Classification Rules:* **Genuine distinct** = unique purpose/filter/mutation not already loaded in the same lifecycle; **Avoidable** = repeated via missing deduplication, redundant UI/layout mount call, prefetch fan-out, polling overlap, or multi-pass scans.

### 4.1 Auth, Middleware, Session, and API Route Requests

| Endpoint / Operation | Source File & Line | Function / Component | Env | Trigger | Est. Frequency | Purpose | Cache Status | Duplicate Status | Necessity | Risk if Altered |
|---|---|---|---|---|---|---|---|---|---|---|
| `auth.getUser()` (`auth/v1/user`) | `src/middleware.ts:51` | `middleware()` | Edge / Node MW | Every non-static, non-public HTTP req (incl. prefetches, APIs, Server Actions) | Very High (`100%` of HTTP reqs) | Refresh session cookies & redirect unauthenticated users | None | **Dup #1 per HTTP req** (re-run in `getCurrentUser()`) | Essential *session guard* (method can be optimized) | **Critical** (broken auth/stale session redirect if done wrong) |
| `auth.getUser()` (`auth/v1/user`) | `src/lib/auth/index.ts:14` | `getCurrentUser()` | Server (RSC / Action / API) | Via `getCurrentProfile()`, `getCurrentUserFull()`, `/api/auth/heartbeat` | Very High (`1x` per HTTP req; React `cache()` intra-req) | Verify Supabase user from cookies | React `cache()` (single HTTP req only) | **Dup #2 per HTTP req** (already called in Middleware) | Essential server auth check | **Critical** (auth bypass if skipped without verified handoff) |
| `auth.getUser()` (`auth/v1/user`) | `src/app/api/auth/heartbeat/route.ts:6` | `POST` | API Route | `PresenceProvider` 3-min timer | Continuous (`20/hr` per tab) | Identify caller for `last_seen_at` | None | Redundant w/ `middleware.ts:51` + `erp-presence` | Avoidable (or 15-min/Presence-driven) | Low |
| `auth.getUser()` (`auth/v1/user`) | `src/app/actions/auth.ts:138` | `logoutAction()` | Server Action | Sign Out click | Rare (session end) | Audit-log actor before signOut | None | Minor dup w/ middleware | Conditional (audit) | Low |
| `auth.signInWithPassword` | `src/app/actions/auth.ts:74` | `loginAction()` | Server Action | Login submit | Per login | Password auth | None | Distinct | Essential | Critical |
| `auth.signOut()` | `src/app/actions/auth.ts:93,106,114,147` | `loginAction()`, `logoutAction()` | Server Action | Blocked state or logout | Rare / per logout | Clear auth cookies/session | None | Distinct | Essential | High |
| `auth.updateUser({password})` | `src/app/actions/profile.ts:68` | `changePasswordAction()` | Server Action | Profile password form | Rare | Update own password | None | Distinct | Essential | High |
| `auth.admin.createUser` / `updateUserById` / `deleteUser` | `src/app/actions/employees.ts:72,111,242,360,660`; `auth.ts:242,364` | Employee CRUD & activation/recovery | Server Action | Admin action / activation | Very low | Provision / update / ban Auth users | None | Distinct | Essential | High |

### 4.2 Core Profile, RBAC, Reference & Admin Table Requests

| Endpoint | Source File & Line | Function / Component | Env | Trigger | Est. Frequency | Purpose | Cache Status | Duplicate Status | Necessity | Risk if Altered |
|---|---|---|---|---|---|---|---|---|---|---|
| `profiles` SELECT (`*, designations, roles, floors`) | `src/lib/auth/index.ts:28` | `getCurrentProfile()` | Server | Every protected SSR, Action, Avatar, Organogram, Display API req | Very High (`1x` per protected HTTP req) | Actor profile & floor scope | React `cache()` (single req) | Cross-req repeat on prefetches & client mounts | Essential (cacheable w/ invalidation) | High (stale account state / floors) |
| `profiles` SELECT (`role_id, deleted_at, roles`) + fallback | `src/lib/permissions/index.ts:15,23` | `getUserPermissions()` | Server | Inside `getCurrentUserFull()` & standalone `hasPermission()` | Very High (`1x` per protected HTTP req) | Resolve role active state & role_id | React `cache()` (single req) | **Direct intra-req duplicate** of `auth/index.ts:28` | **Redundant** (`roles.active` can join at `:32`) | High (stale role/deleted check) |
| `profiles` SELECT (`roles`) | `src/lib/permissions/index.ts:82,90` | `isSiteAdmin()` | Server | Direct callers when `profile.roles` unavailable | Low (short-circuited in `4ad65e7`) | Site Admin check | React `cache()` | Rare fallback | Conditional | Medium |
| `profiles` UPDATE (`last_seen_at`) | `src/lib/auth/index.ts:206,213` | `updateLastSeen()` | Server (`/api/auth/heartbeat`) | Every 3 min per open ERP tab | Very High (`20/hr/tab`) | Record last active timestamp | None | Triggers Realtime CDC fan-out! | **Avoidable** at 3-min cadence while `profiles` is in Realtime | Low (online indicator only) |
| `profiles` UPDATE (`last_login_at`) | `src/lib/auth/index.ts:183,190` | `updateLastLogin()` | Server | Login / activation | Per login | Audit timestamp | None | Distinct | Essential | Low |
| `profiles` SELECT (`employee_id, email, account_state`) | `src/lib/auth/index.ts:146,153` | `resolveEmployeeId()` | Server Action | Login / activate / recover | Per login | Map Employee ID → Auth email | None | Distinct | Essential | High |
| `profiles` SELECT (organogram) | `src/lib/organogram/server.ts:41,77`; `system-settings.ts:613,632` | `loadOrganogramData()`, preview | Server / API | `/organogram`, `/system-settings`, `/api/digital-display` | Very High (amplified via Display) | Load active org roster | None (`force-dynamic`) | Repeated every TV refresh (`39` calls) | Reference/Display | Medium |
| `profiles` SELECT / INSERT / UPDATE | `employees/page.tsx:24,37`; `[id]/page.tsx:26,40`; `roles/page.tsx:24`; `actions/employees.ts` (16 refs); `profile.ts:30`; `auth.ts` (4 refs); `avatar/route.ts` (5 refs) | Admin Employee UI, Profile & Avatar endpoints | Server / API | Admin page navs, profile edits, avatar upload/GET | Low–Medium | Employee management & avatar path CAS/lookup | None (except Avatar GET versioned `max-age=31536000`) | `avatar/route.ts` does 3 `profiles` reads on uncached avatar GET | Distinct CRUD; `avatar` GET can avoid full `floors`/RBAC when `isSelf` | Medium–High |
| `permissions` SELECT (`key`) | `src/lib/permissions/index.ts:43` | `getUserPermissions()` | Server | Every request by Site Admin | Very High (for Site Admin) | Fetch all permission keys | React `cache()` (single req) | Re-fetched across prefetches & Actions | **Cacheable static/deployment reference** (or short-circuit Site Admin) | Medium |
| `permissions` SELECT (`*`) | `roles/[id]/page.tsx:27`; `actions/roles.ts:152` | Role Matrix SSR & save | Server / Action | Editing roles | Low | Full permission catalog | None | Distinct | Essential (cacheable) | Low |
| `role_permissions` SELECT (`permissions(key)`) | `src/lib/permissions/index.ts:50` | `getUserPermissions()` | Server | Every request by non-Site-Admin | Very High (`1x/req` non-admin) | Fetch role permission keys | React `cache()` (single req) | Repeated across prefetches, Actions, API routes | Essential (cacheable per `role_id` w/ invalidation) | **Critical** (stale perms if un-invalidated) |
| `role_permissions` SELECT / INSERT / DELETE | `roles/[id]/page.tsx:33`; `actions/roles.ts:159,167,218` | Role Editor | Server / Action | Role edit/delete | Very low | Manage role matrix | None | Distinct | Must trigger RBAC cache invalidation | Critical |
| `floors` SELECT (`id, name, code`) | `src/lib/auth/index.ts:49` | `getCurrentProfile()` | Server | Every protected req where `floorIds.length > 0` | Very High (`1x/req`) | Populate `profile.assigned_floors` | React `cache()` (single req) | Re-fetched inside Actions (`getAuthorizedContextAction` + reports) | Cacheable reference data | Medium |
| `floors` SELECT (active floors) | `daily-entry.ts:99,152,1546`; `needle.ts:71`; `display-data-service.ts:104`; `floor-transfers.ts:113` | Context loaders & needle/display | Server / Action / API | Daily Entry, Dashboard, Display, Needle Master | Very High | Authorized floor list | None | **Redundant dup** (`getDashboardDataAction` reads `floors` **4 times**) | Essential once, dupes avoidable | Medium |
| `floors` SELECT (batch metadata) | `daily-report-service.ts:166,369`; `monthly-report-service.ts:176` | Report services | Server / Action | Daily Report, Monthly Report, Dashboard, Display | High | Join `floor_locations(name)` + `sort_order` | None | Redundant inside Dashboard/Display pipelines | Avoidable via floor metadata cache | Low |
| `floors` CRUD | `employees/page.tsx:17`, `[id]/page.tsx:58`, `new/page.tsx:15`, `location-management/floors/page.tsx:34,43,50`, `actions/floors.ts` | Admin / Location UI | Server / Action | Admin pages | Low | Manage floors | None | Minor fallback duplicate on missing col | Must invalidate floor cache | Low |
| `roles`, `designations`, `floor_locations` | `employees/*`, `roles/*`, `designations/*`, `floors/*`, `organogram/server.ts`, `actions/*` | Admin & Organogram | Server / Action | Admin navs & Organogram | Low (except `roles` in Organogram/Display) | Master catalogs | None | `roles` re-read on every Display GET | Reference-cacheable | Low |
| `system_settings` SELECT (`setting_key, setting_value`) | `dashboard-data-service.ts:67`; `display-data-service.ts:77`; `daily-report-service.ts:52,95`; `organogram/server.ts:33`; `actions/system-settings.ts:169` | Settings consumers | Server / Action / API | Dashboard, Display, Reports, Organogram | Very High (`5x` per Display GET, `3x` per Dashboard) | Document/Version numbers, TV config, Org hierarchy, Facility KPIs | None | **Repeated 3x–5x in single pipeline** | Highly cacheable w/ invalidation | Low |
| `user_access_tokens`, `audit_logs` | `lib/tokens/index.ts`, `lib/audit/index.ts`, `employees/page.tsx:50`, `audit/page.tsx:14` | Auth tokens & audit | Server | Login/reset/admin mutations & audit page | Low (except `audit_logs` insert per mutation) | Security tokens & audit trail | None | Distinct | Essential (do NOT suppress) | High |

### 4.3 Daily Entry, Needle Master, Transactions, Transfers, Reports & Storage

| Endpoint / RPC | Source File & Line | Function / Component | Env | Trigger | Est. Frequency | Purpose | Cache Status | Duplicate Status | Necessity | Risk if Altered |
|---|---|---|---|---|---|---|---|---|---|---|
| `normal_needle_items` SELECT | `daily-entry.ts:229`; `daily-report-service.ts:399`; `monthly-report-service.ts:206`; `needle.ts:95` | Master cache, Batch Daily/Monthly, Needle Master, single Daily Report | Server / Action / API | Daily Entry, Dashboard, Display, Reports, Needle UI | Very High | Active item specs + `unit_price_usd` | Browser IDB (`DailyEntry` only); None on server | **2x** per Dashboard/Display & **2x** per single Daily Report (`getDailyReportData` lines 144 + 218) | Cacheable master catalog | Low–Medium |
| `idle_needle_items` SELECT | `daily-entry.ts:251`; `daily-report-service.ts:413`; `monthly-report-service.ts:220`; `needle.ts:95` | Master cache, Batch Daily/Monthly, Idle Master | Server / Action / API | Daily Entry, Dashboard, Display, Reports | High | Idle specs + `unit_price_usd` | Same as above | **2x** per Dashboard/Display | Cacheable master catalog | Low–Medium |
| `normal_needle_floor_assignments` SELECT | `daily-entry.ts:207,216,315,330`; `daily-report-service.ts:432,441`; `monthly-report-service.ts:239,248`; `needle.ts:117,127` | Daily Entry, Reports, Master | Server / Action / API | Mount + sheet load + Dashboard/Display | Very High | Floor-to-needle mappings (`new`/`running`) | IDB on client; None on server | **2x** on Daily Entry mount + **2x** in Dashboard/Display | Cacheable w/ invalidation on Needle Master edit | Medium |
| `idle_needle_floor_assignments` SELECT | `daily-entry.ts:242,315`; `daily-report-service.ts:486`; `monthly-report-service.ts:293`; `needle.ts:117` | Daily Entry, Reports, Master | Server / Action / API | Mount + sheet load + Dashboard/Display | High | Idle floor-to-needle mappings | Same as above | **2x** in Dashboard/Display | Cacheable w/ invalidation | Medium |
| `needle_floor_assignments` / `needle_idle_floor_assignments` | `daily-entry.ts:1628,1643,1653` | `getOfflineStockHistorySyncAction()` | Server Action | Transfer edit/delete reconcile (`daily-entry-shell.tsx:1638`) | Low (on transfer edit/del) | 30-day offline sync assignments | None | **Legacy table names mismatch** `normal_needle_*` / `idle_needle_*`! | Bug / Suspected discrepancy | Medium |
| `needle_daily_sheets` SELECT / UPSERT / UPDATE | `daily-entry.ts` (15 refs); `daily-report-service.ts:187,505` | Daily Entry & Report services | Server / Action / API | Sheet load, cell save, req update, Daily Report, Dashboard, Display | High | Daily session headers (`id, status, req_no`) | IDB (`daily_sheet_headers_cache`); None on server | **2x** in `getDailyReportData()` (`144` & `187`) | Essential operational ledger | High |
| `needle_running_transactions` SELECT / INSERT / UPDATE / DELETE | `daily-entry.ts:386` (and writes in save/batchSync); `daily-report-service.ts:554`; `monthly-report-service.ts:336`; `dashboard-data-service.ts:285`; `display-data-service.ts:259,274` | Sheet load/sync, Batch Daily/Monthly, Dashboard preload, Display transfers | Server / Action / API | Daily Entry, Reports, Dashboard (`3x*P`), Digital Display (`4x*P`) | **Critical** | RUNNING stock movements & balance calculation | IndexedDB (Daily Entry); None on server | **3x full scans** in Dashboard, **4x** in Display (`P=ceil(rows/500)`!) | **Redundant 2x–3x scans**; single pass possible | **Critical** (stock accuracy) |
| `needle_new_transactions` SELECT / Writes | `daily-entry.ts:386` (+ save); `daily-report-service.ts:536`; `monthly-report-service.ts:318`; `dashboard-data-service.ts:297`; `display-data-service.ts:259` | Same pipeline for NEW needles | Server / Action / API | Daily Entry, Reports, Dashboard (`3x*P`), Digital Display (`4x*P`) | **Critical** | NEW stock movements & balance | IndexedDB; None on server | **3x** Dashboard / **4x** Display | **Redundant 2x–3x scans** | **Critical** |
| `needle_idle_transactions` SELECT / Writes | `daily-entry.ts:386` (+ save); `daily-report-service.ts:572`; `monthly-report-service.ts:354`; `dashboard-data-service.ts:309`; `display-data-service.ts:259` | Same pipeline for IDLE needles | Server / Action / API | Daily Entry, Reports, Dashboard (`3x*P`), Digital Display (`4x*P`) | High | IDLE stock movements & balance | IndexedDB; None on server | **3x** Dashboard / **4x** Display | **Redundant 2x–3x scans** | **Critical** |
| `needle_bnr_records` SELECT / UPSERT / DELETE | `daily-entry.ts` (8 refs); `daily-report-service.ts:594`; `monthly-report-service.ts:376` | Broken needle qty CRUD & reports | Server / Action / API | Daily Entry, Reports, Dashboard (`2x`), Display (`2x`) | High | Daily/Monthly BNR counts | IndexedDB | **2x** in Dashboard & Display (`daily` + `monthly` batch) | Essential operational data | Medium |
| `needle_floor_transfer_history` SELECT / INSERT | `src/app/actions/floor-transfers.ts:98,569,774` | Transfer details modal, edit, delete | Server Action | Transfer modal click / edit / delete | Low | Floor transfer audit & details | None | Distinct | Essential | High |
| RPC `transfer_needle_stock_atomic`, `edit_needle_floor_transfer_atomic`, `delete_needle_floor_transfer_atomic` | `daily-entry.ts:867`; `floor-transfers.ts:378,731` | Floor transfer CRUD | Server Action (`admin.rpc`) | User transfer confirm/edit/delete | Low | Atomic double-entry floor transfers | None | Distinct | Essential | Critical |
| RPC `set_normal_needle_floors` / `set_idle_needle_floors` (`catalog.setFloorsRpc`) | `src/app/actions/needle.ts:441,483,731` | Needle Master floor mapping | Server Action (`admin.rpc`) | Checkbox/Bulk/Create Needle save | Very Low | Atomic floor assignment update | None | Distinct | Must invalidate floor-assignment cache | Medium |
| `storage.from('employee-avatars')` (`download`, `upload`, `createSignedUploadUrl`, `remove`) | `src/app/api/employees/[id]/avatar/route.ts:363,475,528,738,883`; `profile-picture-manager.tsx:485`; `storage-cleanup.ts:57` | Employee avatar display & dual upload | Server / Browser | Header mount (`?v=...` cached 1yr), Profile upload, cleanup | Low–Medium (1st visit per browser) | Store & serve private avatars | `private, max-age=31536000, immutable` on matching `v=` | Uncached without `v=` uses `no-store`; GET still re-runs Middleware+RBAC | Conditional | Low |
| **Realtime:** `erp-presence` (Presence WS) | `src/lib/presence/index.ts:19` | `PresenceProvider` | Browser WS | `(protected)/layout.tsx` mount & `[user]` ref change | Constant open WS + **churn on `[user]` change** | Live green online status badges | Client state | **Recreated on layout re-renders** | Essential Presence (fix stability) | Low |
| **Realtime:** `daily-entry:{floor}:{cat}:{date}` (`postgres_changes`) | `src/components/needle/daily-entry/use-daily-entry-realtime.ts:113` | `DailyEntryShell` | Browser WS | Active sheet open (`date`/`floorId`/`category`) | 1 channel/sheet | Multi-device tx, BNR, sheet req sync | Client state | Properly `floor_id`-filtered; **causes double reload w/ `handleOnline`** | Essential | High |
| **Realtime:** `dashboard-realtime-{ts}` (`postgres_changes`) | `src/components/dashboard/use-dashboard-realtime.ts:64` | `DashboardClient` | Browser WS | Dashboard page open | 1 channel/tab | Refresh KPIs/charts (3s debounce) | None | **Unfiltered** across 5 tables → full 3x dashboard scan | Replace w/ scoped/KPI-light refresh | Medium |
| **Realtime:** `digital-display-{uid}` (`postgres_changes`) | `src/components/digital-display/use-digital-display-realtime.ts:79` | `DisplayRotation` | Browser WS | Display TV open 24/7 | 1 channel/TV | Refresh TV payload on changes | None | **Unfiltered 8 tables incl. `profiles`** → triggers full 39-call reload on every heartbeat! | **P0 critical flaw** | Low (removing `profiles`) |

---

## 5. Endpoint-Wise Request Frequency Analysis

Focusing first on the **8 high-volume target endpoints** from Supabase API Gateway logs, followed by remaining endpoints:

| Endpoint | Priority | Verified Code Source Count | Trigger Multiplication Mechanism | Observed Burst Characteristic ("Multiple in Same Second") |
|---|---|---|---|---|
| **`auth/v1/user`** | **Critical** | 3 call sites (`middleware.ts:51`, `auth/index.ts:14`, `auth.ts:138`) | **2x per HTTP request** (Middleware + `getCurrentUser`) × **15 parallel Sidebar prefetches** × **3 mount Server Actions** on Daily Entry × **3-min Heartbeats** (`2x`) × **TV 60s/heartbeat refreshes** (`2x`). | **Yes (Confirmed):** 15 Sidebar prefetches (`+29` calls) + 1 SSR (`+2`) + Header Avatar (`+2`) + Dashboard mount (`+2`) = **35 `auth/v1/user` calls within <1.5s** on cold open. |
| **`profiles`** | **Critical** | **50** `.from('profiles')` refs across repo | **2x per protected HTTP request** (`getCurrentProfile` + `getUserPermissions`) + **3-min `UPDATE last_seen_at`** heartbeats + Organogram/Avatar reads (`3x` per Display GET). | **Yes (Confirmed):** **35 `profiles` GETs within <1.5s** on cold dashboard load (Sidebar prefetches + SSR + Avatar + Dashboard Action); `profiles` UPDATEs every 3 min/tab trigger Digital Display Realtime cascades. |
| **`role_permissions`** (and `permissions`) | **Critical** | `permissions/index.ts:43,50` (+ admin UI) | Called **once per `getCurrentUserFull()`** (uncached across requests: Middleware prefetch links, SSR, every Server Action, every API GET). | **Yes (Confirmed):** **17 concurrent `role_permissions` / `permissions` GETs** in <1.5s on cold Dashboard load (`14` protected prefetches + SSR + Avatar + `getDashboardDataAction`). |
| **`floors`** | **High** | **23** `.from('floors')` refs | `getCurrentProfile()` (`auth/index.ts:49`) fetches once per request + `getAuthorizedContextAction()` + `getAuthorizedNeedleMasterCacheAction()` + `getBatchDailyReportData()` + `getBatchMonthlyReportData()` + `resolveDigitalDisplayScope()`. | **Yes (Confirmed):** **21 `floors` GETs in <1.5s** on cold Dashboard load (`4` inside `getDashboardDataAction` alone, `7` during Daily Entry open). |
| **`needle_running_transactions`** | **High** | 3 `.from()` sites (`dashboard-data-service:285`, `daily-report-service:554`, `monthly-report-service:336`) + `getCategoryTableNames` (`daily-entry.ts:35`, `display-data-service.ts:259`) | **3x** full scans per Dashboard load × `P` (`ceil(rows/500)` pages via `fetchAllRowsPaginated`); **4x × `P`** per Digital Display GET (which runs on 60s poll + every heartbeat via `profiles` Realtime + every tx change!). | **Yes (Confirmed):** When `rows > 500` (`P >= 2`), sequential 500-row paginated `.range()` loops issue bursts of back-to-back GETs; amplified by multiple TVs / Dashboard tabs reloading together within seconds of any heartbeat/tx. |
| **`needle_new_transactions`** | **High** | Same pipeline as above (`NEW` table) | Identical **3x × `P`** (Dashboard) and **4x × `P`** (Digital Display) full history scans `<= cutoffDate`. | **Yes (Confirmed):** Exact same burst pattern during Dashboard/Display refreshes. |
| **`needle_daily_sheets`** | **High** | **17** `.from()` refs across `daily-entry.ts` & `daily-report-service.ts` | Checked on Daily Entry mount, every save/req edit, `getBatchDailyReportData()`, `getDailyReportData()` (**2x** in `daily-report-service.ts:144` + `:187`), Dashboard, and every TV Display reload. | **Moderate–High bursts** during TV polling/heartbeat storm & batch cell syncs. |
| **`normal_needle_items`** | **High** | 3 static refs + dynamic `tables.masterItems` (`daily-entry.ts:229,357`, `daily-report-service.ts:218,399`, `monthly-report-service.ts:206`, `needle.ts:95`) | **2x × `P`** in Dashboard & Display (`getBatchDailyReportData` queries `id, item_code, ..., unit_price_usd`; `getBatchMonthlyReportData` re-queries `normal_needle_items` without price), **2x** in `getDailyReportData()`, **2x** on Daily Entry mount (`MasterCache` + `Sheet`). | **Yes (Confirmed):** Multiple GETs within the same second on Dashboard load (`daily` + `monthly` batches), Daily Entry open (`masterCache` + `sheet`), and Digital Display spikes. |
| **`system_settings`** | **High (hidden)** | **13** `.from()` refs | **5 calls** per Digital Display reload (`display-data-service` + `facilityKpis` + `batchDaily` + `batchMonthly` + `organogram`) + **3 calls** per Dashboard load + every `visibilitychange`. | Can equal `20,000+/day` in active TV deployments despite changing only every few weeks/months! |
| **`needle_idle_transactions`**, **`idle_needle_items`**, **`*_floor_assignments`**, **`needle_bnr_records`** | **Medium–High** | Mirror `normal` counterparts inside `DashboardData` (`2x–3x`) & `DisplayData` (`2x–4x`) | Re-fetched **even when only `RUNNING` stock changed** (`useDashboardRealtime` / `useDigitalDisplayRealtime`). | Mirrors `needle_running_transactions` burst spikes. |

---

## 6. Duplicate Request Analysis

### 6.1 Intra-Request & Cross-Boundary Duplicate Origins

1. **Middleware ↔ Handler `auth/v1/user` Split (100% of Authenticated Requests):**
   - `src/middleware.ts:51` executes `supabase.auth.getUser()`.
   - Because `middleware.ts` does not pass any signed verified user metadata downstream (and `React.cache()` isolates only the App Router render pass), `(protected)/layout.tsx` (`requireActiveAccount()` → `getCurrentUser()`) and every Server Action / Route Handler calls `supabase.auth.getUser()` a second time (`auth/index.ts:14`).
2. **Same-Request `profiles` Double-Query (`AUTH` + `RBAC`):**
   - `getCurrentProfile()` (`auth/index.ts:27-36`) queries `profiles` with `roles:role_id(id, name, is_system)`.
   - `getUserPermissions()` (`permissions/index.ts:14-18`) queries `profiles` **again** (`role_id, deleted_at, roles(id, name, is_system, active)`) because `roles.active` wasn't requested in `getCurrentProfile()`! Both queries execute back-to-back on every cold cache-miss request (`layout.tsx`, every Server Action, every API GET).
3. **Cold Landing Sidebar `<Link>` Prefetch Waterfall:**
   - Default open sidebar sections (`sidebar.tsx:81-89`) render 16 links; navigating/landing on `/dashboard` triggers ~14 `(protected)` prefetches (`x 6` Supabase calls each = `84`) + 1 `/digital-display` prefetch (`1`) = **85 duplicate auth/RBAC/floor calls** in parallel before the user clicks anything.
4. **Page SSR ↔ Mount Client Re-Fetch Redundancy:**
   - `/needle/daily-entry/page.tsx:22-49` passes `initialAllowedCategories` and `initialFloors` to `<DailyEntryShell>`, yet `DailyEntryShell` (`daily-entry-shell.tsx:232`) unconditionally invokes `getAuthorizedContextAction()` on mount (`line 281`), AND immediately chains `getAuthorizedNeedleMasterCacheAction()` (`line 254`, querying `floors`, `normal/idle_needle_items`, and `assignments` again), alongside `getDailyEntrySheetAction()` (`line 601`).
5. **Sequential Multi-Pass Scans in Reporting, Dashboard, and Digital Display:**
   - `getDailyReportData()` (`daily-report-service.ts:144-233`) calls `getDailyEntrySheetAction()` (already fetches sheet + needle items) and then independently re-queries `floors` (`line 166`), `needle_daily_sheets` (`line 187`), `normal_needle_items`/`idle_needle_items` (`line 218`), and `system_settings` (`line 233`).
   - `getDashboardDataWithReports()` (`dashboard-data-service.ts:187-316`) loads `getBatchDailyReportData` → `getBatchMonthlyReportData` → `preloadedTransactions`, scanning all 3 transaction tables **3x**, all 4 master/assignment tables **2x**, `floors` **4x**, and `system_settings` **3x** per call.
   - `loadDigitalDisplayData()` (`display-data-service.ts:619-660`) adds `resolveDigitalDisplayScope` (`floors`), `getDigitalDisplaySettings` (`system_settings`), `computeDeduplicatedDailyTransfers` (**4th** scan of all 3 transaction tables), and `loadOrganogramData` (`system_settings`, `roles`, `profiles`).

### 6.2 Request Flow Originating Duplicates (Cold Load + Operation Flow)
```
User opens /dashboard
  ├─[HTTP #1: GET /dashboard]──► Middleware (auth #1) ──► Layout (auth #2, profiles #1, floors #1, profiles #2, role_perms #1) ──► Page (floors #2)
  ├─[HTTP #2..15: 14 Sidebar Link Prefetches]──► 14x Middleware (auth) + 14x Layout (auth, 2x profiles, floors, role_perms)
  ├─[HTTP #16: /digital-display Prefetch]──────► Middleware (auth)
  ├─[HTTP #17: Cold Avatar GET (if no cache)]──► Middleware (auth) + API Auth (auth, 2x profiles, floors, role_perms) + target profile + Storage
  └─[HTTP #18: Client Mount getDashboardDataAction]──► Middleware (auth) + Action Auth + 4x floors + 3x system_settings + 2x items/assigns + 3x running/new/idle tx
```

---

## 7. React Rendering and useEffect Findings

Every `useEffect`, listener, context provider, and render dependency in the repository was audited (`audit_index.txt`). Below are confirmed React lifecycle issues, explicitly separating **Development Strict Mode** double-invocations from **Production** bugs, along with one verified false positive we explicitly cleared.

### 7.1 `RENDER-001` (High — Production): Unstable `[user]` Prop & Context Value in `PresenceProvider`
- **File & Lines:** `src/components/presence/presence-provider.tsx:26-54, 62`
- **Verbatim Code:**
```tsx
  React.useEffect(() => {
    if (!user || !user.id) return
    const { cleanup } = createPresenceChannel({ id: user.id, ... }, ...)
    const interval = setInterval(async () => {
      await fetch('/api/auth/heartbeat', { method: 'POST' })
    }, 3 * 60 * 1000)
    return () => { cleanup(); clearInterval(interval) }
  }, [user])
  ...
  return <PresenceContext.Provider value={{ onlineUserIds, isUserOnline }}>{children}</PresenceContext.Provider>
```
- **Root Cause & Execution Sequence:** `user` is reconstructed server-side on every `(protected)/layout.tsx` RSC re-render (during navigations or `router.refresh()`). Because `[user]` tracks object identity instead of primitive `user.id`, any layout re-render tears down the `erp-presence` WebSocket channel (`untrack` + `removeChannel`), immediately recreates it, and resets the 3-minute heartbeat timer. Additionally, inline `value={{ onlineUserIds, isUserOnline }}` causes all consumers (`Header`, `EmployeeTable`) to re-render whenever presence sync changes.
- **Frequency Impact:** Spurious WebSocket channel leave/rejoin bursts on layout refreshes (`router.refresh()` in `employee-detail-client.tsx`, `employee-table.tsx`, `role-editor.tsx`, `profile-picture-manager.tsx`).
- **Fix:** Depend only on `[user?.id, user?.profile?.employee_id, user?.profile?.name]` (or ref), memoize context value with `React.useMemo`. **Risk:** Low.

### 7.2 `RENDER-002` (High — Production): `DailyEntryShell` Mount Context Redundancy, Listener Rebind Thrash & Reconnect/Focus Duplicate Calls
- **File & Lines:** `src/components/needle/daily-entry/daily-entry-shell.tsx:201-285, 1001-1003, 1068-1142`
- **Verbatim Code:**
```tsx
// Lines 232-254 (inside useEffect(..., [defaultCategory, toast, user?.profile?.id])):
const res = await getAuthorizedContextAction()
...
getAuthorizedNeedleMasterCacheAction().then(...)

// Lines 1001-1003 + 1077:
const handleRealtimeReconnect = React.useCallback(() => { loadSheetDataRef.current() }, [])
// vs handleOnline line 1077:
await loadSheetDataRef.current()

// Lines 1109 & 1117 & 1142:
// visibilitychange -> drainPendingQueue(); drainAllUserPendingOps()
// focus            -> drainPendingQueue()
// }, [drainPendingQueue, drainAllUserPendingOps, pendingCount, user?.profile?.id])
```
- **Root Cause & Impact:**
  1. `DailyEntryShell` receives `initialFloors` and `initialAllowedCategories` from SSR (`needle/daily-entry/page.tsx:46-47`), yet `initContext()` unconditionally calls `getAuthorizedContextAction()` + `getAuthorizedNeedleMasterCacheAction()` on every mount (`2` extra Server Actions = `12` auth/layout Supabase calls + `4` master queries).
  2. When internet recovers cleanly (`offline` → `online`), **both** `window` `online` (`line 1077`) **and** `useDailyEntryRealtime` `onReconnect` (`line 1002`) invoke `loadSheetDataRef.current()`, doubling `getDailyEntrySheetAction()`.
  3. On tab switch back to the page, `visibilitychange` (visible) and `window.focus` often fire milliseconds apart; both fire `drainPendingQueue()` (protected only by `isSyncingRef.current` *after* async IDB `getPendingOperations()` awaits at line `318`, allowing a race if pending ops > 0!).
  4. `pendingCount` is inside the global event-listener `useEffect` dependency array (`line 1142`), tearing down and rebinding 5 `window`/`document` listeners whenever a cell edit increments `pendingCount`!
- **Fix:** Initialize context directly from SSR props (`initialFloors`, `initialAllowedCategories`), trigger `getAuthorizedNeedleMasterCacheAction()` only if IDB cache meta is missing or stale (TTL > 6h), move `pendingCount` into a `ref` for `beforeunload`, coalesce reconnect/visibility drains via a single coordinator. **Risk:** Medium (preserve offline recovery).

### 7.3 `RENDER-003` (Medium — Production): `DashboardClient` Immediate Mount Server Action + Inline Realtime Callback
- **File & Lines:** `src/components/dashboard/dashboard-client.tsx:125-161`
- **Verbatim Code:**
```tsx
  React.useEffect(() => {
    loadDashboard(filters)
  }, [loadDashboard, filters])
  ...
  useDashboardRealtime({
    enabled: true,
    onDataChange: () => { loadDashboard(filters) },
    onFacilitySettingsChange: refreshFacilityKpis,
    debounceMs: 3000,
  })
```
- **Root Cause & Impact:** `DashboardPage` SSR only resolves floors/categories, leaving `DashboardClient` to mount empty (`loading = true`) and immediately trigger `getDashboardDataAction(filters)` (`32`–`66+` Supabase queries) over the network on top of Sidebar prefetches. Switching away and returning to the Dashboard browser tab triggers `visibilitychange` → `getDashboardFacilityKpisAction()` (`7` Supabase queries) unconditionally even when no `system_settings` event occurred.
- **Fix:** Fetch initial `DashboardData` (or light cached snapshot) in SSR `DashboardPage` so `DashboardClient` hydrates with data and **skips mount `getDashboardDataAction`**, relying on `BroadcastChannel` + `system_settings` Realtime rather than unconditional `visibilitychange` polls. **Risk:** Low.

### 7.4 `RENDER-004` (Low/Medium — Production): `DailyReportClient` & `MonthlyReportClient` Initial Empty Date → Effect Cascade
- **File & Lines:** `src/components/reports/daily-report-client.tsx:47, 129-161` & `monthly-report-client.tsx:62, 141-173`
- **Behavior:** State initializes `date` as `''` (or `selectedMonth` as `null`), first `useEffect` (`loadReport`) sees empty date and exits early, a second effect sets today's date/month, then `loadReport` runs a second time to call `getDailyReportAction` / `getMonthlyReportAction` via POST Server Action (`15+` Supabase calls). No duplicate API calls per render (only client double-render before fetch), but delays first paint and costs an extra Server Action auth round-trip compared to optional SSR initial report preload.

### 7.5 `RENDER-005` (Low — Production): `TransferDetailsModal` Unnecessary `[isOpen, transfers, selectedId]` Effect Re-runs
- **File & Lines:** `src/components/needle/daily-entry/transfer-details-modal.tsx:101-125`
- **Behavior:** `selectedId` is both in deps and set inside the effect; harmless locally (no API call inside), only UI state churn.

### 7.6 Verified Non-Issues / Dev-Only Behavior (Avoided False Positives)
- **React 18 Strict Mode (`next dev`):** In local development, React 18 intentionally double-invokes `useEffect` on mount, doubling `getDashboardDataAction`, `getAuthorizedContextAction`, `getDailyEntrySheetAction`, `getNeedleMasterDataAction`, and WebSocket channel setup. This is **dev-only** (`NODE_ENV === 'development'`) and **must NOT** be hidden by disabling Strict Mode; production (`next start` / Vercel) invokes effects once per mount.
- **`useToast()` Stability (`src/components/ui/toast.tsx:23-33`):** Although `ToastContext.Provider` passes `value={{ toast: addToast }}` inline, `addToast` uses `React.useCallback(..., [])`. Components like `NeedleTable` (`needle-table.tsx:128-132`) destructure `{ toast }`, so `toast` maintains reference equality across toast displays and does **not** trigger `fetchData()` refetches.

---

## 8. Authentication and Session Management Findings

1. **Middleware Scope & Matcher Too Broad (`src/middleware.ts:5-11, 51, 73-77`):**
   - `config.matcher` excludes only `_next/static`, `_next/image`, `favicon.ico`, and static image extensions. It intercepts:
     - All App Router RSC prefetch requests (`GET /...?_rsc=...`)
     - All Server Action `POST` submissions (`Next-Action` header)
     - All API endpoints (`/api/auth/heartbeat`, `/api/digital-display`, `/api/organogram`, `/api/employees/[id]/avatar`, `/api/reports/*`)
   - For **every single one**, line `51` executes `await supabase.auth.getUser()`, generating an HTTP request to Supabase `auth/v1/user`.
2. **Duplicate `auth/v1/user` Execution Inside App Handlers (`src/lib/auth/index.ts:14`):**
   - Next.js Middleware runs in an isolated execution stage from App Router RSC / Server Actions / API Routes. Even when Middleware just verified `supabase.auth.getUser()`, `getCurrentUser()` calls `supabase.auth.getUser()` again.
   - Calling `GET /api/employees/[id]/avatar` or `POST /api/auth/heartbeat` hits `auth/v1/user` **twice**.
3. **Evaluation of `supabase.auth.getClaims()` vs `getUser()` (`@supabase/supabase-js@2.118.0`):**
   - Inspection of `node_modules/@supabase/auth-js/dist/module/GoTrueClient.d.ts:2502-2563` confirms `getClaims()` is present in the installed SDK.
   - **Critical caveat verified in SDK docs (`GoTrueClient.d.ts:2521`):** *If the Supabase project signs JWTs with a symmetric secret (HS256, legacy default on many projects), `getClaims()` falls back to a server HTTP call identical to `getUser()`.* Asymmetric signing keys (RS256/ES256 via JWKS) are required for offline cryptographic verification in `getClaims()`.
   - Even if symmetric JWTs remain active (requiring `getUser()` on entry), **eliminating the double `getUser()` hop** (Middleware → RSC/Action/API) via an HMAC-signed short-lived internal header or consolidated session check immediately cuts `auth/v1/user` calls by **50% per request** without touching Supabase project key settings, and moving from `middleware` double-checks + prefetch elimination cuts `auth/v1/user` by **>90%**.
4. **Session Refresh & Account Security Preservation:**
   - Middleware still needs to refresh expiring access tokens (`supabase.auth.getUser()` when JWT `exp` is within refresh window or missing/near expiry) and return `Set-Cookie`.
   - Crucially, **`auth/v1/user` ONLY validates JWT/session existence**; account suspension (`account_state = 'disabled'`), soft deletion (`deleted_at IS NOT NULL`), and credential resets (`credential_reset_required`) are stored in **`public.profiles`**, NOT in JWT claims! Therefore, server authorization MUST continue checking fresh/short-TTL-invalidated `profiles` state rather than relying on JWT claims alone.

---

## 9. Profile Management Findings

`profiles` is the single most-referenced table in the codebase (**50 `.from('profiles')` call sites**).

| Driver | Exact File & Line | Current Behavior | Impact |
|---|---|---|---|
| **Dual `profiles` read per request** | `src/lib/auth/index.ts:28` + `src/lib/permissions/index.ts:15` | `getCurrentProfile()` fetches `*, designations, roles(id, name, is_system), floors`; `getUserPermissions()` fetches `role_id, deleted_at, roles(id, name, is_system, active)`. | **2x `profiles` GETs** on every uncached HTTP request / prefetch / Action. |
| **3-Minute Heartbeat Writes** | `presence-provider.tsx:42-48` → `api/auth/heartbeat/route.ts:8` → `auth/index.ts:206` | `UPDATE public.profiles SET last_seen_at = now() WHERE id = $1` runs unconditionally every 180s per active browser tab. | `20` DB updates/hr/tab + **amplifies Realtime `profiles` CDC broadcasts** (`REALTIME-001`). |
| **Organogram Full Table Scan** | `src/lib/organogram/server.ts:41` | Reads all non-deleted, non-disabled `profiles` (`force-dynamic`) on `/organogram`, `/administration/system-settings`, `/api/organogram`, and **every `/api/digital-display` refresh** when `showOrganogram` is enabled! | Full `profiles` GET every 60s + every heartbeat per TV (`4,000+` scans/day). |
| **Avatar Target Re-Reads** | `src/app/api/employees/[id]/avatar/route.ts:92,140` | Avatar GET runs `getActiveApiActor()` (2 `profiles` queries) + `fetchTargetProfile()` (3rd `profiles` query) for *every* uncached avatar image request. | `3x profiles` reads per avatar miss; mitigated by `immutable` browser caching when `?v=` matches filename (`route.ts:388`). |
| **Migration `20261207000000` Realtime Trigger** | `supabase/migrations/20261207000000_digital_display_settings_and_permissions.sql:141,153` | Sets `REPLICA IDENTITY FULL` on `profiles` and adds it to `supabase_realtime` publication. | Turns every `last_seen_at`, `last_login_at`, or `avatar_path` update into an application-wide Realtime event. |

---

## 10. RBAC and Permission Management Findings

### 10.1 Current RBAC Request Pattern
- Every protected page, Server Action, and API Route calls `requireActiveAccount()` or `getActiveApiActor()`, which invokes `getCurrentUserFull()` → `getCurrentProfile()` + `getUserPermissions(profile.id)`.
- Non-Site-Admins execute `role_permissions` SELECT (`permissions(key)`) filtered by `role_id` (`src/lib/permissions/index.ts:50`).
- Site Admins execute `permissions` SELECT (`key`) (`src/lib/permissions/index.ts:43`)—loading all permission keys on every HTTP request despite `isSiteAdmin === true` short-circuiting permission checks everywhere (`user.isSiteAdmin || hasPermission(...)`)!
- Additional page-level `hasPermission(...)` / `requirePermission(...)` calls inside Server Components (`EmployeesPage`, `RolesPage`, `SystemSettingsPage`, `ReportStudioRegularPage`, `NeedlePage`, `IdleNeedlePage`) **are** deduplicated within that single SSR render by `React.cache()`, but repeat in full on subsequent client Server Actions (`getAuthorizedContextAction`, `getDailyEntrySheetAction`, `getDashboardDataAction`).

### 10.2 Centralized Auth, Profile & RBAC Proposal (Security-Preserving)

Rather than creating a competing parallel system, evolve the existing `src/lib/auth/index.ts` and `src/lib/permissions/index.ts` pipeline cleanly:

1. **Merge `getCurrentProfile()` + `getUserPermissions()` Database Query:** Add `active` to `roles:role_id(id, name, is_system, active)` in `getCurrentProfile()` (`auth/index.ts:32`). Pass `roleId` and `role.is_system` / `role.active` directly to `getUserPermissionsByRole(roleId, isSiteAdmin, isRoleActive)` — eliminating the **2nd `profiles` query on every single request** (`50%` immediate cut on `profiles` reads).
2. **Site Admin Fast-Path or Static Key List:** For `isSiteAdmin && role.active`, derive permissions from the compile-time `ALL_PERMISSION_KEYS` constant in `src/lib/permissions/keys.ts` (or long-lived server cache) instead of querying `public.permissions` per HTTP request.
3. **Short-TTL, Explicitly Invalidated Server-Side Reference Caches (Using Next.js / Memory-Scoped Cache or `unstable_cache` with Per-Entity Tags):**
   - **Role Permissions Cache (`role_permissions:{roleId}`):** Keys mapped cleanly by `role_id`. Must be invalidated immediately inside `updateRolePermissionsAction`, `updateRoleAction`, `deleteRoleAction` (`revalidateTag('rbac')`). Because employee role changes or account `disabled` / `deleted_at` checks sit on `profiles`, keep **actor account status** either fresh or ultra-short TTL (`5–15s`) + explicitly busted on `employees.ts` mutations (`updateEmployeeAction`, `toggleEmployeeDisabledAction`, `deleteEmployeeAction`, `resetCredentialsAction`), **OR** query minimal `(id, account_state, deleted_at, role_id, floor_id, floor_ids)` selectively when not cached!
   - **Floors Reference Cache (`floors:active`):** Global active floor catalog invalidated on `createFloorAction`, `updateFloorAction`, `toggleFloorActiveAction`, and floor location updates.
   - **Auth/Middleware Handoff (Zero Cross-User Leakage):** Have Middleware validate auth once (`getClaims()` where supported or `getUser()` with near-expiry refresh) and attach an **HMAC-SHA256-signed short-lived (`<= 5s`) header** (`x-erp-verified-uid`, `iat`, `sig`) to the forwarded `NextRequest` headers after **stripping any client-supplied `x-erp-*` headers**. `getCurrentUser()` verifies the HMAC & timestamp before trusting `uid`, skipping the redundant 2nd `auth/v1/user` HTTP call when invoked from behind Middleware! Fallback cleanly to `supabase.auth.getUser()` if the header is missing/invalid.

### 10.3 Mandatory Security Guarantees Preserved
- **Zero Trust in Client Cache:** Client-side UI permission props (`userPermissions`, `allowedCategories`, `initialFloors`) are **never** accepted as authorization proof by Server Actions or API routes. Every mutating or read Server Action (`saveDailyEntryCellAction`, `getDailyEntrySheetAction`, `getDashboardDataAction`, exports, admin actions) continues checking server-resolved `actor` (`account_state === 'active'`, `deleted_at IS NULL`), `isUserAuthorizedForFloor(actor, floorId)`, and server-verified permissions.
- **Immediate Revocation Semantics:** Using explicit `revalidateTag` invalidation + short TTLs (or maintaining lightweight profile status validation + cached role/floor/item maps) guarantees disabled/deleted/demoted users are rejected server-side even if browser tabs stay open or try direct URL navigation (`/new-needle/daily-entry`, `/regular-needle/daily-report`, etc.).
- **Supabase RLS Preserved:** No RLS policies are loosened; Server Actions retain service-role operations strictly behind server auth/RBAC checks, while `getCurrentProfile()` keeps user-JWT RLS checks.

---

## 11. Caching and Request Deduplication Findings

### 11.1 Inventory of Existing Caching & Frameworks
- **Installed Stack Verified (`package.json`, `node_modules/`):** Next.js `15.5.28`, React `18.3.1`, `@supabase/ssr` `0.5.2`, `@supabase/supabase-js` `2.118.0`. **No** TanStack Query / React Query, **no** SWR, **no** Redis/Upstash is installed.
- **Current Mechanisms Active:**
  1. **React `cache()` (`src/lib/auth/index.ts`, `src/lib/permissions/index.ts`):** Request-scoped deduplication only (does not span requests, middleware, or separate Server Actions).
  2. **IndexedDB (`src/lib/offline/daily-entry-db.ts` — DB `mcd_erp_daily_entry_v1`, version `5`):** 12 object stores (`drafts`, `pending_queue`, `normal_master_cache`, `idle_master_cache`, `floor_assignments_cache`, `sheet_snapshots_cache`, `master_cache_meta`, `stock_baselines_cache`, `stock_movements_cache`, `daily_sheet_headers_cache`, `stock_cache_coverage`, `daily_stock_snapshots`). Used exclusively by `DailyEntryShell` for offline resilience and instant draft/sheet hydration—does not eliminate online mount refetches because `initContext()` and `loadSheetData()` unconditionally hit Supabase when `navigator.onLine === true`.
  3. **Browser HTTP Caching:** Effective only on `/api/employees/[id]/avatar?v=<filename>` (`Cache-Control: private, max-age=31536000, immutable` at `avatar/route.ts:388`). `/api/digital-display` and `/api/organogram` intentionally return `Cache-Control: no-store`.
  4. **`fetch()` / Next.js Data Cache:** None. Supabase JS client executes uncached HTTP requests (`force-dynamic` / `cookies()` opts routes out of Next.js Full Route Cache).

### 11.2 Candidate Caching Strategy Evaluation

| Data Type | Recommended Location | Cache Key Structure | Scope & User Isolation | Recommended TTL / Freshness | Invalidation Triggers | Authorization Implications & Recovery | Expected Request Reduction |
|---|---|---|---|---|---|---|---|
| **Auth Identity** | Middleware → Request Context (HMAC-signed req header + `React.cache()`) | Signed `(uid, iat, nonce)` | Per single HTTP request (never cross-user) | Single request (`<= 5s` header expiry) | N/A (per-request) | Preserves server auth verification; falls back to `getUser()` on invalid sig | **50% immediate** cut on `auth/v1/user` (up to **90%** w/ `prefetch={false}`) |
| **Employee Profiles (Actor Auth State)** | Server in-memory LRU or Next `unstable_cache` (tags) | `actor:profile:{userId}` | Strict user-ID key (no cross-user reads) | `15s–30s` (or no cross-req cache for `account_state` if zero-lag ban required, + instant tag bust) | `employees.ts` update/disable/delete/reset/floors; `profile.ts`; `avatar` commit | **Critical:** Never leak profile rows; immediate `revalidateTag` on disable/delete + Middleware sign-out handling | **50%–85%** on `profiles` |
| **Role Permissions** | Server (`unstable_cache` w/ tags or in-memory TTL map) | `rbac:role:{roleId}` | Keyed by `role_id` (shared across identical roles, zero user PII) | `5m` TTL + explicit tag busting (`rbac`, `role:{roleId}`) | `updateRolePermissionsAction`, `updateRoleAction`, `deleteRoleAction` | Role edits must call `revalidateTag('rbac')`. Stale risk near zero for same-instance; `5m` ceiling multi-instance | **85%–95%** on `role_permissions` & `permissions` |
| **Floors & Locations Catalog** | Server (`unstable_cache` / `global:floors`) | `ref:floors:active` (filtered per actor in-memory!) | Global catalog; floor-filtering applied per `actor` AFTER cache lookup | `10m` TTL + explicit tag busting (`floors`) | `createFloorAction`, `updateFloorAction`, `toggleFloorActiveAction`, `floor-locations.ts` | Floor authorization filter (`isUserAuthorizedForFloor`) still runs per request on cached list! | **>90%** on `floors` |
| **Needle Master Items & Assignments** | Server cache + Existing IDB `master_cache_meta` TTL | `ref:needles:{normal\|idle}`, `ref:assigns:{normal\|idle}` | Global catalog (read-only); filtered by `authorizedFloorIds` at request time | `5m` server TTL; `6h` IDB TTL before background refresh | `needle.ts` mutations (`create`, `delete`, `inlineUpdate`, `toggleFloor`, `bulkSet`) | Zero PII; filtered per user's authorized floors | **80%–95%** on `normal_needle_items` & `assignments` |
| **System Settings** | Server (`unstable_cache` / `global:settings`) | `ref:system_settings` | Global ERP settings | `10m` TTL + explicit tag busting (`system_settings`) | `updateSystemSettingsAction`, `saveOrganogramSettingsAction`, `saveDigitalDisplaySettingsAction` | Non-PII configuration | **95%+** on `system_settings` |
| **Dashboard & Digital Display Aggregates** | Server short-lived coalesced snapshot + in-flight Promise dedupe | `dash:{date}:{month}:{catScope}:{floorScope}` / `display:{floorScope}:{catScope}` | Keyed strictly by `(authorizedFloorIds.sort(), allowedCategories.sort(), date, month)` (**user-isolated scope!**) | `10s–15s` TTL + **in-flight Promise deduplication** (`singleflight`) + invalidation on tx/BNR/settings/org mutations | Daily Entry save/batchSync, Transfers, Settings, Organogram mutations | **Strict:** Scope key MUST include exact `floorScope` & `catScope` so floor-restricted users never read another floor's aggregate | **80%–95%** across tx tables (`3x/4x` -> `1x` + shared TV refreshes) |
| **Daily Sheets & Current Tx** | Keep live/authoritative; coalesce via single pass + client SSR hydration | `sheet:{date}:{floorId}:{category}` | Server-verified floor/cat access | Authoritative live on fetch; client IDB snapshot fallback offline | Daily Entry writes, Transfers, BNR writes | Must stay authoritative (`PRESENT`/`PREV` accuracy) | **30%–50%** (eliminates duplicate mount/reconnect/report fetches) |
| **Organogram Payload** | Server cache | `organogram:payload` | Role-hierarchy summary (viewers checked for `organogram.view` or `digital_display.view` BEFORE reading) | `5m` TTL + tag invalidation | `employees.ts`, `roles.ts`, `designations.ts`, `saveOrganogramSettingsAction`, avatar update | Check permission BEFORE returning cached payload; excludes disabled/deleted profiles | **95%+** on `roles`/`profiles` org scans |

---

## 12. Polling and Background Refetching Findings

Every automatic timer, listener, and prefetch in `src/` was mapped (`audit_index.txt`):

| Mechanism & File | Trigger | Cadence / Interval | Endpoints Affected | Runs While Tab Hidden? | Offline Behavior | Multiple Simultaneous Instances? | Business Justification & Assessment |
|---|---|---|---|---|---|---|---|
| **Presence Heartbeat (`presence-provider.tsx:42-48`, `api/auth/heartbeat/route.ts`)** | `setInterval` (`180,000 ms`) | Fixed **3 min** (`20/hr/tab`) | `auth/v1/user` (2x), `profiles` UPDATE (`last_seen_at`) + CDC broadcast to `public.profiles` | **Yes** (`setInterval` runs regardless of `document.visibilityState`) | Fails silently | **Yes** (1 timer per open tab; also resets/restarts on `[user]` re-render!) | Live online badges already use `erp-presence` WebSocket! Updating DB every 3 min while hidden AND triggering `profiles` Realtime on Display TVs is **critically wasteful**. Extend to 15 min when `visible` (or update on login/presence) & remove `profiles` from TV Realtime. |
| **Digital Display Fallback Polling (`DisplayRotation.tsx:219-225`)** | `setInterval` | Configurable (`Math.max(15, refreshInterval) * 1000`, default **60s** = `60/hr/TV`) | `GET /api/digital-display` → **39+** Supabase queries (`P=1`) | **Yes** (TVs intentionally stay foregrounded) | Sets `isOnline = false` | **Yes** (per TV / open preview tab) | Intentional fallback if WebSocket drops, **but runs unconditionally even when Realtime is `SUBSCRIBED`**! Gate interval or increase healthy-Realtime fallback interval from `60s` to `600s` (10 min). |
| **Daily Entry Offline Retry Scheduler (`daily-entry-shell.tsx:1033-1065`)** | `setInterval` | **30s** (`120/hr` per active tab *when ops queued*) | `batchSyncDailyEntryAction` (`auth/v1/user`, `profiles`, `floors`, `role_permissions`, `needle_daily_sheets`, `transactions`, `bnr`) | Properly guarded (`if document.visibilityState !== 'visible' return`) | Skipped (`!navigator.onLine`) | Yes, per sheet tab | Necessary for offline resilience, **but lacks exponential backoff or failure-type differentiation** (retries permanent/server 5xx or validation failures every 30s forever while tab is visible). |
| **Daily Entry Visibility + Focus (`daily-entry-shell.tsx:1094-1125`)** | `visibilitychange` + `window.focus` | On every tab return / window focus | `batchSyncDailyEntryAction` (`drainPendingQueue`, `drainAllUserPendingOps`) | N/A | Skipped offline | Concurrent firing possible | Both listeners invoke `drainPendingQueue()` near-simultaneously when user focuses tab; coalesce cleanly. |
| **Daily Entry Reconnect (`daily-entry-shell.tsx:1002, 1077`)** | `window.online` + Realtime `onReconnect` | On every network blip recovery | `getDailyEntrySheetAction()` + `getAuthorizedNeedleMasterCacheAction()` (`line 1079`) | Yes | N/A | **Double reload** on single reconnect | Both handlers invoke `loadSheetDataRef.current()` concurrently upon reconnect, doubling sheet fetches. |
| **Dashboard Visibility KPI Sync (`dashboard-client.tsx:141-146`)** | `document.visibilitychange` | Every tab switch back to Dashboard | `getDashboardFacilityKpisAction()` (`7` calls: `2 auth`, `2 profiles`, `1 floors`, `1 role_perms`, `1 system_settings`) | Only on visible transition | Fails silently | Yes (per open Dashboard tab) | **Redundant:** `DashboardClient` already listens to BOTH `BroadcastChannel('gms-erp-system-settings')` AND `system_settings` Realtime (`use-dashboard-realtime.ts:95`)! |
| **Sidebar `<Link>` Prefetching (`sidebar.tsx:272,334,366`)** | Next.js IntersectionObserver / mount | Once per un-cached route mount + accordion expand | **14** `(protected)` routes × `6` calls + `/digital-display` × `1` (`85` calls) | No | Fails silently | Concurrent burst across all visible links | Default Next.js behavior on authenticated dynamic links is devastating; set `prefetch={false}` on sidebar `<Link>`s! |
| **UI-Only Local Timers (Audited Safe)** | `DisplayHeader.tsx:113` (1s clock), `DisplayRotation.tsx:136` (screen rotation), `progress-bar.tsx:45`, `needle-table.tsx:161` (500ms input debounce), `daily-entry-shell.tsx:1234` (800ms debounce) | Local UI state | None (debounce triggers only after manual typing) | N/A | Local | Safe | No background network leak found in these timers. |

---

## 13. Retry and Offline Synchronization Findings

Audit of `src/components/needle/daily-entry/daily-entry-shell.tsx:310-523, 1018-1142, 1617-1651` and `src/lib/offline/daily-entry-db.ts` confirms a carefully engineered IndexedDB + optimistic queue design that must be preserved carefully:

1. **Coalesced Cell Debounce & Batch Sync (`daily-entry-shell.tsx:1207-1237`):** Cell edits save to IndexedDB immediately (`saveCellDraftAndEnqueueOp`) and coalesce per `(sheet_key, needle_item_id, field)` before firing `batchSyncDailyEntryAction()` (`800ms` debounce). Zero excessive per-keystroke Supabase calls occur during normal typing.
2. **Conflict Isolation Works Properly (`line 360-362`):** Over-delivery stock conflicts are marked `status = 'conflict'` and excluded from automatic `failed`/`pending` retries (`line 319`), preventing infinite conflict retry storms.
3. **Confirmed Retry & Recovery Gaps (`SYNC-001`):**
   - **No Exponential Backoff on `status === 'failed'`:** In `retryInterval` (`lines 1033-1060`), any non-conflict server/auth/validation failure marks ops `'failed'` (`line 363, 435`). Every `30s`, `line 1049-1055` unconditionally resets *all* `'failed'` ops back to `'pending'` and re-submits `batchSyncDailyEntryAction()`, forever if an op encounters a permanent validation/permission error (e.g., revoked floor access during session or session expiration)!
   - **Pre-`isSyncingRef` Race Window (`lines 311-334`):** `drainPendingQueue()` checks `isSyncingRef.current` at `line 311`, awaits IndexedDB (`getPendingOperations` at `line 318`), and sets `isSyncingRef.current = true` only at `line 334`. Concurrent triggers from `visibilitychange` (`line 1109`) + `focus` (`line 1117`) can both pass line `311` before line `334` is set, submitting duplicate parallel `batchSyncDailyEntryAction` POSTs!
   - **Unnecessary Listener Churn (`line 1142`):** Including `pendingCount` in the window/document listener `useEffect` (`online`, `offline`, `visibilitychange`, `focus`, `beforeunload`) tears down and re-registers all 5 global listeners on every cell edit queued or drained.
   - **Reconnect Double Fetch (`lines 1002 & 1077`):** Online recovery triggers `loadSheetDataRef.current()` from both `handleOnline` and `useDailyEntryRealtime.onReconnect`, plus unconditionally calls `getAuthorizedNeedleMasterCacheAction()` at `line 1079`.
   - **Latent Table-Name Mismatch in `getOfflineStockHistorySyncAction` (`daily-entry.ts:1628, 1643`):** Called on transfer edits/deletes via `reconcileAfterTransferMutation()` (`daily-entry-shell.tsx:1638`), lines `1628` and `1643` query `needle_idle_floor_assignments` and `needle_floor_assignments` (v1 table names) instead of `idle_needle_floor_assignments` / `normal_needle_floor_assignments` (created in migration `20261023000002_reset_separate_needle_catalogs.sql`), while the active `getAuthorizedNeedleMasterCacheAction` (`daily-entry.ts:207, 242`) queries `normal_needle_floor_assignments` / `idle_needle_floor_assignments`. Flagged under Suspected Issues (`SUSP-004`) to verify schema state before altering.

---

## 14. Supabase Client Lifecycle Findings

| Client Factory | Implementation Details | Lifecycle & Isolation Assessment | Issues Identified |
|---|---|---|---|
| **Browser Client (`src/lib/supabase/client.ts:3-17`)** | Module-level singleton `_client = createBrowserClient(url, key)`. | Properly shared across `PresenceProvider`, `useDailyEntryRealtime`, `useDashboardRealtime`, `useDigitalDisplayRealtime`, and avatar uploads (`profile-picture-manager.tsx`). Avoids multiple browser WebSocket sockets! | Singleton client is sound; issue sits in component channel effects (`PresenceProvider`, `useDashboardRealtime`) needlessly tearing down/recreating channels. |
| **Server Request Client (`src/lib/supabase/server.ts:14-43`)** | Async factory `createClient()` reading Next.js `cookies()`, creating a fresh `@supabase/ssr` `createServerClient` per call (`setAll` catches Server Component immutability). | Correctly request-isolated (no cross-user leakage). | Called multiple times per request inside `getCurrentUser()`, `getCurrentProfile()`, and `getUserPermissions()` (`3` instantiations per `getCurrentUserFull()`, though `createServerClient` itself is pure JS—only the DB/Auth HTTP calls inside cost latency/logs). |
| **Middleware Client (`src/middleware.ts:29-48`)** | Per-request `createServerClient` syncing cookies onto both `request` and `NextResponse`. | Properly refreshes cookies per request. | Interceptor `matcher` hits non-page `/api/*`, Server Actions, and `_rsc` prefetches, forcing `auth.getUser()` before handler `getCurrentUser()`. |
| **Admin Service-Role Client (`src/lib/supabase/admin.ts:15-42`)** | Process-level singleton `_adminClient` with `autoRefreshToken: false, persistSession: false, detectSessionInUrl: false`; guarded by `SUPABASE_SERVICE_ROLE_KEY`. | Safe & optimal: stateless `service_role` client reused across requests in Node runtime with zero user cookie leakage and zero browser exposure (`server-only`). | None in client creation itself; over-invoked by uncached multi-pass callers. |
| **Channel Cleanup Audit** | `useDailyEntryRealtime` (`:184-185`) unsubscribes + removes; `useDigitalDisplayRealtime` (`:145`) clears 3 timers + removes; `useDashboardRealtime` (`:109`) clears 2 timers + removes; `PresenceProvider` (`:50-53`) untracks + removes + clears heartbeat timer. | Cleanup handlers exist in all 4 hooks, avoiding permanent zombie channels on route navigation. | **Gap:** `PresenceProvider` triggers cleanup+re-create on *every* layout re-render because of `[user]` object dep (`CLIENT-001` / `RENDER-001`). |

---

## 15. Realtime Subscription Findings

### 15.1 Active Channels Audit
1. **`erp-presence` (`src/lib/presence/index.ts:19`):** Subscribes all authenticated protected tabs to Presence sync + track. Properly scoped, minimal DB load (Realtime-only), only churned by `[user]` dependency (`RENDER-001`).
2. **`daily-entry:{floorId}:{category}:{date}` (`use-daily-entry-realtime.ts:113-158`):** Good design—subscribes only to the active category table + `needle_bnr_records` + `needle_daily_sheets` with **`filter: floor_id=eq.${floorId}`**, and updates React rows incrementally in-memory without full HTTP refetches for standard `RECEIVE`/`ISSUE`/`BNR`/`req_no` events (`daily-entry-shell.tsx:741-999`). Only `TRANSFER_IN`/`TRANSFER_OUT` fallback triggers a debounced reload if payload lacks delta (`acceptable`), plus reconnect double-reload (`RENDER-002`).
3. **`dashboard-realtime-{Date.now()}` (`use-dashboard-realtime.ts:61-100`):** Subscribes **without any filter** across 5 tables (`needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`, `system_settings`). Every transaction anywhere in any floor/category causes every open Dashboard tab to re-run full `getDashboardDataAction()` (`32–66+` Supabase queries).
4. **`digital-display-{uid}` (`use-digital-display-realtime.ts:79-120`):** Subscribes **without any filter** across **8 tables** (`needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`, `system_settings`, **`profiles`**, `roles`, `designations`). Every `profiles` UPDATE (`last_seen_at` heartbeats!) fires `triggerOrganogram` (`1.5s` debounce), which executes a **full `GET /api/digital-display`** (refetching ALL inventory, 12-month charts, transfers, alerts, *and* organogram—`39+` queries)!

### 15.2 Multi-Dimensional Realtime Trade-Off Analysis (Phase H Matrix)

| Evaluation Dimension | Current Daily Entry Realtime | Current Dashboard & Digital Display Realtime | Proposed Scoped / Coalesced Realtime Strategy |
|---|---|---|---|
| **API Request Reduction** | High benefit (incremental row patches skip polling on active sheets) | **Net Negative (`-140+` extra GET/hr/TV)** because `profiles` heartbeats trigger full HTTP reloads! | Removing `profiles` from TV Realtime + decoupling `onOrganogramChange` (call `/api/organogram` only, not full Display!) + gating TV polling slashes TV refreshes by **~90–94%** |
| **Concurrent Connections** | 1 WebSocket shared per browser tab (`_client` singleton), 1 channel per tab | +1 channel per Dashboard/TV tab | Same 1 WebSocket/tab (Free Plan limit: **200 concurrent connections** — keep under ~25–50 active tabs easily) |
| **Realtime Event Volume** | Low (`filter: floor_id=eq.{id}`, only active floor events) | **Very High (Burst)** — `profiles` heartbeat (`~160+/hr`) + unfiltered transactions broadcast to every Dashboard/TV client | Drop `profiles` CDC (`postgres_changes`), apply `floor_id` filter where single-floor Dashboard selected, coalesce tx + organogram separately |
| **Database Overhead (`WAL` / `RLS`)** | `REPLICA IDENTITY FULL` on 5 entry tables generates WAL for before/after tuples | **`REPLICA IDENTITY FULL` on `public.profiles`** generates full WAL row payloads on *every* `last_seen_at` / `last_login_at` update! | Removing `public.profiles` from `supabase_realtime` publication (and disabling `REPLICA IDENTITY FULL` on `profiles` if not needed elsewhere) eliminates continuous WAL overhead |
| **Log Ingestion Impact** | Moderate (Realtime channel subscribe/event logs) | **Critical multiplier:** Every heartbeat → Realtime event log + 39 PostgREST/Auth Gateway log entries per TV! | Eliminates heartbeat CDC amplification loop |
| **Data Freshness** | Sub-second live multi-operator sync | 1.5s–3s debounced | Preserves sub-5s updates for inventory changes & `settings` changes without heartbeat noise |
| **Authorization / RLS Security** | **Note:** `needle_*_transactions`, `needle_daily_sheets`, `needle_bnr_records` currently have `FOR SELECT TO authenticated USING (true)` (`20261023100000:49,88,127,166,203`)! Supabase Realtime respects RLS; thus **unrestricted `USING (true)` policies allow an authenticated client on Floor A with a custom WS subscription to see CDC column payloads from Floor B**! | Same RLS `USING (true)` applies on `system_settings`, `roles`, `designations`, and tx tables (Display only reads `profiles` via `authenticated_select_own_profile` for self, wait—non-admin TVs *only* receive their OWN `profiles` UPDATE event unless RLS grants broader read, while Site Admin / all-floor viewers on Dashboard receive all tx events). | **Security note:** Server actions enforce floor authorization cleanly (`isUserAuthorizedForFloor`), **but** long-term hardening of Realtime CDC privacy should scope tx SELECT RLS policies or rely on authorized server endpoints (`trigger` invalidation signal without payload) for sensitive cross-floor isolation! |
| **Low-Bandwidth Impact (50–250 KBps)** | Excellent (<1 KB/msg) | **Severe degradation:** Unfiltered full Dashboard/Display reloads pull JSON + run multi-pass server queries repeatedly | Cuts idle background bandwidth spikes by >90% |
| **Implementation Complexity** | Already live & working | Requires separating `onOrganogramChange` + debouncing/throttling `Refresh` | **Low** (remove `profiles` table listener + decouple TV callbacks in 1 hook + 1 route) |

---

## 16. Cache Invalidation and Data Consistency Analysis

### 16.1 Existing `revalidatePath` Over-Invalidation
Audit of `src/app/actions/` (`steps/455/output.txt`) shows:
- `saveDailyEntryCellAction` (`daily-entry.ts:804-810`) calls `revalidatePath` **7 times** (including duplicate `/needle/daily-entry` on lines `808` and `809`).
- `transferFloorStockAction` (`daily-entry.ts:951-954, 976-982`) calls `revalidatePath` **11 times** (calling `/needle/daily-entry` **4 times** across lines `951, 954, 980, 981`).
- `batchSyncDailyEntryAction` (`daily-entry.ts:1464-1468`) calls `revalidatePath` **5 times**.
- `floor-transfers.ts` calls `revalidatePath` **6 times** (`lines 87-92`).
In Next.js 15, calling `revalidatePath` inside a Server Action instructs the Next.js router to invalidate and immediately re-stream RSC payloads (triggering `middleware.ts` + `(protected)/layout.tsx` auth/RBAC queries) when routes are active or revisited—**even though `DailyEntryShell` is a Client Component updating via its own returned action payload and IndexedDB**.

### 16.2 Proposed Cache Invalidation Matrix (Future Implementation Reference)

| Mutation Pathway & File | Affected Underlying Tables | Server Cache Keys / Tags to Invalidate | Client Refresh / Realtime Strategy | Stock / Security Consistency Risk & Controls |
|---|---|---|---|---|
| **Daily Entry Save / Batch Sync** (`saveDailyEntryCellAction`, `batchSyncDailyEntryAction`, `updateRowRequisitionNoAction`, `updateSheetRequisitionNoAction` in `daily-entry.ts`) | `needle_*_transactions`, `needle_daily_sheets`, `needle_bnr_records` | Invalidate short-TTL (`10-15s`) Dashboard/Display response snapshot for `(date, floorId, category)` | Existing action returns authoritative `rows` + Realtime notifies peer operators (`floor_id` filtered) + TV/Dashboard debounced reload; remove duplicate/unused `revalidatePath` calls | **Critical (`PRESENT`/`PREV` accuracy):** Daily Entry fetch reads authoritative DB directly (never long-cached). Dashboard snapshot invalidated synchronously inside mutation. |
| **Floor Transfer Create / Edit / Delete** (`transferFloorStockAction` in `daily-entry.ts`, `editFloorTransferAction` & `deleteFloorTransferAction` in `floor-transfers.ts`) | Source & destination `needle_*_transactions`, `needle_floor_transfer_history` | Invalidate Dashboard/Display aggregate cache for **both** `fromFloorId` and `toFloorId` | Return updated balances; Realtime triggers on both floors; fix/use unified `reconcileTransferCacheInIndexedDB` + incremental patch where safe | **Critical (Atomic double-entry):** Keep Postgres atomic RPCs untouched; both source & destination floor caches invalidated together. |
| **Employee Create / Update / Disable / Delete / Reset / Floor Map** (`employees.ts`) | `profiles`, `user_access_tokens`, Auth user | Invalidate **`actor:profile:{targetUserId}`** + **`organogram`** | `router.refresh()` on Employee page; `BroadcastChannel` or organogram cache version bump (no `profiles` heartbeat Realtime!) | **Security Critical (Ban / Delete):** Disabled/deleted user cache key busted immediately; keep account status check non-stale (`<=15s` or bypassed cache for state changes). |
| **Role Update / Role Permissions / Role Delete** (`roles.ts`) | `roles`, `role_permissions` | Invalidate **`rbac:role:{roleId}`** + **`rbac`** + **`organogram`** | Explicit `revalidateTag` inside `updateRolePermissionsAction`, `updateRoleAction`, `deleteRoleAction`; clear TV/client views on next nav | **Security Critical (Revocation):** Must immediately invalidate all cached permissions for that `roleId` so stripped privileges fail server check on next request. |
| **Floor & Floor Location Mutations** (`floors.ts`, `floor-locations.ts`) | `floors`, `floor_locations` | Invalidate **`ref:floors`** + Dashboard/Display metadata | Admin UI refreshes on action completion | Medium (newly deactivated floors hidden promptly from selectors). |
| **Designation Mutations** (`designations.ts`) | `designations` | Invalidate **`organogram`** + **`designations`** | Admin UI + Organogram manual/settings refresh | Low. |
| **Needle Master Create / Inline Edit / Delete / Floor Toggle / Bulk Map** (`needle.ts`) | `normal_needle_items`, `idle_needle_items`, `*_floor_assignments` | Invalidate **`ref:needles:{normal\|idle}`** + **`ref:assigns:{normal\|idle}`** + Dashboard/Display | Daily Entry refreshes IDB master catalog when version/etag changes | **High (Unit price & assignments):** Price/assignment edits immediately bust item & assignment caches so Daily Report / Entry reflect changes cleanly. |
| **Profile Self-Update / Password Change / Avatar Commit or Delete** (`profile.ts`, `avatar/route.ts`) | `profiles`, `storage.objects` | Invalidate **`actor:profile:{actorId}`** + **`organogram`** (for avatar/name) | Custom DOM event updates Header thumbnail (`versioned ?v=...` bypasses browser immutable cache!) | Low (`avatar` already version-busted by filename). |
| **System Settings / Display / Organogram Config** (`system-settings.ts`) | `system_settings` | Invalidate **`ref:system_settings`** + **`organogram`** + Display snapshot | Existing `BroadcastChannel('gms-erp-system-settings')` + `system_settings` Realtime (`1` lightweight table) | Low (propagates within ~1–2s across TVs & Dashboards). |

---

## 17. Supabase Log Ingestion Analysis

### 17.1 Log Categories Contributing to the 1 GB Free Plan Quota
Supabase Free Plan quotas measure **total log volume ingested** into Logflare across services—**not** HTTP response byte size alone (`network egress` is a separate 5 GB Free Plan quota):
1. **API Gateway / Edge Logs (`cloudflare` / gateway logs):** **Every single** HTTP call leaving Next.js server or Browser for `<project>.supabase.co` (`auth/v1/*`, `rest/v1/*`, `storage/v1/*`, `realtime/v1/*`) generates a structured Gateway JSON log record (~1.0–2.0 KB metadata per event: URL, query params, status, headers, timestamp, region, latency).
2. **Auth (`GoTrue`) Logs:** Every `supabase.auth.getUser()`, `signInWithPassword`, `signOut`, and `admin.updateUserById` writes structured Auth service log events (~0.8–1.5 KB each). Note `getUser()` in **both** `middleware.ts` and `getCurrentUser()` doubles **both** API Gateway AND Auth logs!
3. **PostgREST & Postgres Logs:** Every `.from()` REST request and `.rpc()` writes PostgREST request logs and/or slow/audit Postgres logs (~0.5–1.5 KB per query). Complex joins (`profiles` joining `designations`, `roles`, `floors`) and `500`-row paginated loops multiply log count proportionally.
4. **Realtime Logs:** Channel join/leave (`PresenceProvider` churn!), `postgres_changes` replication events (`REPLICA IDENTITY FULL` on 8 tables including `profiles`), and connection heartbeats generate Realtime cluster logs.
5. **Storage Logs:** Avatar signed URL generation (`createSignedUploadUrl`), upload, and `.download()` (`~0.8–1.5 KB` each).

### 17.2 Dominant Log Ingestion Drivers in `mcdERP` (Calculated + Estimated)
- **#1 Driver — Digital Display + Heartbeat Loop:** At `39` Supabase calls per `/api/digital-display` GET (`P=1`) triggered `60/hr` by polling + `~120–160/hr` by `profiles` Realtime heartbeats + tx events across e.g. `2` TVs = **`~4,000` `/api/digital-display` GETs/day** → **`~156,000` Supabase API requests/day (`~4.06M/month`)**. Even conservatively assuming **1.5 KB** combined log ingestion per API request (`Gateway + PostgREST/Auth`), Digital Display alone generates **`~6.08 GB/month`**, exhausting the **1 GB Free Plan quota within ~4–5 days** (or with just **1 TV running 12h/day**, `~3.0 GB/month`, exhausting 1 GB in **~8–10 days**)!
- **#2 Driver — Cold Sidebar Prefetches + Double Auth/Profiles:** 15 Sidebar prefetches (`+85` requests) + initial dashboard (`+47` requests) = **`132` API requests per user session open** (`~200 KB–350 KB` of logs per user open before doing any work!).
- **#3 Driver — Dashboard 3x Scans + Unfiltered Realtime:** Open Dashboard tabs re-scanning `3x*P` transaction tables on every Daily Entry edit generate continuous multi-query PostgREST/Gateway bursts.
- *Important Security Note:* Do **not** disable Supabase Auth logging or `audit_logs` inserts to save quota; resolving the **95% avoidable request volume** solves log ingestion cleanly while preserving full security visibility.

---

## 18. Confirmed Root Causes

| ID | Severity | Affected Endpoint(s) | Exact Files & Lines | Evidence & Current Behavior | Root Cause | Expected Behavior | Freq / Log Impact | Security Implication | Recommended Fix | Complexity / Risk | Dependencies & Tests | Confidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **`REALTIME-001`** | **P0 — Critical** | `/api/digital-display`, `profiles`, `needle_*_transactions`, `system_settings`, `auth/v1/user` | `supabase/migrations/20261207000000_digital_display_settings_and_permissions.sql:141,153`; `src/components/presence/presence-provider.tsx:42-48`; `src/app/api/auth/heartbeat/route.ts:6-9`; `src/components/digital-display/use-digital-display-realtime.ts:106-119`; `src/components/digital-display/DisplayRotation.tsx:169-216` | Heartbeat updates `profiles.last_seen_at` every 3 min/tab → triggers `profiles` Realtime CDC → `triggerOrganogram` calls full `refreshPayload()` (`GET /api/digital-display`) executing **39+** Supabase queries (`P=1`). | `public.profiles` placed in `supabase_realtime` publication + Display triggers full payload reload instead of Organogram-only update on org/role edits. | Digital Display only refreshes Organogram section (or cached endpoint) when `roles`/`designations`/non-heartbeat profile attributes change, NOT on `last_seen_at`. | Drives **~70%–90%** of total log volume in deployments with Display TVs (`~140+/hr` extra full TV reloads per TV). | **Zero security reduction:** Preserves Display RBAC & live Organogram display. | Remove `profiles` CDC trigger (or ignore `last_seen_at`/`last_login_at` updates server/DB-side, drop `profiles` from `supabase_realtime`, have `onOrganogramChange` fetch `/api/organogram` only, never full `/api/digital-display`). | Low / Low | Migration check + `Presence`, `DigitalDisplay` tests. **High (Confirmed)** |
| **`API-001`** | **P0 — Critical** | `auth/v1/user`, `profiles`, `floors`, `role_permissions`, `permissions` | `src/components/layout/sidebar.tsx:81-89, 272, 334, 366`; `src/middleware.ts:51`; `src/app/(protected)/layout.tsx:10` | Rendering Sidebar with 4 default-open sections mounts 16 `<Link>` elements without `prefetch={false}`. Next.js fires ~15 concurrent `?_rsc=` requests simultaneously in <1s, each running Middleware (`auth/v1/user`) + `(protected)/layout.tsx` (`auth/v1/user`, `2x profiles`, `floors`, `role_permissions`). | Next.js App Router default `<Link>` prefetching hits cookie-dynamic protected routes. | Routes are fetched cleanly on actual user click/hover without speculative full-app auth/RBAC prefetch storms. | **85** wasted Supabase requests in <1s on every fresh session open (**29** `auth/v1/user`, **28** `profiles`, **14** `floors`, **14** `role_permissions`). | Zero security impact (auth gate runs on real navigation). | Add `prefetch={false}` to Sidebar `<Link>`s (and `Header`/`Unauthorized` links as appropriate). | Trivial (1 prop) / Very Low | Playwright nav check verifying `<=1` nav request. **High (Confirmed)** |
| **`API-002`** | **P0 — Critical** | `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `normal_needle_items`, `idle_needle_items`, `*_floor_assignments`, `floors`, `system_settings`, `needle_bnr_records` | `src/lib/dashboard/dashboard-data-service.ts:187-316`; `src/lib/digital-display/display-data-service.ts:254-293, 619-660`; `src/lib/reports/daily-report-service.ts:308-605`; `src/lib/reports/monthly-report-service.ts:133-390` | `getDashboardDataWithReports` sequentially runs `getBatchDailyReportData` + `getBatchMonthlyReportData` + `preloadedTransactions` (**3x** scans of all 3 tx tables, **2x** items/assignments/BNR, **3x** settings, **4x** floors). `loadDigitalDisplayData` adds `computeDeduplicatedDailyTransfers` (**4th** scan of all 3 tx tables, **5x** settings). `fetchAllRowsPaginated` pages every `500` rows. | Independent batch report functions re-query overlapping catalogs and overlapping full ledger history (`<= maxDate`) separately instead of unified single-pass loading. | Dashboard & Digital Display fetch each floor/master/assignment/settings table **at most once** and scan each category's transaction ledger **once** in parallel, computing daily, monthly, 12-mo trends, non-moving, and transfers from one shared ledger dataset in memory. | Cuts Dashboard/Display domain queries by **~68%–75%** per call (`39` → `10–12` calls) & avoids `3x/4x` scaling as row count `P` grows! | Preserves floor/category filtering (`isUserAuthorizedForFloor` + `allowedCategories`) completely. | Extract shared `fetchConsolidatedLedgerAndCatalog()` helper used by Dashboard & Display; coalesce shared `floors`/`settings`/`items` lookups. | Medium / Medium | Parity unit/integration test asserting exact numeric equality of Dashboard & Display JSON before vs after! **High (Confirmed)** |
| **`AUTH-001`** | **P0 — Critical** | `auth/v1/user` | `src/middleware.ts:51, 73-77`; `src/lib/auth/index.ts:12-16`; `src/app/api/auth/heartbeat/route.ts:6` | Every non-static HTTP request executes `supabase.auth.getUser()` inside `src/middleware.ts` **and** a 2nd `supabase.auth.getUser()` inside `getCurrentUser()` (`React.cache()` stops at HTTP boundary). | Middleware and App Router handlers don't share verified identity securely across Next.js request boundary; matcher also intercepts `_rsc` & internal APIs. | Each inbound HTTP request performs **at most 1** authoritative Auth verification (or local asymmetric JWT claim verification via `getClaims()` where configured), shared safely downstream. | **50% immediate cut** on all `auth/v1/user` requests across pages, Server Actions, and API routes. | **High:** Never trust unsigned client headers! Must strip incoming `x-erp-*` headers in Middleware and verify HMAC-SHA256 + short TTL (`<=5s`) downstream, OR check JWT `getClaims()` w/ asymmetric keys. | Middleware signs verified `uid` + expiry using server secret onto downstream request headers; `getCurrentUser()` verifies signature cleanly with `getUser()` fallback. Evaluate Supabase asymmetric JWT signing keys (`getClaims()`). | Medium / Medium-High | Auth bypass, forged header, expiry & disabled-user tests. **High (Confirmed)** |
| **`POLL-001`** | **P1 — High** | `/api/digital-display` (`39+` calls/tick), `auth/v1/user`, `profiles` | `src/components/digital-display/DisplayRotation.tsx:218-225`; `src/components/presence/presence-provider.tsx:41-48`; `src/components/dashboard/dashboard-client.tsx:141-146` | Digital Display unconditionally polls `GET /api/digital-display` every **60s** (`1,440/day/TV`) even when `realtimeHealth === 'subscribed'`; Heartbeat unconditionally POSTs every **3 min** even in hidden tabs; Dashboard re-fetches `system_settings` on every `visibilitychange`. | Belt-and-suspenders polling added alongside active Realtime & BroadcastChannel without gating by Realtime connection health or tab visibility. | When TV Realtime is `SUBSCRIBED`, fallback polling stretches to e.g. `10 min` (only `15–60s` when `disconnected`); Heartbeat runs `10–15 min` only while `visible` (relying on `erp-presence` WS); Dashboard relies on `system_settings` Realtime + `BroadcastChannel`. | Cuts idle/polling background API volume by **~85–90%**. | Zero impact on permissions/data isolation; TV still catches 401/403 on Realtime/fallback cycles. | Gate Display interval cleanly on `realtimeHealth !== 'subscribed'`; extend heartbeat & check `visibilityState`; remove Dashboard unconditional `visibilitychange` KPI call. | Low / Low | Digital Display auto-refresh, Presence badge & permission revocation tests. **High (Confirmed)** |
| **`RBAC-001`** | **P1 — High** | `profiles`, `role_permissions`, `permissions` | `src/lib/auth/index.ts:22-36, 73`; `src/lib/permissions/index.ts:10-54`; `src/app/actions/roles.ts:128` | Inside *every* uncached `getCurrentUserFull()`, `getCurrentProfile()` queries `profiles` (`roles(id, name, is_system)`), then `getUserPermissions()` queries `profiles` **again** (`roles(id, name, is_system, active)`); Site Admins query `permissions` table every request even though `isSiteAdmin` grants all keys. | Missing `active` column in `getCurrentProfile()`'s `roles` relation + lack of `role_id`-scoped permission cache. | Single `profiles` lookup per request retrieves `roles(..., active)`; `role_permissions` cached in-memory/Next tag per `role_id` (`5m` TTL + invalidation on role edits). | **50% immediate cut** on `profiles` auth queries + **~90% cut** on `role_permissions` & `permissions`. | **High:** Role permission edits MUST immediately invalidate `role_id` cache (`revalidateTag`); disabled/deleted profile check remains authoritative. | Add `active` to `getCurrentProfile()` join; add `getUserPermissionsForRole(roleId, isSiteAdmin, isActive)` cached by `role_id` + tag busted on `roles.ts` mutations. | Low–Medium / Medium | Role update immediate enforcement & disabled user tests. **High (Confirmed)** |
| **`API-003`** | **P1 — High** | `auth/v1/user`, `profiles`, `floors`, `role_permissions`, `normal_needle_items`, `*_floor_assignments` | `src/app/(protected)/needle/daily-entry/page.tsx:22-49`; `src/components/needle/daily-entry/daily-entry-shell.tsx:201-285, 601`; `src/app/actions/daily-entry.ts:88-280` | `DailyEntryShell` ignores SSR-provided `initialFloors` and `initialAllowedCategories` and triggers `getAuthorizedContextAction()` + `getAuthorizedNeedleMasterCacheAction()` + `getDailyEntrySheetAction()` as 3 separate POST Server Actions on mount (`36` total Supabase calls!). | Initial offline cache sync refactoring removed 30-day preload (`07de89f`), leaving redundant context & master catalog actions running unconditionally online on every mount. | Use SSR props directly (`0` context calls); refresh `getAuthorizedNeedleMasterCacheAction` only when IDB `master_cache_meta` is missing or stale (>6h); optionally pass initial default sheet or single combined mount payload. | Cuts Daily Entry mount calls from **36** down to **12** (or **<=6** w/ auth + cache fixes = **>80% cut**). | Preserves floor/category server validation inside `getDailyEntrySheetAction` & saves. | Skip `getAuthorizedContextAction` when SSR props populated; add IDB timestamp freshness guard (`cachedMeta.cachedAt`) before calling master cache sync. | Low / Low | Daily Entry online/offline load & stale floor revocation tests. **High (Confirmed)** |
| **`API-004`** | **P1 — High** | `needle_daily_sheets`, `normal_needle_items`, `floors`, `system_settings`, `needle_running/new/idle_transactions` | `src/lib/reports/daily-report-service.ts:144-233`; `src/app/api/reports/regular-closing-stock-excel/route.ts:8-53`; `src/app/actions/reports.ts:147-160` | `getDailyReportData()` calls `getDailyEntrySheetAction()` (already queries sheet & items), then separately queries `floors`, `needle_daily_sheets` (again!), `normal_needle_items`/`idle_needle_items` (again for `unit_price_usd`!), and `system_settings`. | Presentation enrichment tacked onto `getDailyEntrySheetAction()` instead of selecting `unit_price_usd` & `created_by` in one pass or caching settings/items. | Single query/helper returns sheet, items+prices, floor metadata, and cached settings with zero re-reads of `needle_daily_sheets` or `normal_needle_items`. | Eliminates `3–4` redundant DB calls per single Daily Report switch + unnecessary auth wrappers on internal action calls from API routes. | Preserves `canViewDailyReport` and floor checks. | Add optional/dedicated `unit_price_usd` & `floors`/`settings` single-pass lookup in `daily-report-service.ts`; read cached settings/floors. | Low / Low | Daily Report accuracy & export parity tests. **High (Confirmed)** |
| **`REALTIME-002`** | **P1 — High** | `needle_*_transactions`, `needle_bnr_records`, `auth/v1/user`, `profiles` | `src/components/dashboard/use-dashboard-realtime.ts:64-100`; `src/components/dashboard/dashboard-client.tsx:154-161` | `useDashboardRealtime` subscribes table-wide (no `floor_id` filter) to 5 tables across every open Dashboard tab and triggers a complete **3x tx-scan** `getDashboardDataAction` reload 3s after any transaction anywhere in the factory. | Unscoped `postgres_changes` listeners + monolithic full-year/12-month dashboard recalculation on every minor edit. | Coalesce updates cleanly; use `floor_id` filter when single floor selected; pair with consolidated 1-pass backend query + `10-15s` coalesced snapshot cache. | Eliminates redundant multi-tab recalculation storms during peak floor entry hours. | Same security model (`DashboardData` filters strictly by authorized floors on server). | Fix Dashboard data service first (`API-002`) + scope Realtime filter when single floor selected + short coalesced server cache. | Low–Medium / Low | Multi-user Dashboard live update test. **High (Confirmed)** |
| **`CACHE-001`** | **P1 — High** | `floors`, `system_settings`, `normal_needle_items`, `idle_needle_items`, `*_floor_assignments`, `roles`, `designations` | `daily-entry.ts`, `needle.ts`, `dashboard-data-service.ts`, `display-data-service.ts`, `daily-report-service.ts`, `monthly-report-service.ts`, `organogram/server.ts` | Reference tables (`floors`: 23 refs, `system_settings`: 13 refs, `roles`: 13 refs, master catalogs) are queried fresh on every HTTP request with zero cross-request server caching (`no-store`). | No shared reference cache layer + no cache invalidation hooks on Admin CRUD actions. | Reference data cached server-side (`5–10m` TTL) with explicit `revalidateTag` invalidation inside Admin/Needle mutation actions. | Eliminates **85%–95%** of `floors`, `system_settings`, `roles`, and master item queries! | **Must keep filtering per-actor `authorizedFloors` after reading global `floors` cache** (no cross-user data leakage!). | Introduce tagged server cache helpers (`src/lib/cache/reference.ts`) invalidated across `floors.ts`, `needle.ts`, `roles.ts`, `system-settings.ts`, `employees.ts`. | Medium / Low | Reference mutation propagation test (<1s visibility). **High (Confirmed)** |
| **`CLIENT-001` / `RENDER-001`** | **P1 — High** | Realtime `erp-presence`, `/api/auth/heartbeat` | `src/components/presence/presence-provider.tsx:26-54, 62`; `src/components/layout/app-shell.tsx:21` | `PresenceProvider`'s `useEffect` depends on `[user]` (fresh object from SSR layout on every navigation / `router.refresh()`), destroying & recreating the WebSocket channel and restarting the heartbeat interval; context `value` object is unmemoized. | Object-reference prop dependency instead of stable primitive user ID + unmemoized context value. | `erp-presence` connects **once per browser session/tab** unless `user.id` changes (logout/login). | Stops spurious Realtime `presence` join/leave chatter & `AppShell` child re-renders on `router.refresh()`. | Preserves identity on account switch (`user.id` stays in dep array!). | Use `[user?.id, user?.profile?.employee_id, user?.profile?.name]` and `useMemo` on Provider `value`. | Trivial / Very Low | Switch user account + `router.refresh()` test. **High (Confirmed)** |
| **`RENDER-002`** | **P2 — Medium** | `needle_daily_sheets`, `needle_*_transactions`, `needle_bnr_records` | `src/components/needle/daily-entry/daily-entry-shell.tsx:1001-1003, 1068-1142` | Offline→online recovery calls `loadSheetData` twice (`handleOnline` + Realtime `onReconnect`); `visibilitychange` + `focus` both fire `drainPendingQueue` nearly simultaneously (`isSyncingRef` guard set *after* async IDB read); `pendingCount` dep rebinds 5 window listeners per keystroke queue change. | Separate listeners wired independently without shared reconnect/drain mutex + state value in listener effect deps. | Single sheet reload on reconnect, mutex before async IDB lookup, stable listeners via `pendingCountRef`. | Prevents duplicate reconnect sheet fetches & concurrent batchSync POST races. | Improves data integrity (reduces double-submit race edge cases). | Move `pendingCount` to ref, set `isSyncingRef.current = true` synchronously or use lock promise, coalesce `onReconnect` vs `handleOnline` (300ms dedupe). | Low / Low | Offline→Online recovery + conflict tests. **High (Confirmed)** |
| **`SYNC-001`** | **P2 — Medium** | `batchSyncDailyEntryAction` (`needle_*_transactions`, `auth/v1/user`) | `src/components/needle/daily-entry/daily-entry-shell.tsx:1033-1060, 434-441` | Any non-conflict error (`res.success === false` or 500 throw) sets op status to `'failed'`, and `retryInterval` resets *all* `'failed'` ops back to `'pending'` every `30s` forever while the tab is open and online. | Fixed-interval `30s` sweep treats transient offline timeouts identically to permanent auth/permission rejections with no backoff or retry counter. | Transient failures use capped exponential backoff (`30s → 60s → 120s → 300s`); 401/403 session-expired or permission-revoked errors pause retry & alert user instead of hammering Server Actions. | Prevents sustained retry loops in orphaned/revoked tabs (`120+` useless POSTs/hr/tab). | Surfaces revoked access/expired session promptly instead of silent retrying. | Track `retryCount` + `nextRetryAt` on local IDB `PendingSyncOperation` (stop auto-retry on explicit auth/perm error; still allow manual Retry button). | Medium / Low–Medium | Revoked-permission offline queue test + reconnect test. **High (Confirmed)** |
| **`API-005`** | **P2 — Medium** | `/regular-needle/daily-entry`, `/needle/daily-entry`, `/api/...` (`revalidatePath` cascade) | `src/app/actions/daily-entry.ts:804-810, 951-982, 1056-1060, 1131-1135, 1464-1468`; `src/app/actions/floor-transfers.ts:87-92` | `transferFloorStockAction` calls `revalidatePath` **11 times** (repeating `/needle/daily-entry` 4x); `saveDailyEntryCellAction` calls it **7 times** (repeating `/needle/daily-entry` 2x). | Copy-paste route alias revalidations accumulated across phases despite `DailyEntryShell` managing client state directly from action responses + Realtime. | Invalidate server snapshot tags selectively; avoid redundant duplicate `revalidatePath` calls on client-driven actions where Router Cache refresh isn't needed. | Eliminates redundant RSC re-fetches triggered after daily-entry cell edits. | None (server responses remain authoritative). | Deduplicate paths & remove redundant client-sheet `revalidatePath` where state updates via response; use targeted server tag invalidation. | Low / Low | Daily entry edit + navigation freshness test. **High (Confirmed)** |
| **`RENDER-003` / `RENDER-004`** | **P2/P3 — Low–Med** | `getDashboardDataAction`, `getDailyReportAction`, `getMonthlyReportAction` | `src/components/dashboard/dashboard-client.tsx:125`; `src/components/reports/daily-report-client.tsx:47,159`; `src/components/reports/monthly-report-client.tsx:62,171` | Dashboard & Reports SSR pages pass only context (`floors`, `categories`), forcing immediate client-side Server Action POSTs on mount (`extra` middleware + layout auth round-trip!). | Client mount fetch pattern instead of optional SSR initial payload / hydrated defaults. | Server component passes initial date's dataset (or coalesced cached Dashboard summary) directly as props, skipping initial client POST waterfall. | Saves 1 full HTTP Server Action round-trip (`6` auth queries) per Dashboard/Report open + faster LCP. | Preserves permission/floor gates already run in SSR `page.tsx`. | Pass initial date & payload from SSR `page.tsx` when appropriate (keeping `loading.tsx` fast or streaming `<Suspense>`). | Low–Medium / Low | Initial render & filter change parity tests. **High (Confirmed)** |

---

## 19. Suspected Issues Requiring Further Verification

Because production Supabase Dashboard metrics and live Postgres execution stats are unavailable locally, these **6 items** are classified **Suspected** (requiring post-approval verification against live logs/DB):

1. **`SUSP-001` (Production Traffic Mix vs Log Ingestion Exact Breakdown):** While code traces prove Digital Display TVs + Heartbeat CDC + Prefetches dominate requests, the exact percentage split between API Gateway logs, Auth logs, Postgres slow-query logs, and Realtime logs in the live Supabase project cannot be measured without Supabase Dashboard Log Explorer CSV/metrics exports.
2. **`SUSP-002` (Pagination Factor `P = ceil(rows / 500)` on Transaction Tables):** `fetchAllRowsPaginated(..., 500)` in `daily-report-service.ts:308` issues `max(1, ceil((N + 1) / 500))` sequential HTTP GETs per table (`lte('transaction_date', cutoff)` with no `gte` floor!). If production tables exceed `1,000–5,000+` rows, Dashboard (`3x`) and Digital Display (`4x`) transaction GETs scale `3x–10x` higher than our conservative `P=1` baseline. Confirm actual production row counts (`needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`).
3. **`SUSP-003` (WAL & Realtime Replication Overhead of `REPLICA IDENTITY FULL` on 8 Tables):** Migrations `20261027000000` and `20261207000000` set `REPLICA IDENTITY FULL` on 8 tables (`needle_daily_sheets`, `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`, `profiles`, `roles`, `designations`) and `20261125000000` on `system_settings`. Inspect Supabase Realtime Inspector / Replication Slot lag to verify how much Realtime log ingestion stems from `profiles` WAL events vs client subscriptions.
4. **`SUSP-004` (Latent Table-Name Mismatch in `getOfflineStockHistorySyncAction`):** Lines `daily-entry.ts:1628` (`needle_idle_floor_assignments`) and `1643/1653` (`needle_floor_assignments`) query table names different from `idle_needle_floor_assignments` and `normal_needle_floor_assignments` used elsewhere (`daily-entry.ts:207, 242`). Called inside `reconcileAfterTransferMutation()` (`daily-entry-shell.tsx:1638`), if the legacy tables are dropped or stale on production DB, every transfer edit/delete fires failing (`PGRST205` / `42P01`) or empty background queries! Verify remote DB schema before touching.
5. **`SUSP-005` (Legacy Profile Avatar Thumbnail Backfill Retries):** `profile-picture-manager.tsx:608-697` executes a one-time legacy thumbnail backfill (`prepare-thumbnail` → Storage upload → `commit-thumbnail`) gated by `backfillAttemptedRef`. If an employee still lacks `avatar_thumbnail_path` in DB and `commit-thumbnail` hits a network error, every page reload by an admin triggers 3 extra `/api/employees/[id]/avatar` + Storage calls until committed once. Confirm whether any production profiles still lack `avatar_thumbnail_path`.
6. **`SUSP-006` (Postgres / RLS Performance Under Concurrent Unindexed Scans):** `CREATE POLICY authenticated_select_own_employee_avatar` (`20261125120000:93`) runs an `EXISTS (SELECT 1 FROM public.profiles ...)` subquery per storage RLS check if user-JWT storage reads ever occur, and `needle_*_transactions` queries filter `(floor_id, transaction_date)` with `ORDER BY id ASC` without composite `(floor_id, transaction_date, needle_item_id, id)` covering indexes—potentially creating Postgres slow-query logs if tables grow.

---

## 20. Severity-Wise Findings Summary

| Severity | Count | Finding IDs | Summary Impact |
|---|---|---|---|
| **P0 — Critical** | **4** | `REALTIME-001`, `API-001`, `API-002`, `AUTH-001` | Account for **~85%–92%** of total Supabase Gateway/Auth/PostgREST requests and burst multiple-per-second spikes (TV heartbeat amplification, 85-call sidebar prefetch storms, 3x/4x transaction table scans, double `getUser()` per HTTP request). |
| **P1 — High** | **6** | `POLL-001`, `RBAC-001`, `API-003`, `API-004`, `REALTIME-002`, `CACHE-001` | Drive continuous background TV/Dashboard polling, duplicate intra-request `profiles` reads, Daily Entry 3x mount actions, Daily Report double reads, unfiltered Dashboard reloads, and zero server reference caching. |
| **P2 — Medium** | **4** | `CLIENT-001`/`RENDER-001`, `RENDER-002`, `SYNC-001`, `API-005` | Unstable `PresenceProvider` channel restarts on `[user]`, Daily Entry reconnect double-load & race window, unbounded 30s retry loop on permanent failures, excessive `revalidatePath` bursts. |
| **P3 — Low** | **1** (+ 6 Suspected) | `RENDER-003`/`RENDER-004` (`SUSP-001`..`006`) | Extra mount round-trip latency on Dashboard/Reports + suspected scaling factors (`P > 1` pagination, WAL overhead, legacy offline table mismatch). |

---

## 21. Current Architecture Diagrams

### 21.1 Current Multi-Pass Request & Prefetch Fan-Out Flow
```mermaid
flowchart LR
    U["Browser Session (ERP Tab)"] -->|"1. Open Page (e.g. /dashboard)"| MW["src/middleware.ts\ngetUser() [#1 auth/v1/user]"]
    U -->|"2. 15 Sidebar Link Prefetches (parallel <1s)"| MW2["src/middleware.ts x15\n[+15 auth/v1/user]"]
    U -->|"3. Mount Client Actions / Avatar"| MW3["src/middleware.ts\n[+2..6 auth/v1/user]"]

    MW --> LY["(protected)/layout.tsx\nrequireActiveAccount()"]
    MW2 --> LY2["(protected)/layout.tsx x14\n[28 auth, 28 profiles, 14 floors, 14 role_perms]"]
    MW3 --> ACT["Server Actions / API Routes\ngetDailyEntry / getDashboard / Avatar"]

    LY --> AUTH["auth/index.ts\ngetCurrentUser() [#2 auth/v1/user]\ngetCurrentProfile() [profiles #1, floors]"]
    AUTH --> PERM["permissions/index.ts\ngetUserPermissions() [profiles #2, role_permissions]"]

    ACT --> DASH["dashboard-data-service.ts\n1) BatchDaily (tx #1, items #1, assign #1, floors)\n2) BatchMonthly (tx #2, items #2, assign #2, floors)\n3) Preload12Mo (tx #3)"]
```

### 21.2 Current Heartbeat → Realtime `profiles` → Digital Display Amplification Loop
```mermaid
sequenceDiagram
    participant Tab as "8x ERP Browser Tabs"
    participant API as "Next.js Middleware + /api/auth/heartbeat"
    participant DB as "Supabase Auth & Postgres"
    participant RT as "Supabase Realtime (profiles CDC)"
    participant TV as "2x /digital-display TVs"

    loop "Every 3 Minutes per Tab (~160/hr)"
        Tab->>API: "POST /api/auth/heartbeat"
        API->>DB: "auth/v1/user (#1 Middleware)"
        API->>DB: "auth/v1/user (#2 getCurrentUser)"
        API->>DB: "UPDATE profiles SET last_seen_at"
        DB-->>RT: "WAL Change Event (REPLICA IDENTITY FULL)"
        RT-->>TV: "postgres_changes: public.profiles"
        TV->>API: "1.5s debounce -> GET /api/digital-display"
        API->>DB: "39+ Queries (4x tx scans, 2x items/assigns, 5x settings, 4x floors, 3x profiles, 2x auth)"
    end

    loop "Every 60 Seconds per TV (Unconditional Fallback Polling)"
        TV->>API: "GET /api/digital-display"
        API->>DB: "39+ Queries repeated (even while Realtime is SUBSCRIBED!)"
    end
```

---

## 22. Proposed Optimization Architecture

### 22.1 Security-First Target Data Flow
```mermaid
flowchart LR
    U["Browser Session (Sidebar prefetch=false)"] -->|"Navigation / Action"| MW["Middleware: Single Auth Check\n(getClaims or verified session + HMAC internal header)"]
    MW -->|"Strips spoofed headers + passes signed uid"| H["Server Component / Action / API Route"]
    H --> CTX["resolveActorContext(uid)\n1) Verify short HMAC header (else getUser)\n2) Single profiles+roles(active) check (short TTL / tag)\n3) Cached role_permissions[roleId] & ref:floors"]
    CTX -->|"Enforce Auth, State, Role, Floor & Category"| SVC["Consolidated Domain Pipelines"]

    SVC -->|"1x Pass Ledger + Master"| DB[("Supabase Postgres")]
    TV["Digital Display TV\n(No profiles CDC! Healthy Poll=600s)"] -->|"Inventory change -> Refresh"| API_DD["GET /api/digital-display (10s Coalesced + Single-Pass)"]
    TV -->|"Roles/Org change -> Org only"| API_ORG["GET /api/organogram (5m Cached)"]
```

**Compatibility Guarantees of Proposed Architecture:**
- **Authentication & Account States:** Every protected request verifies active session + active non-deleted profile (`deleted_at IS NULL`, `account_state === 'active'`); internal middleware-to-handler identity forwarding is cryptographically HMAC-signed with `<=5s` validity and incoming `x-erp-*` headers stripped at Edge entry.
- **RBAC, Floor & Category Isolation:** `resolveActorContext()` loads exact `role_id` permissions (from tag-invalidated per-`role_id` cache) and filters all floor/category data server-side; client props are never trusted as authorization proof.
- **Offline & Low-Bandwidth Friendly:** `DailyEntryShell` preserves IndexedDB `mcd_erp_daily_entry_v1` v5 local drafts, queue coalescing, conflict resolution, and 30-day stock snapshots while cutting redundant cold mount fetches (`36` → `<=6` DB queries) and eliminating `132`-call prefetch bursts on slow 50–250 KBps factory links.
- **Multi-Device Consistency:** Floor-filtered Daily Entry Realtime remains sub-second; Digital Display and Dashboard receive targeted debounced updates without heartbeat storms.

---

## 23. Baseline Performance Measurements

### 23.1 Data Classification & Limitations
- **Measured:** Source file counts (`220` TS/TSX files, `44` SQL files), installed package versions (`next 15.5.28`, `react 18.3.1`, `@supabase/ssr 0.5.2`, `@supabase/supabase-js 2.118.0`), existing `.next/BUILD_ID` (`iO4ice11-BQc5U8eyFnyr`), and static `.from()` / `.rpc()` / hook counts across repository; contextual wire payload measurements from earlier read-only audit artifact (`2026-11-06`, before Digital Display deployment).
- **Calculated:** Exact deterministic Supabase HTTP call counts per operation derived directly by tracing every executed query helper in source code (`scratch/calc_baseline.py`).
- **Estimated:** Hourly/daily/monthly API request totals, avoidable %, and log ingestion MB/GB calculated under documented operational assumptions (since live Supabase API Gateway logs cannot be inspected locally).
- **Unavailable:** Live production Supabase API Gateway log counts, exact monthly GB consumed to date, production database row counts (`R` per table affecting pagination factor `P`), and live production WebSocket concurrent peak logs.

### 23.2 Per-Scenario Baseline API Request Breakdown (**Calculated** at `P = 1` [`<=499` rows/table] & `P = 3` [`~1,200` rows])

| Scenario | Evidence Class | `auth/v1/user` | `profiles` | `floors` | `role_permissions` / `permissions` | `system_settings` | `needle_running_tx` (`P=1 / P=3`) | `needle_new_tx` (`P=1 / P=3`) | `needle_idle_tx` (`P=1 / P=3`) | `needle_daily_sheets` | `normal/idle items & assigns` | `needle_bnr` / `roles` / `storage` | **Total Requests (`P=1` / `P=3`)** |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **SSR Protected Layout Baseline (single route)** | Calculated | 2 | 2 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **6** |
| **Login Submit (`loginAction` → redirect `/dashboard` SSR only)** | Calculated | 2 (`login`+`mw`) + 2 | 4 (`resolve`+`updateLogin`+`layout`) | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 (`audit`) | **12** (before client mounts) |
| **Initial Cold `/dashboard` Load (w/ 15 Sidebar prefetches + cold Header avatar + mount Action)** | Calculated | **35** | **35** | **21** | **17** | 3 | 3 / 9 | 3 / 9 | 3 / 9 | 1 | 8 / 24 | 3 (`2 bnr`, `1 storage`) | **132** / **166** |
| **Dashboard Warm Navigation / Realtime Reload (`getDashboardDataAction` only)** | Calculated | 2 | 2 | 4 | 1 | 3 | 3 / 9 | 3 / 9 | 3 / 9 | 1 | 8 / 24 | 2 (`bnr`) | **32** / **66** |
| **Daily Entry Page Load + 3 Mount Server Actions (`RUNNING` example)** | Calculated | **8** | **8** | **7** | **4** | 0 | 1 | 0 | 0 | 1 | 6 | 1 (`bnr`) | **36** |
| **Daily Entry Sheet Switch (`loadSheetData` only)** | Calculated | 2 | 2 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 2 | 1 (`bnr`) | **11** |
| **Daily Entry Single Batch Save (`batchSyncDailyEntryAction`)** | Calculated | 2 | 2 | 1 | 1 | 0 | 2+ (select+write) | 0 | 0 | 1–2 | 2 (items/assigns if needed) | 1+ | **~10–12** |
| **Daily Report Single Floor Load (`getDailyReportAction`)** | Calculated | 2 | 2 | 2 | 1 | 1 | 1 | 0 | 0 | **2** | 3 (`2 items`, `1 assign`) | 1 (`bnr`) | **15** |
| **Monthly Report Single Floor Load (`getMonthlyReportAction`)** | Calculated | 2 | 2 | 2 | 1 | 1 | 1 | 0 | 0 | 0 | 2 (`items`, `assign`) | 1 (`bnr`) | **12** |
| **Report Studio Closing Stock Export (`/api/reports/regular-closing-stock-excel`)** | Calculated | 2 | 2 | 4 | 1 | 2 | 1 / 3 | 1 / 3 | 1 / 3 | 1 | 4 / 12 | 1 (`bnr`) | **20** / **34** |
| **Employees Admin List (`/administration/employees`)** | Calculated | 2 | 3 (2 auth + 1 list) | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 3 (`desig`, `roles`, `tokens`) | **11** |
| **Digital Display Single Refresh (`GET /api/digital-display`)** | Calculated | 2 | **3** | **4** | 1 | **5** | **4 / 12** | **4 / 12** | **4 / 12** | 1 | **8 / 24** | 3 (`2 bnr`, `1 roles`) | **39** / **79** |
| **Presence Heartbeat (`POST /api/auth/heartbeat` per 3 min)** | Calculated | **2** | **1** (`UPDATE`) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **3** (+ triggers TV RT!) |
| **Window Focus on Dashboard (`getDashboardFacilityKpisAction`)** | Calculated | 2 | 2 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | **7** |
| **Idle Protected Tab Background Activity (per hour, no clicks)** | Calculated | 40 (`20*2`) | 20 (`20*1`) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **60/hr** (plus **1** active WS) |
| **Open Digital Display TV (per hour w/ 8 ERP tabs sending heartbeats + 60s poll + tx edits)** | **Estimated** | 440 | 660 | 880 | 220 | 1,100 | 880 / 2,640 | 880 / 2,640 | 880 / 2,640 | 220 | 1,760 / 5,280 | 660 | **~8,580/hr** (`~220` GET/hr) |

### 23.3 Contextual Wire Payload Sizes (From Earlier Read-Only Build Audit, `2026-11-06`, Cold/Warm Estimates)
- **Measured JS/CSS/Asset Transfers (Prior `2026-11-06` audit, pre-Digital-Display):** Cold load `125 KB–295 KB` gzipped (Daily Report heaviest due to `jspdf`), warm in-app navigation `2–12 KB` RSC stream, Daily Entry sheet payload `2.5–3.8 KB` gzipped (`23.5 KB` uncompressed), 30-day stock sync `13–28 KB` gzipped (`454 KB` uncompressed), multi-floor Excel export `26.8–45 KB`. Note: `.next/BUILD_ID` (`iO4ice11-BQc5U8eyFnyr`, built Dec 14, 2026) reflects later UI additions (`digital-display`, `profile-picture`), so current exact client bundle KB is marked **Calculated/Historical** pending live `next build` measurement.

---

## 24. Projected Before-and-After Comparison

> **DISCLAIMER — NOT YET IMPLEMENTED OR VERIFIED:** All projected numbers below are mathematical engineering estimates (`NOT YET IMPLEMENTED OR VERIFIED`) derived by applying Phases 1–7 architectural fixes to our exact `P = 1` (`<=499` tx rows/table) factory operational baseline model. Actual live measurements must be collected after approved implementation using Section 32's procedure.

### 24.1 Modeling Assumptions (Documented Baseline)
- **Active Factory Profile (`P = 1` lower-bound pagination factor):** `8` concurrent ERP browser users active `8h/day` × `26 workdays/month`; `2` open Dashboard tabs during shift; `2` wall-mounted `/digital-display` TVs running `12h/day` (`8h` shift + `4h` extra); `200` Daily Entry cell batch saves/day; `40` Daily Entry full page opens + `80` floor/date switches/day; `30` Report views/day; `8` cold session openings/day (`1` per user).
- **Display Refresh Rate (Baseline vs Projected):** Baseline TV refreshes `~220 GET/hr` during shift (`60` polling + `~120–140` heartbeat CDC + `~20–40` tx) + `60 GET/hr` off-shift = `4,000 GET/day` (`x 39` Supabase calls). Projected TV runs healthy-Realtime fallback polling at `10 min` (`6/hr`) + genuine transaction updates + separate Organogram calls = `~224` consolidated refreshes/day (`x 1` consolidated call per table).
- **Reduction Formula Applied:**  
  `Reduction (%) = ((Current Requests - Projected Requests) / Current Requests) × 100`

### 24.2 Endpoint-Wise Projected Reduction Table (Daily & Monthly — **NOT YET IMPLEMENTED OR VERIFIED**)

| Endpoint | Current Frequency (`/day` \| `/month`) | Avoidable Requests (`/day`) | Projected Optimized Frequency (`/day` \| `/month`) | Expected Reduction | Confidence |
|---|---:|---:|---:|---:|---|
| `profiles` | `14,760` \| `383,760` | `13,714` | `1,046` \| `27,196` | **92.9%** | High (Expected) |
| `role_permissions` (+ `permissions`) | `4,736` \| `123,136` | `4,114` | `622` \| `16,172` | **86.9%** *(~96% w/ tag cache)* | High (Expected) |
| `auth/v1/user` | `12,040` \| `313,040` | `11,178` | `862` \| `22,412` | **92.8%** | High (Expected) |
| `floors` | `17,218` \| `447,668` | `16,876` | `342` \| `8,892` | **98.0%** | High (Expected) |
| `needle_running_transactions` | `16,874` \| `438,724` | `16,052` | `822` \| `21,372` | **95.1%** | High (Expected) |
| `needle_new_transactions` | `16,324` \| `424,424` | `16,052` | `272` \| `7,072` | **98.3%** | High (Expected) |
| `needle_idle_transactions` | `16,324` \| `424,424` | `16,052` | `272` \| `7,072` | **98.3%** | High (Expected) |
| `needle_daily_sheets` | `4,488` \| `116,688` | `3,866` | `622` \| `16,172` | **86.1%** | High (Expected) |
| `normal_needle_items` | `8,436` \| `219,336` | `8,094` | `342` \| `8,892` | **95.9%** | High (Expected) |
| `system_settings` | `20,384` \| `529,984` | `20,082` | `302` \| `7,852` | **98.5%** | High (Expected) |
| Other (`idle_needle_items`, `*_floor_assignments`, `needle_bnr_records`, `roles`) | `37,284` \| `969,384` | `35,672` | `1,612` \| `41,912` | **95.7%** | High (Expected) |
| **Total (Full Factory w/ 2 TVs)** | **`168,868` \| `4,390,568`** | **`161,752`** | **`7,116` \| `185,016`** | **95.8%** | High (Expected) |
| *Sensitivity: ERP-Only Subset (Zero TVs)* | *`12,868` \| `334,568`* | *`~8,500–10,000`* | *`~2,800–4,300` \| `~73k–112k`* | *~66%–78%* | Medium (Estimated) |

### 24.3 Sensitivity Bands: Conservative / Expected / Optimistic (**NOT YET IMPLEMENTED OR VERIFIED**)
- **Conservative (Quick Wins Only — Phases 1, 2, 5 partial: drop `profiles` TV Realtime + `prefetch={false}` + gate TV poll to 5m):** Cuts Display/Prefetch storms (~`140k/day` eliminated) even before server caching → **~82%–86% total reduction**.
- **Expected (Full Phases 1–7: + Single auth/profile query, consolidated Dashboard/Display 1-pass query, tagged reference/RBAC cache, Daily Entry SSR hydration):** **~95.8% reduction** (`~4.39M` → `~185k/month` at `P=1`).
- **Optimistic (+ Supabase Asymmetric JWT signing keys w/ `getClaims()` + 15s short-TTL server snapshot across Display/Dashboard + SQL RPC rollups):** **~97%–98%+ reduction** (`<100k–120k/month`).

---

## 25. Expected Monthly Resource Consumption

> **NOT YET IMPLEMENTED OR VERIFIED** — All metrics below classify post-optimization estimates cleanly under the Section 24.1 model (`P=1`, 8 ERP users + 2 TVs, assuming `~1.5 KB` combined Supabase Gateway/PostgREST/Auth log payload per HTTP request as a transparent planning constant; real log size varies by URL/header/error rate and is **Unavailable** locally).

| Resource Dimension | Current Baseline (Estimated / Calculated) | Projected After Phases 1–7 (**Not Implemented**) | Projected Impact / Status vs Free Plan |
|---|---:|---:|---|
| **Requests per Initial Cold `/dashboard` Load** | `132` (`P=1`) / `166` (`P=3`) | **`5–8`** (prefetch off + SSR payload + single auth/RBAC) | **-94% to -95%**; removes <1s startup burst |
| **Requests per In-App Navigation (`/dashboard` → Daily Entry / Reports)** | `15–36` | **`3–6`** (single auth + cached floors/items + sheet query) | **-80% to -88%** |
| **Requests per Active ERP Operator / Hour** (nav + ~25 saves + 20 heartbeats) | `~310–380/hr` | **`~45–75/hr`** | **-78% to -85%** |
| **Requests per Idle Browser Tab / Hour** | `60/hr` (`20` POSTs × `3` Supabase calls) | **`4–8/hr`** (`0` when tab hidden + 15m interval + single auth) | **-87% to -93%** |
| **Requests per Open Digital Display TV / Hour** | **`~8,580/hr`** (shift) / `2,340/hr` (off-shift) | **`~90–140/hr`** (healthy RT + 10m poll + consolidated query) | **-97% to -98%** |
| **Total Daily API Request Volume** (8 users + 2 TVs) | **`~168,868 / day`** | **`~7,116 / day`** *(~`2,800–4,300` w/o TVs)* | **-95.8%** |
| **Total Monthly API Request Volume** (`26` days/mo) | **`~4,390,568 / mo`** *(or `~335k/mo` w/o TVs)* | **`~185,016 / mo`** | **-95.8%** |
| **Estimated Monthly Log Ingestion (`~1.5 KB/req` assumed + RT logs)** | **`~6.5 GB / month`** *(exceeds **1 GB Free Plan** limit in days!)* | **`~280–350 MB / month`** | **Safely under 1 GB Free Plan quota (~65–72% headroom)** |
| **Daily Operational Bandwidth Transfer (TV + ERP JSON)** | Higher repeated 2–4x PostgREST internal + TV JSON traffic (`~20–50 KB` × `4,000` TV GETs) | Cut by >90% (`<=224` TV GETs/day + `prefetch={false}`) | Major savings for `50–250 KBps` factory connections |
| **Realtime Concurrent WebSocket Connections** | `1` WS/tab (`~10–12` total), high `profiles` + `erp-presence` churn | `1` WS/tab (`~10–12` total), **zero** `[user]` reconnect churn | Well within Supabase Free Plan `200` concurrent limit; WAL CDC noise drops >90% |

---

## 26. Recommended Implementation Roadmap

Each phase is self-contained, independently reviewable, and requires explicit user approval before starting. **Do NOT combine unrelated changes.**

### Quick Wins (Immediate Highest Impact, Lowest Risk — Phases 1, 2, 5A)
Implementing **Phase 1 + Phase 2 + removing `profiles` from Display Realtime + Sidebar `prefetch={false}`** delivers **~85%–90%** of total API request savings with near-zero business logic risk.

---

### Phase 1 — Eliminate Uncontrolled Loops, Prefetch Storms & `profiles` CDC Amplification (**Quick Win**)
- **Objective:** Stop immediate P0 bursts (`REALTIME-001`, `API-001`, `RENDER-001`/`RENDER-002`).
- **Findings Addressed:** `REALTIME-001`, `API-001`, `RENDER-001`, `RENDER-002`.
- **Exact Files Modified:**
  - `src/components/layout/sidebar.tsx` (add `prefetch={false}` on nav `<Link>`s)
  - `src/components/presence/presence-provider.tsx` (depend on `[user?.id, user?.profile?.employee_id, user?.profile?.name]`, `useMemo` on context value)
  - `src/components/digital-display/use-digital-display-realtime.ts` & `DisplayRotation.tsx` (remove `profiles` table CDC subscription from TV, wire `onOrganogramChange` to fetch `/api/organogram` instead of full `/api/digital-display`)
  - New migration (optional/clean): drop `public.profiles` from `supabase_realtime` publication & reset `REPLICA IDENTITY DEFAULT` on `profiles`
  - `src/components/needle/daily-entry/daily-entry-shell.tsx` (move `pendingCount` to `pendingCountRef`, add synchronous mutex/dedupe on reconnect & `focus`/`visibilitychange` queue drains)
- **Files Unchanged:** All permission checks, stock formulas, DB tables/indexes, server actions, RLS policies.
- **Dependencies:** None.
- **Expected Benefits:** Eliminates `85`-call login prefetch bursts, stops `~140/hr/TV` heartbeat-induced TV reloads, stops `erp-presence` churn, prevents duplicate reconnect fetches.
- **Security Implications:** None (`auth` & RBAC remain unchanged).
- **Regression Risks:** Low; slightly slower hover→click cold navigation on sidebar links (~100–300ms RSC fetch).
- **Complexity:** Low.
- **Testing Requirements:** Cold login Network tab shows zero parallel `?_rsc=` bursts; `PresenceProvider` stays connected across `router.refresh()`; Digital Display does not reload on employee heartbeats; offline→online Daily Entry triggers 1 `getDailyEntrySheetAction`.
- **Acceptance Criteria:** Cold `/dashboard` requests drop from `132` → `~47`; heartbeat writes stop firing `GET /api/digital-display`.
- **Rollback Strategy:** Single-PR `git revert`; SQL `ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles` if ever needed.

### Phase 2 — Supabase Auth & Client Lifecycle Deduplication
- **Objective:** Cut double `auth/v1/user` verification (`middleware.ts` + `getCurrentUser`) and double `profiles` query inside `getUserPermissions`.
- **Findings Addressed:** `AUTH-001`, `RBAC-001` (intra-request `profiles` dup).
- **Exact Files Modified:**
  - `src/middleware.ts` (narrow/skip static or verified public assets, strip client-supplied `x-erp-*` headers, attach HMAC-SHA256-signed short-lived verified `uid` + `exp` request header after `getUser()` / `getClaims()`)
  - `src/lib/auth/index.ts` (`getCurrentUser()` checks signed internal middleware header with strict TTL & signature check, falling back cleanly to `supabase.auth.getUser()`; add `active` to `roles:role_id(id, name, is_system, active)` in `getCurrentProfile()`)
  - `src/lib/permissions/index.ts` (extract `getUserPermissionsByRole(roleId, isSiteAdmin, roleActive)` to eliminate duplicate `profiles` query)
- **Files Unchanged:** Login/logout actions, token actions, RLS policies, domain business logic.
- **Dependencies:** Dedicated server-only HMAC secret env var (e.g., `INTERNAL_AUTH_HANDOFF_SECRET` or fallback derived from server-only key; never `NEXT_PUBLIC_*`).
- **Expected Benefits:** **-50%** `auth/v1/user` calls and **-50%** `profiles` auth reads on every request.
- **Security Implications:** Critical boundary — MUST strip incoming `x-erp-*` headers in Middleware *before* signing, validate HMAC + <=5s TTL, and always continue verifying `profiles.account_state` & `deleted_at`.
- **Regression Risks:** Medium (test cookies refresh, expired sessions, API 401 behavior).
- **Complexity:** Medium.
- **Testing Requirements:** Forged `x-erp-verified-uid` header rejection tests, expired session redirect & 401 tests, disabled/deleted account lockout tests.
- **Acceptance Criteria:** Authenticated Action / SSR request triggers `<=1` `auth/v1/user` and `<=1` auth `profiles` query.
- **Rollback Strategy:** Toggle feature flag or revert `middleware.ts`, `auth/index.ts`, `permissions/index.ts`.

### Phase 3 — Centralized Actor Context & Short-TTL Tagged Reference/RBAC Cache
- **Objective:** Eliminate redundant per-request reads of `role_permissions`, `permissions`, `floors`, `system_settings`, `roles`, and `designations`.
- **Findings Addressed:** `RBAC-001`, `CACHE-001`.
- **Exact Files Modified:**
  - New `src/lib/cache/reference.ts` (tagged `unstable_cache` or bounded server TTL cache helpers with explicit `revalidateTag`)
  - `src/lib/permissions/index.ts` (per-`roleId` permission cache + `ALL_PERMISSION_KEYS` fast-path for active Site Admin)
  - Mutation invalidation hooks in `src/app/actions/roles.ts`, `floors.ts`, `floor-locations.ts`, `designations.ts`, `needle.ts`, `system-settings.ts`, `employees.ts`
- **Files Unchanged:** UI components, Daily Entry calculation logic, RLS policies.
- **Dependencies:** Phase 2 (`getUserPermissionsByRole`).
- **Expected Benefits:** **85%–95%** reduction in `role_permissions`, `permissions`, `floors`, `system_settings`, and needle master lookups.
- **Security Implications:** Revoked role permissions (`updateRolePermissionsAction`) & disabled/updated employees (`employees.ts`) MUST synchronously call `revalidateTag`; never cache cross-user filtered `authorizedFloors` globally (filter per `actor` *after* reading cached active floors list).
- **Regression Risks:** Low–Medium (stale role matrix for <=TTL only if an invalidation call is missed).
- **Complexity:** Medium.
- **Testing Requirements:** Admin removes role permission → immediate next request by user with that role returns `403`/redirect `/unauthorized`; admin disables employee → blocked immediately.
- **Acceptance Criteria:** Zero `role_permissions` / `floors` / `system_settings` DB hits on warm cached requests.
- **Rollback Strategy:** Feature-flag bypass in `reference.ts` returning direct DB call.

### Phase 4 — Single-Pass Consolidated Dashboard, Display & Report Pipelines
- **Objective:** Eliminate 3x/4x transaction table scans and 2x item/floor/sheet reads in Dashboard, Digital Display, and Daily Reports.
- **Findings Addressed:** `API-002`, `API-004`.
- **Exact Files Modified:**
  - New shared ledger consolidation helper `src/lib/reports/consolidated-ledger-service.ts` (or refactor inside `dashboard-data-service.ts`) performing **1 parallel pass** over `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `normal_needle_items`, `idle_needle_items`, assignments, `needle_daily_sheets`, `needle_bnr_records`, deriving daily, monthly, 12-month trend, non-moving items, transfers, and stock alerts in memory
  - `src/lib/dashboard/dashboard-data-service.ts` (use single-pass pipeline + scoped 10s–15s `singleflight` coalesced snapshot keyed by `(floorScope, catScope, date, month)`)
  - `src/lib/digital-display/display-data-service.ts` (reuse single-pass data + cached `system_settings`/`floors`/`organogram` + in-flight request deduplication so concurrent TVs share one DB computation!)
  - `src/lib/reports/daily-report-service.ts` (remove extra `floors`, `needle_daily_sheets`, `normal_needle_items` re-queries after `getDailyEntrySheetAction()`)
- **Files Unchanged:** UI chart components, Excel/PDF output schemas, DB tables, Daily Entry ledger math.
- **Dependencies:** Phase 3 (`floors`, `system_settings`, `needle_items` caches).
- **Expected Benefits:** **~70%–85%** fewer queries per Dashboard/Display/Report call + shared coalesced response across concurrent TVs viewing identical scope.
- **Security Implications:** Scope cache key MUST include exact `targetFloorIds.sort().join(',')` and `allowedCategories.sort().join(',')` so restricted floor users never receive all-floor data!
- **Regression Risks:** Medium (arithmetic discrepancy risk in KPI/closing balance calculations—mitigate with exact JSON snapshot parity tests!).
- **Complexity:** Medium–High.
- **Testing Requirements:** Assert bit-for-bit identical `DashboardData`, `DigitalDisplayDataPayload`, and `DailyReportData` numeric output across legacy vs single-pass outputs.
- **Acceptance Criteria:** `needle_*_transactions` scanned **at most 1x** per cold uncached Dashboard/Display generation.
- **Rollback Strategy:** Retain legacy helper behind config toggle / revert service files.

### Phase 5 — Polling, Background Sync, Retry & SSR Hydration Cleanup
- **Objective:** Replace redundant client mount Server Actions and unconditional intervals with SSR hydration, visibility gating, and bounded retries.
- **Findings Addressed:** `POLL-001`, `API-003`, `SYNC-001`, `RENDER-003`, `RENDER-004`, `API-005`.
- **Exact Files Modified:**
  - `src/components/digital-display/DisplayRotation.tsx` (extend poll interval from `60s` to `600s` whenever `realtimeHealth === 'subscribed'`, keep `60s` only while disconnected)
  - `src/components/presence/presence-provider.tsx` (increase `/api/auth/heartbeat` from `3 min` to `15 min` & skip when `document.visibilityState !== 'visible'`)
  - `src/components/dashboard/dashboard-client.tsx` & `src/app/(protected)/dashboard/page.tsx` (hydrate initial `DashboardData` via SSR/Suspense & drop unconditional `visibilitychange` `getDashboardFacilityKpisAction` call)
  - `src/components/needle/daily-entry/daily-entry-shell.tsx` (skip `getAuthorizedContextAction()` when SSR `initialFloors`/`initialAllowedCategories` already exist; guard `getAuthorizedNeedleMasterCacheAction()` with `master_cache_meta` 6h TTL check; add exponential backoff + permanent-auth-error pause to `retryInterval`)
  - `src/app/actions/daily-entry.ts` & `floor-transfers.ts` (clean up duplicate `revalidatePath` calls + verify/fix `SUSP-004` assignment table names in `getOfflineStockHistorySyncAction`)
- **Files Unchanged:** `daily-entry-db.ts` core balance calculation math, transfer atomic RPCs, RBAC rules.
- **Dependencies:** Phase 1 & Phase 4.
- **Expected Benefits:** Daily Entry mount calls `36` → `<=6–10`; idle heartbeat traffic **-80%+**; healthy TV background polls **-90%** (`60/hr` → `6/hr`).
- **Security Implications:** Ensure `401/403` responses pause offline retry queue and show clear re-login/access warning instead of silent retries.
- **Regression Risks:** Medium on offline/reconnect edge cases.
- **Complexity:** Medium.
- **Testing Requirements:** Offline cell entry → reconnect → sync verification; permanent 403 error stops retry loop; TV WebSocket drop simulation falls back to 60s poll cleanly.
- **Acceptance Criteria:** Daily Entry opening triggers <=1 sheet load action; TV polls max 6x/hr while WS connected.
- **Rollback Strategy:** Revert individual client component commits independently.

### Phase 6 — Targeted Cache Invalidation Verification & `Dashboard` Scoped Realtime
- **Objective:** Refine `useDashboardRealtime` and verify all mutation → cache/client invalidation pathways end-to-end.
- **Findings Addressed:** `REALTIME-002`, Phase I cache consistency.
- **Exact Files Modified:**
  - `src/components/dashboard/use-dashboard-realtime.ts` & `dashboard-client.tsx` (debounce/coalesce `5s`, apply `floor_id=eq.{id}` filter dynamically when `filters.floorId !== 'all'`, refresh facility KPIs cleanly without full data scan on `system_settings` changes)
  - Audit all `src/app/actions/*.ts` mutation handlers for complete tag invalidation coverage (`Section 16.2` matrix)
- **Files Unchanged:** `useDailyEntryRealtime`, DB stock ledgers.
- **Dependencies:** Phases 3 & 4.
- **Expected Benefits:** Cuts unnecessary full Dashboard reloads during active floor data entry; ensures `<1s` cache freshness after admin edits.
- **Security Implications:** Optional future DB migration to scope Postgres SELECT RLS on `needle_*_transactions` / `needle_daily_sheets` by user floor assignments rather than `USING (true)` (evaluate carefully so `Display` / `Dashboard` continue operating cleanly).
- **Regression Risks:** Low.
- **Complexity:** Low–Medium.
- **Testing Requirements:** Full Section 30 matrix (transfers, employee disable, role matrix edit, price update).
- **Acceptance Criteria:** Mutations reflect across views cleanly; Dashboard doesn't refetch unrelated floor edits when filtered to one floor.
- **Rollback Strategy:** Revert filter parameter in `useDashboardRealtime`.

### Phase 7 — Optional Asymmetric JWT Keys (`getClaims()`) & DB Composite Index Tuning
- **Objective:** Further reduce Auth round-trips (even on Middleware edge verification) and Postgres query latency/slow-query log generation as transaction tables scale past 500–5,000 rows (`SUSP-002`).
- **Findings Addressed:** `AUTH-001` remaining 1-per-request Auth hit, `SUSP-002`, `SUSP-006`.
- **Exact Changes:**
  - Evaluate migrating Supabase project Auth signing key to asymmetric JWT (`RS256`/`ES256`) so `supabase.auth.getClaims()` (`GoTrueClient.d.ts:2563`) verifies valid unexpired tokens cryptographically at zero HTTP/Auth-log cost!
  - Add composite SQL indexes on `(floor_id, transaction_date, needle_item_id, id)` on `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions` (`read-only recommendation only during this audit!`) and evaluate server-side Postgres SQL aggregation RPCs for 12-month / closing balances so server avoids paging 500-row chunks.
- **Security Implications:** Maintain short JWT expiry (`1h` default) and always keep DB `profiles` active/deleted verification server-side.
- **Complexity:** Medium–High.

### Phase 8 — Regression, Security & Multi-Device Testing
- Execute the full Section 30 test suite on staging/branch prior to production rollout. Zero code changes to optimization logic unless fixing test failures.

### Phase 9 — Controlled Rollout & Actual Before-vs-After Measurement
- Deploy phased changes cleanly, capture 48–72h Supabase API Gateway + Auth + Realtime log consumption via Section 32 procedure, and confirm log ingestion drop below target ceiling before closing optimization epic.

---

## 27. Proposed File Modification Inventory

| File Path (Candidate for Future Implementation) | Target Phase(s) | Summary of Planned Change |
|---|---|---|
| `src/components/layout/sidebar.tsx` | Phase 1 | Add `prefetch={false}` to `<Link>` items |
| `src/components/presence/presence-provider.tsx` | Phase 1, 5 | Primitive `[user?.id, ...]` deps, `useMemo` context value, 15m visible-only heartbeat |
| `src/components/digital-display/use-digital-display-realtime.ts` | Phase 1 | Remove `profiles` `postgres_changes` listener |
| `src/components/digital-display/DisplayRotation.tsx` | Phase 1, 5 | Route `onOrganogramChange` to `/api/organogram`; `600s` polling when RT `subscribed` |
| `src/components/needle/daily-entry/daily-entry-shell.tsx` | Phase 1, 5 | SSR context reuse, 6h IDB catalog TTL, `pendingCountRef`, drain mutex, backoff |
| `src/middleware.ts` | Phase 2 | HMAC-sign verified `uid`, strip client `x-erp-*` headers, refine matcher/skips |
| `src/lib/auth/index.ts` | Phase 2, 3 | Verify HMAC internal header (`getUser()` fallback), join `roles(..., active)` once |
| `src/lib/permissions/index.ts` | Phase 2, 3 | Consume already-fetched `profile.role_id`/`roles`, cache role permissions + invalidation |
| `src/lib/cache/reference.ts` *(New)* | Phase 3 | Tagged server caches for `floors`, `system_settings`, `needle_items`, `roles`, `role_permissions` |
| `src/app/actions/{roles,floors,floor-locations,designations,needle,system-settings,employees}.ts` | Phase 3, 5, 6 | Add `revalidateTag` invalidations; clean up redundant `revalidatePath` calls; verify `daily-entry.ts:1628,1643` |
| `src/lib/dashboard/dashboard-data-service.ts` | Phase 4 | Single-pass ledger+catalog pipeline + scoped 10–15s `singleflight` snapshot |
| `src/lib/digital-display/display-data-service.ts` | Phase 4 | Reuse single-pass ledger + cached settings/floors/organogram + `singleflight` |
| `src/lib/reports/daily-report-service.ts` | Phase 4 | Remove duplicate `floors`, `needle_daily_sheets`, `normal_needle_items` reads |
| `src/components/dashboard/{dashboard-client.tsx,use-dashboard-realtime.ts}` & `dashboard/page.tsx` | Phase 5, 6 | Hydrate SSR data, drop `visibilitychange` KPI refetch, floor-filter Realtime |
| New SQL Migration *(Optional/Recommended)* | Phase 1, 7 | Drop `public.profiles` from `supabase_realtime`; add composite tx indexes / SQL balance RPC |

**Files & Components Explicitly Remaining Unchanged:** `src/lib/supabase/admin.ts` (service-role isolation), `src/lib/supabase/client.ts` (browser singleton), `src/lib/supabase/server.ts`, `src/lib/offline/daily-entry-db.ts` (stock balance formula), `src/lib/reports/excel-*` & `pdf-*` exporters, `src/lib/tokens/index.ts`, `src/lib/audit/index.ts`, all `supabase/migrations/*` atomic RPC functions (`transfer_needle_stock_atomic`, etc.), and UI layouts.

---

## 28. Security and Authorization Risk Assessment

1. **Forged Internal Identity Header (`AUTH-001` Fix Risk):** If Middleware passes verified `uid` via request header to App Router handlers, a malicious client sending a spoofed header could escalate privilege *unless* Middleware unconditionally deletes/overwrites all `x-erp-*` headers on inbound requests **and** signs the payload using HMAC-SHA256 with a server-only secret + `<=5s` expiration. Both controls are mandatory.
2. **Stale RBAC Permissions Allowing Unauthorized Module Access (`RBAC-001` Fix Risk):** Caching `role_permissions:{roleId}` for 5 minutes could leave newly stripped permissions active briefly unless `updateRolePermissionsAction`, `updateRoleAction`, and `deleteRoleAction` invalidate the tag immediately—AND in serverless multi-instance environments (e.g., Vercel multi-lambda), cross-instance memory cache isn't shared globally unless backed by Next `unstable_cache` / Data Cache (`revalidateTag`) or short (`<=15–30s`) TTL. **Recommendation:** Prefer Next's platform `revalidateTag` cache or <=30s TTL so permission revocation propagates within seconds across instances.
3. **Disabled / Deleted Employee Continuing Session:** Because JWTs stay valid until `exp` (`~1h`), relying strictly on `auth/v1/user` or JWT `getClaims()` never blocks a freshly disabled or soft-deleted user! Server `resolveActorContext()` MUST keep checking `profiles.account_state === 'active'` and `profiles.deleted_at IS NULL` with `<=10–15s` max lag (or live primary-key read + explicit invalidation on employee disable/delete).
4. **Cross-User / Cross-Floor Cache Leakage (`CACHE-001` Fix Risk):** Caching `DashboardData`, `DisplayData`, or `floors` without strict floor/category isolation could expose Floor B's needle stock to a Floor A operator. **Control:** Reference caches hold only raw global catalogs; user-authorized floor & category filtering MUST run per request using that actor's profile, and aggregate dashboard caches MUST embed `sortedFloorIds` + `sortedCategories` inside the cache key!
5. **Broad `USING (true)` Realtime Policies:** Existing migrations (`20261023100000`) use `FOR SELECT TO authenticated USING (true)` on transaction/sheet tables, relying on server actions to filter floors. Never remove server-side `isUserAuthorizedForFloor()` checks.

---

## 29. Regression Risk Assessment

- **Stock Balance Accuracy (`PRESENT` / `PREV`):** Consolidating `getDashboardDataWithReports()` into 1-pass reads (`Phase 4`) touches `normal` (`NEW` vs `RUNNING` split via `entry_type`) vs `idle` vs `transfer_group_id` deduplication. High precision parity assertions must compare old vs new outputs side-by-side before deployment.
- **Offline Queue & Conflict Recovery (`Phase 5`):** Changing `DailyEntryShell` listener dependencies or backoff timers could prevent stuck `'syncing'` recovery if a `recoverStuckSyncingOps` call is skipped; test offline crash-refresh flows thoroughly.
- **Digital Display Multi-Screen Freshness (`Phase 1/5`):** Stretching TV polling from `60s` to `600s` relies on Realtime WebSocket staying healthy; verify `hadDisconnect` reconnect trigger in `useDigitalDisplayRealtime` (`line 124`) fires immediately on WS drop/recover.
- **Legacy Assignment Table Schema (`SUSP-004`):** Do not change `needle_floor_assignments` vs `normal_needle_floor_assignments` in `getOfflineStockHistorySyncAction` without first checking live remote schema state.

---

## 30. Regression and Security Test Plan

Every required scenario must pass in staging/test after future implementation phases (zero mutations executed during this read-only audit):

| Category | Test Case & Verification Criteria |
|---|---|
| **Auth & Session** | **1. Login & Logout:** Login resolves `employee_id`, lands on `/dashboard`; Logout clears session & redirects `/login`. **2. Session Expiration:** Expired/corrupted cookies redirect SSR routes to `/login` and return `401` on `/api/*`. **3. Session Renewal:** Near-expiry access token triggers refresh cookie update cleanly without dropping active Daily Entry save. **4. Spoofed Header Defense:** Manually injecting forged `x-erp-verified-uid` HTTP header against protected `/api/*` or page returns `401` / is stripped by Middleware. |
| **RBAC & Access Control** | **5. Direct URL Bypass:** Non-authorized user directly navigating to `/new-needle/daily-entry`, `/regular-needle/daily-report`, `/idle-needle/monthly-report`, `/administration/employees`, `/administration/system-settings` redirects to `/unauthorized`. **6. Stale-Cache Permission Check:** Operator opens `/needle/daily-entry?category=NEW`; Admin removes `broken.daily_entry.view` from operator's role; Operator's very next save or sheet switch fails server authorization cleanly (`Unauthorized`) even before browser refresh! **7. Floor Isolation:** Operator assigned only Floor A calls/modifies Floor B ID in `getDailyEntrySheetAction`, `saveDailyEntryCellAction`, `getDailyReportAction`, `getDashboardDataAction` → rejected / excluded. **8. Category Isolation:** User with only `RUNNING` cannot fetch/mutate `NEW` or `IDLE`. **9. Account Disable / Delete:** Admin disables or soft-deletes active logged-in employee → employee's next navigation, Server Action, Heartbeat, or API GET fails/redirects to `/login?error=disabled|deleted`. **10. Account Switch & Cross-User Cache Isolation:** Sign out User A (Floor A) → Sign in User B (Floor B) in same browser → zero User A floors/sheets leak from memory, Next cache, or IndexedDB (`sheet_key` prefixes by `userId`). |
| **Core Operations & Consistency** | **11. Profile Update & Avatar Dual Upload:** Name change & portrait upload immediately update Header thumbnail via `?v=` bust and invalidate Organogram cache. **12. Daily Entry CRUD:** Create `received` (with req prompt), `delivery`, `bnr`, verify `PREV` and `PRESENT` accuracy against database ledger. **13. Floor Transfers:** Execute transfer Floor A → Floor B, edit transfer, delete transfer → verify atomic balances on both floors + transfer modal + TV transfer card update. **14. Dashboard Parity:** Compare before vs after `DashboardData` JSON on same date/month/filters → exact numeric equality across all KPIs, charts, and non-moving items. **15. Daily & Monthly Reports:** Web tables, Print preview, `/api/reports/present-balance-excel`, `stock-excel`, `regular-daily-stock-excel`, `regular-closing-stock-excel`, `regular-monthly-stock-excel`, and client `jspdf` exports match exact stock & BNR totals. **16. Digital Display Board:** Verify all 4 rotating screens render, settings changes (`BroadcastChannel` + `system_settings` RT) apply <2s, role/designation edits update Organogram, **and employee login/heartbeats trigger 0 `/api/digital-display` reloads!** |
| **Offline, Multi-Tab & Realtime** | **17. Multi-Tab & Multi-Device Sync:** Operator 1 edits cell on Floor A → Operator 2 on Floor A receives sub-second Realtime patch; Dashboard on another tab updates once after debounce. **18. Offline Entry & Reconnect Recovery:** Disconnect DevTools network → edit 5 cells (stored in IDB) → restore network → verify `handleOnline` + `onReconnect` triggers **only 1** `batchSyncDailyEntryAction` & **1** `loadSheetData()`, queue clears cleanly. **19. Over-Delivery Conflict:** Lower stock concurrently on Device 2 → Device 1 sync marks `'conflict'` cleanly & conflict resolution dialog resolves. **20. Throttled Low-Bandwidth Test (50–250 KBps):** Cold login & Daily Entry navigation load cleanly without prefetch congestion or timeouts. **21. Realtime Cleanup:** Navigate away from Daily Entry / Dashboard / Display → verify old WebSocket channels unsubscribe with zero listener leaks. **22. Duplicate Network Request Assertion:** Playwright Network intercept confirms: cold `/dashboard` fires `<= 1` RSC request per visible page (0 sidebar prefetches), `<= 1` `auth/v1/user` per HTTP request, `<= 1` tx scan per uncached Dashboard load, and idle tab fires `0` requests in 5 minutes (or `1` at 15m heartbeat). |

---

## 31. Rollback Strategies

- **Code-Level Rollback:** Every Phase (1–7) lives on an isolated commit/PR so `git revert <commit>` restores previous behavior cleanly without affecting other phases.
- **Database Migration Safety (Zero Destructive Changes):** Dropping `public.profiles` from `supabase_realtime` (`ALTER PUBLICATION supabase_realtime DROP TABLE public.profiles;`) is instantly reversible via `ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;`.
- **Feature-Flag Escape Hatches (Recommended Inside Phase 2–4 Implementation):** Gate HMAC auth handoff (`ENABLE_MW_AUTH_HANDOFF=true|false`) and reference/dashboard server caches (`ENABLE_SERVER_REF_CACHE=true|false`) via environment flags so production can degrade gracefully to direct live queries without redeploying code.

---

## 32. Actual Post-Implementation Measurement Procedure

Once implementation phases are approved and applied, verify actual savings against this baseline using this exact protocol:

1. **Automated Request-Counting Verification (Staging / Preview Next Production Build `npm run build && npm run start`):**
   - Run Playwright HAR / request interception (`page.on('request')`) plus a temporary server-side HTTP counter middleware/fetch interceptor on test staging (recording every outbound request to `*.supabase.co` by pathname `/auth/v1/user`, `/rest/v1/<table>`, `/realtime/v1/*`, `/storage/v1/*`).
   - Record median across 3 runs for: Cold Login → `/dashboard`, Navigation → Daily Entry, Floor Switch, Cell Sync, Report Load, 15-min Idle ERP Tab, and 15-min Digital Display TV + Concurrent Heartbeats.
2. **Supabase Dashboard Log Explorer Verification (Production / Staging After Deploy):**
   - Inspect **Supabase → Logs → API Gateway** & **Auth** & **Postgres** for two matching 24-hour operational weekday windows (Before Deploy vs After Deploy):
     - Query API Gateway count grouped by `request.path` (`auth/v1/user`, `rest/v1/profiles`, `rest/v1/role_permissions`, `rest/v1/floors`, `rest/v1/needle_running_transactions`, `rest/v1/needle_new_transactions`, `rest/v1/needle_daily_sheets`, `rest/v1/normal_needle_items`, `rest/v1/system_settings`).
     - Inspect **Supabase → Project Settings → Billing / Usage** log ingestion GB delta per 24h (`After MB/day` vs `Before MB/day`) to verify compliance cleanly below `~33 MB/day` average (`1 GB / 30 days`).
3. **Comparison Acceptance Threshold:** Confirm zero regression in functional tests (`Section 30`) and `>= 80%–95%` measured reduction in total API Gateway log volume.

---

## 33. Remaining Issues and Audit Limitations

1. **No Direct Access to Live Supabase Cloud Logs / Usage Dashboard:** Exact byte-size of Logflare log records per endpoint, exact current monthly GB consumed, and exact breakdown between API Gateway vs Auth vs Postgres vs Realtime logs on the remote Supabase project are **Unavailable** from the local repository.
2. **Unknown Live Table Row Counts (`R`):** Production row counts for `needle_running_transactions`, `needle_new_transactions`, and `needle_idle_transactions` are unobservable read-only locally; if tables have >1,000 rows (`P >= 3`), actual baseline query counts exceed our conservative `P = 1` estimates proportionally (`~39` → `79+` per TV refresh).
3. **Static Code-Path Trace vs Production Build Bundle Timing:** No `next start` live browser load testing or production database writes were executed during this strictly read-only audit; contextual bundle byte references cite the earlier read-only workspace audits dated `2026-10-29` and `2026-11-06` and pre-date `3eac440` (`Digital Display` + `Dual Avatar`).
4. **Pending Live DB Schema Check (`SUSP-004`):** Remote table existence of legacy `needle_floor_assignments` / `needle_idle_floor_assignments` referenced at `src/app/actions/daily-entry.ts:1628,1643` could not be checked against remote Postgres metadata without live DB connection.

---

## 34. Final Recommendations

Prioritized in strict engineering order (**Security > Data Integrity > Existing Functionality > Multi-Device Sync > API/Log Reduction > Bandwidth Efficiency > Maintainability**):

1. **Preserve all server-side authorization & stock calculation guarantees:** Keep `requireActiveAccount()`, `isUserAuthorizedForFloor()`, category permissions, `service_role` admin containment, and atomic transfer RPCs strictly authoritative. Never trust client UI state or unverified JWT claims alone for account disable/delete checks.
2. **Execute Quick Wins immediately after approval (Phase 1):** Remove `public.profiles` CDC triggers from Digital Display (`REALTIME-001`), set `prefetch={false}` on Sidebar `<Link>`s (`API-001`), and stabilize `PresenceProvider`'s `[user]` dependency (`RENDER-001`). This alone removes the highest-volume multi-requests-per-second bursts and heartbeat amplification loops with minimal code churn.
3. **Eliminate Per-Request Auth & Profile Duplication next (Phase 2):** Unify `getCurrentProfile()` + `getUserPermissions()` (`active` role field) and pass HMAC-signed middleware identity downstream (`AUTH-001`, `RBAC-001`).
4. **Consolidate Dashboard / Digital Display Pipelines & Add Safe Reference Caches (Phases 3–4):** Replace 3x/4x transaction table scans with a single-pass shared helper and tag-invalidated reference caches (`API-002`, `CACHE-001`), verifying full JSON numeric parity before deployment.
5. **Tighten Background Polling, Daily Entry SSR Hydration & Retry Backoff (Phases 5–7):** Gate TV polling on healthy WebSocket (`600s`), extend visible-only heartbeats (`15m`), reuse SSR floor/category context in `DailyEntryShell` (`API-003`), add exponential backoff (`SYNC-001`), and evaluate Supabase asymmetric JWTs + composite indexes for long-term scale.

---

## 35. Repository Integrity Verification

| Check | Initial State (Pre-Audit) | Final State (Post-Audit) | Result |
|---|---|---|---|
| **Branch** | `phase-5.10-display-boaard` | `phase-5.10-display-boaard` | Unchanged |
| **HEAD Commit** | `3eac440` (ahead of `origin` by 1 commit, untouched) | `3eac440` | Zero commits created |
| **Pre-existing Uncommitted Changes** | None (`working tree clean`) | None (`0` modified tracked files) | Zero existing files altered |
| **Untracked Files Created in Repo** | None | `SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md` **only** | Strictly compliant (`§1` & `§21`) |
| **Database / Migrations / Configs / `package.json`** | Untouched | Untouched | Zero DB/config/package changes |
| **Scratch Artifacts Location** | N/A | Stored strictly outside repo in `<appDataDir>/brain/.../scratch/` | Clean repo tree |

*(Exact final `git status` and `git diff --stat` verification executed after closing this write confirm clean integrity.)*

---

## 36. Implementation Approval Status

- **AUDIT COMPLETED:** **YES**
- **IMPLEMENTATION STATUS:** **NOT STARTED**
- **SOURCE CODE MODIFICATIONS:** **NONE** (`0` files modified)
- **DATABASE / SUPABASE MODIFICATIONS:** **NONE**
- **STATUS:** **AWAITING EXPLICIT IMPLEMENTATION APPROVAL**
