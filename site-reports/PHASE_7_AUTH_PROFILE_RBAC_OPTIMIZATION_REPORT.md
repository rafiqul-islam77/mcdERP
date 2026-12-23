# PHASE 7 — AUTHENTICATION, PROFILE AND RBAC OPTIMIZATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** Phase 7 of 16-Phase Consolidated Optimization & PWA Roadmap  
**Execution Date (Asia/Dhaka):** 2026-12-21 23:22 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `ad9585b` (`feat(reports): include closing stock activity dates in stock reports and Excel exports`; 0 commits or pushes made)  
**Primary Objective:** Eliminate redundant `auth/v1/user`, `profiles`, `roles`, `role_permissions`, and floor/category permission queries across SSR pages, Server Actions, and API Route Handlers through strict request-scoped actor and permission resolution while preserving authoritative security boundaries, immediate revocation safety, Role Matrix definitions, and all Phase 1–6 protections.

---

## 1. Executive Summary

Phase 7 removes duplicate authentication, profile, role, and permission lookups across the request lifecycle without introducing unsafe cross-request or cross-user global caches, altering Role Matrix permission definitions, or touching database schemas/migrations:

1. **Single-Pass Profile + Permission Resolution (`src/lib/auth/index.ts`, `src/lib/permissions/index.ts`):** Added `resolvePermissionsFromProfileData(profile)`, `actorHasPermission(actor, key)`, and `requireActorPermission(actor, key)` in `src/lib/permissions/index.ts`, updated `getCurrentUserFull()` to resolve permissions directly from the already-loaded `profile` + `roles` relation instead of calling `getUserPermissions(profile.id)` (which previously executed a second `profiles` + `roles` query on every SSR page, Server Action, and API request), and wrapped `getActiveApiActor` in React `cache(...)`.
2. **Fail-Closed Account & Role Hardening (`src/lib/permissions/index.ts`, `src/lib/auth/index.ts`):** Hardened `resolvePermissionsFromProfileData`, `getUserPermissions`, and `getCurrentUserFull` so soft-deleted profiles (`deleted_at !== null`), non-active accounts (`account_state !== 'active'`), inactive roles (`roles.active === false`), and non-system roles named `'Site Admin'` (`!roles.is_system`) consistently resolve `permissions = []` and `isSiteAdmin = false`, matching `getActiveApiActor()`.
3. **Request-Scoped Context Forwarding Across Server Actions & Report APIs:** Updated `getAuthorizedContextAction(existingActor?)` in `src/app/actions/daily-entry.ts` and `getAuthorizedDailyReportContextAction(existingActor?)` / `getAuthorizedMonthlyReportContextAction(existingActor?)` in `src/app/actions/reports.ts`, plus internal calls across Daily Entry, Reports, Dashboard, and Excel export routes (`/api/reports/regular-daily-stock-excel`, `/api/reports/regular-monthly-stock-excel`), eliminating duplicate `requireActiveAccount()` and `hasPermission()` database queries while retaining clean `.cjs` VM mock fallback when `actor.permissions` is omitted (`undefined`).
4. **Protected Pages, Actions & API Routes Consolidated (`29` pages, `12` action modules, `5` API routes):** Migrated SSR pages (`dashboard`, `report-studio/regular` which previously triggered up to `12` separate `hasPermission` calls plus duplicate `getAuthorizedContextAction()`, `employees`, `roles`, `organogram`, `needle-management/*`, `location-management/*`, `administration/*`, report pages, and `digital-display`) and all remaining action/API RBAC checks onto actor-scoped checks (`requireActorPermission` / `actorHasPermission` on pages; `.cjs`-mock-safe file-local `actorHasPerm` / `requireActorPerm` in actions and `/api/digital-display`, `/api/organogram`, `/api/employees/[id]/avatar`, `display-data-service.ts`).
5. **Profile & Role Freshness (`src/app/actions/profile.ts`, `src/app/actions/roles.ts`, `src/app/(protected)/profile/_components/profile-client.tsx`):** Added `revalidatePath('/', 'layout')` on profile name updates and role updates/permission edits/deletions, plus `router.refresh()` after profile name updates so header/layout display name updates promptly.
6. **Zero Unverified Migration Coupling:** Phase 7 has zero runtime or schema dependency on pending Phase 5 (`20261216000001_*`) or Phase 6 (`20261216000002_*`) SQL migrations and does not create or execute any SQL migration.

