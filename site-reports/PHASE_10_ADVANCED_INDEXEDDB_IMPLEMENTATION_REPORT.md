# PHASE 10 — ADVANCED INDEXEDDB & LOCAL DATA ARCHITECTURE IMPLEMENTATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Date (Asia/Dhaka):** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `0526d78` *(Phase 9 committed cleanly)*  
**Execution Status:** Repository implementation, tests, typecheck, and lint completed. **Zero Supabase/SQL changes, zero destructive IndexedDB migrations, zero commit/push/deploy.**

---

## 1. Executive Summary

Phase 10 introduces an isolated, strictly additive local reference-data IndexedDB database (`mcd_erp_reference_cache_v1`, v`1`) under `src/lib/offline/local-data/` while leaving **all** existing browser storage databases, object stores, drafts, pending transactions, Dashboard cache (`v:2`), and the Phase 9 Service Worker completely untouched.

- **Existing data safety:** `mcd_erp_daily_entry_v1` (v`5`, 12 stores) and `mcd_erp_analytics_cache_v1` (v`1`, 2 stores) were **not** modified, renamed, upgraded, or reset.
- **Zero new dependencies:** Uses native browser IndexedDB APIs + `navigator.storage` feature detection.
- **Zero extra Supabase requests:** Only passively persists already-authorized SSR Floor master data (`initialFloors` on Dashboard) and cleans up disposable reference records on explicit Sign Out (`sidebar.tsx`).

---

## 2. Initial Repository State & Browser Storage Inventory

- **Branch / HEAD:** `implement-1.00-PWA-switching-supabase-optimization` @ `0526d78`
- **Dependencies:** No IndexedDB wrapper library installed (`next@15.5.28`, `react@18.3.1`, `@supabase/*`); none added.

| Storage | Purpose | Existing / New | Schema Changed | Data Protected |
|---|---|---|---|---|
| `mcd_erp_daily_entry_v1` (IDB v`5`, 12 stores) | Daily Entry drafts, pending sync queue, master catalog, assignments, 30-day stock history/baselines/snapshots | Existing | **No** | **Yes** |
| `mcd_erp_analytics_cache_v1` (IDB v`1`, 2 stores) | Dashboard snapshots (`v:2`, 25-entry LRU) & Organogram snapshots (`v:1`) | Existing | **No** | **Yes** |
| `mcd_erp_reference_cache_v1` (IDB v`1`, 1 store: `reference_records`) | Approved, disposable local reference metadata (`floors`, `floor_locations`, `needles_*`, `assignments_*`, `settings_*`) | **New** | **Additive only** | **Yes** |
| Service Worker Cache Storage (`gms-mcd-pwa-*`) | Public icons, `/logo.webp`, `/_next/static/*`, `/offline.html` | Existing (Phase 9) | **No** | **Yes** |
| `localStorage` | Heartbeat coordination (`mcd_erp_heartbeat_meta_<userId>`) & multi-tab sync scope lease | Existing | **No** | **Yes** |
| `sessionStorage` | None | N/A | N/A | N/A |

---

## 3. New Local Data Architecture (`src/lib/offline/local-data/`)

| File | Responsibility |
|---|---|
| `types.ts` | `LocalReferenceDataset`, `LocalReferenceRecord<T>`, `FreshnessStatus`, `LocalReferenceReadResult<T>`, `StorageCapacitySnapshot`, and unused type-only `FutureSyncMetadataPlaceholder` for Phase 11 |
| `scope.ts` | Secret-free composite keys `env:<host>::u:<userId>::f:<floorId>::c:<category>::ds:<dataset>::v:<schemaVersion>` |
| `cache-policy.ts` | Explicit per-dataset `softTtlMs`, `hardMaxAgeMs`, `maxBytes`, `maxRecordsPerDataset`, global `MAX_TOTAL_REFERENCE_RECORDS = 250`, UTF-8 byte estimator, `evaluateRecordFreshness()` |
| `database.ts` | Safe `openReferenceCacheDb()` with `onversionchange` clean close, `onblocked` graceful fallback, strict `tx.oncomplete` commit helper, user/epoch guard, read-only `getBrowserStorageCapacity()` (never calls `navigator.storage.persist()`) |
| `repository.ts` | Typed `readLocalReferenceRecord`, atomic `writeLocalReferenceRecord` (foreign-user purge, epoch guard, size & retention caps), and `clearLocalReferenceCache` |
| `reference-data.ts` | High-level helpers (`writeAuthorizedFloorsSnapshot`, `readAuthorizedFloorsSnapshot`, `writeAuthorizedSettingsSnapshot`, `readAuthorizedSettingsSnapshot`, `clearUserReferenceDataOnSignOut`) |

---

## 4. Per-Dataset Freshness & Retention Policies

| Dataset | Soft TTL | Hard Max Age (Offline Limit) | Max Payload Bytes | Max Records |
|---|---:|---:|---:|---:|
| `floors` | `1h` | `7d` | `256 KB` | `50` |
| `floor_locations` | `1h` | `7d` | `128 KB` | `50` |
| `needles_normal` | `30m` | `7d` | `1 MB` | `50` |
| `needles_idle` | `30m` | `7d` | `512 KB` | `50` |
| `assignments_normal` | `10m` | `24h` | `1 MB` | `50` |
| `assignments_idle` | `10m` | `24h` | `512 KB` | `50` |
| `settings_display` / `settings_report` | `15m` | `7d` | `128 KB` | `25` |

