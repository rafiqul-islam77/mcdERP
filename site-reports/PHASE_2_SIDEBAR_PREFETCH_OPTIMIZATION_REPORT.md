# GMS MCD ERP — Phase 2 Implementation Report: Eliminate Unnecessary Sidebar Prefetching

**Document ID:** `PHASE_2_SIDEBAR_PREFETCH_OPTIMIZATION_REPORT`  
**Implementation Date:** 2026-12-15 (Asia/Dhaka, UTC+06:00)  
**Repository & Base Commit:** `e:\PROJECT\htdocs\mcdERP` (`gms-erp`, `next@15.5.28`, branch `implement-1.00-PWA-switching-supabase-optimization`, HEAD `28d70d3`)  
**Roadmap Alignment:** **Phase 2** of the Owner's Revised 16-Phase Supabase Optimization and PWA Implementation Roadmap (`API-001`)

---

## 1. Executive Summary

Phase 2 eliminates speculative Next.js App Router route prefetching triggered by the persistent application sidebar (`API-001`) using the smallest possible source-code change: adding `prefetch={false}` to all **3** `<Link>` JSX call sites in [`src/components/layout/sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx). No programmatic `router.prefetch()` calls existed anywhere in the repository (`0` calls removed).

- **Static & Compiled Verification:** Confirmed across source code (`node_modules/next/dist/client/app-dir/link.js` and `src/components/layout/sidebar.tsx`) and compiled production bundle (`layout-990483d503e3d144.js` contains `prefetch:!1` `3` times).
- **Automated Checks:** `19/19` tests passing (Phase 1 + Phase 2 suites), `npm run typecheck` (`0` errors), `npm run lint` (`0` errors), and isolated production `next build` (`exit 0`, `48/48` static pages, compiled in `20.8s`).
- **Scope Discipline:** Zero database, RLS, RPC, auth, UI, or Phase 3–16 changes were introduced; zero Git commits, pushes, or production deployments were performed.

---

## 2. Scope and Restrictions

Only sidebar speculative route prefetching (`API-001`) was modified:
- **Modified Source Scope:** `src/components/layout/sidebar.tsx` only (`+3/-0` lines).
- **New Test File Added:** `tests/phase2-sidebar-prefetch.test.ts`.
- **Untouched Areas:** Database schema, migrations, RLS policies, RPC privileges, authentication/RBAC helpers, Supabase queries, pagination, stock calculations, Daily Entry, Offline IndexedDB, reports, dashboard refresh, Digital Display refresh, Organogram, Realtime subscriptions, `ModulePlaceholder` (`src/components/layout/module-placeholder.tsx`), dependencies, and environment configs. Global prefetching across non-sidebar links was not disabled.

---

## 3. Previous Audit Findings

Previous audit reports ([`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md), [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md), [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md), [`PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0B_UNIFIED_CACHING_AND_FINAL_IMPLEMENTATION_ARCHITECTURE.md), and [`PHASE_1_FINAL_IMPLEMENTATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_1_FINAL_IMPLEMENTATION_REPORT.md)) identified **`API-001` — Automatic Sidebar Route Prefetch Amplification** *(all historical request counts below are prior audit static-trace estimates, not newly measured production telemetry)*:
- **Cold `/dashboard` visible sidebar `<Link>` count (full-permission / Site Admin profile):** `16` rendered links (`15` non-active destinations) from default open sections (`needleManagement`, `needle`, `locationManagement`, `admin`) plus top-level and `/profile` links; `8` additional nested links appear when collapsed sections (`broken`, `idle`, `reportStudio`) are expanded.
- **Estimated cold speculative prefetches (`API-001`):** `~15` parallel `?_rsc=` requests (`14` `(protected)` routes + `1` `/digital-display`).
- **Estimated downstream cold Supabase requests (`API-001`):** `~85` requests (`14 × 6` calls via Middleware `auth/v1/user` + `(protected)/layout.tsx` `requireActiveAccount()` hitting `auth/v1/user`, `2× profiles`, `floors`, `role_permissions`/`permissions`, plus `1 × auth/v1/user` for `/digital-display`).

---

## 4. Initial Repository State

Recorded prior to editing (`2026-12-15 16:27 Asia/Dhaka`):
- **Git Branch:** `implement-1.00-PWA-switching-supabase-optimization`
- **Git HEAD Commit:** `28d70d3` (`feat(pwa,supabase): implement Phase 1 security hardening, schema/pagination fixes, unified stock/date helpers, and audit reports`)
- **Existing Tracked Modifications:** `0` (clean working tree)
- **Existing Untracked Files:** `0` (clean working tree)
- **Phase 1 Database Migrations:** Confirmed untouched (`owner previously executed Phase 1 migrations`)

---