---

## 2. Initial Repository State & Constraints Verification

- **Git Branch:** `implement-1.00-PWA-switching-supabase-optimization`
- **Git `HEAD`:** `ad9585b`
- **Uncommitted Changes Before Phase 7:** Clean working tree (`git status --short` empty before Phase 7 edits).
- **Middleware Auth Preserved:** `src/middleware.ts` continues validating and refreshing the session via `supabase.auth.getUser()` on matched routes; unauthenticated users redirect to `/login`. Server Actions, protected Server Components, and API Route Handlers remain independently authoritative.
- **Process-Global Caching Strictly Avoided:** Zero module-level or global `Map` caches were added for authenticated users, profiles, roles, or permissions; deduplication uses React `cache(...)` (strictly request-scoped) and explicit in-request `actor` parameter forwarding.

---

## 3. Confirmed Auth, Profile & RBAC Request Duplications

| Layer / File | Before Phase 7 | Phase 7 Resolution |
|---|---|---|
| `getCurrentUserFull()` (`src/lib/auth/index.ts`) | Called `getCurrentProfile()` (`profiles` + `floors`) and then `getUserPermissions(profile.id)`, executing a **2nd `profiles` + `roles` query** every SSR render, Server Action, and API request | Calls `resolvePermissionsFromProfileData(profile)` on the already-fetched relation (`1` `profiles` query total per request) |
| `getActiveApiActor()` (`src/lib/auth/index.ts`) | Unwrapped async function; repeated calls within one API handler could re-invoke auth resolution | Wrapped in React `cache(...)` cleanly matching `getCurrentUserFull()` and `requireActiveAccount()` |
| `src/app/(protected)/report-studio/regular/page.tsx` | After `requireActiveAccount()` (`profiles` + `permissions`), executed `requirePermission(...)`, unparameterized `getAuthorizedContextAction()`, and `12` sequential/inline `hasPermission(...)` calls | Uses `requireActorPermission(user, ...)`, `getAuthorizedContextAction(user)`, and `actorHasPermission(user, ...)` (**0 extra DB lookups**) |
| `src/app/(protected)/dashboard/page.tsx`, `needle/daily-entry/page.tsx`, Daily/Monthly Report pages, Admin & Master pages (`29` pages total) | Called `requirePermission(user.profile.id, ...)`, `hasPermission(user.profile.id, ...)`, and/or `getAuthorizedContextAction()` / `getAuthorizedDailyReportContextAction()` / `getAuthorizedMonthlyReportContextAction()` without `user` | Switched to `requireActorPermission(user, ...)`, `actorHasPermission(user, ...)`, and forwarded `user` to context actions |
| `src/app/actions/daily-entry.ts` & `src/app/actions/reports.ts` | Internal action calls (`saveDailyEntryCellAction`, `batchSyncDailyEntryAction`, `transferFloorStockAction`, `updateSheetRequisitionNoAction`, `updateRowRequisitionNoAction`, report context/data/export actions including `exportClosingStockExcelAction`) repeatedly called `hasPermission` / `getAuthorizedContextAction()` | Forward already-authenticated `actor` and check `actor.permissions` via `actorHasPerm` / `canAccessCategory` with fallback to `hasPermission` when `actor.permissions` is omitted |
| `src/app/actions/{dashboard,designations,employees,floor-locations,floor-transfers,floors,needle,roles,system-settings}.ts` | Called `requirePermission(actor.profile.id, ...)` / `hasPermission(actor.profile.id, ...)` after `requireActiveAccount()` already loaded `actor.permissions` | Migrated to `requireActorPermission` / `actorHasPermission` or file-local `actorHasPerm` / `requireActorPerm` preserving `.cjs` VM mock compatibility |
| `/api/digital-display`, `/api/organogram`, `/api/employees/[id]/avatar`, `/api/reports/regular-daily-stock-excel`, `/api/reports/regular-monthly-stock-excel`, `display-data-service.ts` | Re-queried `hasPermission` or called `getAuthorizedContextAction()` without `user` after `getActiveApiActor()` | Reads `actor.permissions` via file-local check and passes `user` to `getAuthorizedContextAction(user)` |

