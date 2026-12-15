# GMS MCD ERP — Phase 0C Comprehensive Authentication, Authorization, RLS, Realtime and Heartbeat Dependency Audit Report

**Document ID:** `PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT`  
**Audit Date / Time:** 2026-12-15 12:15 Asia/Dhaka (`2026-12-15T06:15Z` UTC)  
**Mode:** STRICTLY AUDIT ONLY (Zero source, schema, RLS, Realtime, heartbeat, IndexedDB, or configuration modifications)  
**Target Repository:** `e:\PROJECT\htdocs\mcdERP` (`gms-erp` `v1.0.0`, branch `implement-1.00-PWA-switching-supabase-optimization`, HEAD `eac72e4`)  
**Previous Reports Baseline:** [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md), [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md), [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md), [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md)  

---

## 1. Executive Summary

Phase 0C completes the static, architectural, and production-log forensic audit of authentication, RBAC, PostgreSQL Row Level Security (RLS), privileged `service_role` wrappers, Realtime subscriptions, employee presence tracking, application-level heartbeats, and future PWA security boundaries for **GMS MCD ERP** under the owner's newly confirmed operational policies (`REQ-OPT-001`, `REQ-OPT-002`, `REQ-OPT-003`).

### Key Audit Headlines

1. **Application Heartbeat & Presence Removal Is Completely Safe (`HEARTBEAT-001`, `PRESENCE-001` — `REQ-OPT-003`):**
   - [`PresenceProvider`](file:///e:/PROJECT/htdocs/mcdERP/src/components/presence/presence-provider.tsx#L17-L66) runs a 180-second `fetch('/api/auth/heartbeat', { method: 'POST' })` loop plus a global `'erp-presence'` WebSocket channel on every `(protected)` page.
   - Its **only** database side effect is updating `profiles.last_seen_at` (`src/lib/auth/index.ts:202`), while in the global UI [`header.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/header.tsx#L116) hardcodes `<OnlineStatusBadge status={isOnline ? 'live' : 'live'} />` (always rendering `'live'` regardless of presence state!). It is **never** used for session authentication, `last_login_at`, account state enforcement, deactivation, audit logging, or Daily Entry queue sync.
   - Removing `POST /api/auth/heartbeat` and `'erp-presence'` (`Option H6`) eliminates **100% of heartbeat traffic** (`~60 req/hr/tab`, `24 / 83` = `28.9%` of `/auth/v1/user` calls and `12 / 12` = `100%` of `PATCH /rest/v1/profiles` writes in `supabase_logs.csv`), removes noisy `profiles` Realtime broadcasts (`REALTIME-001`), and preserves Supabase Auth session refresh untouched.
2. **`AUTH-002` Root Cause Verified in Production CSV (`7` Recurring `400` Errors Every `180.0s`):**
   - Every `POST /auth/v1/token?grant_type=refresh_token` HTTP `400` in [`supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv) occurred from `Vercel Edge Functions` (`middleware.ts:51`) precisely on the `:30s` mark every `180` seconds (`04:24:30.769Z` through `04:42:31.129Z`), with **zero** subsequent Node execution (`middleware.ts:57` returns `307 -> /login`). `PresenceProvider` (`presence-provider.tsx:44-47`) silently ignores redirects/failures (`redirect: 'follow'` default) and keeps firing forever. Removing heartbeat stops the automated 180s loop, **but** any future background `fetch()` must still detect `401` / `res.redirected` (`login`) and trigger hard navigation + pending queue pause.
3. **`RLS-001` & `RPC-SEC-001` (`P0` Database-Layer Exposure in Migrations — Requires Live `pg_policies` Verification):**
   - Migration [`20261023100000_needle_daily_entry_v1.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261023100000_needle_daily_entry_v1.sql) grants `ALL TO authenticated` with permissive `USING (true) WITH CHECK (true)` on **all 5 operational Daily Entry tables** (`needle_daily_sheets`, `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`), plus `audit_logs` `SELECT USING (true)` (`20241001000005`). Furthermore, `transfer_needle_stock_atomic` is `SECURITY DEFINER` with `GRANT EXECUTE TO authenticated` (`20261023100000:411`) and `edit_needle_floor_transfer_atomic` / `delete_needle_floor_transfer_atomic` (`20261111000000`) omit `REVOKE EXECUTE FROM PUBLIC, authenticated`. While the UI uses Server Actions, any authenticated user extracting their JWT + public `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` could call PostgREST or `/rpc/*` directly across unauthorized floors unless live production `pg_policies` already tightened these (unverified without SQL Editor access).
4. **`AUTH-004` & `RBAC-002` Newly Discovered Server-Side API & Action Gaps:**
   - **Disabled/Pending Users on Report Exports (`AUTH-004`):** All `6` `/api/reports/*` routes call `getCurrentUserFull()` instead of `getActiveApiActor()`, omitting `account_state !== 'active'` validation (`disabled`, `pending_activation`, or `credential_reset_required` users with a valid JWT are not blocked at that check unless a downstream action throws `NEXT_REDIRECT`).
   - **Category Bypass on Bulk Report Export (`RBAC-002`):** [`regular-daily-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-daily-stock-excel/route.ts#L62-L81) and [`regular-monthly-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-monthly-stock-excel/route.ts#L73-L92) gate only on a top-level OR check and pass raw `?categories=RUNNING,NEW,IDLE` straight to un-filtered `getBatchDailyReportData`/`getBatchMonthlyReportData`. Additionally, [`updateSheetRequisitionNoAction`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L997) and [`updateRowRequisitionNoAction`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1073) check floor scope (`isUserAuthorizedForFloor`) but **omit `canAccessCategory()`**.
5. **Realtime & Refresh Optimization (`REQ-OPT-002`) Enables Massive Reductions Safely:**
   - Removing Dashboard Realtime (`use-dashboard-realtime.ts`) and switching Dashboard to 60m + manual/filter refresh, plus decoupling Digital Display visual slide rotation (`1s` timer) from `30–60m` background data refreshes (removing `use-digital-display-realtime.ts` full-reload triggers) reduces Digital Display requests from **`5,700` req/hr/TV** (`60s` polling) down to **`190` req/hr/TV** (`30m`) or **`95` req/hr/TV** (`60m`) — a **96.7%–98.3%** polling reduction before Phase 1 DB aggregation! Daily Entry scoped Realtime (`floor_id` + `category`) should be **preserved** and hardened.

### Answers to All 18 Mandatory Questions

| # | Question | Answer | Evidence & Conditions |
|---:|---|---|---|
| 1 | Can the application-level heartbeat be removed completely? | **YES** | Only updates `profiles.last_seen_at` (`auth/index.ts:202`); zero auth/audit/sync dependency; satisfies `REQ-OPT-003`. Preserve `last_seen_at` DB column & `last_login_at`. |
| 2 | Can `PresenceProvider` or its presence-only functionality be removed safely? | **YES** | Global `'erp-presence'` only drives [`OnlineStatusBadge`](file:///e:/PROJECT/htdocs/mcdERP/src/components/ui/status-badge.tsx) in `header.tsx:116` (currently hardcoded `'live'`), `employee-table.tsx`, and `employee-detail-client.tsx` (non-essential per `REQ-OPT-003`). Do not remove Supabase Realtime WebSocket protocol or offline queue timers. |
| 3 | Does removing heartbeat affect authentication session renewal? | **NO** | Heartbeat calls `fetch('/api/auth/heartbeat')`; Supabase session refresh runs independently in `middleware.ts:51` (`@supabase/ssr`) and `getSupabaseBrowserClient()` (`autoRefreshToken` default) during real user navigation/requests. |
| 4 | Is heartbeat responsible for recurring `AUTH-002` errors? | **CONDITIONAL (YES as trigger, NO as root cause)** | Confirmed `7/7` `400`s at `:30s` every `180s` originate from `PresenceProvider` hitting `middleware.ts` with a dead refresh token. Removing heartbeat stops the 180s spam, but expired-session background fetches (`DisplayRotation`, queue sync) still need explicit redirect/401 recovery. |
| 5 | Are there unresolved authentication failures independent of heartbeat? | **YES** | `PresenceProvider` lacks response checks, `middleware.ts` redirects API/background `fetch()` calls with `307 -> /login` (`200` HTML followed transparently), and `/api/reports/*` use `getCurrentUserFull()` instead of `getActiveApiActor()` (`AUTH-004`). |
| 6 | Can Dashboard Realtime subscriptions be removed? | **YES** | [`useDashboardRealtime`](file:///e:/PROJECT/htdocs/mcdERP/src/components/dashboard/use-dashboard-realtime.ts) triggers full 88-request `loadDashboard()` reloads on any tx change (`3s` debounce) or focus `refreshFacilityKpis()`. Safe to remove and switch to `60m` + manual/filter refresh per `REQ-OPT-002`. |
| 7 | Can Digital Display transaction-triggered Realtime refreshes be removed? | **YES** | [`useDigitalDisplayRealtime`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/use-digital-display-realtime.ts) listens to 8 unfiltered tables + triggers full 95-request reloads even on reconnect/disconnect (`DisplayRotation.tsx:283`). Safe to remove transaction triggers under `REQ-OPT-002`. |
| 8 | Can Dashboard and Digital Display safely refresh only every 30–60 minutes? | **YES** | Owner confirmed `1–2×/hr` freshness (`REQ-OPT-002`). Visual `1s` slide rotation in `DisplayRotation.tsx:136` is decoupled from `refreshPayload()`, and `setPayload()` preserves the previous snapshot across network failures (`DisplayRotation.tsx:196-205`). |
| 9 | Which Realtime subscriptions are essential for Daily Entry? | **Scoped category tx + `needle_bnr_records` + `needle_daily_sheets` (filtered by `floor_id`)** | [`useDailyEntryRealtime`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/use-daily-entry-realtime.ts) subscribes to 1 category tx table + BNR + sheets with `filter: floor_id=eq.${floorId}` for multi-device Daily Entry & transfer concurrency. Must pair with reconnect reconciliation for missed events. |
| 10 | Are current floor and category permissions securely enforced? | **CONDITIONAL (Strong in UI/Daily Entry/Reports core, GAPS in 2 Server Actions & 2 Report APIs)** | `8af0e3f` & `487ada2` fixed the `4ad65e7` category leakage in Daily Entry/Daily Reports; however, `regular-daily-stock-excel` & `regular-monthly-stock-excel` pass unfiltered `?categories=`, and `updateSheet/RowRequisitionNoAction` omit `canAccessCategory()`. |
| 11 | Are any live RLS policies excessively permissive? | **INSUFFICIENT EVIDENCE LIVE (CRITICAL `USING (true)` IN MIGRATIONS)** | Migrations define `authenticated_write_* USING (true) WITH CHECK (true)` on all 5 Daily Entry tables + `audit_logs SELECT USING (true)` (`RLS-001`), and `SECURITY DEFINER` transfer RPCs executable by `authenticated` (`RPC-SEC-001`). Live `pg_policies` unavailable via PostgREST; verify immediately via Section 44 SQL. |
| 12 | Are privileged server-side database accesses adequately authorized? | **CONDITIONAL** | Most Server Actions enforce `requireActiveAccount()` + `hasPermission`/`isUserAuthorizedForFloor`; gaps exist in the `6` `/api/reports/*` routes (`getCurrentUserFull()`), `2` bulk Excel category filters (`RBAC-002`), and `2` req-no actions (`canAccessCategory` missing). |
| 13 | Can authentication and permission requests be consolidated safely? | **YES (Request-Scoped Context + Safe Request Consolidation)** | React `cache()` already deduplicates *within* Node RSC/Server Actions, but `middleware.ts` + RSC/Action execute in **separate contexts** (`2× getUser()`), and `getUserPermissions` + `getAuthorizedContextAction` repeat `profiles`/`floors`. Centralizing `ActorContext` per request saves DB reads safely; cross-request permission caching requires epoch/version validation (`Section 17`). |
| 14 | Is `getClaims()` suitable for any existing authentication paths? | **CONDITIONAL (Middleware/UI Routing & Non-Authoritative Helpers ONLY; NO for Authoritative Writes without DB check)** | Installed `@supabase/supabase-js@2.118.0` (`auth-js@2.118.0`) **does** support `getClaims()` backed by live `ES256` JWKS. Suitable for eliminating network `GET /auth/v1/user` in `middleware.ts` *only if paired with server-side `profiles.account_state`/`deleted_at` checks in actions/APIs* (JWT alone cannot detect mid-TTL account suspension or token revocation!). |
| 15 | Can historical stock checkpoints be cached securely? | **CONDITIONAL (YES with Server Auth + Keyed Floor/Category/Auth-Revision Isolation)** | Never bypass floor/category permission checks or serve checkpoints keyed without `floor_id` + `category`; enforce server authorization before returning cached/shared aggregates (`REQ-OPT-001`). |
| 16 | Can IndexedDB expose previous users' information on shared devices? | **YES** | `normal_master_cache`, `idle_master_cache`, `floor_assignments_cache`, and uncleaned records in `mcd_erp_daily_entry_v1` share browser origin; `clearStaleMasterCacheForUser` (`daily-entry-db.ts:2191`) has **0 callers**, and `logoutAction()` runs server-side without wiping shared non-draft caches (`PWA-SEC-001`, `CACHE-SEC-001`). |
| 17 | What security requirements must be implemented before PWA conversion? | **Per-user IndexedDB isolation, safe logout queue quarantine, SW `no-store` for private HTML/RSC/actions/avatars, reauth on stale queue drain, and fixing `RLS-001` / `ERROR-001` / `SCHEMA-001`** | Pending operations must never be discarded on logout/session expiry and must be reauthorized by the server before committing (`Section 31–35`). |
| 18 | What changes require explicit owner approval? | **ALL implementations: heartbeat/presence removal (`H5/H6`), Dashboard/Display refresh defaults (`60m`/`30m`), RLS/RPC tightening, `getClaims()` / actor consolidation, offline auth TTL policy, and `1A–1G` / optimization / PWA phases** | Phase 0C is strictly audit-only; zero changes applied. |

---

## 2. Audit Scope and Restrictions

| Parameter | Audit Value / Boundary |
|---|---|
| Execution Mode | Strictly read-only code, migration, Git history (`4ad65e7`, `8af0e3f`, `487ada2`), and CSV forensic analysis |
| Remote Production Requests Added in Phase 0C | **`0`** *(leveraged verified Phase 0/0.1/0D OpenAPI, JWKS, `HEAD` counts, and `supabase_logs.csv`)* |
| Source Code / DB / RLS / Realtime / Auth Modifications | **NONE** (`0` files modified, `0` queries mutated) |
| Deliverable Path | `site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md` only |
| Operational Reporting / Correlation Timezones | `Asia/Dhaka (UTC+06:00)` operational; `UTC` for CSV correlation (`2026-12-15T04:24Z–04:44Z`) |

---

## 3. Previous Reports Reviewed

| Document | Verified Contributions Incorporated in Phase 0C |
|---|---|
| [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md) | Findings `AUTH-001`, `RBAC-001`, `REALTIME-001..002`, `POLL-001`, `CLIENT-001`, `RENDER-001..004`, `SYNC-001`, `CACHE-001`, `SUSP-001..006`. |
| [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) | Live `ES256` JWKS verification (`auth/v1/.well-known/jwks.json`), `25` profiles (`23` active), `108` permissions, `337` role_permissions, `BL-001..BL-030`. |
| [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) | Usage (`1.352 GB` Log Ingestion, `9` RT peak connections, `11,882` RT messages, `25` MAU), `83` `/auth/v1/user` GETs, `88` `profiles` hits, `7` `AUTH-002` `400`s, `12` `PATCH profiles` writes, `BL-031..BL-042`. |
| [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md) | Live `20` tables / `8` RPCs, `SCHEMA-001`, `ERROR-001`, `CONCURRENCY-001`, `DATA-001`, `PAGINATION-001`, `STOCK-001`, IDB `v5` `12` stores, `BL-043..BL-055`. |
| [`supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv) | Exact timestamps/user-agents isolating `33` Edge + `48` Node + `2` other `/auth/v1/user` calls, `12` heartbeat `PATCH` writes, and `7` `AUTH-002` `400`s. |

---

## 4. Newly Established Owner Requirements

1. **`REQ-OPT-001` (Historical Editability & Caching Window):** Transactions generally remain editable for ~`3–7` days; older records (>~`7` days / completed months) rarely change. Future architecture (Phase 0B) will evaluate a configurable ~`7`-day recent window, historical checkpoints, and incremental sync—**without disabling historical edits or locking months** unless explicitly approved, and ensuring every historical edit invalidates downstream balances/caches securely.
2. **`REQ-OPT-002` (1–2×/Hour Dashboard & Digital Display Refresh):** Owner explicitly prefers **60-minute** Dashboard auto-refresh and **30-minute** Digital Display auto-refresh (preserving configurable TV settings, visual `1s` slide rotation, manual/filter refresh, and Organogram updates), with Daily/Monthly/Report Studio strictly **on-demand**, removing full-reload transaction Realtime listeners on Dashboard/Display while preserving Daily Entry operational sync.
3. **`REQ-OPT-003` (Complete Heartbeat & Presence Removal):** Owner does **not** require live employee online/offline status or periodic `last_seen_at` tracking. Preferred solution is **complete removal (`H5`/`H6`)**, preserving authentication, `last_login_at`, session expiration/refresh, account state blocking, audit logging, and Daily Entry sync.

---

## 5. Current Application and Security Environment

| Component | Verified Reality (`2026-12-15`) |
|---|---|
| Installed SDKs (`node_modules`) | **`@supabase/supabase-js@2.118.0`**, **`@supabase/auth-js@2.118.0`** (`has getClaims: true`), `@supabase/ssr@^0.5.2` (range in `package.json`: `^2.45.4` / `^0.5.2`) |
| Auth Signing Method | Asymmetric **`ES256`** JWKS observed live (`Phase 0`) |
| Browser Client Factory | Singleton `_client = createBrowserClient(url, key)` (`src/lib/supabase/client.ts:11`) |
| Server SSR Client Factory | Per-call `createServerClient` reading Next.js `cookies()` (`src/lib/supabase/server.ts:14`) |
| Admin Privileged Client Factory | Singleton `_adminClient = createClient(url, SERVICE_ROLE_KEY)` (`src/lib/supabase/admin.ts:17`), used across **`318`** `.from()` server calls |
| Middleware Protection | `src/middleware.ts:13-77` — calls `supabase.auth.getUser()` on all matched routes outside `PUBLIC_ROUTES` |
| Protected Layout Guard | `src/app/(protected)/layout.tsx:10` — calls `requireActiveAccount()`, wraps children in `<AppShell>` -> `<PresenceProvider>` |
| Soft Delete & Account State | `profiles.account_state IN ('pending_activation','active','credential_reset_required','disabled')`, `profiles.deleted_at` (`20261125120000`) |

---

## 6. Complete Authentication Architecture

```mermaid
sequenceDiagram
    participant B as Browser (React + @supabase/ssr)
    participant MW as Next.js Middleware (Edge)
    participant SC as Layout / Page / Action (Node)
    participant SA as Auth API (auth/v1/user, token)
    participant PG as PostgreSQL (profiles, roles, role_permissions, floors)

    B->>MW: HTTP / RSC / Server Action / API Fetch (with Auth Cookies)
    MW->>SA: supabase.auth.getUser()
    alt Expired Access Token
        SA-->>MW: Triggers POST /auth/v1/token?grant_type=refresh_token
    end
    alt Unauthenticated or 400 Refresh Failure (AUTH-002)
        MW-->>B: 307 Redirect -> /login?redirectTo=...
    else Valid Session
        MW->>SC: Forward Request + Updated Request Cookies
        SC->>SA: getCurrentUser() -> supabase.auth.getUser() (Separate Runtime Context!)
        SC->>PG: getCurrentProfile() -> profiles + floors (SSR client / RLS)
        SC->>PG: getUserPermissions() -> profiles + permissions / role_permissions
        SC->>PG: Action business query via getAdminClient() (service_role)
    end
```

### Key Lifecycle Mechanics Verified
- **Initial Login (`src/app/actions/auth.ts:15-131`):** `loginAction` resolves Employee ID → email via `resolveEmployeeId` (`getAdminClient`), validates deleted/non-active `account_state` (calling `signOut()` if pending/disabled/reset), calls `signInWithPassword()`, stamps `last_login_at` (`updateLastLogin`), writes `LOGIN_SUCCESS` to `audit_logs`, and redirects to `/dashboard`.
- **Token Renewal & Cookies:** Managed automatically by `@supabase/ssr` inside `src/middleware.ts:37-45` (`setAll` updates request + response cookies) and client-side `createBrowserClient` (for WebSocket / client auth). Server Components cannot write cookies (`server.ts:36-39` swallows `setAll` errors by design).
- **Account Deactivation & Soft Deletion:** Immediate revocation checks reside in `requireActiveAccount()` (`src/lib/auth/index.ts:103-123`) and `getActiveApiActor()` (`lines 129-135`), which query live `profiles` (`account_state`, `deleted_at`) on each server invocation.

---

## 7. Authentication Request Inventory

| Source Location | Function | Trigger | Verification Method | Supabase Requests / Execution | Security Purpose | Duplication | Necessity | Failure Behavior |
|---|---|---|---|---|---|---|---|---|
| `src/middleware.ts:51` | `middleware` | Every non-public HTTP/RSC/Action/API request | `supabase.auth.getUser()` | `1` `GET auth/v1/user` (+ `1` `POST /token` if expired) | Edge session gate & cookie token refresh | Repeated by Node `getCurrentUser()` in same request! | Refresh needed; `getUser` duplicated downstream | `307` redirect `/login` |
| `src/lib/auth/index.ts:12` | `getCurrentUser` (`cache`) | Protected layout, pages, actions, `/api/auth/heartbeat` | `supabase.auth.getUser()` | `1` `GET auth/v1/user` (memoized within 1 Node render/action) | Server-verified JWT user ID | Duplicates Middleware `getUser()` | Avoidable if safe Edge→Node handoff exists; safer than trusting raw header | Returns `null` → redirect `/login` |
| `src/lib/auth/index.ts:22` | `getCurrentProfile` (`cache`) | `getCurrentUserFull()` | `profiles` + `floors` SELECT (`SSR client`) | `1` `profiles` + `1` `floors` (if `floor_ids > 0`) | Reads live `account_state`, `deleted_at`, `role_id`, `floor_ids` | Repeated across distinct HTTP calls (prefetch + page + actions) | **Required** for account-state/floor enforcement | Returns `null` → redirect `/login` |
| `src/lib/auth/index.ts:66` | `getCurrentUserFull` (`cache`) | `requireAuth()`, `getActiveApiActor()`, `6` `/api/reports/*` routes | `getCurrentUser` + `getCurrentProfile` + `getUserPermissions` | `4–5` Supabase HTTP calls (`user`, `profiles`, `floors`, `role_perms`×2) | Full `CurrentUser` identity + RBAC context | Re-runs in `getActiveApiActor` + `/api/reports/*`! | **Authoritative identity/state check** | Returns `null` |
| `src/lib/auth/index.ts:103` | `requireActiveAccount` (`cache`) | `(protected)/layout.tsx`, all pages & Server Actions | Calls `requireAuth()` + checks `deleted_at` & `account_state` | `0` extra (memoized via `cache()`) | Blocks `disabled`, `pending`, `deleted`, `reset` accounts | Memoized per single RSC/Action render; NOT shared across middleware/client tabs | **Critical Security Boundary** | Redirect `/login`, `/activate`, `/recover` |
| `src/lib/auth/index.ts:129` | `getActiveApiActor` | `/api/digital-display`, `/api/organogram`, `/api/employees/[id]/avatar` | Calls `getCurrentUserFull()` + checks `deleted_at` & `account_state === 'active'` | Same (`4–5` calls) | Non-redirecting API route guard (`401` JSON) | Missing from `6` `/api/reports/*` routes (`AUTH-004`!) | **Critical Security Boundary** | Returns `null` → `401` JSON |
| `src/app/actions/auth.ts:138` | `logoutAction` | Sidebar Sign Out form | `getUser()` + `signOut()` + audit | `1` `getUser` + `1` `POST /auth/v1/logout` + `1` `audit_logs` | Revokes refresh session server-side | Minimal | **Required** | Redirects `/login` |
| `src/app/api/auth/callback/route.ts:29` | `GET` callback | OAuth/PKCE code exchange | `exchangeCodeForSession(code)` | `1` `POST /auth/v1/token` | Exchanges auth code for session cookies | None | Required | Redirect `/login?error=auth` |

---

## 8. `AUTH-001` — Duplicate Authentication Verification

Forensic analysis of `supabase_logs.csv` (`20.11 min`, `83` `GET /auth/v1/user` calls) proves **two distinct sources of duplication**:
1. **Middleware-to-Server Context Split (`Edge` vs `Node` — Confirmed `33` Edge + `48` Node in CSV):**
   Next.js Edge Middleware (`src/middleware.ts:51`) and downstream Node Server Components/Actions (`src/lib/auth/index.ts:14`) **cannot share `React.cache()`**. Every single HTTP request (page load, RSC prefetch, Server Action, `/api/auth/heartbeat`, `/api/digital-display`) verifies `auth/v1/user` **twice**: once in Middleware, and again `~0.5s–0.7s` later in Node (`04:44:20.853Z` Edge → `04:44:21.583Z` Node).
2. **Double-Query Inside `getUserPermissions()` (`src/lib/permissions/index.ts:10-53`):**
   Even though `getCurrentProfile()` ALREADY fetched `profiles.role_id`, `deleted_at`, and `roles(id, name, is_system)`, `getUserPermissions(profile.id)` re-queries **`profiles` a second time** (`line 14`), and inside `daily-entry.ts` / `reports.ts` / `dashboard/page.tsx`, separate `getAuthorizedContextAction()` calls execute additional `floors` queries (`daily-entry.ts:99` duplicates `auth/index.ts:49`!).

### Comparison of `AUTH-001` Consolidation Approaches

| Approach | API Reduction | Revocation & Status Safety | Spoofing / Replay Risk | Complexity & Verdict |
|---|---|---|---|---|
| **1. Keep Current Architecture** | `0%` | High (`getUser()` + live DB every call) | None | Baseline (wasteful on heartbeat/prefetch) |
| **2. Centralized Node `ActorContext` (Consolidate `profiles` + `floors` + `permissions` in `cache()`)** | Removes `~2–3` DB calls/req (`RBAC-001`) | **100% Preserved** (live Postgres read via `cache()`) | None | **Low Risk, Immediate Win** (zero auth shortcut!) |
| **3. Edge `getClaims()` (`ES256` JWKS) + Node Authoritative Checks** | Halves `/auth/v1/user` calls (`Middleware` does `0` Auth network calls on valid unexpired JWT!) | **Preserved** ONLY if Node `requireActiveAccount()` still verifies `getUser()` (or live `profiles` + session check)! | None (`ES256` signature cryptographically verified by JWKS) | **Low–Medium** (Requires JWKS caching edge validation; see Section 21) |
| **4. Middleware → Server HMAC Identity Header** | Eliminates Node `/auth/v1/user` (`~50%`) | High *if* Middleware calls `getUser()` | High engineering surface: must strip incoming client headers, bind request timestamp/nonce, exclude static assets, handle Server Action direct routing | **Unnecessary Complexity** (`Option 2 + Option 3` achieve equal/better reduction safely without custom crypto headers; see Section 22) |

---

## 9. `AUTH-002` — Recurring Token Failure Investigation

### Forensic Verification of CSV Evidence
All **`7`** `POST /auth/v1/token?grant_type=refresh_token` HTTP `400` rows in `supabase_logs.csv` exhibit an **exact 180-second periodic signature**:
- Timestamps (`UTC`): `04:24:30.769`, `04:27:30.744`, `04:30:30.402`, `04:33:30.394`, `04:36:30.418`, `04:39:30.393`, `04:42:31.129` (**Δ = `179.6s–180.7s`**).
- Origin User-Agent: **`Vercel Edge Functions`** (100% Server-Side `middleware.ts:51`), with **0** matching Node `node` calls (because `middleware.ts:57` immediately returned `307 -> /login?redirectTo=/api/auth/heartbeat`).
- Exact sequence verified against [`presence-provider.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/presence/presence-provider.tsx#L41-L48) and [`middleware.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L50-L58):

```text
Stale Open Tab ((protected)/*)
  → 180s PresenceProvider setInterval fires fetch('/api/auth/heartbeat', { method: 'POST' })
  → Next.js Middleware runs supabase.auth.getUser() on stale cookies
  → @supabase/ssr attempts refresh via POST /auth/v1/token?grant_type=refresh_token
  → Supabase Auth rejects stale/already-rotated/revoked refresh token → HTTP 400
  → Middleware sees !user → returns 307 Redirect to /login?redirectTo=/api/auth/heartbeat
  → Browser fetch() follows redirect silently to /login (200 HTML)
  → PresenceProvider ignores response completely → Interval stays alive → Repeats every 180s!
```

> [!NOTE]
> Auth service internal error JSON (`invalid_grant`, `Already Used`, `Token Expired`, vs `Revoked`) is not included in the exported API Edge CSV (`logs` column = `null`). Live Auth logs are needed only to confirm exact token revocation vs rotation history, though the `180s` periodic trigger is conclusively proven.

### Impact of Removing Heartbeat (`REQ-OPT-003`)
- Removing `PresenceProvider` and `/api/auth/heartbeat` **immediately eliminates this recurring 180-second background loop**.
- **Critical Caveat:** It does **not** fix the underlying stale-fetch pattern if any *other* background fetcher (`DisplayRotation.tsx:173`, `daily-entry-shell.tsx` 30s `retryInterval`) encounters an expired session:
  - `DisplayRotation.tsx:179-182` explicitly checks `if (res.status === 401)` — **however**, `middleware.ts` intercepts `/api/digital-display` FIRST and returns `307 -> /login`, which `fetch()` follows transparently receiving `200 HTML`! So `res.status === 401` in `DisplayRotation` is bypassed unless Middleware excludes `/api/*` from `307` redirects or `res.redirected` is checked (`json` parse fails → shows disconnected while looping!).
  - Server Actions (`daily-entry-shell.tsx` `retryInterval`) hit `middleware.ts` `307` redirect on expired sessions without pausing `pending_queue` drains explicitly on `401`/session expiry!

---

## 10. Complete Heartbeat Dependency Analysis

Exhaustive repository search (`phase0c_static_scan.txt` lines `141–242`) confirms **every** heartbeat/presence/timer mechanism:

| Component | Exact Location | Current Purpose | Trigger | Frequency | DB / API Cost | Realtime Activity | True Dependencies | Removal Safety |
|---|---|---|---|---|---|---|---|---|
| **App Heartbeat Timer** | `src/components/presence/presence-provider.tsx:41-48` | Keeps `last_seen_at` fresh | `setInterval` inside `AppShell` | Every **`180s`** (`3m`) per tab | `1` Edge `/api/auth/heartbeat` → `2` `getUser` + `1` `PATCH profiles` (`3` Supabase reqs) | Triggers `profiles` WAL `UPDATE` → broadcast if subscribed (`REALTIME-001`) | None (strictly `last_seen_at` per `REQ-OPT-003`) | **100% SAFE TO REMOVE (`H5`/`H6`)** |
| **Heartbeat API & Helper** | `src/app/api/auth/heartbeat/route.ts` + `src/lib/auth/index.ts:202` | Writes `last_seen_at = NOW()` via `getAdminClient()` | `POST /api/auth/heartbeat` | Every `180s` per tab | `1` `getUser()` + `1` `PATCH profiles` | Emits `profiles` `postgres_changes` `UPDATE` | Called **only** by `PresenceProvider` | **100% SAFE TO REMOVE** |
| **Presence WebSocket Channel** | `src/lib/presence/index.ts:14-52` + `presence-provider.tsx:30-39` | Tracks `'erp-presence'` live `onlineUserIds` | `AppShell` mount (`[user]` dep instability = `RENDER-001`) | Persistent WS per tab + sync bursts | `0` HTTP DB writes; consumes **1 WS connection/tab + Presence msgs** | Joins global `'erp-presence'` channel | Header (`header.tsx:116` broken `'live'` ternary!), `employee-table.tsx`, `employee-detail-client.tsx` | **SAFE TO REMOVE (`H6`)** per `REQ-OPT-003` |
| **Login Timestamp** | `src/lib/auth/index.ts:179` (`updateLastLogin`) | Stamps `last_login_at` on login | `loginAction()` (`auth.ts:122`) | Once per sign-in | `1` `PATCH profiles` | Minimal | **Required by `REQ-OPT-003`** & Employee Table | **PRESERVE** |
| **Daily Entry Offline Retry** | `daily-entry-shell.tsx:1034` | Drains `pending_queue` when online | `setInterval` (`30s`) | `30s` (on `/needle/daily-entry` only) | `batchSyncDailyEntryAction` ONLY if queue non-empty | None directly | **Essential Daily Entry sync** (optimize in `Phase 0B`/`1F`) | **PRESERVE** |
| **Display Slide / Poll Timers** | `DisplayRotation.tsx:136, 221` | `1s` visual slide countdown; `60s` payload poll | `setInterval` | `1s` UI / `60s` API | `0` (UI) / `95` reqs (API poll) | Coexists with `useDigitalDisplayRealtime` | Slide rotation **PRESERVE**; Poll → **`30m`** (`REQ-OPT-002`) | **KEEP UI TIMER; ADJUST POLL ONLY** |
| **Browser Connectivity (`navigator.onLine`)** | `daily-entry-shell.tsx:1070`, `DisplayRotation.tsx:231` | Online/offline UI status & reconnect trigger | `online`/`offline` events | Event-driven | `0` idle | N/A | **Essential offline resilience** | **PRESERVE** |

---

## 11. Employee Presence Tracking Analysis

Tracing all UI consumers of `usePresence()`, `OnlineStatusBadge`, and `last_seen_at`:
1. **`src/components/layout/header.tsx:116` (`PRESENCE-001` Dead Logic Bug):**
   `<OnlineStatusBadge status={isOnline ? 'live' : 'live'} />` — Hardcodes `'live'` on both ternary branches! The global header green dot does **not** actually reflect `isUserOnline(user.id)` at all.
2. **`src/components/admin/employee-table.tsx:87,207-209,455,658-660`:** Displays `OnlineStatusBadge` + `last_seen_at` and filters `LIVE`/`OFFLINE` employees.
3. **`src/app/(protected)/administration/employees/[id]/_components/employee-detail-client.tsx:59,231-233`:** Displays `Presence Status` + `last_seen_at`.
4. **`PresenceProvider` Reference Instability (`RENDER-001`):** `presence-provider.tsx:54` uses `[user]` in `React.useEffect` dependency array; every RSC revalidation passes a new `user` object reference from `ProtectedLayout`, tearing down and recreating both the `'erp-presence'` WebSocket subscription AND the 180s `setInterval` timer on navigation!

---

## 12. Complete Heartbeat Removal Feasibility

| Option | Strategy | Resource Savings | Functionality Lost | Recommendation |
|---|---|---|---|---|
| **H1** | Keep unchanged | `0%` | None | Reject (`REQ-OPT-003` rejects continuous tracking) |
| **H2** | Reduce heartbeat frequency (e.g., 15m) | `~80%` | Still generates idle tokens/`400`s/`profiles` WAL | Reject (Owner prefers full removal) |
| **H3** | Run only when tab visible | `~50–70%` | Still hits stale sessions & WAL writes | Reject |
| **H4** | Piggyback `last_seen_at` on real writes | Eliminates idle polling; keeps DB WAL write amplification & `profiles` Realtime broadcasts! | Extra `PATCH profiles` per action | Reject unless explicitly requested |
| **H5** | Remove `/api/auth/heartbeat` + `PresenceProvider` timer (`updateLastSeen`), keep WS presence | Eliminates all HTTP/SQL/WAL/400 heartbeat traffic; keeps `'erp-presence'` WS connections | `last_seen_at` freezes at historical value | Partial (`H6` cleaner) |
| **H6** | **Remove BOTH `/api/auth/heartbeat` AND `'erp-presence'` Realtime Presence tracking (`PresenceProvider`)** | **100% elimination** of heartbeat HTTP (`~60 req/hr/tab`), DB writes, WAL updates, `profiles` heartbeat broadcasts (`REALTIME-001`), WS presence messages, AND fixes `RENDER-001` WS churn! | Live `'LIVE'`/`'OFFLINE'` indicator & new `last_seen_at` updates (explicitly unneeded per `REQ-OPT-003`) | **RECOMMENDED (`H6`)** |

### Safe Removal Plan (`H6` — Future Implementation Steps Only)
1. **Preserve database column `profiles.last_seen_at` & `profiles.last_login_at`** (do **not** alter DB schema or drop columns — keeps historical timestamps intact and prevents zero-downtime query breaks).
2. Remove `<PresenceProvider>` wrapper from [`src/components/layout/app-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/app-shell.tsx#L21), deleting/deprecating `presence-provider.tsx`, `src/lib/presence/index.ts`, `/api/auth/heartbeat/route.ts`, and `updateLastSeen()` (`src/lib/auth/index.ts:202`).
3. Cleanly revise UI in `header.tsx` (replace `<OnlineStatusBadge>` with static/browser connectivity or omit per UI review), `employee-table.tsx`, and `employee-detail-client.tsx` (retain `last_login_at` display; drop live `'LIVE'/'OFFLINE'` filter/presence dependency).
4. **Preserve untouched:** `updateLastLogin()` (`auth/index.ts:179`), `middleware.ts` session refresh, `loginAction` / `logoutAction`, `audit_logs`, Daily Entry `30s` sync interval, and `navigator.onLine`.

---

## 13. Heartbeat Resource Consumption

Confirmed from `supabase_logs.csv` + source trace: each successful 180s heartbeat (`20` ticks/hour/tab) triggers **`3` Supabase Edge HTTP requests** (`1× Middleware GET /auth/v1/user` + `1× Node GET /auth/v1/user` + `1× PATCH /rest/v1/profiles`) = **`60` requests/hour/tab**; an expired stale tab triggers **`1× POST /auth/v1/token` `400`** every 180s = **`20` failed auth requests/hour/tab**. *(Note: Tab count often exceeds unique employees due to multiple open tabs/devices.)*

| Active Browser Tabs | Healthy Reqs / Hour (`60 × N`) | Reqs / 8-Hour Shift | Reqs / 26 Working Days | Stale-Tab `400`s / 8-Hr Shift (`20 × 8 × N`) | Side Effects Eliminated by `H6` |
|---:|---:|---:|---:|---:|---|
| **1** | 60 | 480 | 12,480 | 160 | `160` DB `profiles` WAL writes/day + `'erp-presence'` WS channel |
| **5** | 300 | 2,400 | 62,400 | 800 | `800` `profiles` updates/day + `5` WS channels |
| **10** | 600 | 4,800 | 124,800 | 1,600 | `1,600` `profiles` updates/day + **`1,600` `profiles` RT broadcasts** if 1 Display TV listening! |
| **20** | 1,200 | 9,600 | 249,600 | 3,200 | `3,200` WAL writes + mobile radio wakeups every 3 min |
| **25** *(Total MAU)* | 1,500 | 12,000 | 312,000 | 4,000 | `4,000` WAL writes/day (`95`-req Digital Display reload triggered if TV receives `profiles` events!) |
| **50** *(2 tabs/MAU)* | 3,000 | 24,000 | 624,000 | 8,000 | Severe Edge/Auth/WAL/Log Ingestion churn (`BL-004` `1.352 GB` relief!) |

*(Billable log ingestion per heartbeat varies by Supabase internal Edge+Auth+Postgres+Realtime log JSON payload sizes and is intentionally NOT converted to exact MB using a fixed multiplier.)*

---

## 14. RBAC Architecture

The ERP enforces a **3-dimensional authorization model**:
1. **Role Permission Keys (`108` keys across `roles` ↔ `role_permissions` ↔ `permissions`):** Checked via `hasPermission()` / `requirePermission()` (`src/lib/permissions/index.ts`), with `Site Admin` (`role.is_system === true && role.name === 'Site Admin'`) bypassing key checks cleanly.
2. **Floor Scope (`profiles.floor_ids UUID[]`, fallback `[profiles.floor_id]`):** Resolved by `getAuthorizedContextAction()` (`daily-entry.ts:88`) and enforced in Daily Entry/Transfer/Report queries via `isUserAuthorizedForFloor()` or intersection with `authorizedFloors`.
3. **Needle Category Scope (`RUNNING`, `NEW`, `IDLE`):** Enforced separately per workflow (`canAccessCategory` in Daily Entry/Transfers using `*.daily_entry.view`, `canViewDailyReport` using `*.daily_report.view`, `canViewMonthlyReport` using `*.monthly_report.view`).

```mermaid
flowchart LR
    U["Authenticated Active User"] --> SA{"isSiteAdmin?"}
    SA -->|Yes| ALL["All 108 Permissions + All 16 Active Floors + All 3 Categories"]
    SA -->|No| RK["Permission Keys<br/>(role_permissions -> permissions)"]
    SA -->|No| FL["Assigned Floors<br/>(profiles.floor_ids)"]
    RK --> PAG["Page / Action Gate<br/>(requirePermission / hasPermission)"]
    RK --> CAT["Category Filter<br/>(RUNNING / NEW / IDLE)"]
    FL --> FLG["Floor Filter<br/>(isUserAuthorizedForFloor)"]
    PAG --> EXEC["Server Action / API Execution (getAdminClient)"]
    CAT --> EXEC
    FLG --> EXEC
```

---

## 15. Previous RBAC Regression Investigation (`4ad65e7` → `8af0e3f` / `487ada2`)

Read-only Git trace of commit **`4ad65e7c6819ae8b06cfcb0fda56b52610f329a7`** (`perf(auth): deduplicate auth and permission lookups with React cache`) and follow-ups **`8af0e3f`** & **`487ada2`**:
- **What `4ad65e7` actually changed:** Wrapped `getCurrentUser`, `getCurrentProfile`, `getCurrentUserFull`, `requireActiveAccount`, `getUserPermissions`, and `isSiteAdmin` in `React.cache()`, and computed `isSiteAdmin` from `profile.roles` instead of a second query. `4ad65e7` itself did **not** introduce category bypass; rather, **`needle.daily_entry.view` / `daily_report.view` wildcard permission logic in `daily-entry.ts` and `reports.ts` predating `8af0e3f`** allowed a user with general `daily_report.view` or missing category-page `allowedCategories` prop validation to access **New Needle** via shared `/needle/daily-entry?category=NEW` or report tabs!
- **What `8af0e3f` and `487ada2` fixed:** Strictly scoped `canAccessCategory()` to `needle.daily_entry.view` (`RUNNING`), `broken.daily_entry.view` (`NEW`), `idle.daily_entry.view` (`IDLE`); stripped `generalView` (`daily_report.view`) bypass from `canViewDailyReport()`; validated `allowedCategories` on `needle/daily-entry/page.tsx` and report pages; aligned role editor matrix keys in `sidebar.tsx` and `role-editor.tsx`.
- **Remaining Gaps Confirmed Today (`RBAC-002`):**
  1. `src/app/api/reports/regular-daily-stock-excel/route.ts:62-81` and `regular-monthly-stock-excel/route.ts:73-92` STILL check a single OR gate (`report_studio.regular.view || needle.* || broken.* || idle.*`) and accept **any `?categories=NEW,IDLE`** without filtering by per-category report permissions!
  2. `updateSheetRequisitionNoAction` (`daily-entry.ts:997`) and `updateRowRequisitionNoAction` (`daily-entry.ts:1073`) check floor authorization but **omit `canAccessCategory()`**!
  3. `daily_report.export_present_excel` and `monthly_report.view` / `monthly_report.export_excel` generic keys still act as wildcard fallbacks inside `canViewMonthlyReport()` (`reports.ts:406-421`) and `exportMonthlyStockExcelAction` / `exportPresentBalanceExcelAction` (`reports.ts:255-259, 603-607`), which intentionally grants all 3 categories if those legacy general keys are assigned in Role Matrix.

---

## 16. Duplicate Profile and Permission Queries (`RBAC-001`)

Inspecting `src/lib/auth/index.ts`, `src/lib/permissions/index.ts`, `src/app/actions/daily-entry.ts`, and `src/app/actions/reports.ts`:
- Within a single RSC/Action execution, `React.cache()` prevents re-running `getCurrentUser()` and `getCurrentUserFull()` twice. **However, structural duplication still occurs inside a single request:**
  1. `getCurrentProfile()` (`auth/index.ts:27`) queries `profiles` + `floors` (`lines 28, 49`).
  2. `getUserPermissions()` (`permissions/index.ts:14`) **re-queries `profiles` + `roles` a second time** instead of taking `role_id`/`roles` from `getCurrentProfile()`, then queries `permissions` (`Site Admin`) or `role_permissions`.
  3. `getAuthorizedContextAction()` (`daily-entry.ts:88`) calls `requireActiveAccount()`, then **re-queries `floors` (`line 99`)** even though `getCurrentProfile()` already fetched `assigned_floors`!
  4. Page + Actions execute across **separate HTTP round-trips** (RSC render → client mount calls `getAuthorizedContextAction()`, `getAuthorizedNeedleMasterCacheAction()`, `getDailyEntrySheetAction()`, repeating full `4–6`-query auth + RBAC stacks on each call!).

---

## 17. Permission Caching Security Audit

Separating **UI/Display Permissions** (Sidebar/button hiding — safe in user-scoped memory/UI state, non-authoritative) from **Authoritative Permissions & Account State** (data reads/writes/exports — **never trust client or unvalidated TTL cache!**):

| Lifecycle Event | Behavior Without Caching (Current) | Vulnerability with Naive 5-Min TTL Cache | Safe Requirement (Epoch/Revision-Validated Cache) |
|---|---|---|---|
| Role changed / Permission revoked | Immediate on next request | Up to 5m unauthorized writes/exports! (**Unacceptable**) | Store lightweight `auth_version` (or `profiles.updated_at` + `roles.updated_at`) checked or embedded; invalidate cache immediately when role/profile version bumps |
| Employee suspended (`disabled`) or `deleted_at` set | Immediate block in `requireActiveAccount()` | Up to 5m continued access (**High Security Risk**) | Authoritative DB check (or sub-second epoch lookup + Auth admin `ban_duration`/session revocation on suspend/delete) |
| Floor reassignment / Category removal | Immediate block on next action | Unauthorized floor edits for TTL window | Key cached permissions by `(userId, auth_epoch)`; fail-closed (`deny`) on mismatch or unavailability |
| Offline mode during revocation | N/A (currently online-gated writes) | Offline user retains stale UI | Server MUST re-verify live DB permissions & floor scope on every queued `batchSyncDailyEntryAction()` before commit |

---

## 18. Live RLS Policy Inventory

> [!WARNING]
> **Critical Evidence Limitation:** `pg_policies` cannot be queried via PostgREST OpenAPI. Table policy rows below represent **repository migration definitions** (`supabase/migrations/*.sql`) and remain **unverified against live production `pg_policies`** until the Section 44 SQL queries are run in Supabase SQL Editor.

| Table | RLS Enabled (Mig.) | Migrated Policies for `authenticated` | Operations Permitted (`authenticated`) | Scope Enforcement | Migrated Risk (`RLS-001` / `RLS-002`) |
|---|---|---|---|---|---|
| `profiles` | Yes | `"authenticated_select_own_profile"` `USING (auth.uid() = id AND deleted_at IS NULL)` (`20261125120000`) | `SELECT` own non-deleted row | Own user ID only (`service_role` does admin ops) | **Low** (Safe) |
| `floors`, `floor_locations`, `designations` | Yes | `SELECT USING (active = true)` (or all for locations) | `SELECT` only | Read active catalog | **Low** |
| `roles`, `permissions`, `role_permissions` | Yes | `roles`: `active = true`; `permissions` & `role_permissions`: `USING (true)` | `SELECT` only | Read RBAC metadata | **Low** |
| `user_access_tokens` | Yes | **None** (`service_role` only!) | Blocked to `authenticated`/`anon` | Fully locked | **Excellent** |
| `audit_logs` | Yes | **`authenticated_select_audit_logs` `USING (true)`** (`20241001000005`) | `SELECT` **ALL audit logs**! | **NO role/permission check in RLS** | **`P1` (`RLS-002`)**: Any logged-in employee can read sensitive admin audit logs directly via PostgREST! |
| `system_settings` | Yes | `SELECT USING (true)` *(Note: `authenticated_write_system_settings` was dropped in `20261125000000`)* | `SELECT` only | Global non-secret settings | **Low** |
| `normal_needle_items`, `idle_needle_items`, `normal_needle_floor_assignments`, `idle_needle_floor_assignments` | Yes | `SELECT USING (true)` (`20261023000002`) | `SELECT` only (`GRANT SELECT TO authenticated`) | Master catalog read | **Low** (Note: `unit_price_usd` visible to any employee reading directly) |
| **`needle_daily_sheets`**, **`needle_running_transactions`**, **`needle_new_transactions`**, **`needle_idle_transactions`**, **`needle_bnr_records`** | Yes | **`FOR SELECT USING (true)` AND `FOR ALL USING (true) WITH CHECK (true)` + `GRANT ALL TO authenticated`!** (`20261023100000`) | **`SELECT`, `INSERT`, `UPDATE`, `DELETE` ALL FLOORS & CATEGORIES!** | **NONE!** Any authenticated user (even read-only viewer or unassigned floor user) can directly mutate/delete ANY floor's ledger via PostgREST! | **`P0` CRITICAL (`RLS-001`)** *(Pending live `pg_policies` check!)* |
| `needle_floor_transfer_history` | Yes | `FOR SELECT USING (true)` (`20261111000000`) | `SELECT` all transfer history | No floor check in RLS | **`P2` (`RLS-002`)** |

---

## 19. Service-Role Client Security

Every Server Component, Server Action, and API Route uses `getAdminClient()` (`service_role`, bypassing RLS). Out of all server entry points audited (`phase0c_static_scan.txt`):
- **Client Bundle Safety:** Verified `getAdminClient()` lives exclusively in server-only modules (`server-only` / Server Actions / Route Handlers); `SUPABASE_SERVICE_ROLE_KEY` is never exposed with `NEXT_PUBLIC_`.
- **Internal Service Protection Risk (`PRIV-001`):** Services in `src/lib/reports/daily-report-service.ts:138,354` (`getDailyReportData`, `getBatchDailyReportData`) and `monthly-report-service.ts:160` (`getBatchMonthlyReportData`) accept an optional `actor` and fall back to `{ profile: { name: 'System Operator' }, isSiteAdmin: true }` or call `requireActiveAccount()` directly, **without validating category/floor inside the service itself** — relying 100% on callers (`reports.ts` vs the buggy `regular-daily-stock-excel` route!) to pre-filter floors & categories. `loadDigitalDisplayData(actor)` and `loadOrganogramData()` likewise assume the caller checked `DIGITAL_DISPLAY.VIEW` / `ORGANOGRAM.VIEW`.

---

## 20. RPC and PostgreSQL Function Security

| RPC Function | Migration | Security Mode | `search_path` | Execution Grants (`REVOKE`/`GRANT`) | Input / Auth Check Gaps (`RPC-SEC-001`) |
|---|---|---|---|---|---|
| `set_normal_needle_floors` & `set_idle_needle_floors` | `20261023000002`, `20261024000000` | `SECURITY INVOKER` | `pg_catalog, public` | `REVOKE FROM PUBLIC, anon, authenticated`; **`service_role` only** | **Secure.** Cannot be invoked by browsers directly. |
| `transfer_needle_stock_atomic` | `20261023100000` | **`SECURITY DEFINER`** | `pg_catalog, public` | **`GRANT EXECUTE TO service_role, authenticated`** | **`P0` (`RPC-SEC-001`):** Direct REST `/rpc/` call allowed for `authenticated`; trusts caller-supplied `p_actor_id`; checks ZERO floor/category/role permissions inside SQL! |
| `edit_needle_floor_transfer_atomic` & `delete_needle_floor_transfer_atomic` | `20261111000000` | **`SECURITY DEFINER`** | `pg_catalog, public` | **Missing `REVOKE FROM PUBLIC, anon, authenticated`!** *(Defaults to executable by `PUBLIC` / `authenticated` in Postgres!)* | **`P0` (`RPC-SEC-001`):** Any `authenticated` user can call `/rpc/edit_needle_floor_transfer_atomic` or `delete_needle_floor_transfer_atomic` directly via PostgREST, spoofing `p_actor_id`! |
| `validate_needle_floor_stock_after_delta` & `resolve_needle_transfer_pair_locked` | `20261111000000` | **`SECURITY DEFINER`** | `pg_catalog, public` | **Missing `REVOKE`** | Low read risk (`SELECT`/lock helpers), still should restrict execution to `service_role` only. |
| `get_needle_tx_table_name` | `20261111000000` | `IMMUTABLE` (Invoker) | `pg_catalog, public` | Default `PUBLIC` | Pure string map (`'NEW'`/`'RUNNING'`/`'IDLE'`). Safe. |

> [!IMPORTANT]
> Any future **DB-side Aggregation RPCs (Phase 0B / Opt C)** MUST use `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;` and receive already-authorized `p_floor_ids` / `p_categories` exclusively from verified Server Actions!

---

## 21. JWT and `getClaims()` Feasibility

Installed SDK verification (`node_modules/@supabase/supabase-js@2.118.0`, `@supabase/auth-js@2.118.0`): **`getClaims()` IS available natively**, and Phase 0 verified the hosted Supabase project uses asymmetric **`ES256`** signing via JWKS.

| Security Property | `supabase.auth.getUser()` | `supabase.auth.getClaims()` (`ES256` JWKS) | `supabase.auth.getSession()` |
|---|---|---|---|
| **Identity Verification** | Server-verified against Auth DB | Cryptographically verified (`ES256` JWKS signature) | **Unverified cookie read** (spoof/tamper risk warned by Supabase SSR!) |
| **Network Requests / Call** | `1` HTTPS round-trip (`GET /auth/v1/user`) | **`0` network calls** on cached JWKS (`ES256`) | `0` |
| **Session Revocation Awareness** | **Immediate** (detects `logout`, admin revoke, password reset) | **Blind until JWT `exp`** (up to ~1 hour default) | Blind |
| **Account Suspension / Deletion Awareness** | Requires DB `profiles` query too | Requires DB `profiles` query (`auth/v1/user` doesn't hold `profiles.account_state` anyway!) | None |
| **Access-Token Expiration Handling** | Refreshes expired token (`POST /token`) | Validates `exp` claim locally; calls refresh or rejects expired JWT | Unreliable |
| **Suitable Usage Paths** | **Authoritative writes, password changes, login/logout, or when live session revocation must be enforced immediately** | **Edge Middleware (`middleware.ts`) routing & read-heavy SSR gates ONLY when paired with live Node `profiles` (`account_state`, `deleted_at`) check in `requireActiveAccount()`** | **Never use as sole server auth!** |

**Conclusion:** Switching `middleware.ts` (for expired/valid cookie refresh & routing) to `getClaims()` (with proper token refresh fallback when `exp` near/past) while retaining `getUser()` (or consolidated Node `requireActiveAccount()` DB `profiles` validation) eliminates duplicated Edge `/auth/v1/user` calls without blindly trusting JWTs for `account_state` or permissions. Exact revocation tolerance (e.g., whether up to 1h JWT TTL on Edge is acceptable vs checking Auth revocation on mutations) requires explicit owner review.

---

## 22. Authentication Context Alternatives

Comparing `HMAC-signed middleware→server identity headers` vs `Consolidating Node Actor Context + Optional Middleware getClaims()`:
- **HMAC Header Handoff Risk/Complexity:** Requires stripping untrusted incoming `x-erp-*` headers in Edge Middleware, managing symmetric secret rotation across Next.js Edge & Node workers, protecting against replay windows, handling Server Action requests directly hitting POST endpoints, and covering any route excluded from middleware matchers.
- **Recommended Simpler Alternative (`Architecture B` / `E`):** Consolidate `profiles` + `roles` + `permissions` + `floors` into **one cached server `getActorContext()` query per Node request** (eliminating `RBAC-001` duplicates) **and** evaluate replacing only Edge `middleware.ts` `getUser()` with `getClaims()` (`ES256`). This achieves virtually identical Supabase HTTP savings with zero custom crypto-header spoofing surface!

---

## 23. Complete Realtime Subscription Inventory

| Source File & Lines | Channel Name | Subscribed Table(s) / Mode | Events | Filters | Auth Enforcement | Lifecycle & Cleanup | Triggered Operations | Frequency / Cost | Necessity | Recommendation |
|---|---|---|---|---|---|---|---|---|---|---|
| `src/lib/presence/index.ts:19-49` + `presence-provider.tsx:30` | `'erp-presence'` | Realtime **Presence** (`track`) | `presence:sync` | None (`global` channel!) | Browser authenticated JWT | Recreates on **every `[user]` ref change (`RENDER-001`)**; `cleanup()` calls `untrack` + `removeChannel` | Updates `onlineUserIds` React state | `1` WS + Presence joins/leaves/sync msgs per tab across ALL `(protected)` pages | **Unnecessary (`REQ-OPT-003`)** | **REMOVE (`H6`)** |
| `src/components/dashboard/use-dashboard-realtime.ts:64-109` | `'dashboard-realtime-${ts}'` | `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`, `system_settings` | `*` (`INSERT, UPDATE, DELETE`) | **NONE (unfiltered across all 16 floors!)** | Relies on table RLS **`USING (true)` (`RLS-001`)**! | Creates new channel on mount (`removeChannel` cleanup) | **`3s` debounce → full `loadDashboard()` (`88` reqs!)**; settings → `refreshFacilityKpis()` | Triggers full reload whenever ANY floor enters data! | **Unnecessary (`REQ-OPT-002`)** | **REMOVE completely; replace with `60m` + manual/filter refresh** |
| `src/components/digital-display/use-digital-display-realtime.ts:79-145` | `'digital-display-${uid}'` | `needle_running/new/idle_transactions`, `needle_bnr_records`, `system_settings`, **`profiles`, `roles`, `designations`** | `*` | **NONE (unfiltered across all tables & employees!)** | Relies on `profiles` RLS (`own row`) + tx RLS `USING (true)` | Persistent 24/7 TV channel + `removeChannel` cleanup | **Calls full 95-req `refreshPayload()`** on ANY inventory, settings, organogram, OR **disconnect event**! | In CSV, `profiles` `last_seen_at` heartbeats match TV account or settings/tx polls (`95` reqs/tick) | **Excessive (`REQ-OPT-002`)** | **REMOVE inventory full-reload RT triggers; preserve settings (`BroadcastChannel`) & `30m` background poll** |
| `src/components/needle/daily-entry/use-daily-entry-realtime.ts:113-185` | `'daily-entry:${floor}:${cat}:${date}'` | Target category tx (`needle_*_transactions`), `needle_bnr_records`, `needle_daily_sheets` | `*` | **`filter: floor_id=eq.${floorId}`** (`postgres_changes`) | Server Action filters `authorizedFloors`; **Realtime RLS currently `USING (true)`!** | Recreates on `[date, floorId, category]`; `unsubscribe` + `removeChannel` | Incremental row/BNR/sheet patch in client state + `onReconnect()` reconciliation | Scoped to active floor (`0` reqs on patches, `loadSheetData` on reconnect) | **ESSENTIAL (`REQ-OPT-002`)** | **PRESERVE** (harden client adjustment/clamp math + RLS + reconnect delta!) |

---

## 24. Dashboard Realtime and Refresh Analysis (`REQ-OPT-002`)

### Dashboard Refresh Behavior Today (`dashboard-client.tsx:125-169`)
- Runs `loadDashboard()` on mount & filter change (`88` Supabase requests).
- Subscribes to `useDashboardRealtime` (`3s` debounce full reload on ANY transaction across all 16 floors!).
- Also binds `document.addEventListener('visibilitychange')` (`line 146`) calling `refreshFacilityKpis()` on every tab switch!
- **Under `REQ-OPT-002` (Future Target):** Remove `useDashboardRealtime`, keep initial load + filter change + explicit Refresh button + `BroadcastChannel` settings sync + optional **60-minute** `setInterval` guarded by `!inFlightRef` and retaining existing `dashboardData` if a background refresh fails (`lastUpdatedAt` indicator).

---

## 25. Digital Display Realtime and Refresh Analysis (`REQ-OPT-002`)

### Digital Display Resource Comparison (`95` Requests / Full Refresh Basis)
Verified `95`-request calculation (`PHASE_0` / `PHASE_0.1`: `system_settings` + `floors` + `getBatchDailyReportData` + `getBatchMonthlyReportData` + `computeDeduplicatedDailyTransfers` + `loadOrganogramData`) across polling cadences (`24h` = `24` hours; `10h` shift = `10` hours):

| Refresh Interval | Refreshes / Hour | Modeled Req / Hour / TV | Modeled Req / 10h Shift | Modeled Req / 24h Day | Reduction vs `60s` |
|---:|---:|---:|---:|---:|---:|
| **1 minute** *(Current Default)* | 60 | **5,700** | 57,000 | 136,800 | Baseline |
| **5 minutes** | 12 | **1,140** | 11,400 | 27,360 | `-80.0%` |
| **15 minutes** | 4 | **380** | 3,800 | 9,120 | `-93.3%` |
| **30 minutes** *(Proposed Default)* | 2 | **190** | 1,900 | 4,560 | **`-96.7%`** |
| **60 minutes** | 1 | **95** | 950 | 2,280 | **`-98.3%`** |

*(Model notes: Based on current `95` reqs/refresh before Phase 1 DB-aggregation optimization; does not include extra full reloads triggered today by `useDigitalDisplayRealtime` on transaction/organogram/disconnect events, which vanish once transaction-triggered Realtime reloads are removed!)*
- **Independent Visual Slide Rotation Preserved:** `DisplayRotation.tsx:136-150` uses a pure client-side `1s` countdown switching between loaded screens (`slideState`), completely decoupled from `refreshPayload()` (`line 220`).
- **Administrator Settings Compatibility:** Keep `digital_display.refresh_interval` setting UI and DB key intact, shifting the recommended default & lower/periodic target (`30m` = `1,800s`) without breaking custom admin configuration.

---

## 26. Profile Realtime and Organogram Dependencies (`REALTIME-001`)

`supabase/migrations/20261207000000_digital_display_settings_and_permissions.sql` added `profiles`, `roles`, and `designations` with `REPLICA IDENTITY FULL` to `supabase_realtime` so Digital Display (`use-digital-display-realtime.ts:106-119`) could react to leadership Organogram edits.

### Why Unfiltered `profiles` Broadcasts Amplified Load (`REALTIME-001`)
1. Every 180s heartbeat updates `profiles.last_seen_at`, producing WAL events on `profiles`.
2. Under `profiles` RLS (`authenticated_select_own_profile`: `auth.uid() = id AND deleted_at IS NULL`), any user **should only receive their own profile's events**, **EXCEPT** when Digital Display TV runs logged in as an employee whose own browser/session (or another open tab on the same shared Site Admin account!) sends `POST /api/auth/heartbeat`! When the same user account runs both Digital Display and an active Admin/Operator tab, every 3-minute heartbeat emits a `profiles` `UPDATE` event directly to that TV's Realtime channel → triggering a full **95-request `refreshPayload()`** (`DisplayRotation.tsx:279`)!

### Evaluation of Options (`1`–`6`)
- Removing application heartbeat (`Option 2` + `H6`) **immediately eliminates 100% of recurring `last_seen_at` WAL updates on `profiles`** without touching the `supabase_realtime` publication (`Option 6` is deferred until live `pg_publication_tables` and `/api/organogram` requirements are verified).
- Under `REQ-OPT-002`, Organogram updates on Digital Display refresh automatically every `30m` alongside display data (or via targeted `/api/organogram` refresh + `BroadcastChannel` on admin settings edits), preserving employee name/role/designation/avatar changes cleanly.

---

## 27. Daily Entry Realtime Requirements

[`useDailyEntryRealtime`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/use-daily-entry-realtime.ts#L66-L192) is **essential (`REQ-OPT-002`)** for multi-device Daily Entry coordination and concurrent floor transfer awareness:
- **Minimum Required Subscriptions:**
  1. Target category transaction table (`needle_running_transactions` / `needle_new_transactions` / `needle_idle_transactions`) filtered by `filter: floor_id=eq.${floorId}`.
  2. `needle_bnr_records` filtered by `filter: floor_id=eq.${floorId}` (`REPLICA IDENTITY FULL` ensures `DELETE` payloads carry `floor_id` for filter evaluation, though in-memory client handler checks `category`).
  3. `needle_daily_sheets` filtered by `filter: floor_id=eq.${floorId}`.
- **Known Limitations Verified:**
  - `filter: floor_id=eq.${floorId}` does **NOT** restrict by `date`, intentionally allowing backdated historical transaction changes to reach open Daily Entry tabs (`daily-entry-shell.tsx:906`, though client `Math.max(0, ...)` clamping and missing `adjustment` math must be fixed in Phase 1D!).
  - **Missed Events During Sleep / Disconnect (`SYNC-001`):** `onReconnect()` currently invokes full `loadSheetData()` (`daily-entry-shell.tsx`), whereas incremental `updated_at` watermark reconciliation belongs in Phase 0B.
  - **Security Limitation:** Client `filter` parameters in Supabase Realtime are **NOT security boundaries** unless table `RLS SELECT` policies actually restrict rows (`RLS-001`!).

---

## 28. Realtime Authorization and Data Exposure

| Control Layer | Migrated / Verified State | Risk Verdict |
|---|---|---|
| **`postgres_changes` Authorization** | Supabase Realtime checks table `RLS SELECT` policies using the client's JWT before dispatching WAL events. Because `needle_running_transactions`, `needle_new_transactions`, `needle_idle_transactions`, `needle_bnr_records`, `needle_daily_sheets` have **`FOR SELECT USING (true)`** in `20261023100000`, **any authenticated JWT opening a custom Realtime subscription receives INSERT/UPDATE/DELETE payloads (`REPLICA IDENTITY FULL`) for ALL 16 floors and ALL 3 categories!** | **`P0` CRITICAL (`RLS-001` / `REALTIME-003`)** *(Confirm live `pg_policies` in Section 44!)* |
| **`profiles` Event Exposure** | RLS policy (`20261125120000`) restricts `SELECT` to `auth.uid() = id AND deleted_at IS NULL`. Other users' `profiles` events are **blocked by RLS**. | **Safe** (Own-row updates only, though shared-account TV receives own heartbeats today). |
| **Client-Side Channel Filters** | Only `useDailyEntryRealtime` sets `filter: floor_id=eq.${floorId}`. `useDashboardRealtime` and `useDigitalDisplayRealtime` subscribe **unfiltered** to entire tables (`BL-064`). | **Excessive Traffic & Broad Payload Exposure (`REALTIME-002`, `RLS-001`)**. |
| **Presence Channel (`'erp-presence'`)** | Public to any authenticated user (broadcasts active `userId`, `employeeId`, `name` to all clients). | Eliminated by removing `PresenceProvider` (`H6`). |

---

## 29. Supabase Client Lifecycle (`CLIENT-001`)

| Factory | Implementation | Scope & Caching | Audit Assessment |
|---|---|---|---|
| **Browser Client** (`src/lib/supabase/client.ts:5-17`) | Module-level singleton `_client = createBrowserClient(url, key)` | Single browser session (`useDashboardRealtime`, `useDigitalDisplayRealtime`, `useDailyEntryRealtime`, `createPresenceChannel`, `profile-picture-manager`) | Safe in browser (`1` WebSocket transport shared across hooks), except `PresenceProvider`'s `[user]` dependency (`RENDER-001`) forces unsubscribe/resubscribe churn on that single socket. |
| **Server Client** (`src/lib/supabase/server.ts:14-43`) | Created fresh per `createClient()` call using Next.js `await cookies()` | Request-bound | Properly uncached across requests; `getCurrentUser` / `getUserPermissions` / `isSiteAdmin` each call `await createClient()` inside one Node request (`~3–4` cookie parses per request, lightweight local cookie reads). |
| **Middleware Client** (`src/middleware.ts:29`) | Ephemeral `createServerClient` wrapping `request.cookies` & `response.cookies` | Edge request-bound | Correctly mutates response cookies during token refresh, **except** API callers receive `307 -> /login` HTML instead of `401` on refresh failure! |
| **Admin Client** (`src/lib/supabase/admin.ts:17-42`) | Module singleton `_adminClient` (`autoRefreshToken: false, persistSession: false`) | Server process (`service_role`) | Properly stateless across user requests (`never holds user cookies`); relies completely on callers passing validated authorization filters. |

---

## 30. Historical Checkpoint Security Requirements (`REQ-OPT-001`)

To support the `3–7`-day editable window + historical checkpoints without introducing cross-user leakage (`Phase 0B` prerequisite):
1. **Authorize Before Checkpoint Lookup:** Checkpoints (or cached monthly closing aggregates) MUST **never** be queried by raw `floorIds`/`categories` supplied by clients without first intersecting against server-verified `actor.authorizedFloors` and `actor.allowedCategories` (`requireActiveAccount()` + `hasPermission()`).
2. **Composite Key Isolation (`(floor_id, category, checkpoint_date, needle_item_id)`):** Shared server-side historical balance checkpoints are safe across users **only** because stock math is an invariant per `(floor_id, category, needle_item_id, date)`—provided rows returned are strictly sliced per authorized `(floor_id, category)` and master valuation fields (`unit_price_usd`) respect report/valuation permissions.
3. **Auth Revision & Invalidation Safety:** Historical edits (including `>7` days old, which remain explicitly allowed under `REQ-OPT-001`) and dual-floor transfers MUST atomically bump or invalidate dependent checkpoints (`[edit_date, current_date]`) via database triggers or RPCs so stale aggregates cannot persist across concurrent requests.

---

## 31. PWA Authentication and Offline Security (`PWA-SEC-001`)

Because GMS MCD ERP operates on shared factory workstations as well as low-end Android devices at `10–20 KBps`:
- **Strict Separation of Offline Capabilities:**
  1. **Viewing cached data / Creating drafts / Queuing ops:** Permitted *only* for the explicitly recorded `master_cache_meta.user_id` + `authorized_floor_ids` matching the last valid authenticated session, within a policy-bounded **Offline Authorization Grace Window (Candidate: `12–24 hours` for factory shift continuity — requires explicit owner sign-off!)**.
  2. **Sensitive Modules Requiring Online Verification:** Administration (`employees`, `roles`, `audit_logs`, `system_settings`), `transferFloorStockAction` (multi-floor live stock lock), and live official Report exports must remain online-only.
  3. **Authoritative Server Re-Validation:** Every queued mutation in `pending_queue` (`batchSyncDailyEntryAction`) MUST be freshly authorized by the server (`requireActiveAccount()`, live `account_state === 'active'`, `deleted_at IS NULL`, live `floor_ids`, live `canAccessCategory()`) upon reconnect.
  4. **If Revoked / Suspended While Offline (`SESSION-001`):** Server returns HTTP `401`/`403` (or structured `{ authExpired: true }` / `{ unauthorized: true }`) -> client **suspends pending queue sync cleanly WITHOUT deleting `pending_queue` or `drafts`**, locks edits, and prompts reauthentication (or preserves quarantined drafts for admin/recovery export on explicit action).

---

## 32. IndexedDB Cross-User Isolation (`mcd_erp_daily_entry_v1` v5, 12 Stores)

Verified [`src/lib/offline/daily-entry-db.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts) across all **12 object stores**:

| Object Store | Primary Key / Structure | Scope (`User` vs `Shared`) | Access Guard | Shared-Device Leakage Risk (`CACHE-SEC-001`) |
|---|---|---|---|---|
| `drafts` | `userId:date:floorId:category` | User-scoped (`user_id` attr) | Read by exact `sheetKey` with `userId` | Low (isolated by `userId` key) |
| `pending_queue` | `op.id` (`user_id` indexed) | User-scoped | Filtered by `user_id` (`getPendingOperations`) | Low (isolated by `user_id`; preserved on reconnect) |
| `master_cache_meta` | `user_id` | User-scoped (`authorized_floor_ids`) | Guarded in `getCachedNeedleSheet:1384` | **Incomplete:** holds only last user metadata unless cleared cleanly |
| `stock_cache_coverage` | `userId:floorId:category` | User-scoped | Keyed by `userId` | Low |
| **`normal_master_cache`** | `id` (needle UUID) | **SHARED ORIGIN!** | Unkeyed by `userId` | **`P2` (`CACHE-SEC-001`):** Exposes master codes & `unit_price` across users if next user doesn't clear |
| **`idle_master_cache`** | `id` (needle UUID) | **SHARED ORIGIN!** | Unkeyed by `userId` | **`P2`** (`CACHE-SEC-001`) |
| **`floor_assignments_cache`** | `floorId:category:needleId` | **SHARED ORIGIN!** | Guarded only via `meta` check at UI layer | **`P1` (`CACHE-SEC-001`):** Contains floor assignments across all cached floors for prior user! |
| **`sheet_snapshots_cache`** | `userId:date:floorId:category` *(Key uses `userId`, **except** `clearStaleMasterCacheForUser` has `0` callers!)* | User-keyed (`generateSheetKey`) | Exact `sheetKey` | Moderate (orphaned records accumulate across users on shared PC) |
| **`stock_baselines_cache`** | `floorId:category:needleId` | **SHARED BY FLOOR+CAT (NOT `userId`)!** | Reads via `floor_category` index | **`P1` (`CACHE-SEC-001`):** Prior user's cached floor stock balances sit unpartitioned! |
| **`stock_movements_cache`** | `tx.id` | **SHARED BY TX ID (NOT `userId`)!** | Reads via `floor_category` index | **`P1` (`CACHE-SEC-001`):** Same floor transaction movements unpartitioned by `userId`! |
| **`daily_sheet_headers_cache`** | `floorId:category:date` | **SHARED BY FLOOR+CAT+DATE!** | Exact key | **`P1` (`CACHE-SEC-001`)** |
| **`daily_stock_snapshots`** | `floorId:category:date:needleId` | **SHARED BY FLOOR+CAT+DATE!** | Reads by key | **`P1` (`CACHE-SEC-001`)** |

**Critical Gap Identified:** [`clearStaleMasterCacheForUser`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts#L2191) is **dead code (`0` callers anywhere in `src/`)**! On a shared factory computer, logging out (`logoutAction`) and logging in as User B leaves User A's `stock_baselines_cache`, `stock_movements_cache`, `daily_stock_snapshots`, `floor_assignments_cache`, and `master_cache_meta` intact in `mcd_erp_daily_entry_v1`!

---

## 33. Logout and Account Switching Security

Evaluating [`logoutAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/auth.ts#L136-L149) and [`Sidebar`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L382):
- **Current Logout Gaps:** `logoutAction` executes on the server (`signOut()` + `redirect('/login')`) without notifying browser listeners: active Supabase Realtime WebSocket channels, in-memory React state, and shared IndexedDB caches (`mcd_erp_daily_entry_v1`) are **never explicitly cleaned or isolated** upon sign-out (and `clearStaleMasterCacheForUser` is never invoked).
- **Mandatory Pending Queue Preservation Rule:** Never use blanket `Clear-Site-Data: "storage"` or `indexedDB.deleteDatabase()` on logout if `pending_queue` / `drafts` contain unsynchronized work for any user!
- **Safe Account-Switching Architecture Proposal (`Phase 0A/0B`):**
  1. Partition operational IndexedDB databases or keys **per `user_id`** (`mcd_erp_daily_entry_v2_<userId>` or strict `user_id` prefix on ALL 12 stores).
  2. On explicit logout: check `pending_queue.count()` for current user; if `0`, purge that user's cached snapshots/baselines/movements/master read caches immediately, disconnect `getSupabaseBrowserClient().removeAllChannels()`, clear non-persistent SWR/SW runtime caches, and leave any unsynced `drafts`/`pending_queue` **quarantined under that `user_id`** (locked behind reauthentication of that user, or warning operator before sign-out!).

---

## 34. Service Worker Security Requirements

Security classification for the future PWA Service Worker (`Phase 0A` / `Phase 0B` — **NOT implemented now**):

| Resource Type | Security Classification | Future SW Caching Rule | Rationale / Risk Prevented |
|---|---|---|---|
| **Hashed `/_next/static/*` JS & CSS** | Static cache candidate | `Cache-First` (versioned by build hash) | Public immutable build bundles; zero user PII |
| **Public `/logo*`, `/icons/*`, `/manifest*`** | Static cache candidate | `Stale-While-Revalidate` / Precache | Non-sensitive public brand assets |
| **App Shell (Static public fallback only)** | Controlled cache candidate | Precache strictly unauthenticated shell or safe offline wrapper | Never cache personalized SSR user props in public SW shell! |
| **Authenticated HTML (`/(protected)/*`)** | **Sensitive (`Network-Only` / Strict User-Scoped)** | **Never share across sessions; purge on logout** | Prevents serving User A's SSR HTML (`CurrentUser` name/role/perms) to User B |
| **Authenticated RSC Payloads (`?_rsc=`)** | **Sensitive** | **Never generically cache in SW** | Contains serialized permissions, floor lists, profile attributes, & operational rows |
| **Auth Endpoints (`/api/auth/*`, `/auth/v1/*`)** | **Never Cache** | `Network-Only` | Prevents stale `token`/`user`/`heartbeat` replay & cached redirects |
| **Access / Refresh Tokens & Cookies** | **Never Manually Cache** | Browser `HttpOnly`/secure storage only | Never persist JWTs into SW Cache Storage or `localStorage` |
| **Server Action `POST` Responses** | **Never Generically Cache** | `Network-Only` + explicit IDB `pending_queue` | Mutations & transactional responses must hit authoritative server |
| **Employee Profile Pictures (`/api/employees/[id]/avatar`)** | **Private & User-Scoped** | Respect `private` header; **never cache in shared SW cache without auth/user-keyed eviction on logout** | `avatar/route.ts:388` already sets `'Cache-Control': 'private, max-age=31536000, immutable'` for versioned URLs (`v=filename`) |
| **Employee Info, Role Perms, Assignments, Tx Data, Reports** | **Scope- & Permission-Sensitive** | Persist **only** in user-partitioned IndexedDB (`authorized_floor_ids`), **not** generic SW HTTP cache | Authoritative server gates required for reads/writes; clear non-pending caches on account switch |
| **Pending Operations (`pending_queue`)** | **Persistent User-Scoped Storage** | IndexedDB keyed by `user_id` (NEVER SW `BackgroundSync` blind replay without active session re-check!) | Prevents unauthenticated/revoked replays after logout or SW update |

---

## 35. Offline Queue Authorization

Carrying forward Phase 0D (`ERROR-001`, `CONCURRENCY-001`) + security requirements on `daily-entry-shell.tsx` + `daily-entry.ts` (`batchSyncDailyEntryAction`):
- **Operation Lifecycle Today:** Created with explicit `user_id`, `floor_id`, `category`, `entry_date`, `client_operation_id`. When `batchSyncDailyEntryAction` runs, server calls `requireActiveAccount()` + `isUserAuthorizedForFloor()` + `canAccessCategory()`.
- **Confirmed Failure & Security Gaps (`SYNC-001` / `SESSION-001` / `ERROR-001`):**
  1. If a user's session expires while offline, `middleware.ts` intercepts Server Action / API calls with `307 -> /login` (`text/html`), causing Next.js Server Action invocation to fail unexpectedly (`unexpected response`) rather than cleanly returning a structured `AUTH_EXPIRED` state to pause retries and preserve `pending_queue`!
  2. Meanwhile, `30s` `retryInterval` (`daily-entry-shell.tsx:1034`) blindly retries permanent authorization errors (`403` / category/floor revoked) unless marked `'conflict'`/`failed` explicitly.
  3. Unchecked `.update()` errors (`ERROR-001`, Phase 0D) return `{ success: true }`, which causes `daily-entry-shell.tsx` to **delete unpersisted operations from `pending_queue`** via `removeConfirmedOperations()`!

---

## 36. Profile Image and Protected Report Security

| Asset / Endpoint | Auth Verification | Permission & Access Scope | Cache Headers & Exposure Risk |
|---|---|---|---|
| **Employee Avatar API** (`/api/employees/[id]/avatar` `GET`/`POST`/`DELETE`) | **`getActiveApiActor()`** (`avatar/route.ts:140`) — Strong! Rejects inactive/deleted users cleanly (`401`). | `GET`: self (`targetUserId === actor.profile.id`) OR any of `admin.users.view`, `organogram.view`, `admin.settings.view`, `digital_display.view`. `POST`/`DELETE`: self OR `admin.users.edit`. Storage bucket `employee-avatars` accessed via `admin.storage` (never public bucket URL!). | Returns `Cache-Control: private, max-age=31536000, immutable` when `?v=` matches filename (`no-store` otherwise). Safe against shared CDN caching; on shared browsers, logout should clear browser HTTP cache/thumbnails or keep user-partitioned PWA origin. |
| **API Report Routes** (`/api/reports/{monthly-stock-excel,present-balance-excel,regular-closing-stock-excel,regular-daily-stock-excel,regular-monthly-stock-excel,stock-excel}`) | **`getCurrentUserFull()` (`AUTH-004` GAP!)** — Does NOT check `account_state === 'active'` at the top guard! *(Only `deleted_at` is checked in `getCurrentProfile()`.)* | **`RBAC-002` GAP:** `regular-daily-stock-excel` & `regular-monthly-stock-excel` pass raw `?categories=` unfiltered into `getBatchDailyReportData`/`getBatchMonthlyReportData` (`lines 62-81`, `73-92`), bypassing per-category report permissions! `present-balance-excel` & `stock-excel` properly delegate to `reports.ts` actions. | All `5` active routes set `'Cache-Control': 'no-store, no-cache, must-revalidate'` (`steps/373`). Good! |

---

## 37. Route and API Authorization Inventory

| Route / Entry Point | Required Auth | Required Permission(s) | Floor Scope | Category Scope | `getAdminClient()`? | Security Status |
|---|---|---|---|---|---|---|
| `src/middleware.ts` | `supabase.auth.getUser()` | Public vs Protected route check | None | None | No | **Redundant Edge call + `307` breaks API `401` (`AUTH-002`)** |
| `/(protected)/layout.tsx` | `requireActiveAccount()` | Active account + non-deleted | Loads `assigned_floors` | None | Indirect (`auth`) | **Strong** *(mounts `<PresenceProvider>` — remove in `H6`)* |
| `/dashboard` (`page.tsx` & `dashboard.ts`) | `requireActiveAccount()` | `dashboard.view` | `getAuthorizedContextAction()` | `allowedCategories` | Yes (`dashboard-data-service`) | **Strong** |
| `/digital-display` & `/api/digital-display` | `requireActiveAccount()` / `getActiveApiActor()` | `digital_display.view` | Authorized floors (or all for Site Admin) | Authorized categories | Yes (`display-data-service`) | **Strong** |
| `/organogram` & `/api/organogram` | `requireActiveAccount()` / `getActiveApiActor()` | `organogram.view` | Global leadership tree (public-inside-org fields only) | N/A | Yes (`organogram/server.ts`) | **Strong** |
| `/needle/daily-entry` & `daily-entry.ts` (`getSheet`, `saveCell`, `transferStock`, `batchSync`, `offlineSync`) | `requireActiveAccount()` | Per-category `*.daily_entry.view` + floor | `isUserAuthorizedForFloor()` | **`canAccessCategory()` enforced** | Yes | **Strong** *(save/batch actions omit `.edit`-level split beyond `.view`)* |
| `daily-entry.ts` (`updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction`) | `requireActiveAccount()` | **MISSING category permission!** | `isUserAuthorizedForFloor()` | **MISSING (`RBAC-002`)** | Yes | **`P1` Gap (`RBAC-002`)** |
| `floor-transfers.ts` (`getTransfers`, `editTransfer`, `deleteTransfer`) | `requireActiveAccount()` | `floor_transfer.edit` / `.delete` + `canAccessCategory()` | Checks source **and** destination floor auth! | **Enforced** | Yes (`SECURITY DEFINER` RPCs) | **Strong in TS**; **RPC exposed to `authenticated` (`RPC-SEC-001`)** |
| `/api/reports/*` (`6` Excel routes) | **`getCurrentUserFull()` (`AUTH-004`!)** | View/Export OR-gate | `getAuthorizedContextAction()` / `reports.ts` | **2 bulk routes omit category filter (`RBAC-002`)** | Yes | **`P1` Gaps (`AUTH-004`, `RBAC-002`)** |
| `reports.ts` (`getDailyReport*`, `getMonthlyReport*`, `export*`) | `requireActiveAccount()` | `*.daily_report.*` / `*.monthly_report.*` | Authorized floors | **Enforced** (`canViewDailyReport` / `canViewMonthlyReport`) | Yes | **Strong** *(internal helpers fallback to Site Admin mock if called raw — `PRIV-001`)* |
| `/administration/*` (`employees`, `roles`, `designations`, `system-settings`, `audit`, `floors`, `floor-locations`, `needle-management`) | `requireActiveAccount()` | Granular `admin.*` & `needle_management.*` permissions | N/A (Admin scope) | N/A (per-group `needle` vs `ideal_needle`) | Yes | **Strong in TS**; **`audit_logs` RLS `USING(true)` (`RLS-002`)** |
| `/api/auth/heartbeat` | `getCurrentUser()` | None (`last_seen_at` self-update) | Self only | N/A | Yes | **Remove completely (`H6`)** |
| `/api/employees/[id]/avatar` | `getActiveApiActor()` | Self or Admin/Org/Settings/Display read; Self or `admin.users.edit` write | N/A | N/A | Yes (`storage`) | **Strong** |

---

## 38. Security Architecture Comparison (`A`–`E`)

| Dimension | Arch A: Existing + Stop Heartbeat & Polling | Arch B: Consolidated Request `ActorContext` + `H6` + `REQ-OPT-002` | Arch C: Versioned Auth Cache + Checkpoints | Arch D: Local-First PWA + Authoritative Server | Arch E: **Recommended Hybrid** (`B + D` Phased) |
|---|---|---|---|---|---|
| **API Request Reduction** | Moderate (drops heartbeat `60/hr/tab` & Display `97%` poll) | High (also eliminates `RBAC-001` duplicate queries) | Very High (adds cross-request caching) | High (offline cache + DB aggregation `Opt C/F`) | **Highest Safe Reduction (>90–95% with `Opt C/F`)** |
| **Auth Reliability & Status Revocation** | Immediate | **Immediate** (live `profiles` in consolidated query) | Depends on `auth_epoch` check (`1` tiny query or risk window) | Online authoritative; offline grace policy | **Immediate online** + clean session-expiry recovery (`AUTH-002`) |
| **RLS & RPC Security** | Requires `RLS-001` & `RPC-SEC-001` fix! | Fixed in parallel (`Phase 1` SQL) | Fixed | Fixed + server reauth on `pending_queue` | **Fixed DB + Server defense-in-depth** |
| **Shared-Device Cache Safety** | **Risk (`CACHE-SEC-001`)** | Same unless IDB fixed | Must key by `(userId, authEpoch)` | **User-partitioned IDB + queue quarantine** | **User-partitioned IDB + SW `no-store` on private RSC/HTML** |
| **Offline Operation & `10–20 KBps`** | Online-dependent | Online-dependent | Online checkpoints | **Full `10–20 KBps` PWA ready** | **Full `10–20 KBps` PWA ready** |
| **Complexity & Regression Risk** | Lowest | **Low** (clean quick win!) | Medium–High (epoch invalidation complexity) | High (SW + IDB isolation) | **Staged (`1A–1G` → Security Fixes → `0A/0B` → PWA)** |

**Recommendation:** Adopt **Architecture E** cleanly staged: implement **Heartbeat/Presence Removal (`H6`) + Dashboard/Display Polling Reduction (`REQ-OPT-002`) + Consolidated Request `ActorContext` (`Architecture B`) + Immediate Security Fixes (`AUTH-004`, `RBAC-002`, `RLS-001`, `RPC-SEC-001`)** first, then layer `Architecture D` (historical checkpoints `REQ-OPT-001`, user-isolated IDB, and SW rules) in **Phase 0B / PWA implementation**.

---

## 39. Proposed Background Activity Policy

| Module | Current Behavior | Proposed Future Policy (`REQ-OPT-001..003`) | Mandatory Security Checks |
|---|---|---|---|
| **Authentication & Session** | Edge `getUser()` + Node `getUser()` on every nav & heartbeat | Keep session verification & cookie refresh; evaluate `getClaims()` (`ES256`) at Edge + handle `307`/`401` cleanly in `fetch()` | Immediate `account_state`/`deleted_at` rejection in `requireActiveAccount()` / `getActiveApiActor()` |
| **Application Heartbeat & Presence** | `180s` `POST /api/auth/heartbeat` + `'erp-presence'` WS channel | **REMOVE COMPLETELY (`H6`)** (`profiles.last_seen_at` column kept for schema compatibility) | Preserve `updateLastLogin()` & `LOGIN_SUCCESS`/`LOGOUT` audit logs |
| **Daily Entry** | Scoped Realtime (`floor_id` + category) + `30s` `pending_queue` retry + IDB | **PRESERVE** scoped Realtime + online/focus queue sync (hardened with mutex & `401` pause) | Re-verify live auth, `account_state`, floor, and category on every sync call |
| **Floor Transfers** | Atomic Postgres RPCs + IDB reconciliation | **PRESERVE** atomic RPCs (`REVOKE` from `authenticated`, call via `service_role` only!) | Enforce `floor_transfer.edit`/`.delete` + both floor scopes |
| **Dashboard** | Unfiltered Realtime (`3s` debounce) + focus `refreshFacilityKpis()` | **REMOVE Realtime & focus spam**; refresh on load, **60-min** background timer, filter change, & manual Refresh | `dashboard.view` + authorized floors & categories |
| **Digital Display** | `60s` polling (`95` reqs) + 8-table Realtime full reload + `1s` slide rotation | **REMOVE inventory/profile full-reload Realtime triggers**; keep `1s` visual slide rotation; **30-min** configurable default refresh + `BroadcastChannel` settings | `digital_display.view` + graceful `401`/stale-session login redirect |
| **Organogram** | Loaded with Display (`95`-req tick) & `/api/organogram` | Scheduled (`30m` with Display) or dedicated `/api/organogram` on-demand refresh | `organogram.view` (`getActiveApiActor()`) |
| **Daily / Monthly Reports & Studio** | On-demand + `6` Excel API routes | **Strictly On-Demand** (fix `AUTH-004` & `RBAC-002` category filtering) | `*.view` / `*.export_*` + `getActiveApiActor()` + category/floor filtering |
| **Historical Checkpoints (`REQ-OPT-001`)** | Dynamic lifetime scans (`~7,231` rows) | Configurable ~`7`-day mutable window + invalidated checkpoints (`Phase 0B`) | Server-side floor/category intersection before returning checkpoints |

---

## 40. Security Regression Test Plan

*(Target Verification Gate Before Enabling Optimization / PWA Features in Staging)*

| Test ID | Domain | Execution Steps & Preconditions | Expected Result & Acceptance Criteria |
|---|---|---|---|
| **SEC-AUTH-01..04** | Authentication & `AUTH-002` | Expired access token, expired/rotated refresh token, disabled user, soft-deleted user (`deleted_at != null`) call `/needle/daily-entry`, `/api/digital-display`, `/api/reports/stock-excel` (`6` routes) | Active refresh succeeds; dead refresh returns `401` JSON on APIs & redirects browser cleanly **without repeating 180s loops**; disabled/deleted receive `401`/`/login?error=disabled` across ALL routes (`AUTH-004` fixed = `0` leaks). |
| **SEC-RBAC-01..06** | `4ad65e7` / `8af0e3f` & `RBAC-002` Matrix | Test users with: (`RUNNING` only), (`NEW` only), (`IDLE` only), multi-cat, zero-cat, single-floor, calling UI routes, `regular-daily-stock-excel?categories=NEW,IDLE`, `regular-monthly-stock-excel?categories=IDLE`, `updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction` | HTTP `403` or filtered empty output for every unauthorized category/floor; zero cross-floor or cross-category leakage (`0` unauthorized rows exported/mutated). |
| **SEC-RLS-01..04** | RLS & RPC Grants | Using authenticated browser JWT directly against PostgREST `/rest/v1/needle_running_transactions`, `/rest/v1/audit_logs`, `/rest/v1/rpc/transfer_needle_stock_atomic`, `/rest/v1/rpc/edit_needle_floor_transfer_atomic` | **Post-remediation target:** Direct `authenticated` table mutations return `401/403` (`RLS denied`); unauthorized floor `SELECT` & `audit_logs` `SELECT` blocked; `/rpc/*` transfer functions return `403 permission denied` (`service_role` only). |
| **SEC-RT-01..04** | Realtime Scope & Disconnect | Subscribe on Daily Entry Floor A (`RUNNING`), trigger `INSERT/DELETE` on Floor B (`NEW`) and Floor A (`RUNNING`), revoke permission, and click Logout | Floor B events never delivered (post-RLS hardening); Floor A patches update live; Logout calls `removeAllChannels()` leaving `0` open sockets. |
| **SEC-HB-01..03** | Heartbeat & Polling Removal | Stay logged in for `15m` on Dashboard, Digital Display, and Employee Management; verify network tab & Supabase logs | **Zero** `/api/auth/heartbeat` POSTs; **zero** `erp-presence` WS frames; **zero** Dashboard tx reloads on other floors' saves; Digital Display rotates slides every `1s` cleanly while polling `0` times in `15m` (until `30m` mark). |
| **SEC-PWA-01..06** | Shared-Device IDB & SW Isolation | User A creates offline draft + cached snapshots -> User A signs out (with `0` ops vs `>0` ops) -> User B signs in on same browser -> Test expired session queue sync | User B never sees User A's floor balances/assignments/HTML (`CACHE-SEC-001` `= 0`); User A's unsynced `pending_queue` is **never deleted** on logout or `401`, remains quarantined until User A reauthenticates and passes live server RBAC! |

---

## 41. Updated Master Baseline Metrics (`BL-056`–`BL-074`)

Preserving **`BL-001` through `BL-055`** from Phases 0, 0.1, and 0D unchanged (`BL-035`: `481/919 = 52.34%` paginated tx GETs; `BL-001`: `156,832`/`187,232` vs `156,432`/`186,832`; `BL-011`: `95` reqs/refresh subject to isolated `/api/digital-display` trace).

| Metric ID | Description | Measured / Calculated Value | Unit | Evidence Source | Method | Classification | Confidence | Limitations & Future Comparison |
|---|---|---:|---|---|---|---|---|---|
| **`BL-056`** | Authentication verification call sites (`getUser`/`signIn`/`signOut`/Token exchange in `src/`) | **`4`** primary call sites (`middleware.ts:51`, `auth/index.ts:14`, `actions/auth.ts:74,93,106,114,138,147`, `callback/route.ts:29`) | code sites | `phase0c_static_scan.txt` | Static regex + targeted inspect | `STATIC TRACE` | **High** | CSV measured `83` `/auth/v1/user` hits in `20.11m` (`33` Edge + `48` Node + `2` other). |
| **`BL-057`** | Redundant authentication verification paths | **`2`** major paths (`Middleware Edge + Node RSC/Action` double `getUser()`, + `24/83 = 28.9%` from redundant heartbeat) | paths / % | `middleware.ts`, `auth/index.ts`, CSV | Edge vs Node pair timestamping | `MEASURED` + `STATIC TRACE` | **High** | Target `0` heartbeat auths (`H6`) and `0` unnecessary Edge network `getUser()` calls if `getClaims()` adopted. |
| **`BL-058`** | Duplicate profile / floor retrieval paths per single Node request | **`2`** (`getUserPermissions` re-queries `profiles` after `getCurrentProfile`; `getAuthorizedContextAction` re-queries `floors`) | DB queries/req | `permissions/index.ts:14`, `daily-entry.ts:99` | Static trace | `STATIC TRACE` | **High** | Target `0` duplicate queries via single `ActorContext` (`Arch B`). |
| **`BL-059`** | Authoritative permission validation paths (`src/`) | **`3`** helpers (`requirePermission`, `hasPermission`, `canAccessCategory`/`canView*Report`) across ~`90+` action/page/API guards | paths | `phase0c_static_scan.txt` | Static scan | `STATIC TRACE` | **High** | Exposes `4` unguarded gaps (`RBAC-002`, `AUTH-004` on report routes & req-no actions). |
| **`BL-060`** | Custom heartbeat requests per hour per active tab | **`60`** Supabase API reqs/hr (`20` `/api/auth/heartbeat` ticks × `3` Supabase calls) + **`20`** `400`/hr if stale session | req/hr/tab | `presence-provider.tsx:48`, CSV | `180s` cadence + CSV Edge/Node/PATCH trace | `MEASURED` | **High** | **Target: `0`** (`100%` eliminated under `H6`). |
| **`BL-061`** | Heartbeat-associated `profiles` DB writes per hour | **`20`** `PATCH /rest/v1/profiles` per healthy active tab (`12` observed in `20.11m` CSV = ~`35.8/hr` across observed active sessions) | writes/hr | `supabase_logs.csv` | Count of `PATCH profiles` | `MEASURED` | **High** | **Target: `0`** (`100%` eliminated under `H6`). |
| **`BL-062`** | Presence-only Realtime channels | **`1`** (`'erp-presence'` in `AppShell` on every `(protected)` page) | channel/tab | `src/lib/presence/index.ts:19` | Static trace | `STATIC TRACE` | **High** | **Target: `0`** under `H6`. |
| **`BL-063`** | Total Realtime subscription channel definitions | **`4`** (`'erp-presence'`, `'dashboard-realtime-*'`, `'digital-display-*'`, `'daily-entry:*'`) | channel types | `phase0c_static_scan.txt` | Static scan | `STATIC TRACE` | **High** | Keep **only `1`** (`daily-entry:*` scoped); remove other `3` (pending Organogram choice). |
| **`BL-064`** | Unfiltered Realtime table listeners (`postgres_changes` without `filter`) | **`13`** table listeners (`5` in Dashboard + `8` in Digital Display across `0` filters) | listeners | `use-dashboard-realtime.ts`, `use-digital-display-realtime.ts` | Static trace | `STATIC TRACE` | **High** | **Target: `0`** unfiltered listeners (`REQ-OPT-002`). |
| **`BL-065`** | Realtime-triggered full analytics dataset reload paths | **`4`** (`useDashboardRealtime` `88` reqs; `useDigitalDisplayRealtime` inventory/organogram/disconnect `95` reqs) | paths | `dashboard-client.tsx:154`, `DisplayRotation.tsx:271-285` | Static trace | `STATIC TRACE` | **High** | **Target: `0`** full reloads from Realtime (`REQ-OPT-002`). |
| **`BL-066`** | Privileged `service_role` database access sites (`getAdminClient()` calls & helpers) | **`59`** `getAdminClient()` instantiations feeding **`~318`** `.from()` calls | sites | `phase0c_static_scan.txt` | Static scan | `STATIC TRACE` | **High** | Verify every caller enforces active state + permission + floor + category. |
| **`BL-067`** | Privileged server/DB operations missing complete authorization | **`11`** (`6` `/api/reports/*` missing `account_state === 'active'`, `2` bulk Excel missing category filter, `2` req-no actions missing `canAccessCategory`, `3` `SECURITY DEFINER` transfer RPCs executable by `authenticated`) | paths | Code + migration inspection | `STATIC TRACE` | **High** | Note: `2` bulk Excel overlap `/api/reports/*` list; target **`0`** gaps. |
| **`BL-068`** | Migrated permissive RLS `USING (true)` tables requiring live `pg_policies` check | **`7`** sensitive operational/audit tables (`5` Daily Entry tables write+read, `audit_logs` select, `needle_floor_transfer_history` select) | tables | `supabase/migrations/*.sql` | Migration RLS scan | `STATIC TRACE` | **High** (Mig.) / **Live Unverified** | Verify live via Section 44 SQL (`pg_policies`). |
| **`BL-069`** | IndexedDB cross-user cache isolation risks (`mcd_erp_daily_entry_v1`) | **`6`** unpartitioned stores (`normal_master_cache`, `idle_master_cache`, `floor_assignments_cache`, `stock_baselines_cache`, `stock_movements_cache`, `daily_sheet_headers_cache`, `daily_stock_snapshots` = `7` non-user-keyed stores + `0` callers of cleanup helper) | stores / defect | `daily-entry-db.ts` | Code audit | `STATIC TRACE` | **High** | Target **`0`** shared operational stores before multi-user PWA rollout. |
| **`BL-070`** | Session recovery failure paths causing silent loop/failure | **`3`** (`PresenceProvider` ignoring `307`, `DisplayRotation` `401` masked by middleware `307`, `batchSync` `retryInterval` lacking `401` pause) | paths | `presence-provider.tsx:44`, `DisplayRotation.tsx:179`, `middleware.ts:54` | Static + CSV trace | `MEASURED` + `STATIC TRACE` | **High** | `7` `400` failures in 20m CSV (`BL-037`). |
| **`BL-071`** | Authentication-related unbounded retry paths | **`2`** (`PresenceProvider` 180s loop; `daily-entry-shell` 30s `retryInterval` on permanent auth/perm rejections) | loops | `presence-provider.tsx:42`, `daily-entry-shell.tsx:1034` | Static + CSV trace | `MEASURED` + `STATIC TRACE` | **High** | Target **`0`** unbounded loops. |
| **`BL-072`** | Projected Dashboard background request reduction (`REQ-OPT-002`) | **`~100%` of Realtime reload bursts + focus reloads** (`88` reqs/save event → `0` auto-reloads between 60m ticks; exact 24h delta unmeasured) | % background | `dashboard-client.tsx`, `use-dashboard-realtime.ts` | Architectural comparison | `CALCULATED` | **High** (Model) | Verify idle 1h Dashboard capture post-change. |
| **`BL-073`** | Projected Digital Display polling request reduction (`REQ-OPT-002`) | **`96.67%`** at `30m` (`5,700 → 190` req/hr/TV) or **`98.33%`** at `60m` (`5,700 → 95` req/hr/TV), plus `100%` removal of RT reloads | % polling | `DisplayRotation.tsx`, Phase 0 `95`-req baseline | Arithmetic (`1 - 2/60`, `1 - 1/60`) | `CALCULATED` | **High** | Pre-DB-aggregation estimate (`Opt C/F` reduces `95` further!). |
| **`BL-074`** | Projected heartbeat request reduction (`H6`, `REQ-OPT-003`) | **`100%`** (`60` req/hr/healthy tab & `20` `400`/hr/stale tab → **`0`**) | % | `presence-provider.tsx`, CSV | Exact `100%` removal | `CALCULATED` (`MEASURED` baseline) | **High** | Confirm `0` `/api/auth/heartbeat` & `0` `PATCH profiles` in production logs. |

---

## 42. Consolidated Findings Register

| ID | Sev | Title | Exact Files & Lines | Tables / Channels | Existing → Expected Behavior | Evidence | Root Cause | Security / Resource / PWA Impact | Rec. Resolution & Risk | Dependencies |
|---|---|---|---|---|---|---|---|---|---|---|
| **`RLS-001`** | **P0** | Wide-Open `USING(true)` Write/Read RLS Policies in Migrations | `20261023100000_needle_daily_entry_v1.sql` (`ALL TO authenticated`) | `needle_daily_sheets`, `needle_*_transactions` (`3`), `needle_bnr_records` | Any authenticated JWT can mutate/read all floors/categories via PostgREST → Deny direct client writes & restrict reads to authorized floor/category scope | `STATIC TRACE` (Migration; live `pg_policies` unavailable) | Created broad `authenticated_write_*` policies alongside Server Actions | **Confid./Integrity (`P0`)**: Cross-floor/category bypass & Realtime payload leak (`REALTIME-003`) | Verify live `pg_policies` (`Sec 44`), then `REVOKE INSERT/UPDATE/DELETE` & restrict `SELECT` (`Low-Med` risk if tested w/ Realtime!) | Must verify Realtime fallback/auth before restricting tx `SELECT` |
| **`RPC-SEC-001`** | **P0** | `SECURITY DEFINER` Transfer RPCs Exposed to `authenticated` | `20261023100000:411`, `20261111000000:192,298,407,675` | Transfer RPCs (`5`) | Direct `/rpc/*` calls bypass permission & accept caller `p_actor_id` → `REVOKE EXECUTE FROM PUBLIC, anon, authenticated; GRANT TO service_role` | `STATIC TRACE` (Migration) | `GRANT TO authenticated` (`1023`) & omitted `REVOKE` (`1111`) | **Integrity/Authz (`P0`)**: Direct unauthorized floor transfer / edit / delete | `REVOKE FROM PUBLIC, authenticated` (`Very Low` risk — TS uses `getAdminClient()`) | None |
| **`AUTH-002`** | **P1** | Recurring `180s` `POST /auth/v1/token` `400` Loop | `presence-provider.tsx:41-48`, `middleware.ts:51-58` | `auth/v1/token`, `/api/auth/heartbeat` | Dead tab polls heartbeat every `180s` → Edge `400` → silent `307` → infinite loop → Stop heartbeat + return `401` on `/api/*` & handle redirects cleanly | `MEASURED` (`7×` in CSV every `180s` at `:30s` Edge) | No `res.ok`/`res.redirected` check; Edge `307` on API | **Resources (`20` `400`s/hr/stale tab) & Session UX** | Remove heartbeat (`H6`) + harden API/fetch `401` handling (`Low`) | Phase 0C `H6` |
| **`AUTH-004`** | **P1** | Missing Active-Account Check on `6` `/api/reports/*` Routes | `src/app/api/reports/*/route.ts` | `profiles` / Excel exports | Uses `getCurrentUserFull()` (skips `account_state !== 'active'`) → Switch all `6` routes to `getActiveApiActor()` | `STATIC TRACE` | Forgot `getActiveApiActor()` migration on report routes | **Authz (`P1`)**: Disabled/pending user with active JWT not blocked consistently | Replace with `getActiveApiActor()` (`Very Low`) | None |
| **`RBAC-002`** | **P1** | Category Permission Bypass in `2` Bulk Excel APIs & `2` Req-No Actions | `regular-daily-stock-excel/route.ts:62-81`, `regular-monthly-stock-excel/route.ts:73-92`, `daily-entry.ts:997,1073` | Transactions & `needle_daily_sheets` | Accepts arbitrary `?categories=` / omits `canAccessCategory()` → Filter categories per permission everywhere | `STATIC TRACE` | Single top-level OR check + omitted check | **Confid./Integrity (`P1`)**: User w/ `RUNNING` can export/edit `NEW`/`IDLE` | Filter requested categories via `canView*` / `canAccessCategory()` (`Very Low`) | Commit `8af0e3f` pattern |
| **`RLS-002`** | **P1** | Permissive `SELECT USING (true)` on `audit_logs` | `20241001000005_audit.sql` | `audit_logs`, `needle_floor_transfer_history` | Any employee can `SELECT audit_logs` via PostgREST → Restrict to `service_role` only (`audit/page.tsx` already uses `getAdminClient()`) | `STATIC TRACE` (Migration) | `authenticated_select_audit_logs USING (true)` | **Confid. (`P1`)**: Exposes admin audit metadata | Verify live `pg_policies` + drop policy (`Very Low`) | None |
| **`HEARTBEAT-001` & `PRESENCE-001` & `RENDER-001`** | **P1** | Unnecessary `180s` Heartbeat + `'erp-presence'` WS Churn (`[user]` dep) | `presence-provider.tsx`, `lib/presence/index.ts`, `heartbeat/route.ts`, `header.tsx:116`, `app-shell.tsx:21` | `profiles.last_seen_at`, `'erp-presence'` | Updates unused `last_seen_at`, breaks `header.tsx:116` (`'live'`), & recreates WS on `[user]` → Complete removal (`H6`) | `MEASURED` (`12` PATCH, `24` auth hits in CSV) + `STATIC TRACE` | Legacy presence requirement now retired (`REQ-OPT-003`) | **Resources:** `-60 req/hr/tab`, stops `profiles` RT WAL amplification (`REALTIME-001`) | Execute `H6` removal keeping `last_seen_at` column (`Low`) | Owner approval of `H6` UI edits |
| **`REALTIME-001 / 002` & `POLL-001`** | **P0/P1** | Unfiltered Dashboard & Display Realtime Full Reloads + `60s` Display Poll | `use-dashboard-realtime.ts`, `use-digital-display-realtime.ts`, `DisplayRotation.tsx:220-286` | `needle_*`, `profiles`, `roles`, `designations`, `system_settings` | Any floor edit or disconnect triggers 88–95 req full reload; Display polls every `60s` (`5,700/hr`) → Remove full-reload RT triggers & use `60m`/`30m` polling (`REQ-OPT-002`) | `MEASURED` (CSV) + `STATIC TRACE` | Designed for near-instant wallboards (`REQ-OPT-002` lowers target) | **Resources (`P0`)**: Biggest driver of `1.352 GB` Log Ingestion (>135%) | Remove unfiltered RT + adjust default intervals (`Low`) | Owner approval of `60m`/`30m` |
| **`AUTH-001` & `RBAC-001`** | **P1** | Duplicate `getUser()` (Edge + Node) & Double `profiles`/`floors` Queries | `middleware.ts:51`, `auth/index.ts:14,27,49`, `permissions/index.ts:14`, `daily-entry.ts:99` | `auth/v1/user`, `profiles`, `floors` | Doubles auth calls & re-reads `profiles`/`floors` in same Node request → Consolidate Node `ActorContext` + evaluate `getClaims()` at Edge | `MEASURED` (`83` in CSV) + `STATIC TRACE` | Separate Edge/Node contexts + non-unified helpers | **Resources (`P1`)**: ~`20–35%` avoidable Auth/RBAC traffic | Consolidate `ActorContext` (`Low`), evaluate Edge `getClaims()` (`Low-Med`) | ES256 JWKS live (`Phase 0`) |
| **`CACHE-SEC-001` & `PWA-SEC-001`** | **P1** | Unpartitioned IndexedDB Caches + Unused `clearStaleMasterCacheForUser` on Logout | `daily-entry-db.ts` (`7` shared stores, `line 2191`), `actions/auth.ts:136` | IndexedDB `v5`, browser caches | Prior user's floor assignments, baselines, movements, snapshots persist across logout/login → Partition IDB by `userId` & quarantine `pending_queue` (`Phase 0A/0B`) | `STATIC TRACE` | Multi-store design didn't key read caches by `userId`; logout server-only | **Confid./PWA (`P1`)**: Cross-user data leakage on shared PCs | User-key IDB v6 + safe logout hook + strict SW rules (`Med`) | `Phase 0A` / `Phase 0B` |
| **`SESSION-001` & `SYNC-001` & `RENDER-002`** | **P1** | Unhandled `307` on Background Sync & Overlapping Reconnect Drains | `daily-entry-shell.tsx:311-334,1034`, `DisplayRotation.tsx:179` | `batchSyncDailyEntryAction`, `/api/*` | Expired session redirects API/actions to `/login` HTML instead of `401` pause; overlapping triggers fire redundant syncs → Dedicated `401` JSON on API + queue auth pause | `STATIC TRACE` | Middleware redirects all routes indiscriminately (`line 54`) | **Integrity/PWA (`P1`)**: Sync hangs / loops offline | Fix Middleware API `401` + queue auth gate (`Low-Med`) | Ties to `Phase 0D` `ERROR-001` |
| **`PRIV-001`** | **P2** | Internal Report/Display Services Fall Back to Site Admin Mock Without Caller Auth | `daily-report-service.ts:138,354`, `monthly-report-service.ts:160` | All report tables | Passing no `actor` assumes `{ isSiteAdmin: true }` → Require explicit verified `CurrentUser` parameter | `STATIC TRACE` | Defensive fallback for background script use | **Authz (`P2`)**: Future caller mistake leaks all floors | Enforce required verified `actor` (`Very Low`) | None |

---

## 43. Proposed Implementation Roadmap — Recommendations Only

*(Requires Explicit User Approval Before Execution — Ordered by Risk & Dependency)*

| Task Group | Findings Addressed | Files Expected to Change | DB / Migration Impact | Resource Savings | Regression Risk & Verification |
|---|---|---|---|---|---|
| **S1: Immediate Security & Authz Fixes** *(Highest Priority alongside Phase 1A/1B)* | `AUTH-004`, `RBAC-002`, `PRIV-001`, plus verified `RLS-001`, `RLS-002`, `RPC-SEC-001` | `src/app/api/reports/*/route.ts`, `src/app/actions/daily-entry.ts` (`997,1073`), `src/lib/reports/*-service.ts`, plus targeted **DB RLS/RPC migration** (after `pg_policies` check!) | Narrow `authenticated` RLS & `REVOKE EXECUTE` on `transfer`/`edit`/`delete` RPCs (`service_role` only) | Neutral HTTP (`100%` defense-in-depth closure) | **Low** (verify Daily Entry Realtime `postgres_changes` auth policy before tightening tx `SELECT` RLS!). Run `SEC-RBAC-*`, `SEC-RLS-*`. |
| **S2: Complete Heartbeat & Presence Removal (`H6`)** | `HEARTBEAT-001`, `PRESENCE-001`, `RENDER-001`, `REALTIME-001`, `AUTH-002` (180s loop) | `app-shell.tsx`, `presence-provider.tsx`, `lib/presence/index.ts`, `api/auth/heartbeat/route.ts`, `lib/auth/index.ts` (`updateLastSeen`), `header.tsx`, `employee-table.tsx`, `employee-detail-client.tsx` | **None** (`profiles.last_seen_at` column preserved!) | **Eliminates `60 req/hr/tab` + `100%` of `PATCH profiles` + `'erp-presence'` WS + `180s` `400` loop** | **Very Low** (`REQ-OPT-003` explicitly drops live presence). Run `SEC-HB-*`. |
| **S3: Reduce Dashboard & Display Refresh (`REQ-OPT-002`)** | `REALTIME-002`, `POLL-001`, `AUTH-002` (`401` masking) | `use-dashboard-realtime.ts`, `dashboard-client.tsx`, `use-digital-display-realtime.ts`, `DisplayRotation.tsx`, `display-settings.ts`, `middleware.ts` (`/api/*` `401` JSON) | Update/default `digital_display.refresh_interval` (`1800s` / `30m`) if approved | **Display polling `-96.7%` to `-98.3%`** (`5,700 → 190/95` req/hr/TV) + eliminates all Dashboard/Display full-reload RT bursts! | **Low** (keep `1s` slide rotation, `BroadcastChannel`, & manual refresh). Run `SEC-HB-*` + isolated TV test. |
| **S4: Consolidate Node `ActorContext` & Evaluate Edge `getClaims()`** | `AUTH-001`, `RBAC-001`, `CACHE-001` | `lib/auth/index.ts`, `lib/permissions/index.ts`, `actions/daily-entry.ts` (`getAuthorizedContextAction`), `middleware.ts` | **None** | Removes `~2` duplicate DB reads/req + Edge `/auth/v1/user` network calls (`~50%` auth reduction) | **Low** (`ActorContext`) / **Med** (`getClaims()` edge JWKS test). Run `SEC-AUTH-*`. |
| **S5: PWA Security Foundation (`Phase 0A/0B` Execution)** | `CACHE-SEC-001`, `PWA-SEC-001`, `SESSION-001`, `SYNC-001`, `REQ-OPT-001` checkpoints | `lib/offline/daily-entry-db.ts` (`v6` per-user isolation), `actions/auth.ts` + client logout wrapper, `daily-entry-shell.tsx`, future `sw.ts` | Future checkpoint tables/RPCs (`Phase 0B`) | Enables `10–20 KBps` local-first PWA securely | **Med–High** (staged in Phase 0A/0B + `SEC-PWA-*`). |

---

## 44. Missing Evidence and Manual Verification Guide

Because `pg_policies`, `pg_publication_tables`, `information_schema.routine_privileges`, `auth.sessions`, and internal Auth error strings cannot be inspected via PostgREST REST or the edge CSV alone, run these **100% read-only `SELECT` queries** in Supabase Dashboard → SQL Editor before executing **Task Group S1**:

```sql
-- 1. Live RLS Status & Policies Across All Public Tables (Verify RLS-001 & RLS-002)
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls,
       CASE c.relreplident WHEN 'f' THEN 'FULL' WHEN 'd' THEN 'DEFAULT' ELSE c.relreplident::text END AS replica_identity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 2. Live Table Grants for authenticated / anon Roles
SELECT table_schema, table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_schema, table_name, grantee
ORDER BY table_name, grantee;

-- 3. Live RPC Security Mode (DEFINER vs INVOKER) & Execute Grants (Verify RPC-SEC-001)
SELECT p.proname AS function_name,
       CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END AS security_mode,
       p.proconfig AS function_config,
       COALESCE(string_agg(rp.grantee || ':' || rp.privilege_type, ', '), 'NONE') AS non_service_grants
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
LEFT JOIN information_schema.routine_privileges rp
  ON rp.routine_schema = n.nspname AND rp.routine_name = p.proname
  AND rp.grantee IN ('PUBLIC', 'anon', 'authenticated')
WHERE n.nspname = 'public'
GROUP BY p.proname, p.prosecdef, p.proconfig
ORDER BY p.proname;

-- 4. Live Supabase Realtime Publication Membership (Verify profiles/tx tables)
SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
```

*(Also inspect **Supabase Dashboard → Logs → Auth Logs** filtered to `status:400` and `/token` to confirm exact error code (`invalid_grant` / `refresh_token_not_found` / `Already Used`) for the `AUTH-002` `400` stream.)*

---

## 45. Phase 0C Completion Assessment

**Status: `COMPLETE WITH LIMITATIONS`**

Codebase authentication, RBAC, commit `4ad65e7`→`8af0e3f` history, heartbeat/presence dependencies (`100%` of callers), Realtime hooks/channels, client factories, IndexedDB `12`-store isolation, avatar/report API routes, installed `@supabase/supabase-js@2.118.0` `getClaims()` availability, and forensic CSV `AUTH-002`/`/auth/v1/user` correlation are completely audited. Live `pg_policies`, `table_privileges`, `pg_proc` grants, `pg_publication_tables`, and Auth log JSON bodies remain unverified via PostgREST and are documented in Section 44.

---

## 46. Dependencies for Phase 0A and Phase 0B

- **For Phase 0A (PWA Feasibility & Local Hardware):**
  - Adopt `S5` IndexedDB per-user partitioning (`mcd_erp_daily_entry_v2` or `user_id` keys across all 12 stores), explicit Service Worker security table (`Section 34`), and owner decision on Offline Authorization Grace Window (`12–24h` candidate) & shared-device logout quarantine UX.
- **For Phase 0B (Unified Server & Device Caching Architecture):**
  - Rely on **Architecture E (Hybrid)**: remove heartbeat (`H6`) & Dashboard/Display Realtime full-reloads (`S3`), implement consolidated `ActorContext` (`S4`), and enforce `REQ-OPT-001` server-authorized `floor_id` + `category` checkpoint keys with full downstream invalidation on historical edits/transfers.

---

## 47. Repository Integrity Verification

| Check | Pre-Audit State | Post-Audit Verified State |
|---|---|---|
| Git Branch | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** |
| Git HEAD Commit | `eac72e4` | **Unchanged** |
| Modified Tracked Source/Config/Migration Files | `0` | **`0`** |
| Existing Reports in `site-reports/` | Unmodified | **Unmodified** |
| Production DB / RLS / Realtime / Auth / Heartbeat | Unmodified | **Unmodified (`0` remote Phase 0C calls; `0` writes)** |
| Only Permitted New File | — | `site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md` |

---

## 48. Implementation Approval Status

- **IMPLEMENTATION STATUS:** NOT STARTED
- **SOURCE CODE MODIFICATIONS:** NONE
- **DATABASE / RLS / REALTIME / AUTH / HEARTBEAT MODIFICATIONS:** NONE
- **PWA IMPLEMENTATION:** NOT STARTED
- **STATUS:** Awaiting explicit user review and approval of Phase 0C findings (and owner policy selections on `H6`, `60m`/`30m` intervals, live RLS verification, and offline auth grace window) before proceeding to **Phase 0A**, **Phase 0B**, or implementation.
