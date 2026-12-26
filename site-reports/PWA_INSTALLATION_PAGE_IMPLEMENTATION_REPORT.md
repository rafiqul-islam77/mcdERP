# GMS MCD ERP — DEDICATED PWA INSTALLATION PAGE IMPLEMENTATION REPORT

**Route:** `/install` (`https://gms-mcd.vercel.app/install`)  
**Date (Asia/Dhaka):** 2026-12-25  
**Branch / Base Commit:** `main` @ `00390bb`  
**Status:** Implemented & locally verified (no APK/TWA introduced, zero Supabase changes, zero commit/push/deploy).

---

## 1. Implementation Summary

Added a dedicated, public, mobile-responsive browser installation page at **`/install`** reusing the existing GMS MCD ERP PWA foundation (`src/app/manifest.ts`, `public/sw.js`, `public/icons/*`, `public/logo.webp`, and `ServiceWorkerRegistrar`).

- **No APK, Google Play, Android SDK, Bubblewrap, or Digital Asset Links added.**
- **Zero Supabase / auth / database requests** on `/install`.
- **Zero modifications** to `manifest.ts`, `public/sw.js`, `ServiceWorkerRegistrar`, `offline.html`, IndexedDB schemas, Daily Entry, Dashboard, Digital Display, or Reports.

---

## 2. New Route

- **`src/app/install/page.tsx`**: Static Server Component exporting `metadata` (`title: 'Install App'`, `description: 'Install GMS MCD ERP directly from your browser.'`) and rendering `<InstallPageClient />`. Built as `○ /install` (`5.52 kB`, `117 kB` First Load JS).
- Works cleanly when opened directly via WhatsApp, email, or QR code without login.

---

## 3. Login Page Integration

- **`src/app/(auth)/login/page.tsx`**: Added a single small **Install App** `<Link href="/install">` below "Recover Account using Admin Token" inside the existing action links footer. No popups, no duplicate buttons, and no layout disruption.

---

## 4. Authenticated Menu Integration

- **`src/components/layout/sidebar.tsx`**: Added a single **Install App** `<Link href="/install" prefetch={false} onClick={onClose}>` with `Download` icon in the sidebar footer above the Profile link. Preserves Phase 2 `prefetch={false}` discipline on every sidebar link and works on both desktop and mobile drawer.

---

## 5. Native Installation Handling

Implemented in **`src/components/pwa/install-page-client.tsx`**:

- Captures `beforeinstallprompt`, calls `event.preventDefault()`, stores the event in a ref, and enables the **Install App** button.
- Calls `promptEvent.prompt()` **only** following explicit user click (no timers, artificial clicks, or auto-popups).
- Prevents duplicate prompt calls with `promptingRef.current`.
- Handles `userChoice.outcome`:
  - `accepted` -> transitions to **Installation accepted** confirmation and clears the consumed prompt event.
  - `dismissed` -> transitions to **Installation cancelled**, clears the consumed prompt event (Chromium allows each `BeforeInstallPromptEvent` instance to be prompted once), and shows clear browser-menu instructions; if the browser fires a new `beforeinstallprompt`, the **Install App** button re-enables automatically.
- Listens for `appinstalled` and immediately updates status to **App Installed**.
- Uses a bounded `1500 ms` eligibility timeout (`ELIGIBILITY_TIMEOUT_MS`) on Chromium so the UI never stays stuck on `Checking installation availability...` if `beforeinstallprompt` does not fire.
- Cleans up `beforeinstallprompt`, `appinstalled`, `matchMedia` listeners, and timeout on unmount (zero duplicate listeners).

---

## 6. Platform Compatibility

Implemented in **`src/lib/pwa/install-helpers.ts`**:

| Platform | Detection | Behavior |
|---|---|---|
| Android Chrome / Edge / Samsung Internet | `Android` + Chromium token (excluding Firefox) | Native **Install App** prompt when available; otherwise Android Chrome 3-dot menu instructions |
| Windows / Desktop Chrome / Edge | Desktop Chromium token (excluding Firefox & Safari) | Native **Install App** prompt when available; otherwise address-bar install icon / menu instructions |
| iPhone / iPad (incl. iPadOS desktop UA) | `iPhone\|iPad\|iPod` or `Macintosh` + `maxTouchPoints > 1` | Immediate Safari **Add to Home Screen** instructions (never waits for `beforeinstallprompt`) |
| Unsupported (Firefox, desktop Safari, HeadlessChrome) | Fallback | Clear manual guidance recommending Chrome/Edge (Android/Windows) or Safari (iOS) + **Open Web App** (no broken Install button) |

---

## 7. Installed-State Detection

- Checks both `window.matchMedia('(display-mode: standalone)').matches` and iOS `(navigator as Navigator & { standalone?: boolean }).standalone`.
- Listens for `display-mode: standalone` media query `change` events.
- When positively detected in standalone mode (or after `appinstalled`): hides the install prompt, displays **App Installed**, and shows **Continue to ERP** (`/`).
- Never falsely claims the app is uninstalled when browser APIs cannot report installed state.

---

## 8. Middleware Security

- **`src/middleware.ts`**: Added only `'/install'` to `PUBLIC_ROUTES`.
- Protected routes (`/dashboard`, `/needle/*`, `/reports`, `/administration/*`, `/api/*`) remain strictly authenticated and verified (`GET /dashboard` returned `307` -> `/login?redirectTo=%2Fdashboard`).

---

## 9. PWA Preservation

Unchanged:
- `src/app/manifest.ts`
- `public/sw.js`
- `public/icons/*` & `public/logo.webp`
- `public/offline.html`
- `src/components/pwa/service-worker-registrar.tsx`

---

## 10. IndexedDB Preservation

