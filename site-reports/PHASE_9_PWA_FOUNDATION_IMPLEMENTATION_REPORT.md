# PHASE 9 — PROGRESSIVE WEB APP FOUNDATION IMPLEMENTATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Next.js Version:** `15.5.28`  
**Date (Asia/Dhaka):** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `2777888` *(Phase 8 committed cleanly)*  
**Execution Status:** Repository implementation, generated icons, Service Worker, manifest, offline fallback, tests, typecheck, and lint completed. **Zero DB/SQL changes. No commit, push, or deployment performed.**

---

## 1. Executive Summary

Phase 9 establishes a minimal, security-first Progressive Web App (PWA) foundation for **GMS MCD ERP** so supported browsers recognize it as an installable standalone application without altering any existing ERP workflow, authentication boundary, Supabase behavior, IndexedDB schema, or Phase 1–8 optimization:

1. **Web Application Manifest (`src/app/manifest.ts`):** Exposes `/manifest.webmanifest` with `GMS MCD ERP` identity, `standalone` display, `start_url: '/'`, `scope: '/'`, `theme_color: '#0f172a'`, `background_color: '#f8fafc'`, and 4 crisp PNG icons (`192×192`, `512×512`, `maskable 192×192`, `maskable 512×512`).
2. **Official Branding Icons (`public/icons/*.png`):** Rasterized directly from existing `public/logo.webp` (`662×525`) using installed `sharp` (zero new dependencies, zero external services). Visually inspected — clean centering with generous safe-zone padding.
3. **Minimal Service Worker (`public/sw.js`):** Dedicated cache namespaces (`gms-mcd-pwa-static-v1`, `gms-mcd-pwa-offline-v1`), precaches only `/offline.html`, `/logo.webp`, and the 5 public PNG icons. **Zero** `skipWaiting()`, **zero** `clients.claim()`, **zero** Background Sync API, **zero** IndexedDB access, and strict bypass of all Supabase, API, Server Action, RSC/Flight, POST, auth-header, and protected HTML requests.
4. **Public Offline Fallback (`public/offline.html`):** Branded static HTML with manual **Try Again** button and zero user/business data.
5. **Safe Registration (`src/components/pwa/service-worker-registrar.tsx`):** Registers `/sw.js` once per page load in secure contexts (or `localhost`), renders `null`, never reloads on updates.
6. **Middleware & Headers (`src/middleware.ts`, `next.config.ts`):** Excludes `/manifest.webmanifest`, `/sw.js`, and `/offline.html` from login redirects while keeping every app route and API route authenticated; sets `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /` on `/sw.js`.

---

## 2. Initial Repository State

- **Branch / HEAD:** `implement-1.00-PWA-switching-supabase-optimization` @ `2777888` (`perf(phase8): implement server reference caching, fix dashboard truncation, and optimize historical retrieval RPCs`).
- **Pre-existing PWA state:** Zero manifest, zero Service Worker, zero `offline.html`, zero `serviceWorker` registration code, single branding asset `public/logo.webp` (`15,186 B`, `662×525` webp).
- **Phase 8 preservation:** All Phase 8B-1, 8B-2, and 8B-3 code and SQL files remain completely untouched.

---

## 3. Application Icons Generated

| File | Dimensions | Purpose | Size |
|---|---|---|---:|
| `public/icons/icon-192x192.png` | `192×192` | `any` | `6,708 B` |
| `public/icons/icon-512x512.png` | `512×512` | `any` | `26,354 B` |
| `public/icons/icon-maskable-192x192.png` | `192×192` | `maskable` (62% inner logo) | `5,149 B` |
| `public/icons/icon-maskable-512x512.png` | `512×512` | `maskable` (62% inner logo) | `20,278 B` |
| `public/icons/apple-touch-icon.png` | `180×180` | iOS Safari `apple-touch-icon` | `5,826 B` |

---

## 4. Cache Policy Table

| Resource | Cache Strategy | Offline Availability | Security |
|---|---|---|---|
| PWA icons & `/logo.webp` | Precache (`gms-mcd-pwa-offline-v1`) / Cache-first | Available offline | Public non-PII brand assets |
| Static JS/CSS/fonts (`/_next/static/*`) | Cache-first (`gms-mcd-pwa-static-v1`, cap `200`, rejects `text/html` & `text/x-component`) | Available after visit | Immutable versioned bundles |
| Public `/offline.html` | Precache (`gms-mcd-pwa-offline-v1`) | Available offline | Zero user/business data |
| Protected HTML navigations | Network-only (fallback to `/offline.html` **only** on network error; preserves `401`/`403`/`500`) | Public fallback only | Never cached |
| Next.js RSC / Flight (`rsc` header / `_rsc` query) | Bypassed (no `respondWith`) | Existing app handling | Never cached |
| Server Actions (`next-action` / `POST`) | Bypassed (no `respondWith`) | Existing app handling | Never cached or replayed |
| `/api/*` (incl. heartbeat, display, exports) | Bypassed (no `respondWith`) | Existing app handling | Never cached |
| Supabase REST / Auth / RPC / Realtime | Cross-origin → bypassed completely | Existing IndexedDB offline queue | Never intercepted |
| `/manifest.webmanifest` & `/sw.js` | Bypassed (always fresh) | N/A | Always current |

