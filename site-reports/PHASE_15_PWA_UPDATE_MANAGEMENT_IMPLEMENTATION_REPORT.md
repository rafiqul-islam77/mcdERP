# PHASE 15 — PWA UPDATE MANAGEMENT & SAFE VERSION SWITCHING IMPLEMENTATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** 15 — PWA Update Management & Safe Version Switching  
**Date (Asia/Dhaka):** 2026-12-29  
**Branch / Base Commit:** `implement-1.10` @ `d267e7a831285ed0b683070e3b2b00a5b97fce8f`  
**Deferred Phases:** Phase 11 (**POSTPONED**), Phase 14 (**SKIPPED**)  
**Status:** Completed (repository implementation, automated tests, real Edge `Edg/159.0.4402.78` Service Worker upgrade test, typecheck, lint, and production build passed; zero commits, pushes, or deployments).

---

## 1. Executive Summary

Phase 15 implements a controlled, offline-data-safe **PWA Update Management** layer extending the existing Phase 9 Service Worker (`public/sw.js`) and `ServiceWorkerRegistrar`.

- **Deterministic deployment version detection:** `next.config.ts` sets `NEXT_PUBLIC_APP_BUILD_ID` (`VERCEL_DEPLOYMENT_ID || VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || npm_package_version || '1.0.0'`), registered as `/sw.js?v=<buildId>` on scope `/`. Same-version deployments never trigger false waiting Workers or repeated notifications.
- **Controlled activation only:** `public/sw.js` **never** calls `skipWaiting()` during `install` or `activate`. It activates a waiting Worker **only** on `{ type: 'SKIP_WAITING', approved: true }`.
- **Fail-closed safety protection:** Before activating or reloading, the manager checks local pending operations, non-empty offline drafts (across ALL users on the origin), active Daily Entry work, active Phase 12 PDF exports, AND coordinates across all open tabs via `BroadcastChannel` + SW `clients.matchAll()`. Unresponsive or busy tabs **always defer** the update.
- **Zero reload loops:** Only the tab that explicitly approved the update reloads once on `controllerchange` after re-verifying local safety. Other tabs receive a non-disruptive notice (`New Version Active` -> **Reload When Ready**). Zero persistent `localStorage` reload flags.
- **Bundle leak caught & fixed:** Inverted the dependency between `update-safety.ts` and `pdf-worker-client.ts` so `jsPDF` is not pulled into `RootLayout`; `/needle/daily-entry` dropped `351 kB -> 207 kB` and `/profile` dropped `336 kB -> 192 kB`.

---

## 2. Initial Repository State

- **Branch:** `implement-1.10`
- **HEAD:** `d267e7a831285ed0b683070e3b2b00a5b97fce8f`
- **Working tree at start:** Clean (Phases 9, 10 + `P10-CLEAR-EPOCH-001`, `/install`, Android TWA restoration, Phase 12, and Phase 13 committed).
- **Next.js:** `15.5.28`; `vercel.json`: `{ "$schema": "...", "framework": "nextjs" }` (no paid Skew Protection configured in repo).

---

## 3–5. Existing SW Assessment & Deterministic Build-Version Detection

- Unchanged static `public/sw.js` bytes mean `registration.update()` alone cannot detect new Vercel deployments.
- **Solution (zero tracked-file mutation, zero extra routes, zero secrets, zero Supabase calls):**
  - `next.config.ts` resolves deterministic `NEXT_PUBLIC_APP_BUILD_ID` per build (`VERCEL_DEPLOYMENT_ID || VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || NEXT_PUBLIC_APP_BUILD_ID || npm_package_version || '1.0.0'`).
  - `update-manager.ts` registers `/sw.js?v=<buildId>` with `{ scope: '/', updateViaCache: 'none' }`.
  - When a new deployment ships, the script URL changes -> browser installs the new SW into `registration.waiting` without activating.
  - When the same version is re-registered, `activeVersion === waitingVersion` suppresses false notifications.

---

## 6–9. Update Lifecycle, Waiting Worker & Notification UI