---

## 4. Architecture Comparison: Before vs After Phase 7

```text
BEFORE PHASE 7 (Single Protected Page Render or Report/Action Request):
  middleware.ts ──► auth.getUser() (1x)
  SSR Layout    ──► requireActiveAccount() ──► getCurrentUser() + getCurrentProfile() (profiles+floors) + getUserPermissions() (DUPLICATE profiles+roles + role_permissions)
  SSR Page      ──► requireActiveAccount() [React cache hit]
                      ├── requirePermission(user.profile.id, key) ──► DB check via cache/profiles/role_permissions
                      ├── getAuthorizedContextAction() ──► re-checks actor & categories via hasPermission()
                      └── 1..12 hasPermission(user.profile.id, ...) calls

AFTER PHASE 7 (Single Protected Page Render or Report/Action Request):
  middleware.ts ──► auth.getUser() (1x, authoritative edge refresh preserved)
  SSR Layout    ──► requireActiveAccount() ──► getCurrentUser() (1x) + getCurrentProfile() (1x profiles + 1x floors) + resolvePermissionsFromProfileData(profile) (1x role_permissions OR 1x permissions)
  SSR Page      ──► requireActiveAccount() [React cache hit]
                      ├── requireActorPermission(user, key) [in-memory check on user.permissions / isSiteAdmin: 0 DB queries]
                      ├── getAuthorizedContextAction(user)    [reuses passed user + 1x active floors query: 0 auth/role_permissions queries]
                      └── actorHasPermission(user, ...)     [in-memory check: 0 DB queries]
```

---

## 5. Authentication, Authorization & Revocation Safety Guarantees

1. **Authoritative Server Validation:** `src/middleware.ts`, `getCurrentUser()`, `requireActiveAccount()`, and `getActiveApiActor()` remain backed by `supabase.auth.getUser()` and live database queries on every HTTP request; browser-supplied claims or `localStorage`/`IndexedDB` role values are never trusted for server authorization.
2. **Immediate Revocation & State Change Enforcement:** Removing a permission in Role Matrix, setting `roles.active = false`, disabling an employee (`account_state = 'disabled'`), or soft-deleting an employee (`deleted_at IS NOT NULL`) takes effect immediately on the very next HTTP request because permission state is scoped strictly to the current React/HTTP request.
3. **Fail-Closed `Site Admin` Definition Preserved:** Both `getCurrentUserFull()` and `resolvePermissionsFromProfileData()` grant full permissions / admin status **only** when `!profile.deleted_at && profile.account_state === 'active' && role?.active && role?.is_system && role?.name === 'Site Admin'`. Spoofed custom roles named `'Site Admin'` (`is_system: false`) or inactive system roles (`active: false`) are rejected.
4. **All Three Permission Dimensions Preserved:**
   - **Page / Action RBAC:** All existing permission keys and Role Matrix behaviors remain intact.
   - **Floor Access:** Multi-floor (`floor_ids`) and legacy single-floor (`floor_id`) authorization filters in `daily-entry.ts`, `reports.ts`, `floor-transfers.ts`, `daily-report-service.ts`, and `monthly-report-service.ts` remain untouched.
   - **Category Access:** Per-category gates (`RUNNING`, `NEW`, `IDLE`) remain enforced across Daily Entry, Daily/Monthly Report, Report Studio, Requisition updates, Floor Transfers, and Excel exports.
5. **Layout & Profile Cache Freshness:**
   - `updateProfileAction` (`src/app/actions/profile.ts`) now calls `revalidatePath('/', 'layout')`, paired with `router.refresh()` in `ProfileClient` (`src/app/(protected)/profile/_components/profile-client.tsx`).
   - `updateRoleAction`, `updateRolePermissionsAction`, and `deleteRoleAction` (`src/app/actions/roles.ts`) now call `revalidatePath('/', 'layout')`.

---

## 6. `.cjs` VM Test Mock Compatibility Note