*Relationship to Phase 8 server cache:* Server-side `unstable_cache` uses `10m` SWR (`master data`) / `5m` SWR (`public settings`). Local browser `assignments_*` uses a matching `10m` soft TTL and tighter `24h` offline hard cap; authoritative inventory mutations and online permission checks always bypass both caches.

---

## 5. Minimal Application Integrations

1. **`src/components/layout/sidebar.tsx`:** Explicit Sign Out calls `void clearUserReferenceDataOnSignOut()` alongside existing `clearAnalyticsCache()` — wipes ONLY `mcd_erp_reference_cache_v1` (never touches `mcd_erp_daily_entry_v1` drafts or pending operations).
2. **`src/components/dashboard/dashboard-client.tsx`:** Passive non-blocking `useEffect` stores already-authorized SSR `initialFloors` via `writeAuthorizedFloorsSnapshot({ userId, floors: initialFloors })` — **`0` extra Supabase requests**, manual **Load Dashboard** unchanged, `mcd_erp_analytics_cache_v1` (`v:2`) unchanged.

*(Note: Daily Entry master/offline storage already lives in `mcd_erp_daily_entry_v1` and was intentionally left untouched to guarantee zero risk to active drafts or pending operations.)*

---

## 6. Security, Multi-Tab, Failure Handling & Phase 11 Readiness

- **User, floor, category & environment isolation:** Keys include `env:<host>`, `u:<userId>`, `f:<floorId>`, `c:<category>`, `ds:<dataset>`, `v:<schemaVersion>`. Writing for a new user purges foreign-user entries atomically; epoch guard blocks late async writes after sign-out/switch.
- **No auth/permission/stock caching:** Local records are never used as authorization proof or stock ledger authority. Zero imports of `local-data` in `src/lib/auth/index.ts`, `daily-entry-db.ts`, `phase3-cache-db.ts`, or `public/sw.js`.
- **Multi-tab & failure handling:** `db.onversionchange` closes connections cleanly; `onblocked` resolves `null` without deleting DB or crashing; unavailable IDB, open failure, tx abort, quota exceeded, oversized payload, and circular JSON all resolve `null` without throwing or affecting Supabase operations.
- **Storage persistence:** `getBrowserStorageCapacity()` feature-detects `navigator.storage.estimate()` / `persisted()`. Automatic `navigator.storage.persist()` is **not** called (user-facing control deferred to Phase 13).
- **Phase 11 readiness:** Type-only `FutureSyncMetadataPlaceholder` prepared; zero 7-day sync, change feeds, or background sync implemented.

---

## 7. Verification Summary

| Area | Result | Evidence |
|---|---|---|
| Existing pending queue & drafts | **Preserved** | `mcd_erp_daily_entry_v1` (v`5`) untouched (source & static test verified) |
| Existing Dashboard cache | **Preserved** | `mcd_erp_analytics_cache_v1` (`v:2`) untouched |
| New local reference storage | **PASS** | `tests/phase10-advanced-indexeddb.test.ts` (**5/5**) |
| Multi-tab & failure handling | **PASS** | `versionchange`, `blocked`, abort, quota, oversized, circular, unavailable IDB tested |
| User/floor/category/env isolation | **PASS** | Purge on switch, epoch late-write guard, distinct composite keys |
| Phase 1–10 regression suites | **69 / 69 PASS** | `npx tsx --test` (`0` fail, `0` skipped) |
| Digital Display tests | **6 / 6 PASS** | `node --test tests/digital-display.test.cjs` |
| `npm run typecheck` | **PASS** (exit `0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (exit `0`) | Zero errors, zero warnings in new `local-data/` modules |
| `npm run build` | **PASS** (exit `0`) | 51/51 pages generated cleanly |
| Real Chrome/Edge/Android/iOS browser IDB test | **Not verified** | Requires deployed/live browser session |

---

## 8. Created & Modified Files

- **Created:** `src/lib/offline/local-data/{types.ts,scope.ts,cache-policy.ts,database.ts,repository.ts,reference-data.ts}`, `tests/phase10-advanced-indexeddb.test.ts`, `site-reports/PHASE_10_ADVANCED_INDEXEDDB_IMPLEMENTATION_REPORT.md`
- **Modified:** `src/components/layout/sidebar.tsx` (`+2 / -0`), `src/components/dashboard/dashboard-client.tsx` (`+7 / -0`)

---

## 9. Remaining Risks & Rollback

1. **Browser-level verification:** Unit tests use an isolated mock `IDBFactory`; live multi-tab IndexedDB behavior on Chrome/Edge/Android/iOS should be confirmed during post-deploy QA.
2. **Rollback:** Revert the two small integration edits (`sidebar.tsx`, `dashboard-client.tsx`) and remove `src/lib/offline/local-data/`. Zero database or existing IndexedDB migration rollback required.
