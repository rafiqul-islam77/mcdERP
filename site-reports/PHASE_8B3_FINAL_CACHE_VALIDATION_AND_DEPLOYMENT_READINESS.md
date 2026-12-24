# PHASE 8B-3 — FINAL CACHE VALIDATION & DEPLOYMENT READINESS REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Next.js Version:** `15.5.28` (`unstable_cache` + `revalidateTag`)  
**Verification Date (Asia/Dhaka):** 2026-12-24 20:15 +06:00  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`  
**Mode:** Strictly Audit & Verification Only — **zero application code changes, zero SQL/DB mutations, zero commit/push/deploy.**

---

## 1. Executive Summary

Independent verification of Phase 8B-3 (`src/lib/cache/reference-cache.ts`, 4 integrated readers, 4 mutation invalidators) found **zero critical or high-severity defects**, **zero authorization leaks**, **zero auth/permission/stock-balance caching**, and **exact historical report calculation parity** across Scenarios A–D.

Because **live Vercel multi-instance `unstable_cache` / `revalidateTag` runtime behavior** has **not** yet been exercised on a deployed Vercel environment (only mocked `next/cache` unit tests + `next build` + live read-only cold baseline), **Production Readiness is honestly classified as `CONDITIONAL`** pending the standard post-deploy smoke verification checklist listed in Sections 22–25.

---

## 2. Initial Repository State

- **Branch / HEAD:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`
- **Modified tracked files (`10`):** `daily-entry.ts`, `floor-locations.ts`, `floors.ts`, `needle.ts`, `system-settings.ts`, `dashboard-data-service.ts`, `display-data-service.ts`, `phase3-cache-db.ts`, `daily-report-service.ts`, `shared-analytics-data.ts`.
- **Untracked files:** `src/lib/cache/reference-cache.ts`, Phase 8B-1 & 8B-2 SQL migrations, Phase 8B-1/8B-2/8B-3 tests, and prior Phase 8 reports.
- **`vercel.json`:** `{ "$schema": "https://openapi.vercel.sh/vercel.json", "framework": "nextjs" }`.
- **Deployment status:** Phase 8B-1 SQL (`20261224000001`) is **live in production Supabase** (verified earlier); Phase 8B-2 SQL (`20261224000002`) is **prepared locally, not applied**; Phase 8B-1/8B-2/8B-3 **application code is uncommitted locally, not deployed**.

---

## 3. Cache Architecture & Cached Dataset Inventory

Verified through full source inspection of `src/lib/cache/reference-cache.ts` (`322` lines):

