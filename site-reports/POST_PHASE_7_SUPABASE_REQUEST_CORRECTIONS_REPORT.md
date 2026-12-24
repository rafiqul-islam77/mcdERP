# POST-PHASE 7 — TARGETED SUPABASE REQUEST CORRECTIONS REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Scope:** Implementation of the 4 Approved Corrections from `site-reports/POST_PHASE_7_SUPABASE_REQUEST_INVESTIGATION_REPORT.md`  
**Execution Date (Asia/Dhaka):** 2026-12-22 21:33 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `ad9585b` (prior uncommitted Phase 7 changes preserved; `0` commits, pushes, migrations, or deployments)

---

## 1. Executive Summary

All four approved Post-Phase 7 corrections have been implemented with minimal, targeted edits while keeping needle master catalog caching/TTL, Daily Entry synchronization, Role Matrix definitions, database schema, and UI layouts completely unchanged:

1. **Duplicate Server Action Authentication Eliminated (`src/lib/auth/index.ts`):** `getCurrentProfile(existingUser?: User | null)` now reuses the already-verified `User` passed by `getCurrentUserFull()`, eliminating the second sequential `auth/v1/user` call in non-RSC execution contexts (Next.js Server Actions / API Route Handlers where `React.cache()` is inactive).
2. **Redundant Daily Entry Mount Context Eliminated (`src/app/(protected)/needle/daily-entry/page.tsx`, `src/components/needle/daily-entry/daily-entry-shell.tsx`):** `NeedleDailyEntryPage` passes `initialAllActiveFloors`, and `DailyEntryShell` initializes all context state from SSR props and skips the redundant mount-time `getAuthorizedContextAction()` call whenever all three props are arrays (including empty `[]`). `getAuthorizedNeedleMasterCacheAction()` remains **100% unchanged** (no TTL added).
3. **Unnecessary Floor Queries Removed on Non-Transfer Pages (`src/lib/auth/index.ts`, `src/app/actions/daily-entry.ts`, Dashboard & Report consumers):** `getCurrentProfile()` now selects active assigned-floor columns (`id, code, name, description, active, sort_order`), and `getAuthorizedContextAction(existingActor, { includeAllActiveFloors?: boolean })` skips the `admin.from('floors')` query for non-Site-Admin users when `includeAllActiveFloors: false` and `assigned_floors` is already loaded. Site Admin and Daily Entry transfer workflows continue querying all active floors.
4. **Three Legacy `.cjs` Test Harnesses Repaired:** Wired the real transpiled `@/lib/supabase/pagination` module (plus missing `@/lib/date/dhaka` / `@/lib/permissions/report-export` dependencies) into the three VM harnesses. `category-permission-authorization.test.cjs` (**`8/8`**) and `daily-entry-actions.test.cjs` (**`10/10`**) now pass completely; `needle-actions.test.cjs` moved from `0/9` to **`5/9`**, surfacing `4` pre-existing mock-vs-helper termination mismatches (`cap: 37` / `cap: 100` vs `pageSize: 500`) documented transparently below without weakening assertions.

---

## 2. Initial Repository State

- **Branch:** `implement-1.00-PWA-switching-supabase-optimization`
- **Base Commit (`HEAD`):** `ad9585b`
- **Prior Uncommitted State:** Phase 7 changes (`55` status entries total including `site-reports/PHASE_7_AUTH_PROFILE_RBAC_OPTIMIZATION_REPORT.md`, `site-reports/POST_PHASE_7_SUPABASE_REQUEST_INVESTIGATION_REPORT.md`, `site-reports/supabase_logs (1).csv`, and `tests/phase7-auth-profile-rbac.test.ts`), all preserved intact.

---

## 3. Corrected Authentication Duplication (`Correction 1`)

