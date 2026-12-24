# POST-PHASE 7 — SUPABASE REQUEST OPTIMIZATION VERIFICATION & INVESTIGATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Scope:** Strictly Audit-Only Post-Phase 7 Investigation (Zero Code, Test, DB, or Deployment Changes)  
**Investigation Date (Asia/Dhaka):** 2026-12-22 21:18 +06:00  
**Local Repository Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `ad9585b` (with uncommitted Phase 7 working-tree modifications)  
**Production Deployment Version:** **Unverified.**

---

## 1. Executive Summary

Independent analysis of the supplied [`site-reports/supabase_logs (1).csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs%20(1).csv) log export (`48` rows; `40` application edge requests over `55.2s`, including `5` repeated auth/profile/permission/floor sequences within `24.3s`) alongside direct source and Next.js runtime inspection confirms three concrete findings:

1. **Duplicate `node` `auth/v1/user` Calls Come from Non-RSC Server Actions (`3` confirmed duplicate auth calls):** In Next.js 15 Server Actions (`requestStore.phase = 'action'`), [`executeActionAndPrepareForRender`](file:///e:/PROJECT/htdocs/mcdERP/node_modules/next/dist/server/app-render/action-handler.js#L866-L871) runs without React's per-render `cache()` store. Consequently, `getCurrentUserFull()` calls `getCurrentUser()` and then calls `getCurrentProfile()`, which calls `getCurrentUser()` **a second time sequentially** (`181–534 ms` apart in Groups 3, 4, and 5).
2. **Client-Side Redundant Initialization on Daily Entry:** [`DailyEntryShell`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L244-L273) unconditionally executes **two** browser-initiated Server Actions on mount—first `getAuthorizedContextAction()` (Group 4, duplicating SSR context already passed by [`NeedleDailyEntryPage`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/needle/daily-entry/page.tsx#L22-L49)) and then `getAuthorizedNeedleMasterCacheAction()` (Group 5, uniquely fingerprinted by its `5` trailing catalog/assignment queries)—generating `19` Supabase HTTP requests across those two actions alone.
3. **Every Sequence Performs Two `floors` Queries (`5 × 2 = 10`):** `getCurrentProfile()` queries assigned floors (`floors?id=in.(...)`), and `getAuthorizedContextAction()` / `getAuthorizedNeedleMasterCacheAction()` separately queries `floors?active=eq.true` via `getAdminClient()`, even on Dashboard and Report pages that discard `allActiveFloors`. Meanwhile, `Next.js Middleware` `auth/v1/user` (`6`) and `1x` per-request `profiles`/`permissions` lookups remain necessary security controls, and all **`27` legacy `.cjs` test failures are confirmed pre-existing at `ad9585b`** (missing `@/lib/supabase/pagination` VM mock only).

---

## 2. Log File Verification

- **Located File:** [`site-reports/supabase_logs (1).csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs%20(1).csv) (`16,493` bytes; LastWriteTime `2026-12-21 23:33:04 +06:00`).
- **Schema & Integrity:** `49` lines (`1` header + `48` unique UUID rows, `0` duplicates).
- **Preliminary Count Verification:** Matches preliminary counts for `/auth/v1/user` (`14`), `/rest/v1/profiles` (`5`), `/rest/v1/permissions` (`5`), and `/rest/v1/floors` (`10`). Refines "Other application requests" from `5` to **`6`** (`5` needle catalog/assignment REST calls + `1` `/realtime/v1/websocket` upgrade = **`40` application edge requests**, plus **`3`** Supabase management-API infrastructure checks and **`5`** Postgres log rows = **`48` total rows**).

---

## 3. Actual Log Time Window