- **Infrastructure (`src/lib/pwa/update-management/`):**
  - `types.ts`: `UpdateState`, `MultiTabSafetyStatus`, `UpdateSafetyResult`, `UpdateSnapshot`, `UpdateCoordinationMessage`.
  - `update-safety.ts`: dependency-free in-memory blocker registry + read-only origin-wide `evaluateLocalUpdateSafety()` (fails closed on unavailable/errored IDB; never creates an empty `mcd_erp_daily_entry_v1` shell).
  - `update-coordination.ts`: payload-free `BroadcastChannel('gms_mcd_erp_sw_update_v1')` + SW `GET_CLIENT_COUNT` check (`clients.matchAll({ type: 'window', includeUncontrolled: true })`).
  - `update-manager.ts`: singleton extending `ServiceWorkerRegistrar`; detects waiting Workers on startup & `updatefound`; manages `sessionStorage` dismissal per version; exposes manual `checkForPwaUpdates()`, `dismissPwaUpdate()`, and `applySafePwaUpdate()`.
- **UI (`src/components/pwa/pwa-update-notification.tsx`):**
  - Minimal bottom-right banner with employee-friendly wording: **Update Available** (`Update Now` / `Later`), **Update After Sync** (lists concise blockers), **New Version Active** (`Reload When Ready` / `Later`), **Updating Application...**, and **Update Failed** (`Dismiss`).
- **Manual Check (`src/components/profile/local-storage-section.tsx`):**
  - Added compact **Application Updates** row displaying current build ID and **Check for Updates** button inside `/profile` (zero polling, zero new sidebar links).

---

## 10–14. Daily Entry Protection, Active Editors & Multi-Tab Coordination

- **Durable protection:** Origin-wide read-only scan of `mcd_erp_daily_entry_v1` blocks updates if ANY user has `pending`, `syncing`, `uncertain`, `failed`, or `conflict` operations in `pending_queue`, or any non-empty sheet in `drafts`.
- **In-memory protection:**
  - `daily-entry-shell.tsx` registers `'daily-entry-shell'` blocker whenever `pendingCount > 0 || conflictCount > 0 || saveStatus` is `syncing | saving | uncertain | error | conflict` (cleared on unmount).
  - `pdf-worker-client.ts` registers `'pdf-worker-export'` blocker while any Phase 12 PDF Worker task is in flight (cleared when idle).
- **Known limitation:** Other simple forms outside Daily Entry & PDF exports are not globally tracked in memory; however, any unsynchronized Daily Entry data blocks updates globally across all tabs.
- **Multi-tab coordination:** `SAFETY_PING` -> `SAFETY_PONG` (`600 ms` timeout) compared against SW `GET_CLIENT_COUNT`. If any tab reports unsafe OR fails to respond (e.g., frozen tab) OR `BroadcastChannel` is unavailable when multiple tabs exist, the update **fails closed and defers**.
- **TOCTOU mitigation:** `evaluateLocalUpdateSafety()` runs **three times**: before multi-tab ping, immediately before posting `{ type: 'SKIP_WAITING', approved: true }`, and again on `controllerchange` right before `window.location.reload()`.

---

## 15–19. Controlled Activation, Controller Change, Reload Safety & Cache Preservation

- `public/sw.js` adds only a validated `message` handler supporting:
  1. `SKIP_WAITING` (requires `data.approved === true`; ignored otherwise)
  2. `GET_SW_VERSION` (returns `?v=` query parameter over `MessageChannel`)
  3. `GET_CLIENT_COUNT` (returns window client count over `MessageChannel`)
- `install`, `activate`, `fetch`, cache namespaces (`gms-mcd-pwa-static-v1`, `gms-mcd-pwa-offline-v1`), and all exclusions (Supabase, APIs, Server Actions, RSC, protected HTML, auth headers) are **100% preserved**.
- Only the approving tab (`approvedReload === true`) reloads **once** (`reloadTriggered = true`). Other tabs never auto-reload. Zero persistent reload flags.

---

## 20–21. Next.js Server Action Version Skew & Vercel Compatibility