- Updated [`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L25-L78):
  - `getCurrentProfile(existingUser?: User | null)` uses `existingUser !== undefined ? existingUser : await getCurrentUser()`.
  - `getCurrentUserFull()` calls `const user = await getCurrentUser()`, then `const profile = await getCurrentProfile(user)`.
  - External callers invoking `getCurrentProfile()` with no arguments continue calling `getCurrentUser()` normally.
- **Security Preserved:** Zero browser-supplied user trust, zero cross-request/global caching, unchanged `middleware.ts` `getUser()`, unchanged token refresh, and unchanged `deleted_at`/`account_state`/`roles.active`/`Site Admin` enforcement.
- **Verified Independently of `React.cache()`:** Dedicated test in [`tests/phase7-auth-profile-rbac.test.ts`](file:///e:/PROJECT/htdocs/mcdERP/tests/phase7-auth-profile-rbac.test.ts) runs with `react: { cache: fn => fn }` and asserts `counts.authGetUser === 1`.

---

## 4. Corrected Daily Entry Initialization (`Correction 2`)

- Updated [`src/app/(protected)/needle/daily-entry/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/needle/daily-entry/page.tsx#L27-L52) to pass `initialAllActiveFloors={allActiveFloors}` alongside `initialFloors` and `initialAllowedCategories`.
- Updated [`src/components/needle/daily-entry/daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L77-L298):
  - Initialized `allActiveFloors` state from `initialAllActiveFloors ?? initialFloors ?? []`.
  - Checked `hasCompleteSsrContext = Array.isArray(initialFloors) && Array.isArray(initialAllowedCategories) && Array.isArray(initialAllActiveFloors)` (empty `[]` is treated as valid provided context, never missing).
  - When `hasCompleteSsrContext` is true, skips calling `getAuthorizedContextAction()` on mount while preserving state sync, floor/category fallback guards, offline IndexedDB fallback, pending queue recovery, Realtime sync, and **unchanged** `getAuthorizedNeedleMasterCacheAction()` execution.

---

## 5. Floor Query Optimization (`Correction 3`)

- [`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L50-L60): `assigned_floors` query now selects `'id, code, name, description, active, sort_order'` with `.eq('active', true)` so cached in-request floor records match the full `Floor` contract.
- [`src/app/actions/daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L163-L202): Added optional `options?: { includeAllActiveFloors?: boolean }` (defaults to `true`). When `includeAllActiveFloors === false`, `!actor.isSiteAdmin`, and `Array.isArray(actor.profile?.assigned_floors)`, filters active `assigned_floors` directly with **`0` extra `floors` queries**.
- Passed `{ includeAllActiveFloors: false }` ONLY in workflows that do not use facility-wide transfer destination lists:
  - [`src/app/(protected)/dashboard/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/dashboard/page.tsx#L16) & [`src/app/actions/dashboard.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/dashboard.ts#L33)
  - [`src/app/(protected)/report-studio/regular/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/report-studio/regular/page.tsx#L11)
  - [`src/app/actions/reports.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/reports.ts) (`getAuthorizedDailyReportContextAction`, `getAllFloorsDailyReportAction`, `getDailyStockReportDataAction`, `getAuthorizedMonthlyReportContextAction`, `getAllFloorsMonthlyReportAction`, `getMonthlyStockReportDataAction`)
  - [`src/app/api/reports/regular-daily-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-daily-stock-excel/route.ts#L45) & [`src/app/api/reports/regular-monthly-stock-excel/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/reports/regular-monthly-stock-excel/route.ts#L55)
- `NeedleDailyEntryPage`, default `getAuthorizedContextAction()` calls, and all floor-transfer workflows continue querying all active facility floors.

---

## 6. Legacy Test Harness Repairs (`Correction 4`)

- [`tests/category-permission-authorization.test.cjs`](file:///e:/PROJECT/htdocs/mcdERP/tests/category-permission-authorization.test.cjs): Added transpiled `@/lib/supabase/pagination`, `@/lib/date/dhaka`, `@/lib/permissions/report-export`, and minimal stubs for unused report-export modules (`monthly-report-service`, `shared-analytics-data`, `excel-monthly-report`). **Result: `8/8 Passed`.**
- [`tests/daily-entry-actions.test.cjs`](file:///e:/PROJECT/htdocs/mcdERP/tests/daily-entry-actions.test.cjs): Added transpiled `@/lib/supabase/pagination` and `@/lib/date/dhaka`. **Result: `10/10 Passed`.**
- [`tests/needle-actions.test.cjs`](file:///e:/PROJECT/htdocs/mcdERP/tests/needle-actions.test.cjs): Added transpiled `@/lib/supabase/pagination`. **Result: `5/9 Passed, 4 Failed`.**
  - **Root cause of the 4 newly surfaced failures:** The test harness sets `cap: 37` (for paginated read tests) and `cap: 100` (for `fail: true`, where page 2 errors when `start > 0`). Phase 1D's [`src/lib/supabase/pagination.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/supabase/pagination.ts#L38-L40) uses `effectivePageSize = 500` and terminates when `data.length < effectivePageSize` (`37 < 500` and `100 < 500` both stop after page 1). Neither `pagination.ts` nor the test assertions were altered/weakened, and changing `pagination.ts` to always fetch an extra empty trailing page would add `+1` Supabase request to every paginated query app-wide. Hosted Supabase `max_rows = 1,000 > 500` is unaffected.

---

## 7. Security & Existing Functionality Preservation

- **Explicitly Excluded:** Needle master catalog TTL / IndexedDB freshness gating was **not** implemented; `getAuthorizedNeedleMasterCacheAction()` runs identically to before.
- **Preserved Unchanged:** Middleware `getUser()`, Role Matrix definitions, floor & category permissions (`RUNNING`, `NEW`, `IDLE`), Site Admin checks, Dashboard manual-only loading, 60-minute heartbeat & Digital Display refresh, daily/manual Organogram, disabled sidebar prefetch, Realtime singleton, pending queue sync, floor transfers, and all report/export formats.
- **Zero Prohibited Changes:** `0` DB schema, migration, RLS, RPC, UI layout, or IndexedDB schema changes.

---

## 8. Before-and-After Request Comparison (Projected — Corrected Arithmetic)

| Scenario | Before | After (Target / Projected) | Notes |
|---|---:|---:|---|
| Server Action `node /auth/v1/user` calls | `2` | **`1`** | Verified via non-memoizing `React.cache` test |
| Daily Entry mount `getAuthorizedContextAction()` | `1` | **`0`** | Skipped when SSR passes all 3 context arrays |
| Non-admin `floors` queries on Dashboard / Reports / Report Studio | `2` (`assigned` + `all active`) | **`1`** (`assigned` reused) | Site Admin & transfers keep `all active` query |
| Needle master catalog initialization | Existing | **Unchanged** | Explicitly excluded from this task |
| Previous 40-req CSV trace (`/auth/v1/user` corrected math) | **`14`** | **`9` projected (`-5` net)** | `-3` duplicate `node` auths (G3, G4, G5) + `-2` remaining G4 auths (`1` MW + `1` `node`; G4's other `node` auth overlaps with the `3`). Total projected P1 savings on that trace: **`40 → 31` (`-9` net, `-22.5%` estimate; not yet measured in production)** |

---

## 9. Modified Files

- **Core Auth & Context:** `src/lib/auth/index.ts`, `src/app/actions/daily-entry.ts`
- **Daily Entry SSR/Client:** `src/app/(protected)/needle/daily-entry/page.tsx`, `src/components/needle/daily-entry/daily-entry-shell.tsx`
- **Dashboard / Reports / Report Studio Context Callers:** `src/app/(protected)/dashboard/page.tsx`, `src/app/(protected)/report-studio/regular/page.tsx`, `src/app/actions/dashboard.ts`, `src/app/actions/reports.ts`, `src/app/api/reports/regular-daily-stock-excel/route.ts`, `src/app/api/reports/regular-monthly-stock-excel/route.ts`
- **Tests:** `tests/phase7-auth-profile-rbac.test.ts` (`+3` Post-Phase 7 tests), `tests/category-permission-authorization.test.cjs`, `tests/daily-entry-actions.test.cjs`, `tests/needle-actions.test.cjs`
- **Report:** `site-reports/POST_PHASE_7_SUPABASE_REQUEST_CORRECTIONS_REPORT.md` (this report)

---

## 10. Verification, Build and Test Results

| Check | Result | Details |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **Passed** (`exit 0`) | Zero TypeScript errors |
| `npm run lint` (`next lint`) | **Passed** (`exit 0`) | Zero lint errors (pre-existing `@typescript-eslint/no-explicit-any` warnings only) |
| `npm run build` (`next build`) | **Passed** (`exit 0`) | Compiled in `18.9s`; `48/48` pages generated; Middleware `94.1 kB` |
| Phase 1–7 + Post-Phase 7 `.ts` Suite (`npx tsx --test` on `phase1-actions-integration`, `phase1-regression`, `phase2-sidebar-prefetch`, `phase3-optimization`, `phase4-realtime-presence`, `phase5-daily-entry-reliability`, `phase6-analytics-reporting-pipeline`, `phase7-auth-profile-rbac`) | **43/43 Passed** (`exit 0`) | Includes `8/8` in `tests/phase7-auth-profile-rbac.test.ts` |
| 9 Targeted `.cjs` Suites (`node --test` on `auth-actions`, `category-permission-authorization`, `daily-entry-actions`, `digital-display`, `employee-upgrade`, `floor-transfer-edit-delete`, `needle-actions`, `organogram`, `profile-picture-dual-image`) | **69/73 Passed, 4 Failed** (`exit 1`) | **8/8** `category-permission-authorization`, **10/10** `daily-entry-actions`, **7/7** `auth-actions`, **6/6** `digital-display`, **5/5** `employee-upgrade`, **14/14** `floor-transfer-edit-delete`, **8/8** `organogram`, **6/6** `profile-picture-dual-image`, **5/9** `needle-actions` (`4` `cap < 500` vs `fetchAllRowsPaginated` behavior mismatch) |
| Other unrelated suites & live production mutation/log delta | **Not Executed** | No production load/mutation testing performed |

---

## 11. Remaining Limitations & Safe Rollback

1. **`needle-actions.test.cjs` (`4/9` failing):** Decide separately whether `needle-actions.test.cjs` should test `cap >= 500` (matching PostgREST `max_rows = 1,000`) or whether a dedicated `max_rows < pageSize` pagination strategy is desired.
2. **Production Verification Pending Deployment:** Actual request counts must be confirmed using the Section 17 controlled 10-step plan after owner approval and deployment.
3. **Rollback:** All changes are application-layer TypeScript/React edits (`0` database changes) and revert cleanly via Git.

---

## 12. Final Completion Assessment

All approved Post-Phase 7 optimizations are implemented cleanly and verified locally (`typecheck`, `lint`, `next build`, `43/43` Phase 1–7 `.ts` tests, and `69/73` targeted `.cjs` tests with the `4` `needle-actions` `cap < 500` mismatches transparently surfaced). Ready for owner review.