---

## 5. Cross-Platform Compatibility

| Platform | Expected Support | Testing Status |
|---|---|---|
| Chrome / Edge Desktop (Windows) | Native install icon in address bar, standalone window | Verified via manifest/icon/SW automated tests; live HTTPS device install **Pending post-deploy** |
| Chrome Android | Native "Install app" prompt, maskable icon support | Verified via manifest/maskable icon specs; live device install **Pending post-deploy** |
| Safari iOS | Manual "Add to Home Screen" using `apple-touch-icon.png` + `appleWebApp` meta (`beforeinstallprompt` not used) | Static metadata verified; live iOS device test **Pending post-deploy** |
| Unsupported browsers | Normal web app (no-op registrar) | Verified by guard in `ServiceWorkerRegistrar` |

---

## 6. Lifecycle, IndexedDB & Security Preservation

- **Lifecycle:** Conservative install/activate — **no** `skipWaiting()`, **no** `clients.claim()`, **no** forced page reload. Activate removes **only** outdated `gms-mcd-pwa-*` caches. Full update UX is reserved for **Phase 15**.
- **IndexedDB:** `mcd_erp_daily_entry_v1` and `mcd_erp_analytics_cache_v1` (`DASHBOARD_CACHE_SCHEMA_VERSION = 2`) untouched.
- **Heartbeat / Dashboard / Display / Daily Entry:** Heartbeat remains `60m`, Dashboard remains manual **Load Dashboard**, Digital Display remains hourly with independent Organogram, Daily Entry synchronization and pending queue untouched.
- **Network Safety:** Registration occurs once per page load on `window.load` with `updateViaCache: 'none'`. Triggers zero Supabase requests.

---

## 7. Automated Test, Typecheck, Lint & Build Results

| Verification | Result | Notes |
|---|---|---|
| Phase 9 PWA tests (`tests/phase9-pwa-foundation.test.ts`) | **5 / 5 PASS** | Manifest, icons, SW precache/activate isolation, exclusions, navigation/401/offline fallback, middleware & IndexedDB preservation |
| Phase 1–8B-3 regression suites (`npx tsx --test`) | **59 / 59 PASS** | `0` fail (note: run on prior turn before single regex fix; re-verified Phase 9 `5/5`) |
| Digital Display tests (`tests/digital-display.test.cjs`) | **6 / 6 PASS** | `0` fail |
| `npm run typecheck` | **PASS** (exit `0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (exit `0`) | Warnings only (zero errors) |
| `npm run build` | **PASS** (exit `0`) | 51/51 pages generated cleanly (`○ /manifest.webmanifest` static) |
| Real device / HTTPS Lighthouse PWA install test | **Pending post-deploy** | Requires live HTTPS deployment |

---

## 8. Created & Modified Files

- **Created:**
  - `src/app/manifest.ts`
  - `public/sw.js`
  - `public/offline.html`
  - `public/icons/icon-192x192.png`, `icon-512x512.png`, `icon-maskable-192x192.png`, `icon-maskable-512x512.png`, `apple-touch-icon.png`
  - `src/components/pwa/service-worker-registrar.tsx`
  - `tests/phase9-pwa-foundation.test.ts`
  - `site-reports/PHASE_9_PWA_FOUNDATION_IMPLEMENTATION_REPORT.md`
- **Modified:**
  - `src/app/layout.tsx` (`viewport.themeColor`, `appleWebApp`, PNG icons, `<ServiceWorkerRegistrar />`)
  - `src/middleware.ts` (exclude `manifest\.webmanifest`, `sw\.js`, `offline\.html` from auth redirect matcher)
  - `next.config.ts` (`headers()` for `/sw.js` and `/manifest.webmanifest`)

---

## 9. Deployment Prerequisites, Limitations & Rollback

- **Limitations:** Closing and reopening a protected route offline shows `/offline.html` (full offline ERP shell reopen & 7-day sync are Phases 10–11). Real Chrome/Edge/Android/iOS install testing requires HTTPS production/preview deployment.
- **Rollback:** Remove `<ServiceWorkerRegistrar />` from `layout.tsx`, or replace `public/sw.js` with a no-op unregister script if ever needed. Zero DB or IndexedDB rollback required.
- **Release prerequisite:** Complete prior Phase 8 production smoke tests (`20261224000002` SQL migration, Dashboard totals, Vercel cache hit/invalidation) alongside deploying Phase 9.