- **Important limitation:** Deferring Service Worker activation protects active frontend state and static assets, but does **not** by itself guarantee that old Next.js Server Action IDs remain valid on a newly deployed Vercel backend (`Failed to find Server Action`).
- **Current status in repo:** `vercel.json` specifies only `framework: "nextjs"`. Vercel **Skew Protection** is a deployment/plan-level feature not configured in this repository (not enabled or upgraded automatically, per owner restriction).
- **Mitigation:** Controlled user-initiated updates let employees refresh safely between sessions; cross-deployment Server Action errors remain possible during active deploys unless Vercel Skew Protection is enabled on the owner's Vercel project.

---

## 22–28. Offline, Errors, Security, Compatibility & Postponed Phases

- **Offline / errors:** Offline `checkForPwaUpdates()` returns clean warning without polling/looping; missing registration, activation timeout (`8s`), or `postMessage` failure leaves the current session usable and never clears IndexedDB.
- **Security:** Zero Supabase calls, zero sensitive payloads over `BroadcastChannel`, zero auth/RBAC bypasses.
- **Phase 10 / 12 / 13:** `P10-CLEAR-EPOCH-001`, PDF Web Workers, and `/profile` storage management all preserved and verified.
- **Phase 11 & Phase 14:** Postponed / skipped — not implemented.
- **Android PWA / TWA:** Native APK identity, signing, Digital Asset Links, and `android/twa/` untouched. Phase 15 manages web/SW updates only — not native APK binary updates.

---

## 29. Files Created and Modified

**Created:**
- `src/lib/pwa/update-management/types.ts`
- `src/lib/pwa/update-management/update-safety.ts`
- `src/lib/pwa/update-management/update-coordination.ts`
- `src/lib/pwa/update-management/update-manager.ts`
- `src/components/pwa/pwa-update-notification.tsx`
- `tests/phase15-pwa-update-management.test.ts`
- `site-reports/PHASE_15_PWA_UPDATE_MANAGEMENT_IMPLEMENTATION_REPORT.md`

**Modified:**
- `next.config.ts` (`NEXT_PUBLIC_APP_BUILD_ID` deterministic build env)
- `public/sw.js` (minimal validated `message` handler only)
- `src/components/pwa/service-worker-registrar.tsx` (delegates to `initPwaUpdateManager()` + renders `<PwaUpdateNotification />`)
- `src/components/needle/daily-entry/daily-entry-shell.tsx` (read-only `'daily-entry-shell'` update blocker hook)
- `src/lib/workers/pdf-worker-client.ts` (pushes `'pdf-worker-export'` blocker to `update-safety.ts` — avoids bundling `jsPDF` into `RootLayout`)
- `src/components/profile/local-storage-section.tsx` (manual **Check for Updates** row)
- `tests/phase9-pwa-foundation.test.ts` (tightened `skipWaiting(` check to allow only the validated message handler)

---

## 30–32. Automated Tests, Real Browser Tests, Typecheck, Lint & Build

| Check | Result | Details |
|---|---|---|
| Phase 1/5/9/10/12/13/15 + `/install` suites | **`50 / 50 PASS`** | `phase15`: **`5/5`**, `phase12`: **`5/5`**, `phase13`: **`6/6`**, `phase9`: **`5/5`** (re-verified `10/10` after bundle inversion fix) |
| Known pre-existing unrelated test note | Still present (untouched) | `tests/phase3-optimization.test.ts:575` (`4 !== 3` sidebar link count from the earlier `/install` commit) |
| Real Edge **`Edg/159.0.4402.78`** SW upgrade test | **PASS** | `v1Active: "1.0.0"`, `sameVersionHasWaiting: false`, `waitingCreated: true`, `v2Waiting: "2.0.0"`, `stillV1ActiveBeforeApprove: "1.0.0"`, `stillWaitingAfterUnapproved: true`, `cleanBeforeSeedSafe: true`, `blockedWithPendingSafe: false`, `oneTabCount: 1`, `twoTabCount: 2`, `activeVersionAfterApprovedSwitch: "2.0.0"`, `pendingExactMatchAfterSwitch: true` |
| `npm run typecheck` | **PASS** (`TYPECHECK_EXIT=0`) | Zero errors |
| `npm run lint` | **PASS** (`LINT_EXIT=0`) | Zero errors (pre-existing warnings only) |
| `npm run build` | **PASS** (`BUILD_EXIT=0`) | `52 / 52` pages; `/needle/daily-entry`: `207 kB`, `/profile`: `192 kB` (bundle leak fixed) |