| Scope | Start (UTC) | End (UTC) | Start (Asia/Dhaka) | End (Asia/Dhaka) | Duration |
|---|---|---|---|---|---|
| **All CSV Rows (`48`)** | `2026-12-21T17:27:42.202Z` | `2026-12-21T17:29:45.995Z` | `23:27:42.202` | `23:29:45.995` | `123.793s` (`2.06m`) |
| **Application Edge (`40`)** | `2026-12-21T17:28:50.757Z` | `2026-12-21T17:29:45.995Z` | `23:28:50.757` | `23:29:45.995` | `55.238s` (`0.92m`) |
| **5 Repeated Clusters (`37` app rows)** | `2026-12-21T17:29:21.671Z` | `2026-12-21T17:29:45.995Z` | `23:29:21.671` | `23:29:45.995` | `24.324s` (`0.41m`) |

---

## 4. Request Breakdown by Endpoint

| Category / Pathname | Count | Status(es) | Client / Origin (`event_message` / `auth_user`) |
|---|---:|---|---|
| `/auth/v1/user` (`Next.js Middleware`) | 6 | `200` | Edge Middleware (`auth_user = 1191cad5...`) |
| `/auth/v1/user` (`node`) | 8 | `200` | Next.js SSR / Server Actions (`auth_user = 1191cad5...`) |
| `/rest/v1/profiles` | 5 | `200` | `node`, `select=*,designations...,roles...,floors...` (`auth_user = 1191cad5...`) |
| `/rest/v1/floors` (user assigned) | 5 | `200` | `node`, `select=id,name,code&id=in.(e86f075f...)` (`auth_user = 1191cad5...`) |
| `/rest/v1/floors` (all active) | 5 | `200` | `node`, `select=id,code,name,description,active,sort_order&active=eq.true` (`auth_user = null` service role) |
| `/rest/v1/permissions` | 5 | `200` | `node`, `select=key` (Site Admin role path; `auth_user = 1191cad5...`) |
| `/rest/v1/normal_needle_floor_assignments` | 2 | `200` | `node` (`offset=0&limit=500`, `offset=500&limit=500`) |
| `/rest/v1/normal_needle_items` | 1 | `200` | `node` (`active=eq.true`) |
| `/rest/v1/idle_needle_floor_assignments` | 1 | `200` | `node` (`offset=0&limit=500`) |
| `/rest/v1/idle_needle_items` | 1 | `200` | `node` (`active=eq.true`) |
| `/realtime/v1/websocket` | 1 | `101` | Browser Chrome (`Realtime` / `PresenceProvider`) |
| **Application Edge Subtotal** | **40** | `39×200, 1×101` | **All application HTTP/WS requests (`0` errors)** |
| `@supabase-infra/mgmt-api` (`/admin/v1/network-bans/retrieve`, `/rest-admin/v1/ready`, `/auth/v1/health`) | 3 | `200` | Supabase platform health/admin checks (exclude from app totals) |
| `<postgres>` internal logs (`8006`, `08P01`, `0`) | 5 | `0 / 08P01 / 8006` | Connection resets & Realtime replication slot messages |
| **Total CSV Rows** | **48** | — | — |

---

## 5. Repeated Request Group Analysis

All five `profiles -> floors(assigned) -> permissions -> floors(active)` groups share a single authenticated user (`1191cad5...`, Site Admin role with `1` assigned floor `e86f075f...` and `16` active facility floors queried downstream). Groups 2–5 are preceded by a `Next.js Middleware` `/auth/v1/user` call (`2` standalone Middleware checks also occurred earlier at `17:28:50.757Z` and `17:28:52.593Z`, consistent with redirect/route entry checks such as `/`).