## 5. Original Sidebar Prefetch Behavior (`next@15.5.28`)

Direct inspection of installed Next.js `15.5.28` App Router runtime [`node_modules/next/dist/client/app-dir/link.js`](file:///e:/PROJECT/htdocs/mcdERP/node_modules/next/dist/client/app-dir/link.js#L138-L347) confirms:
- When `prefetch` prop is omitted (`prefetchProp = null`), `prefetchEnabled` evaluates to `true` (`line 146`: `const prefetchEnabled = prefetchProp !== false`).
- In production builds (`NODE_ENV === 'production'`), `observeLinkVisibilityOnMount` (`line 272`) registers every mounted sidebar `<Link>` via `mountLinkInstance()` (`IntersectionObserver`), automatically firing speculative `?_rsc=` prefetches upon initial mount or section expansion.
- In addition, `onMouseEnter` (`line 325`) and `onTouchStart` (`line 341`) invoke `onNavigationIntent()` to prefetch on hover/touch in production when `prefetchEnabled` is `true`.
- When `prefetch={false}` is passed, `prefetchEnabled` becomes `false`:
  1. `mountLinkInstance()` receives `prefetchEnabled = false`, disabling automatic viewport/mount prefetching.
  2. `onMouseEnter` and `onTouchStart` return early (`if (!prefetchEnabled) return`), disabling hover and touch-start prefetching.
  3. Clicking any link continues executing standard Next.js soft client-side navigation (`dispatchNavigateAction` via `linkClicked` at `line 313`), preserving SPA transitions without full-page reloads.

*(Note: Development mode `next dev` skips hover/mount route prefetching at runtime, which is why production-mode build verification is essential.)*

---

## 6. Identified Prefetch Call Sites

Inspected all layout components (`src/components/layout/app-shell.tsx`, `header.tsx`, `module-placeholder.tsx`, `sidebar.tsx`, `AppLogo.tsx`) and searched `src/` for `router.prefetch` / `prefetch`:

| File & Line | Navigation Role | Previous State | Target Destinations Covered |
|---|---|---|---|
| [`sidebar.tsx:272`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L272-L291) | Top-level single navigation items | `<Link href={targetHref} ...>` (no `prefetch`) | `/dashboard`, `/digital-display`, `/organogram` (`3` links) |
| [`sidebar.tsx:334`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L334-L353) | Nested module children (desktop & mobile drawer) | `<Link href={child.href} ...>` (no `prefetch`) | All `20` sub-menu routes across `7` expandable groups (`12` expanded by default, `8` when expanded) |
| [`sidebar.tsx:366`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L366-L381) | Sidebar footer user profile link | `<Link href="/profile" ...>` (no `prefetch`) | `/profile` (`1` link) |
| Explicit `router.prefetch()` anywhere in `src/` | Programmatic preloading | **None present (`0` matches)** | None removed (`0` calls existed) |

---

## 7. Implemented Corrections

Added `prefetch={false}` explicitly to all **3** `<Link>` JSX components in [`src/components/layout/sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L272-L381):
- Top-level single-item `<Link>` (`line 275`)
- Nested child-item `<Link>` (`line 338`)
- Footer `/profile` `<Link>` (`line 371`)

No styles, icons, labels, state hooks, permission checks (`visibleNav`, `has`), or `onClick` handlers (`setNavigatingTo`, `onClose`) were altered.

---

## 8. Modified File Inventory

| File | Change Type | Summary |
|---|---|---|
| [`src/components/layout/sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx) | Modified (`+3/-0` lines) | Added `prefetch={false}` on all `3` `<Link>` elements (`lines 275, 338, 371`) |
| [`tests/phase2-sidebar-prefetch.test.ts`](file:///e:/PROJECT/htdocs/mcdERP/tests/phase2-sidebar-prefetch.test.ts) | Created (`+58` lines) | Automated source & contract tests verifying all sidebar links disable prefetch and preserve routes/helpers |
| [`site-reports/PHASE_2_SIDEBAR_PREFETCH_OPTIMIZATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_2_SIDEBAR_PREFETCH_OPTIMIZATION_REPORT.md) | Created | This Phase 2 implementation report |

---

## 9. Before-and-After Request Comparison

*(Because live production telemetry and interactive production-server HAR captures were not executed against production in this offline sandbox, figures below explicitly distinguish verified code behavior from prior audit estimates and pending live measurements.)*

| Metric | Before Phase 2 (Evidence Classification) | After Phase 2 (Evidence Classification) |
|---|---|---|
| **Automatic sidebar route prefetch `?_rsc=` requests on cold mount / section expand** | `~15` for full-permission user on `/dashboard`; up to `23` if all sections expanded *(Derived from previous audit evidence + Confirmed through Next 15 `<Link>` source inspection)* | **`0`** automatic sidebar `?_rsc=` prefetches *(Confirmed through `next@15.5.28` `<Link>` source inspection + production chunk `prefetch:!1` compilation; Runtime HAR Pending production verification)* |
| **Hover / touch speculative RSC prefetches attributable to sidebar links** | Active in production (`onNavigationIntent`) *(Confirmed through Next 15 `<Link>` source inspection)* | **`0`** (`onMouseEnter` / `onTouchStart` return early when `!prefetchEnabled`) *(Confirmed through Next 15 `<Link>` source inspection)* |
| **Speculative Supabase calls attributable to sidebar prefetching (cold startup)** | `~85` calls (`14 × 6 + 1`) for full-permission user; proportional for restricted roles *(Derived from previous audit evidence — static estimate)* | **Estimated `0` speculative prefetch Supabase calls (`~85` fewer cold calls for full-permission user; Pending production verification)** |
| **Current-page SSR / mount requests (`/dashboard` initial render, actions, auth/RBAC)** | Active (`~47` dashboard load + current-route SSR calls per Phase 0) *(Derived from previous audit evidence)* | **Unchanged in Phase 2** (intentional Phase 3+ optimization scope; clearly separated from sidebar prefetches) |
| **Intentional user click navigation RSC fetch** | Cached if already prefetched within Router Cache TTL; otherwise `1` RSC fetch on click | `1` on-demand RSC fetch + protected route auth/data load upon actual user click *(Confirmed through `linkClicked` -> `dispatchNavigateAction` source inspection)* |
| **Unrelated background polling / Realtime requests** | `3m` heartbeat, `60s` TV polling, Realtime subscriptions *(Derived from previous audit evidence)* | **Unchanged in Phase 2** (deferred to subsequent roadmap phases) |

---

## 10. Supabase Request Reduction Assessment

- **What Phase 2 Eliminates:** All speculative Browser → Vercel `?_rsc=` prefetches fired by mounted/expanded/hovered sidebar `<Link>` items, and therefore **100% of the downstream Vercel → Supabase queries caused solely by unvisited sidebar route prefetches** (previously estimated in Phase 0/0B at **up to `~85` Supabase requests** during a cold full-permission `/dashboard` landing).
- **Important Qualification:** This `~85`-call figure is a **static estimate derived from previous audits**, not an actual runtime measurement in this environment, and actual savings per session vary proportionally by the user's role-visible link count (fewer visible links for floor operators = fewer prevented prefetches). Phase 2 does **not** reduce non-prefetch Supabase calls on intentionally opened routes, Dashboard data queries, heartbeats, or Digital Display polling.

---

## 11. Network Bandwidth Impact

- **Expected Impact *(Estimated)*:** Eliminating `~15` parallel cold `?_rsc=` requests avoids simultaneous cold-start TLS/HTTP/RSC payload transfers on slow `10–20 KBps` floor connections, directly reducing initial landing bandwidth congestion and competing Vercel Server Component invocations.
- **Directly Observed Bundle Impact:** Adding `prefetch={false}` changed the source by `+3` attributes with negligible client JS impact; shared First Load JS remained **`103 kB`** (`layout-990483d503e3d144.js`).
- **Pending Production Verification:** Actual cold-load KB transferred and TTFB/TTI timings before vs. after deployment require live browser DevTools Network capture in staging/production.

---

## 12. Navigation Performance Tradeoffs

- **Cold Link Click Latency *(Estimated / Known Tradeoff)*:** Because destination RSC segments are no longer speculatively pre-populated in Next.js's client Router Cache before click, the first click on an unvisited sidebar item performs its on-demand `?_rsc=` fetch at click time (typically `~100–300 ms` + route SSR/DB time depending on network speed).
- **Visual Feedback Already Preserved:** [`sidebar.tsx:287,348`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L287) renders an inline pulsing blue indicator (`navigatingTo === targetHref`) on intentional clicks until `pathname`/`category` resolves, keeping UX responsive during on-demand navigation.
- **Warm Back/Forward & Revisit Cache:** Once visited, Next.js client navigation state and browser history back/forward continue functioning normally.

---

## 13. Regression Test Results

Executed `npx tsx --test tests/phase1-regression.test.ts tests/phase1-actions-integration.test.ts tests/phase2-sidebar-prefetch.test.ts`:

| Suite / Scope | Executed vs Pending | Observed Result |
|---|---|---|
| Phase 2 Sidebar Prefetch Guards (`tests/phase2-sidebar-prefetch.test.ts`) | Executed | **2/2 passed** (`3/3` `<Link>` tags have `prefetch={false}`, `0` `router.prefetch` calls, all `24` expected routes & helpers intact) |
| Phase 1 Schema/Pagination/Stock/Dhaka/Security Unit Suite (`tests/phase1-regression.test.ts`) | Executed | **14/14 passed** |
| Phase 1 Actions & Report Route Integration Suite (`tests/phase1-actions-integration.test.ts`) | Executed | **3/3 passed** |
| **Total Automated Tests** | Executed (`19` total) | **`19` passed, `0` failed, `0` skipped (`exit 0`)** |
| Interactive Browser Verification (cold `/dashboard` load, hover, focus, mobile drawer click, back/forward, live role/floor access E2E) | **Pending production/staging runtime verification** | No headless Playwright browser session ran against live production in this task |

---

## 14. TypeScript and ESLint Results

- **`npm run typecheck` (`tsc --noEmit`):** **Passed — `0` errors (`exit 0`)** *(Directly measured)*.
- **`npm run lint` (`next lint`):** **Passed — `0` errors (`exit 0`)** *(Directly measured; pre-existing `@typescript-eslint/no-explicit-any` warnings in untouched files and Phase 1 files remain untouched per scope rules; zero warnings in `sidebar.tsx`)*.

---

## 15. Production Build Verification

Verified using an **isolated temporary production Next.js build** in `C:\Users\tazzi\.gemini\antigravity\brain\1321d3c2-de21-4598-a053-57a1e04cc852\scratch\iso_build` (without overwriting the workspace `.next` development directory or contacting live Supabase):
- **`.\node_modules\.bin\next.cmd build` (`NODE_ENV=production`):** **Passed (`ISO_BUILD_EXIT=0`)** *(Directly measured)*:
  - Compiled cleanly in **`20.8s`** (`Next.js 15.5.28`)
  - Generated **`48/48`** static pages without errors
  - Middleware bundle size: **`93.7 kB`**, shared First Load JS: **`103 kB`**
- **Compiled Chunk Inspection:** Verified `iso_build\.next\static\chunks\app\(protected)\layout-990483d503e3d144.js` emitted **`prefetch:!1` (`3` occurrences)** inside the compiled `Sidebar` client chunk *(Directly measured)*.

---

## 16. Existing Functionality Preservation

Verified by direct diff inspection (`git diff src/components/layout/sidebar.tsx`):
- Preserved sidebar width (`w-60`), colors, icons, labels, menu order, expanded/collapsed state defaults (`openSections`), active highlighting (`isLinkActive`), clicking feedback (`navigatingTo`), mobile drawer toggle (`isOpen`, `onClose`), footer Sign Out form (`logoutAction`), role-based menu filtering (`visibleNav`, `has`), and all existing route URLs and server-side RBAC/floor/category enforcement.
- Preserved 100% of Phase 1 corrections unchanged.

---

## 17. Remaining Limitations

1. **Runtime Browser Network Capture Pending:** Because no production deployment or live browser Playwright/DevTools session was executed, zero-prefetch network trace counts and real `10–20 KBps` load-time deltas remain **pending verification** after owner deployment.
2. **Non-Sidebar Links & Other Optimization Phases Unchanged:** `ModulePlaceholder` (`src/components/layout/module-placeholder.tsx`) and any in-page links outside the sidebar were intentionally left untouched per Phase 2 scope; high-frequency background requests (`API-002`, `POLL-001`, `HEARTBEAT-001`, `AUTH-001`) remain for Phases 3+.

---

## 18. Rollback Procedure

Instant, zero-risk 1-file revert if ever needed:
```bash
git checkout -- src/components/layout/sidebar.tsx
```
(Or remove the `3` `prefetch={false}` attributes in `src/components/layout/sidebar.tsx`.) Zero database or migration rollback is required.

---

## 19. Repository Integrity Verification

| Check | Status |
|---|---|
| Git Branch | `implement-1.00-PWA-switching-supabase-optimization` (unchanged) |
| Git HEAD | `28d70d3` (`0` commits created) |
| Tracked Modified Files | `src/components/layout/sidebar.tsx` (`1` file, `+3/-0` lines only) |
| New Files | `tests/phase2-sidebar-prefetch.test.ts`, `site-reports/PHASE_2_SIDEBAR_PREFETCH_OPTIMIZATION_REPORT.md` |
| Database / RLS / RPC / Migrations | Unchanged (`0` DB operations executed) |
| Workspace `.next` Dev Directory | Untouched (isolated build ran in scratch) |

---

## 20. Phase 2 Completion Assessment

**Status:** **COMPLETE IN REPOSITORY (PENDING OWNER DEPLOYMENT & LIVE PRODUCTION VERIFICATION)**  
All Phase 2 code edits, automated tests (`19/19`), static checks (`typecheck`, `lint`), isolated production build + chunk verification (`prefetch:!1` x`3`), and documentation deliverables are verified complete and ready for owner review.