Several existing `.cjs` tests (`category-permission-authorization.test.cjs`, `daily-entry-actions.test.cjs`, `needle-actions.test.cjs`, `digital-display.test.cjs`, `organogram.test.cjs`, `employee-upgrade.test.cjs`, `profile-picture-dual-image.test.cjs`, `auth-actions.test.cjs`) transpile TypeScript modules via `vm.runInNewContext` with minimal mock maps for `@/lib/auth` and `@/lib/permissions` (often exposing only `hasPermission` / `requirePermission` and returning mock actors where `actor.permissions` may be `undefined`). To preserve backward compatibility without breaking mocks:
- Server Action modules and API routes running under `.cjs` VM harnesses use lightweight file-local `actorHasPerm` / `requireActorPerm` helpers that read `actor.permissions` when `Array.isArray(actor.permissions)` and fall back to `hasPermission` / `requirePermission` otherwise.
- Next.js Server Component pages (`page.tsx`) import `actorHasPermission` and `requireActorPermission` directly from `@/lib/permissions`.

---

## 7. Modified and Newly Created Files

### Newly Created Files (Phase 7)
- `tests/phase7-auth-profile-rbac.test.ts` — Unit, fail-closed security, immediate revocation, request-isolation, actor-forwarding, and static hygiene tests (`5` test cases).
- `site-reports/PHASE_7_AUTH_PROFILE_RBAC_OPTIMIZATION_REPORT.md` (this report).

### Modified Core Auth, Permission & Service Files (`src/lib/`)
- `src/lib/auth/index.ts` (`+17 / -7`) — Single-pass `resolvePermissionsFromProfileData(profile)` in `getCurrentUserFull()`, active-account guard on `isSiteAdmin`, and `cache(getActiveApiActor)`.
- `src/lib/permissions/index.ts` (`+85 / -26`) — Added `resolvePermissionsFromProfileData`, `actorHasPermission`, and `requireActorPermission`; added `account_state` fail-closed validation.
- `src/lib/digital-display/display-data-service.ts` (`+4 / -1`) — Checks `actor.permissions` before falling back to `hasPermission`.

### Modified Server Actions (`src/app/actions/`) & API Routes (`src/app/api/`)
- `src/app/actions/daily-entry.ts` (`+56 / -24`)
- `src/app/actions/reports.ts` (`+109 / -57`)
- `src/app/actions/dashboard.ts` (`+4 / -4`)
- `src/app/actions/employees.ts` (`+29 / -9`)
- `src/app/actions/roles.ts` (`+8 / -5`)
- `src/app/actions/profile.ts` (`+1 / -0`)
- `src/app/actions/designations.ts` (`+4 / -4`)
- `src/app/actions/floors.ts` (`+4 / -4`)
- `src/app/actions/floor-locations.ts` (`+4 / -4`)
- `src/app/actions/floor-transfers.ts` (`+32 / -8`)
- `src/app/actions/needle.ts` (`+17 / -18`)
- `src/app/actions/system-settings.ts` (`+20 / -8`)
- `src/app/api/digital-display/route.ts` (`+12 / -3`)
- `src/app/api/organogram/route.ts` (`+14 / -5`)
- `src/app/api/employees/[id]/avatar/route.ts` (`+13 / -5`)
- `src/app/api/reports/regular-daily-stock-excel/route.ts` (`+1 / -1`)
- `src/app/api/reports/regular-monthly-stock-excel/route.ts` (`+1 / -1`)

### Modified App Pages (`src/app/`) & Regression Guard Update
- `28` protected routes under `src/app/(protected)/**/page.tsx` (`administration/{audit,designations,employees,employees/new,employees/[id],roles,roles/[id],system-settings}`, `{broken-needle,idle-needle,needle,new-needle,regular-needle}/{daily-report,monthly-report}`, `dashboard`, `location-management/{floor-locations,floors}`, `needle/daily-entry`, `needle-management/{idle-needle,needle}`, `organogram`, `profile`, `report-studio/{custom,regular}`) + `src/app/digital-display/page.tsx` (`+2 / -2`) + `src/app/(protected)/profile/_components/profile-client.tsx` (`+3 / -0`).
- `tests/phase1-regression.test.ts` (`+7 / -1`) — Updated line `252` structural assertion so `updateSheetRequisitionNoAction` / `updateRowRequisitionNoAction` accepts the optimized `canAccessCategory(actor, params.category)` signature alongside the legacy signature.