| Group (UTC Window) | Sequence Signature | Trigger & Navigation Assessment | Same HTTP Request? | Auth Needed? | Duplicate Profile / Perm / Floors / Auth? | Safely Eliminable? |
|---|---|---|---|---|---|---|
| **G1** (`17:29:21.671–25.442Z`, `5` reqs) | `1× node auth` → `profiles` → `floors(in)` → `permissions` → `floors(active)` *(+WS upgrade 2.4s later)* | **Best supported:** Initial SSR protected page load (e.g., `/dashboard` or report/entry page calling `getAuthorizedContextAction(user)`). **Navigation: Verified/Possible** | **Yes** (`React.cache()` hit kept `node auth` to `1`) | **Yes** (`1×` auth/profile/perm) | Profile `1×`, Perm `1×`, Auth `1×`; **`floors` `2×`** (`assigned` + `all active`) | Partially (`floors` `2× -> 1×` on non-transfer pages) |
| **G2** (`17:29:30.277–33.912Z`, `6` reqs) | `MW auth` → `1× node auth` → `profiles` → `floors(in)` → `permissions` → `floors(active)` | **Best supported:** Subsequent SSR navigation (e.g., `/needle/daily-entry` or report route calling `getAuthorized*ContextAction(user)`). **Navigation: Possible** | **Yes** (`React.cache()` kept `node auth` to `1`) | **Yes** (`1×` auth/profile/perm) | Profile `1×`, Perm `1×`, Auth `1×`; **`floors` `2×`** | Partially (`floors` `2× -> 1×` if non-transfer) |
| **G3** (`17:29:34.602–36.117Z`, `7` reqs) | `MW auth` → **`2× node auth (+191ms)`** → `profiles` → `floors(in)` → `permissions` → `floors(active)` | **Best supported:** Standalone **Server Action** (`requestStore.phase = 'action'`, e.g. `getAuthorizedContextAction()` from StrictMode double-mount or client action). Route unverified without Vercel logs | **Yes** (within 1 Server Action POST) | Action auth needed **if** distinct client call; `2nd node auth` is **No** | **`node auth` `2×` (bug)**; **`floors` `2×`** | **Yes** (`2nd node auth`; whole call if redundant StrictMode/client init) |
| **G4** (`17:29:36.401–38.422Z`, `7` reqs) | `MW auth` → **`2× node auth (+181ms)`** → `profiles` → `floors(in)` → `permissions` → `floors(active)` | **Strongly supported:** Client Server Action `getAuthorizedContextAction()` from `DailyEntryShell.tsx:245`, firing `1.5s` before `G5`. **Navigation: Triggered by page mount** | **Yes** (within 1 Server Action POST) | **No** — SSR `NeedleDailyEntryPage` already resolved & passed context! | Entire group duplicates SSR context + **`node auth` `2×`** + **`floors` `2×`** | **Yes** (pass `initialAllActiveFloors` from SSR & skip mount action) |
| **G5** (`17:29:39.971–45.995Z`, `12` reqs) | `MW auth` → **`2× node auth (+534ms)`** → `profiles` → `floors(in)` → `permissions` → `floors(active)` → `normal/idle` assignments & items (`5`) | **Verified (`100%` exact table sequence):** [`getAuthorizedNeedleMasterCacheAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L219-L260) called by `DailyEntryShell.tsx:267` after `G4` | **Yes** (within 1 Server Action POST) | Background catalog sync only | **`node auth` `2×`**; re-authenticates & re-fetches `floors` immediately after G4 | **`node auth` `2×` -> `1×`: Yes**; whole action skippable when IndexedDB catalog is fresh |

---

## 6. Authentication Request Source Tracing (`14` `auth/v1/user`)

1. **`Next.js Middleware` (`6` requests):** Originating in [`src/middleware.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L51) (`await supabase.auth.getUser()`) once per non-public page load or Server Action `POST` (`2` standalone checks at `17:28:50Z`/`52Z` + `4` paired with Groups 2–5).
2. **`node` SSR (`2` requests in G1 & G2):** Originating in [`getCurrentUser()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L15-L19). Because Next.js App Router activates `React.cache()` during RSC rendering, `getCurrentUserFull()` (`line 70`) and `getCurrentProfile()` (`line 26`) share a single `getCurrentUser()` call.
3. **`node` Server Actions (`6` requests across G3, G4, G5 = `3 × 2`):** In [`action-handler.js`](file:///e:/PROJECT/htdocs/mcdERP/node_modules/next/dist/server/app-render/action-handler.js#L866-L871), Server Actions run in `workUnitAsyncStorage.run(requestStore, ...)` (`phase = 'action'`) without React's RSC `cache()` store. Thus [`getCurrentUserFull()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L69-L75) calls `getCurrentUser()` (`#1`), then calls `getCurrentProfile()`, which ignores the already-resolved `user` and calls `getCurrentUser()` **again** (`#2`). Verified: **no** heartbeat calls (`/api/auth/heartbeat` would execute `PATCH /rest/v1/profiles`) occurred in this CSV window.