Unchanged (zero imports or writes from `/install`):
- `mcd_erp_daily_entry_v1`
- `mcd_erp_analytics_cache_v1`
- `mcd_erp_reference_cache_v1`

The `/install` page explicitly informs employees that installing does not clear saved browser data and that live ERP data/sync requires internet connectivity.

---

## 11. Tests Performed

| Suite | Result | Details |
|---|---|---|
| `tests/pwa-install-page.test.ts` | **`4 / 4 PASS`** | Platform detection (8 UAs), standalone & instructions, middleware security, zero Supabase/fetch calls & event cleanup |
| `tests/phase2-sidebar-prefetch.test.ts` | **`2 / 2 PASS`** | Updated link count `3 -> 4`, verified `prefetch={false}` on all 4 links + `/install` route |
| `tests/phase9-pwa-foundation.test.ts` | **`5 / 5 PASS`** | Manifest, SW exclusions, offline fallback, middleware |
| `tests/phase10-advanced-indexeddb.test.ts` | **`6 / 6 PASS`** | Local data DB, isolation, freshness, `P10-CLEAR-EPOCH-001` |
| **Combined run** | **`17 / 17 PASS`** (`0` fail, `0` skipped, `TSX_EXIT=0`) | `npx tsx --test` |

---

## 12. Browser Verification

Verified against the **local production build (`next start`)** in real headless **Microsoft Edge `Edg/159.0.4402.78`** using a disposable profile (`scratch/verify_install_page.mjs`):

| Check | Real / Simulated | Result |
|---|---|---|
| `GET /install` without auth | Real HTTP | **PASS** (`200 OK`) |
| `GET /dashboard` without auth | Real HTTP | **PASS** (`307` -> `/login?redirectTo=%2Fdashboard`) |
| Official GMS logo rendered | Real Edge | **PASS** (`hasLogo: true`) |
| **Open Web App** link rendered | Real Edge | **PASS** (`hasOpenWebApp: true`) |
| Desktop layout overflow | Real Edge | **PASS** (`false`) |
| Mobile `390x844` layout overflow | Real Edge | **PASS** (`false`) |
| Supabase requests on `/install` | Real Edge | **PASS** (`0` requests) |
| `beforeinstallprompt` -> **Install App** -> dismiss | Simulated event in real Edge | **PASS** (`btnVisible: true`, `promptCalls: 1`, `afterDismissText: true`) |
| `beforeinstallprompt` -> accept -> `appinstalled` | Simulated event in real Edge | **PASS** (`accepted: true`, `installed: true`) |
| `/login` **Install App** link -> `/install` | Real Edge | **PASS** (`hasInstallLink: true`, `"Install App"`) |
| Actual OS home-screen installation | **Not Tested** | Requires live HTTPS deployment on real Android/Windows/iOS device |

*Note:* Headless Edge reports `HeadlessChrome` in its UA, so the script's assertion checking for Chromium's `'Install using browser menu'` badge returned `false` because `detectInstallPlatform()` properly fell back to `'unsupported'` / `'Manual browser access'` for the non-standard headless UA. Real Chrome, Edge, Android Chrome, and iOS/iPadOS UAs are verified in unit tests.

---

## 13. Typecheck, Lint and Build

| Command | Result | Details |
|---|---|---|
| `npm run typecheck` | **PASS** (`TYPECHECK_EXIT=0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (`LINT_EXIT=0`) | Zero errors (pre-existing `@typescript-eslint/no-explicit-any` warnings only) |
| `npm run build` | **PASS** (`BUILD_EXIT=0`) | `52 / 52` pages generated cleanly, including `○ /install` |

---

## 14. Modified & Created Files

**Created:**
- `src/lib/pwa/install-helpers.ts`
- `src/components/pwa/install-page-client.tsx`
- `src/app/install/page.tsx`
- `tests/pwa-install-page.test.ts`
- `site-reports/PWA_INSTALLATION_PAGE_IMPLEMENTATION_REPORT.md`

**Modified:**
- `src/middleware.ts` (`+1/-0`: added `'/install'` to `PUBLIC_ROUTES`)
- `src/app/(auth)/login/page.tsx` (`+7/-0`: added **Install App** link -> `/install`)
- `src/components/layout/sidebar.tsx` (`+11/-0`: added **Install App** link with `prefetch={false}` -> `/install`)
- `tests/phase2-sidebar-prefetch.test.ts` (`+2/-1`: updated expected sidebar link count `3 -> 4` and added `'/install'`)

---

## 15. Remaining Limitations

1. **Real OS installation QA** (Android Chrome, Windows Chrome/Edge, iPhone/iPad Safari) requires the live HTTPS deployment.
2. **Browser-controlled `beforeinstallprompt`:** Chromium browsers decide when to fire `beforeinstallprompt`; the page cannot force it and falls back cleanly to manual menu instructions after `1500 ms`.
3. **Standalone detection:** Browsers opened in a regular tab do not always expose whether the PWA is already installed elsewhere; the page only displays **App Installed** when positively confirmed.

---

## 16. Deployment Requirements

1. Owner review and approval to commit and push changes to `main` (auto-deploys on Vercel).
2. Share `https://gms-mcd.vercel.app/install` with employees (WhatsApp, email, or QR code) after deployment.
3. Smoke-test actual installation on one Android Chrome phone, one Windows Chrome/Edge PC, and one iPhone/iPad Safari device.

---

## 17. Final Readiness Assessment

- **Implementation & Local Verification:** **READY** (`typecheck`, `lint`, `build`, `17/17` tests, and real headless Edge `/install` & `/login` checks passed; zero Supabase requests; zero unrelated changes).
- **Live Device Installation Verification:** Pending deployment to `https://gms-mcd.vercel.app/install`.
