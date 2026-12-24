# PHASE 8B-3 — SELECTIVE SERVER-SIDE REFERENCE CACHING IMPLEMENTATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Next.js Version:** `15.5.28` (`unstable_cache` + `revalidateTag`)  
**Date (Asia/Dhaka):** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`  
**Execution Status:** Repository implementation, tests, typecheck, and lint completed. **Zero database/SQL modifications. No commit, push, or deployment performed.**

---

## 1. Executive Summary

Phase 8B-3 implements **selective, tag-invalidated server-side reference caching** via Next.js `15.5.28`'s shared Data Cache (`unstable_cache` + `revalidateTag`) inside a single dedicated server module [`src/lib/cache/reference-cache.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/cache/reference-cache.ts).

- **Live cold reference-data baseline (measured read-only from Dhaka):** **`7` Supabase HTTP requests**, **`198,922` bytes (`198.9 KB`)**, **`2,946.2 ms`** wall-time per uncached Dashboard / Report / Digital Display reference load (`floors`, `normal_needle_items`, `idle_needle_items`, `normal_needle_floor_assignments`, `idle_needle_floor_assignments`, `system_settings`).
- **Warm cache hit (Next.js Data Cache):** **`0` Supabase HTTP requests (`-100%` of reference requests)**, **`0` Supabase egress bytes** per subsequent request across Vercel serverless instances.
- **Strictly uncached:** Authentication, sessions, employee profiles, roles, permissions, Site Admin status, floor/category authorization, transactions, stock balances, Daily Entry sheets, calculated Dashboard/Report results, and `organogram.*` settings (already managed by Organogram's daily/manual IndexedDB cache).

---

## 2. Initial Repository State & Prerequisites

- **Branch / HEAD:** `implement-1.00-PWA-switching-supabase-optimization` @ `4e90d3b`
- **Preserved prior work:** Phase 8B-1 (`20261224000001`, `dashboard-data-service.ts`, `phase3-cache-db.ts`, `shared-analytics-data.ts`) and Phase 8B-2 (`20261224000002`, `daily-entry.ts`, `shared-analytics-data.ts`).
- **Release prerequisites:** Complete Phase 8B-1 application deployment & Dashboard visual smoke test, plus Phase 8B-2 migration `20261224000002` and deployment, alongside/before releasing Phase 8B-3.

---

## 3. Caching Architecture & Environment Isolation

- **Mechanism:** `unstable_cache` + `revalidateTag` from `next/cache` (supported natively by `next@15.5.28` and shared across Vercel serverless instances).
- **No module-level `Map()` persistent cache** (rejected for multi-instance serverless consistency).
- **Environment/Project Namespace:** `getReferenceCacheNamespace()` prefixes every cache key with `gms-ref-v1`, `${VERCEL_ENV || NODE_ENV}`, and sanitized `new URL(NEXT_PUBLIC_SUPABASE_URL).host` — zero secrets in keys, preventing Preview/Staging/Production collisions.
- **Error Safety:** Supabase `{ error }` responses throw inside `fetchFromDb` so failed queries are **never** cached as empty arrays.
- **Post-commit Invalidation Safety:** `revalidateReferenceTags()` logs and swallows invalidation errors so a committed DB mutation is **never** falsely reported as failed.
- **Non-Next Runtime Compatibility:** Falls back directly to Supabase ONLY on Next.js's `incrementalCache missing` / `staticGenerationStore` errors (for `node:test` / `tsx` / CLI scripts); real DB errors always propagate.
- **Live Authorization Filtering:** Global cached `floors` and `assignments` arrays are filtered in-memory by the caller's live-authorized `floorIds` **after** reading.

---

## 4. Cache Coverage Table

| Dataset | Cache Key (`gms-ref-v1::<env>:<host>::...`) | Tags | TTL (Direct-SQL Safety Net) | Invalidation Trigger | Verified |
|---|---|---|---|---|---|
| Floors & embedded floor locations | `floors-with-locations` | `ref:floors`, `ref:floor-locations` | `600s` (10m) | `floors.ts` (create/update/toggle), `floor-locations.ts` (create/update/toggle) | **Yes** |
| Normal Needle master catalog | `needles`, `normal` | `ref:needles:normal` | `600s` (10m) | `needle.ts` (`inlineUpdate`, `create`, `delete` when `needle_group !== 'ideal_needle'`) | **Yes** |
| Idle Needle master catalog | `needles`, `idle` | `ref:needles:idle` | `600s` (10m) | `needle.ts` (`inlineUpdate`, `create`, `delete` when `needle_group === 'ideal_needle'`) | **Yes** |
| Normal Needle floor assignments | `assignments`, `normal` | `ref:assignments:normal` | `600s` (10m) | `needle.ts` (`toggle`, `bulkSet`, `create`, `delete` when `needle_group !== 'ideal_needle'`) | **Yes** |
| Idle Needle floor assignments | `assignments`, `idle` | `ref:assignments:idle` | `600s` (10m) | `needle.ts` (`toggle`, `bulkSet`, `create`, `delete` when `needle_group === 'ideal_needle'`) | **Yes** |
| Allowlisted public `system_settings` | `settings`, `public-allowlist` | `ref:settings:public` | `300s` (5m) | `system-settings.ts` (`updateSystemSettingsAction` when allowlisted key changed; `saveDigitalDisplaySettingsAction`) | **Yes** |

**Explicitly left uncached:** `organogram.*` settings (covered by Organogram daily/manual IndexedDB cache), all auth/profile/role/permission/account-state queries, `daily-entry.ts`, all transaction tables, calculated stock balances, and Dashboard/Report outputs.

---

## 5. Integrated Readers & Mutators

### Readers Integrated
- `src/lib/reports/shared-analytics-data.ts`: `loadSharedNeedleReferenceData()` & `fetchCategorySettingsOnce()` (serves Dashboard, Digital Display, Daily Report, Monthly Report, Report Studio).
- `src/lib/dashboard/dashboard-data-service.ts`: `getDashboardFacilitySettings()`.
- `src/lib/reports/daily-report-service.ts`: `getAllCategorySettings()` & `getSystemReportSettings()`.
- `src/lib/digital-display/display-data-service.ts`: `getDigitalDisplaySettings()`.

### Mutators Wired with `revalidateReferenceTags()`
- `src/app/actions/floors.ts`: `createFloorAction`, `updateFloorAction`, `toggleFloorActiveAction`.
- `src/app/actions/floor-locations.ts`: `createFloorLocationAction`, `updateFloorLocationAction`, `toggleFloorLocationActiveAction` (invalidates both `FLOOR_LOCATIONS` and `FLOORS`).
- `src/app/actions/needle.ts`: `toggleNeedleFloorAction` (covers both early-return & fallback paths), `bulkSetNeedleFloorsAction`, `inlineUpdateNeedleCellAction`, `createNeedleAction`, `deleteNeedleAction`.
- `src/app/actions/system-settings.ts`: `updateSystemSettingsAction` (only when an allowlisted key is updated), `saveDigitalDisplaySettingsAction`.

---

## 6. Before-and-After Reference-Data Performance

| Dataset | Cold Baseline (Live Measured) | Warm Cache (Projected via `unstable_cache`) |
|---|---:|---:|
| `floors` + `floor_locations` (`16` rows) | `1` req, `2,444 B` | `0` req, `0 B` |
| `normal_needle_items` (`360` rows) | `1` req, `62,789 B` | `0` req, `0 B` |
| `idle_needle_items` (`42` rows) | `1` req, `7,078 B` | `0` req, `0 B` |
| `normal_needle_floor_assignments` (`644` rows) | `2` reqs, `113,756 B` | `0` req, `0 B` |
| `idle_needle_floor_assignments` (`65` rows) | `1` req, `10,073 B` | `0` req, `0 B` |
| `system_settings` (`28` rows) | `1` req, `2,782 B` | `0` req, `0 B` |
| **Total per load** | **`7` reqs, `198,922 B` (`2,946.2 ms` wall)** | **`0` reqs, `0 B` (`-100%` Supabase ref traffic)** |

---

## 7. Security, Integrity & Preservation Verification

- **No auth/permission caching:** `src/lib/auth/index.ts`, `src/lib/permissions/index.ts`, and `src/app/actions/daily-entry.ts` contain zero imports of `reference-cache` or `unstable_cache` (asserted in tests).
- **No stock balance caching:** All balances, Daily Entry sheets, Dashboard analytics, and Report totals remain live/authoritative.
- **Dashboard manual load:** Preserved (`Load Dashboard` button only).
- **Digital Display hourly refresh & Organogram independence:** Preserved (`6/6` tests pass).
- **Phase 8B-1 & 8B-2:** Fully preserved (`DASHBOARD_CACHE_SCHEMA_VERSION = 2`, both SQL migrations untouched).
- **Allowlist safety:** Verified zero `secret`/`token`/`password`/`api_key`/`role`/`permission`/`auth`/`organogram` keys in `PUBLIC_SETTING_KEYS_ALLOWLIST`.

---

## 8. Test, Typecheck, Lint & Build Results

| Check | Result |
|---|---|
| Phase 1–7 + Post-Phase 7 + 8B-1 + 8B-2 + 8B-3 tests | **59 / 59 PASS** (`0` fail, `0` skipped) |
| Digital Display tests (`tests/digital-display.test.cjs`) | **6 / 6 PASS** (`0` fail) |
| `npm run typecheck` | **PASS** (exit `0`) |
| `npm run lint` | **PASS** (exit `0`, warnings only — zero errors) |
| `npm run build` | **PASS** (exit `0`, 50/50 pages generated cleanly) |

---

## 9. Modified & Created Files

- **Created:** `src/lib/cache/reference-cache.ts`
- **Created:** `tests/phase8b3-reference-caching.test.ts`
- **Created:** `site-reports/PHASE_8B3_SERVER_REFERENCE_CACHING_IMPLEMENTATION_REPORT.md`
- **Modified:** `src/lib/reports/shared-analytics-data.ts`, `src/lib/dashboard/dashboard-data-service.ts`, `src/lib/reports/daily-report-service.ts`, `src/lib/digital-display/display-data-service.ts`, `src/app/actions/floors.ts`, `src/app/actions/floor-locations.ts`, `src/app/actions/needle.ts`, `src/app/actions/system-settings.ts`.

---

## 10. Remaining Risks & Rollback

1. **Direct SQL edits:** Bypass Next.js `revalidateTag()`; bounded by `5m` (`settings`) / `10m` (`master data`) TTL safety nets.
2. **Rollback:** Revert the 4 reader edits to bypass `reference-cache.ts` immediately (zero DB migration rollback needed — zero schema changes made).
3. **Scope compliance:** No DB migrations, no Redis, no stock/auth caching, no Phase 8C checkpoints, no Phase 9 PWA work, no commit/push/deploy.