---

## 7. Profile & Permission Query Tracing (`5` `profiles`, `5` `permissions`)

- **`profiles` (`5` requests, `1` per group):** Every group queried `profiles?select=*,designations...,roles...,floors...&id=eq.1191cad5...` **strictly once** inside `getCurrentProfile()` ([`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L30-L39)). **Zero** duplicate `profiles?select=role_id,deleted_at,roles(...)` queries occurred.
- **`permissions` (`5` requests, `1` per group):** User `1191cad5...` holds the active system `Site Admin` role (`roles.is_system = true, name = 'Site Admin'`), so [`resolvePermissionsFromProfileData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L44-L48) executed `GET /rest/v1/permissions?select=key` once per HTTP request (`0` `role_permissions` queries, `0` repeated `hasPermission()` lookups).
- **Repeated across groups:** Because G1–G5 are **5 separate HTTP requests** (`2` SSR renders + `3` Server Actions), and React `cache()` does not cross HTTP boundaries, each separate HTTP request independently re-verified `profiles` and `permissions`—which is **required** for immediate revocation unless an uncached redundant client Server Action (`G3`/`G4`) is eliminated.

---

## 8. Floor Query Tracing (`10` `floors` = `5 + 5`)

Every group made **two** separate `floors` queries:
1. **`floors?select=id,name,code&id=in.(e86f075f...)` (`5` calls, user JWT):** Executed unconditionally inside [`getCurrentProfile()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L50-L57) whenever `floor_ids`/`floor_id` is populated, even though `profiles` already joined `floors:floor_id(id,name,code)` and many callers either do not use `assigned_floors` or immediately query all active floors next.
2. **`floors?select=id,code,name,description,active,sort_order&active=eq.true` (`5` calls, service role):** Executed inside `getAuthorizedContextAction()` ([`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L173-L177)) and `getAuthorizedNeedleMasterCacheAction()` ([`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L226-L230)), even though:
   - `DashboardPage`, `ReportStudioRegularPage`, `getAuthorizedDailyReportContextAction()`, and `getAuthorizedMonthlyReportContextAction()` **never read `allActiveFloors`**; and
   - `NeedleDailyEntryPage` (`SSR`) ALREADY resolved `floors` + `allActiveFloors`, yet `DailyEntryShell` re-called `getAuthorizedContextAction()` (`G4`) and `getAuthorizedNeedleMasterCacheAction()` (`G5`) separately.

---

## 9. Legitimate Versus Unnecessary Requests (`40` App Edge Requests)

| Classification | Count | Breakdown |
|---|---:|---|
| **Necessary** | **14–19** | `6` Middleware `/auth/v1/user` checks (minus `1` if G4 eliminated, `2` if G3+G4 eliminated); `1×` server auth/profile/permissions/floors per *legitimate* SSR/action request; `1` WebSocket `101`; `5` catalog reads (if IndexedDB warm-up needed) |
| **Duplicate (Confirmed Code Redundancy)** | **10** | **`3`** duplicate sequential `node /auth/v1/user` inside Server Actions (G3, G4, G5) + **`7`** requests from redundant browser-side `getAuthorizedContextAction()` in `DailyEntryShell` (G4) when SSR already loaded context |
| **Optimizable (Secondary Redundancy)** | **5–12** | Up to **`5`** extra `floors` queries (consolidating `getCurrentProfile` `assigned_floors` vs `getAuthorizedContextAction`), plus **`7–12`** if `G3` (`2nd` context/mount call) or fresh IndexedDB `getAuthorizedNeedleMasterCacheAction` (`G5`) is skipped when already cached locally |

---

## 10. Current Deployment & Version Verification

- **Repository Branch / HEAD:** `implement-1.00-PWA-switching-supabase-optimization` @ `ad9585b`.
- **Phase 7 State:** Implemented in uncommitted working tree (reports completed `2026-12-21 23:22 +06:00`; `0` Phase 7 commits or pushes). Local `.vercel` metadata is absent (`False`), and `supabase_logs (1).csv` contains no deployment SHA or Vercel host/request header.
- **CSV Evidence Observation:** All `5` sequences (`23:29:21–45 +06:00`, shortly after Phase 7 completed) executed `1` `profiles` query instead of the `2` `profiles` queries present in committed `ad9585b` (`getCurrentUserFull()` -> `getCurrentProfile()` + `getUserPermissions()`), which matches Phase 7 behavior (likely local `next start`, preview, or uncommitted test environment against hosted Supabase).
- **Mandatory Determination:** **Production deployment version: Unverified.**

---

## 11. Comparison With Previous Baseline

| Metric | Phase 0.1 (`supabase_logs.csv`, `2026-12-15`) | Post-Phase 7 (`supabase_logs (1).csv`, `2026-12-21`) | Scope Caveat |
|---|---:|---:|---|
| Window duration | `20.11 min` (`945` app edge reqs) | `0.92 min` app edge / `2.06 min` total (`40` app edge reqs) | **Completely different durations & workloads** (Phase 0.1 dominated by TV Display 60s refresh + active shifts) |
| Rate (App Edge req/min) | `47.00 req/min` | `43.45 req/min` (over `55.2s` active burst) | Burst navigation window — **do not extrapolate to daily volume or claim % reduction** |
| HTTP `400` errors | `12` (`SCHEMA-001`, `AUTH-002`) | **`0`** (`39× 200`, `1× 101`) | Clean error-free window |
| Duplicate `profiles` inside `getCurrentUserFull` | Present in `ad9585b` (`2× profiles` per auth) | **`0` observed** (`1× profiles` per sequence) | Consistent with Phase 7; deployed commit remains unverified |

---

## 12. Phase 7 Optimization Effectiveness

- **Verified Effective (within RSC & Server):** `getCurrentUserFull()` no longer executes a second `profiles` query via `getUserPermissions()`, and `report-studio/regular`, `dashboard`, `employees`, `roles`, actions, and API routes no longer fire `hasPermission()` fan-outs after `actor` is loaded (`0` redundant `/rest/v1/role_permissions` or extra `/rest/v1/permissions` queries). Within SSR renders (G1, G2), `React.cache()` kept `node /auth/v1/user` at `1×`.
- **Remaining Gaps Revealed by This Audit:**
  1. Phase 7 relied on `React.cache()` inside `getCurrentUserFull()` -> `getCurrentProfile()` -> `getCurrentUser()`, which **does not deduplicate inside Next.js Server Actions** (`G3`, `G4`, `G5` each ran `node /auth/v1/user` **twice**).
  2. `DailyEntryShell` still fires a redundant client Server Action `getAuthorizedContextAction()` on mount (`G4`) instead of using SSR-passed context + `initialAllActiveFloors`.
  3. `getCurrentProfile()` and `getAuthorizedContextAction()` still issue separate `floors` queries per request (`2×` per group).

---

## 13. Investigation of the 27 Legacy Test Failures

Tested in an isolated detached Git worktree checked out at the Phase 7 base commit **`ad9585b`** (`NODE_PATH` pointing to workspace `node_modules`, zero modifications to workspace):

| Suite | Outcome on Working Tree | Outcome at Base Commit `ad9585b` | Root Cause & Scope |
|---|---:|---:|---|
| `tests/category-permission-authorization.test.cjs` | `8/8 failed` | **`8/8 failed`** (identical) | `vm.runInNewContext` mock map omits `'@/lib/supabase/pagination'` (added to `src/app/actions/daily-entry.ts` & `src/app/actions/reports.ts` in Phase 1D) |
| `tests/daily-entry-actions.test.cjs` | `10/10 failed` | **`10/10 failed`** (identical) | `vm.runInNewContext` mock map omits `'@/lib/supabase/pagination'` |
| `tests/needle-actions.test.cjs` | `9/9 failed` | **`9/9 failed`** (identical) | `vm.runInNewContext` mock map omits `'@/lib/supabase/pagination'` (only stubs `@/lib/supabase/admin`, `@/lib/auth`, `@/lib/permissions`, `@/lib/audit`, `@/lib/validation/schemas`) |
| **Total** | **27/27 failed** | **27/27 failed** | **Confirmed 100% pre-existing at `ad9585b`**; test-mock harness issue only; zero impact on runtime app behavior |

**Smallest Safe Correction (deferred until approved):** Add `'@/lib/supabase/pagination': { fetchAllRowsPaginated: async (buildQuery, pageSize = 500) => { ...range(from, from + pageSize - 1) loop... } }` (or transpile `src/lib/supabase/pagination.ts`) to the local `deps` mock objects inside those three `.cjs` files without weakening any assertion.

---

## 14. Security Considerations

All recommended fixes preserve every authentication, authorization, and database boundary:
- `src/middleware.ts` continues validating every matched request with `supabase.auth.getUser()`.
- Passing an already-resolved `User` from `getCurrentUserFull()` to `getCurrentProfile(existingUser)` happens strictly **within the same single HTTP request invocation** (`0` cross-request state, `0` global caches).
- Skipping the redundant client-side `getAuthorizedContextAction()` on initial `DailyEntryShell` mount relies solely on data resolved **by authenticated SSR `NeedleDailyEntryPage`**; all mutations (`saveDailyEntryCellAction`, `batchSyncDailyEntryAction`, `transferFloorStockAction`, requisition updates) continue validating `requireActiveAccount()`, floor access, and category permissions server-side.
- `getCurrentProfile()` still validates `deleted_at`, `account_state === 'active'`, `roles.active`, and `Site Admin` strictly per request, preserving immediate revocation.

---

## 15. Prioritized Correction Recommendations

| Priority | Classification | Affected File / Function | Why Request Occurs & Why Unnecessary | Minimal Proposed Change | Expected Savings | Security Impact & Risk |
|---|---|---|---|---|---|---|
| **P1** | **Duplicate** | [`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L25-L75): `getCurrentUserFull()` & `getCurrentProfile()` | Next.js Server Actions (`phase = 'action'`) do not activate `React.cache()`, so `getCurrentProfile()` re-calls `getCurrentUser()` (`auth/v1/user`) immediately after `getCurrentUserFull()` already resolved `user` | Add optional parameter `getCurrentProfile(existingUser?: User | null)` (or internal `fetchProfileByUserId(userId)`) and pass `user` from `getCurrentUserFull()` | **Eliminates `1` `auth/v1/user` per Server Action & API handler** (`3/8` `node` auth calls in CSV) | **Zero security reduction** (same request & verified `user.id`). **Risk: Very Low**. Test: `phase7-auth-profile-rbac.test.ts` with non-memoizing `cache: fn => fn` asserting `auth.getUser === 1` |
| **P1** | **Duplicate** | [`src/app/(protected)/needle/daily-entry/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/needle/daily-entry/page.tsx#L43-L49) & [`daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L214-L273) | `NeedleDailyEntryPage` SSR already executes `getAuthorizedContextAction(user)` and passes `initialFloors` & `initialAllowedCategories`, yet omits `allActiveFloors`, and `DailyEntryShell` unconditionally re-calls `getAuthorizedContextAction()` on mount (`G4`) | Pass `initialAllActiveFloors={contextRes.data.allActiveFloors}` as an optional prop; in `DailyEntryShell`, initialize `allActiveFloors` state from it and skip `getAuthorizedContextAction()` when SSR provided all 3 props | **Eliminates `1` full Server Action** (`7` Supabase requests: `1` MW auth, `2` node auth, `1` profile, `2` floors, `1` perm) per Daily Entry load | **Zero security reduction** (props originate from authenticated SSR `requireActiveAccount()`; writes re-authorize server-side). **Risk: Low**. Test: Daily Entry offline/SSR init + floor-transfer modal test |
| **P2** | **Optimizable** | [`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L50-L57) & [`src/app/actions/daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L163-L189) (`getAuthorizedContextAction`) | `getCurrentProfile()` queries `assigned_floors` (`id,name,code`) without `description,active,sort_order`, forcing `getAuthorizedContextAction()` to query `floors?active=eq.true` even on Dashboard, Daily Report, Monthly Report & Report Studio (which ignore `allActiveFloors`) | Select `id, code, name, description, active, sort_order` (`active=eq.true`) in `getCurrentProfile()`'s `assigned_floors` query; add `{ includeAllActiveFloors?: boolean }` (default `true` for compat, `false` on Dashboard/Reports) so non-Site-Admins reuse `actor.profile.assigned_floors` directly (`0` extra `floors` queries) | **Eliminates `1` `floors` query** on Dashboard, Report Studio, Daily Report & Monthly Report loads for non-admin users (and when combined with P1 #2, avoids double `floors` calls) | Preserves active-floor and assigned-floor enforcement. **Risk: Low**. Verify `profile.assigned_floors` types and Dashboard/Report tests |
| **P2** | **Optimizable** | [`daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L266-L273) (`getAuthorizedNeedleMasterCacheAction`) | Fires `getAuthorizedNeedleMasterCacheAction()` (`G5`, `12` requests) unconditionally on every Daily Entry mount (and `online` event), even when IndexedDB master catalog for `user.profile.id` was just synced recently | Check local IndexedDB catalog timestamp (`cachedAt`) for the current user (`user.profile.id`) and skip redundant background catalog refresh when freshly synced within an approved TTL (e.g., 15–60 min), while keeping manual/missing-cache sync immediate | **Eliminates `12` Supabase requests** (`7` auth/profile/perm/floor + `5` catalog reads) on repeat Daily Entry visits | **Zero auth risk** (offline cache only; server sheet/save actions validate live DB). **Risk: Low** |
| **P3** | **Maintenance** | `tests/{category-permission-authorization,daily-entry-actions,needle-actions}.test.cjs` | Pre-existing Phase 1D omission of `@/lib/supabase/pagination` in VM `deps` maps (`27` failures on `ad9585b`) | Add `@/lib/supabase/pagination` stub/module to the 3 `.cjs` test setups | `0` runtime requests (restores `27/27` green legacy test coverage) | Test-only change; **Risk: Very Low** |

---

## 16. Expected Request Savings

- **Immediate P1 Code Fixes (`getCurrentProfile(user)` + Skip Redundant `DailyEntryShell` Mount Context):**
  - On the observed `supabase_logs (1).csv` trace (`40` app edge requests), P1 alone eliminates **`3` `node /auth/v1/user`** calls (in G3, G4, G5) **plus** all remaining requests of the redundant `DailyEntryShell` context call (G4: `1` MW auth + `1` `node` auth + `1` `profiles` + `1` `permissions` + `2` `floors` = `6` more) = **`9` fewer Supabase HTTP requests (`-22.5%` on this trace)** — dropping `/auth/v1/user` from `14` to `10` (`9` if `G3` was StrictMode/duplicate).
  - Adding **P2** (`floors` reuse on non-transfer pages + IndexedDB catalog TTL on `getAuthorizedNeedleMasterCacheAction` repeat loads) saves **`1` `floors` query per non-transfer page** and **`11–12` requests** on repeat Daily Entry navigations.

---

## 17. Controlled Verification Plan (Zero Production Load Testing)

After owner approval and deployment (or local `next build && next start` staging test against a **non-production** test account or approved controlled window), record browser Network tab + Vercel Function logs + Supabase Postgres/API Gateway logs for this exact `10`-step sequence:

| Step | User Action | Expected Targets to Measure (Browser -> Vercel, Vercel -> Supabase) |
|---|---|---|
| 1 | Login once | `POST /login` -> `signInWithPassword` + `1× profiles` lookup (`auth/v1/user` on redirect) |
| 2 | Open `/dashboard` (do NOT click Load Dashboard) | Expect **`1` MW `/auth/v1/user`**, **`1×` `node /auth/v1/user`**, **`1× profiles`**, **`1× permissions`/`role_permissions`**, **`<=1 floors`**, **`0` transactions** |
| 3 | Navigate to `/needle/daily-entry` | After P1: expect **no** G4 `getAuthorizedContextAction()` POST; only SSR (`1` MW auth, `1` `node` auth, `1` profile, `1` perm, `1–2` floors) + conditional master cache + active sheet load |
| 4 | Navigate to Daily Report | Expect `1` MW auth, `1` `node` auth, `1` profile, `1` perm, `1` floors (+ explicit report query) |
| 5 | Navigate to Monthly Report | Same single-pass auth/profile/perm + monthly report query |
| 6 | Navigate to Report Studio | Same single-pass auth/profile/perm (`0` repeated `hasPermission` calls) |
| 7 | Return to `/dashboard` | Verify **0** analytical transaction queries on mount |
| 8 | Click **Load Dashboard** once | `1` Server Action (`1` MW auth, **`1×` `node` auth** after P1, `1` profile, `1` perm) + Dashboard RPCs |
| 9 | Leave app idle (`> 5` min) | Verify **0** Dashboard polls, **0** HTTP heartbeats for `< 60` min, **0** background profile/perm loops |
| 10 | Collect correlated Vercel + Supabase logs | Correlate `x-vercel-id` / route / action name to each Supabase timestamp to confirm zero unexplained calls |

---

## 18. Remaining Uncertainties

1. **Exact Routes/Actions Behind Groups 1, 2, and 3:** Supabase edge logs do not record Next.js route names, `Next-Action` IDs, or Vercel request IDs, so G1/G2 (SSR navigations) and G3 (whether G3 was React StrictMode double-mount, a rapid user action, or a separate page/action call) cannot be bound to exact URLs without paired Vercel logs.
2. **Production Build Identity:** Whether `supabase_logs (1).csv` originated from a local/preview run of uncommitted Phase 7 or a deployed build remains **unverified** without Vercel deployment metadata.

---

## 19. Final Assessment

Phase 7 successfully eliminated duplicate `profiles` queries inside `getCurrentUserFull()` and `hasPermission()` fan-outs across pages, actions, and API routes. The remaining repeated requests in [`site-reports/supabase_logs (1).csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs%20(1).csv) are cleanly explained by **two high-signal, low-risk gaps**—(1) `getCurrentProfile()` re-calling `getCurrentUser()` inside Server Actions where Next.js does not establish a `React.cache()` scope (`3` duplicate `auth/v1/user` calls), and (2) `DailyEntryShell` unconditionally firing `getAuthorizedContextAction()` on mount despite SSR already resolving context (`7` redundant requests)—alongside `floors` query separation and `3` pre-existing `.cjs` test mock omissions at `ad9585b`. Ready for owner approval to implement P1–P3 cleanly.