- Uses `unstable_cache` and `revalidateTag` from `next/cache` (`next@15.5.28`).
- **Zero** `cookies()`, `headers()`, `SUPABASE_SERVICE_ROLE`, `TOKEN_ENCRYPTION`, `new Map()`, `profiles`, `role_permissions`, `permissions`, or `account_state` references inside the cache module.
- Failed Supabase queries throw inside `fetchFromDb` and are **never** cached as empty datasets.
- `isMissingIncrementalCacheError` matches **only** Next.js missing-cache errors (`incrementalCache missing`, `staticGenerationStore`, `unstable_cache ... outside a request`) — never Supabase/PostgreSQL errors.
- All serialized entries are `< 114 KB` (well under Vercel Data Cache's 2 MB per-entry limit).

| Dataset | Cache Key (`gms-ref-v1::<env>:<host>::...`) | Tags | Configured TTL | Live Size |
|---|---|---|---|---:|
| Floors & embedded locations | `floors-with-locations` | `ref:floors`, `ref:floor-locations` | `600s` | `2.4 KB` (`16` rows) |
| Normal Needle masters | `needles`, `normal` | `ref:needles:normal` | `600s` | `62.8 KB` (`360` rows) |
| Idle Needle masters | `needles`, `idle` | `ref:needles:idle` | `600s` | `7.1 KB` (`42` rows) |
| Normal Needle assignments | `assignments`, `normal` | `ref:assignments:normal` | `600s` | `113.8 KB` (`644` rows) |
| Idle Needle assignments | `assignments`, `idle` | `ref:assignments:idle` | `600s` | `10.1 KB` (`65` rows) |
| Allowlisted public settings | `settings`, `public-allowlist` | `ref:settings:public` | `300s` | `2.8 KB` (`28` rows) |

---

## 4. Cache Key & Environment Isolation

- `getReferenceCacheNamespace()` derives `${VERCEL_ENV || NODE_ENV}:${sanitizedHost}` from `NEXT_PUBLIC_SUPABASE_URL` — zero secrets, preventing Preview/Staging/Production collisions.
- Verified via unit test (`production:proj-a.supabase.co` !== `preview:proj-b.supabase.co`).

---

## 5. Cache Expiration & Direct SQL Change Freshness (`CACHE-TTL-SWR-001`)

- In Next.js `15.5.28`, `unstable_cache` time-based `revalidate` uses **stale-while-revalidate (SWR)** semantics: after `600s` / `300s` elapses, the **first** request still receives the stale entry while triggering background revalidation, and subsequent requests receive the fresh entry.
- Only `revalidateTag()` (invoked by app mutation actions) triggers immediate invalidation.
- **Assessment:** For direct SQL Editor edits bypassing Next.js actions, `600s`/`300s` are **soft SWR revalidation windows**, not hard upper-bound freshness guarantees. Acceptable for reference metadata/labels; stock mutations and authorization checks always bypass the cache.

---

## 6. Mutation Invalidation Coverage & Failure Behavior

Verified every mutation branch across all 4 mutation files:

| File | Action | Tags Invalidated | Branch Coverage |
|---|---|---|---|
| `floors.ts` | `createFloorAction`, `updateFloorAction`, `toggleFloorActiveAction` | `ref:floors` | **Complete** (after DB commit + audit log) |
| `floor-locations.ts` | `createFloorLocationAction`, `updateFloorLocationAction`, `toggleFloorLocationActiveAction` | `ref:floor-locations`, `ref:floors` | **Complete** |
| `needle.ts` | `toggleNeedleFloorAction` | `ref:assignments:idle` or `ref:assignments:normal` | **Complete** (placed before BOTH early-return & fallback paths) |
| `needle.ts` | `bulkSetNeedleFloorsAction` | `ref:assignments:idle` or `ref:assignments:normal` | **Complete** |
| `needle.ts` | `inlineUpdateNeedleCellAction` | `ref:needles:idle` or `ref:needles:normal` | **Complete** |
| `needle.ts` | `createNeedleAction`, `deleteNeedleAction` | `ref:needles:*`, `ref:assignments:*` | **Complete** |
| `system-settings.ts` | `updateSystemSettingsAction` | `ref:settings:public` (when any allowlisted key updated) | **Complete** (see Low finding `CACHE-INV-PARTIAL-001`) |
| `system-settings.ts` | `saveDigitalDisplaySettingsAction` | `ref:settings:public` | **Complete** |
| `system-settings.ts` | `saveOrganogramSettingsAction` | *(None needed)* | `organogram.*` intentionally excluded from cache allowlist |

- **Invalidation failure handling:** `revalidateReferenceTags()` catches and logs (`console.error('[reference-cache] Failed to invalidate tag "..."')`) so committed writes are never falsely reported as failed. Because `getNeedleMasterDataAction` (admin UI) reads live from Supabase, and stock mutations validate authoritatively inside PostgreSQL, stale reference metadata cannot authorize invalid mutations or corrupt ledger transactions.

---

## 7. Historical Stock Calculation Parity (Scenarios A–D)

Executed via isolated scratch script `verify_phase8b3_scenarios.ts` exercising `getBatchDailyReportData` with mocked `unstable_cache` / `revalidateTag`:

| Scenario | Test | Result |
|---|---|---|
| **A — Assignment added** | Assign `iRun` to `f2`, invalidate `ASSIGNMENTS_NORMAL`, reload | **PASS** (`f2` row appears with exact `present = 40`) |
| **B — Assignment removed** | Remove `iRun` from `f2`, invalidate `ASSIGNMENTS_NORMAL`, reload | **PASS** (`f2` row removed cleanly) |
| **C — Needle master modified** | Update `brand` to `UPDATED-BRAND`, invalidate `NEEDLES_NORMAL`, reload | **PASS** (`brand === 'UPDATED-BRAND'`) |
| **D — Floor deactivated** | Set `f1.active = false`, invalidate `FLOORS`, reload historical report | **PASS** (`f1` historical `present = 120` preserved) |

---

## 8. Authorization, Dashboard, Display & Daily Entry Compatibility

- **Auth & RBAC order preserved:** `requireActiveAccount()` / `getActiveApiActor()` / `filterAuthorizedFloorIds()` execute **before** reading cached reference data; cached global `floors`/`assignments` are filtered in-memory by live-authorized `floorIds` **after** reading. Zero imports of `reference-cache` or `unstable_cache` in `src/lib/auth/index.ts`, `src/lib/permissions/index.ts`, or `src/app/actions/daily-entry.ts`.
- **Dashboard:** Manual **Load Dashboard** only, IndexedDB cache (`v:2`) unchanged, Phase 8B-1 summary RPC authoritative.
- **Digital Display:** Hourly stats refresh (`60m`), Organogram independence (`includeOrganogram: false`), slide rotation, and auth checks unchanged (`6/6` tests pass).
- **Daily Entry & Offline:** Zero changes to writes, pending queue, drafts, Realtime, or IndexedDB schemas; Phase 8B-2 `getDailyEntrySheetAction` RPC reuse preserved.

---

## 9. Cold vs Warm Performance & Verification Evidence

| Metric | Cold Baseline (Live Measured Read-Only) | Warm Cache Hit (Unit-Verified / Projected on Vercel) |
|---|---:|---:|
| Supabase HTTP Requests | **`7`** (`floors`:1, `nItems`:1, `iItems`:1, `nAssign`:2, `iAssign`:1, `settings`:1) | **`0`** (`-100%` of ref traffic) *(Projected — pending live Vercel verification)* |
| Supabase Response Bytes | **`198,922 B`** (`198.9 KB`) | **`0 B`** *(Projected)* |
| Wall RTT from Dhaka | **`2,946.2 ms`** | Next.js Data Cache local/edge read *(Not yet measured on Vercel)* |

*Note:* Real Vercel multi-instance `unstable_cache` sharing and live `revalidateTag` propagation are **Not verified** (no deployed Vercel runtime available in this verification task).

---

## 10. Regression Test, Typecheck, Lint & Build Results

| Verification | Result | Notes |
|---|---|---|
| Phase 1, 3, 5, 6, 7, Post-Phase 7, 8B-1, 8B-2, 8B-3 tests (`npx tsx --test`) | **54 / 54 PASS** | `0` fail, `0` skipped |
| Digital Display tests (`node --test tests/digital-display.test.cjs`) | **6 / 6 PASS** | `0` fail |
| Scenarios A–D historical parity (`verify_phase8b3_scenarios.ts`) | **4 / 4 PASS** | Assignment add/remove, master edit, floor deactivate |
| `npm run typecheck` | **PASS** (exit `0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (exit `0`) | Warnings only (zero errors) |
| `npm run build` | **PASS** (exit `0`) | 50/50 pages generated cleanly |

---

## 11. Findings & Remaining Risks Table

| Finding | Severity | Evidence | Required Action |
|---|---|---|---|
| `CACHE-RT-001` — Real Vercel multi-instance cache hit/miss & `revalidateTag` propagation not yet tested live | **Medium** (Operational) | Mocked `next/cache` unit tests pass; no live deployed Vercel runtime available | Execute post-deploy smoke test on Vercel (confirm cache reuse + immediate reflection after editing a needle/setting) |
| `CACHE-TTL-SWR-001` — Next.js 15 `revalidate: 600`/`300` is SWR, not a hard upper bound for direct SQL edits | **Low** | Next.js 15 `unstable_cache` semantics | Document accurately (already done here); no code change needed unless direct SQL edits require hard expiry |
| `CACHE-INV-PARTIAL-001` — Partial multi-setting failure in `updateSystemSettingsAction` skips `revalidateReferenceTags` | **Low** | `src/app/actions/system-settings.ts` lines 459–545 (loop throws before line 544) | Optional future minor polish: move `revalidateReferenceTags` into `finally` if `anyUpserted` is true |
| `CACHE-PAG-001` — `getCachedFloorsWithLocations` does not use `fetchAllRowsPaginated` | **Low** | `src/lib/cache/reference-cache.ts` lines 178–182 (`16` floors today vs `1,000` cap) | Optional future-proofing if factory exceeds `500` floors |

---

## 12. Deployment Prerequisites, Rollback & Final Decision

- **Release prerequisites:**
  1. Commit and deploy Phase 8B-1 + 8B-2 + 8B-3 application code (Phase 8B-1 SQL already live).
  2. Apply `supabase/migrations/20261224000002_phase8b2_closing_stock_activity_dates_rpc.sql` to production Supabase (safe before or after app deploy).
  3. Post-deploy smoke tests: (a) **Load Dashboard** (Dec 2026 All Floors matches authoritative values `~26,870 / ~7,696 / ~518`), (b) Closing Stock Excel export, (c) edit a harmless setting/needle label & verify immediate refresh across two requests.
- **Rollback:** Revert the 4 reader edits to bypass `reference-cache.ts` immediately (zero DB migration rollback required).
- **Production Readiness Decision:** **`CONDITIONAL`** — repository code is clean, secure, and verified across all local tests/parity checks; full readiness completes upon live Vercel multi-instance cache-hit & invalidation smoke verification.