---

## Mandatory Verification Matrix

| Scenario | Expected result | Actual result | Evidence |
|---|---|---|---|
| Same version | No repeated notification | **PASS** | Edge `sameVersionHasWaiting: false` |
| New version | Update detected | **PASS** | Edge `waitingCreated: true`, `v2Waiting: "2.0.0"` |
| Waiting Worker | Notification displayed | **PASS** | `update-manager` emits `update_available` |
| Update Later | Current app remains usable | **PASS** | `dismissPwaUpdate()` persists in `sessionStorage` |
| Safe Update Now | Controlled activation | **PASS** | Edge `activeVersionAfterApprovedSwitch: "2.0.0"` |
| Pending transaction | No forced update | **PASS** | Edge `blockedWithPendingSafe: false` (`1` pending) |
| Offline draft | Protected | **PASS** | Unit test + origin-wide draft check |
| Active editing | No interruption | **PASS** | Daily Entry blocker hook + unit test |
| Two browser tabs | Coordinated safety | **PASS** | Edge `twoTabCount: 2` + unit clean/dirty tests |
| Unresponsive tab | Update deferred | **PASS** | Unit test (`status: 'unresponsive'`) |
| Worker failure | Safe fallback | **PASS** | Timeout/catch leaves session usable |
| Offline browser | No update loop | **PASS** | Early offline return in `checkForPwaUpdates()` |
| Browser restart | Critical data preserved | **PASS** | Zero persistent reload flags; pending ops untouched |
| Dashboard cache | Preserved | **PASS** | Zero changes to `mcd_erp_analytics_cache_v1` |
| Phase 12 PDF Worker | Preserved | **PASS** | `phase12`: `5/5 PASS`; active PDF blocks update |
| Phase 13 storage | Preserved | **PASS** | `phase13`: `6/6 PASS`; `/profile` intact |
| Android PWA | Verified / Not Tested | **Not Tested** | Requires real Android device post-deploy |
| Android TWA | Verified / Not Tested | **Not Tested** | Requires live deployed TWA APK |
| Supabase requests | No unnecessary increase | **PASS** | `0` Supabase imports/calls in update modules |

---

## 33–36. Remaining Risks, Deployment Prerequisites, Rollback & Assessment

- **Remaining risks:**
  1. Cross-deployment Next.js Server Action skew remains possible during active deploys unless Vercel Skew Protection is enabled on the Vercel plan.
  2. Real Android PWA, Android TWA, iOS Safari, and Firefox runtime update QA pending post-deploy.
  3. Non-Daily-Entry editable forms outside PDF exports are not globally registered as in-memory blockers.
- **Deployment prerequisites:** Owner review, commit/push, live Vercel smoke test confirming `/sw.js?v=<buildId>` serves with `Cache-Control: no-cache, no-store, must-revalidate` and transitions cleanly between two consecutive deploys.
- **Rollback procedure:** Revert the modified files (`next.config.ts`, `public/sw.js`, `service-worker-registrar.tsx`, `daily-entry-shell.tsx`, `pdf-worker-client.ts`, `local-storage-section.tsx`, `phase9-pwa-foundation.test.ts`) and delete `src/lib/pwa/update-management/` + `src/components/pwa/pwa-update-notification.tsx`. Zero DB or IndexedDB rollback required.
- **Final production readiness assessment:** **CONDITIONAL** (repository & real Chromium Edge SW lifecycle verification passed cleanly; conditional on post-deploy live HTTPS/multi-deploy smoke testing, Android PWA/TWA QA, and owner decision on Vercel Skew Protection).