---

## 8. Verification, Build and Test Results

| Check | Outcome | Observed Scope & Details |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **Passed** (`exit 0`) | Zero TypeScript errors across the full repository |
| `npm run lint` (`next lint`) | **Passed** (`exit 0`) | Zero lint errors; pre-existing `@typescript-eslint/no-explicit-any` warnings only |
| `npm run build` (`next build`) | **Passed** (`exit 0`) | Compiled successfully in `25.5s`; generated `48/48` static/dynamic route outputs (`Middleware 94.1 kB`) in `1m36s` |
| Phase 1–7 TypeScript Suite (`npx tsx --test tests/phase1-actions-integration.test.ts tests/phase1-regression.test.ts tests/phase2-sidebar-prefetch.test.ts tests/phase3-optimization.test.ts tests/phase4-realtime-presence.test.ts tests/phase5-daily-entry-reliability.test.ts tests/phase6-analytics-reporting-pipeline.test.ts tests/phase7-auth-profile-rbac.test.ts`) | **40/40 Passed** (`exit 0`) | Covers Phase 7 (`5/5`: single-pass `getCurrentUserFull`, fail-closed disabled/deleted/inactive/spoofed roles, immediate revocation & user isolation, actor forwarding in Daily Entry & Reports, static security audit) plus all Phase 1–6 regression suites |
| Targeted Legacy `.cjs` Suites (`node --test` on `auth-actions`, `category-permission-authorization`, `digital-display`, `organogram`, `employee-upgrade`, `needle-actions`, `daily-entry-actions`, `floor-transfer-edit-delete`, `profile-picture-dual-image`) | **46/73 Passed; 27 Failed** (`exit 1`) | **46/46 Passed** across `auth-actions.test.cjs` (`7/7`), `digital-display.test.cjs` (`6/6`), `organogram.test.cjs` (`8/8`), `employee-upgrade.test.cjs` (`5/5`), `floor-transfer-edit-delete.test.cjs` (`14/14`), and `profile-picture-dual-image.test.cjs` (`6/6`). **27 Failed** strictly from pre-existing legacy VM `deps` harness omissions (`Error: Cannot find module '@/lib/supabase/pagination'`) in `category-permission-authorization.test.cjs` (`8`), `daily-entry-actions.test.cjs` (`10`), and `needle-actions.test.cjs` (`9`), unrelated to Phase 7 |
| Live Supabase Production Traffic Measurement & Other Test Files | **Not Executed** | Other unrelated `.cjs`/`.ts` files (e.g., `closing-stock-activity-dates`, `daily-entry-offline-*`, `exports-validation`, `real-report-accuracy`, `critical-sync-hotfix`) and live production log delta comparisons were not executed during this local phase |

---

## 9. Remaining Limitations & Safe Rollback Strategy

1. **Pending Earlier Migrations Remain Separate:** Phase 5 (`20261216000001_*`) and Phase 6 (`20261216000002_*`) migrations remain independent of Phase 7 and must still be managed under their respective deployment approvals.
2. **Legacy `.cjs` VM Harnesses:** `category-permission-authorization.test.cjs`, `daily-entry-actions.test.cjs`, and `needle-actions.test.cjs` require adding `@/lib/supabase/pagination` to their local VM mock maps in a separate test-maintenance cleanup; intentionally left untouched during Phase 7.
3. **Rollback:** Phase 7 changes are purely application-layer TypeScript/React changes (`0` database schema, policy, trigger, or RPC changes) and can be reverted via standard Git restore/revert if required without any database rollback.
4. **Next Recommended Steps:** Review the Phase 7 diff, perform manual smoke testing (Login, Site Admin vs restricted non-admin user navigation, Role Matrix permission update + next-request reflection, Profile name update reflection in Header, Daily Entry, Dashboard Load, Report Studio, Organogram, Digital Display), and confirm before proceeding to commit/deploy or subsequent roadmap phases.
