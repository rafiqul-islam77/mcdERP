# GMS MCD ERP — Phase 0A Comprehensive PWA Feasibility, Local Hardware Utilization and Device Storage Architecture Audit

**Document ID:** `PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT`  
**Audit Date / Time:** 2026-12-15 12:35 Asia/Dhaka (`2026-12-15T06:35Z` UTC)  
**Mode:** STRICTLY AUDIT ONLY (Zero source, dependency, manifest, Service Worker, Worker, IndexedDB, DB, or permission changes)  
**Target Repository:** `e:\PROJECT\htdocs\mcdERP` (`gms-erp` `v1.0.0`, branch `implement-1.00-PWA-switching-supabase-optimization`, HEAD `eac72e4`)  
**Previous Reports Baseline:** [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md), [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md), [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md), [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md), [`PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md)  

---

## 1. Executive Summary

Phase 0A evaluates the technical, architectural, storage, hardware, network, and security feasibility of converting the **GMS MCD ERP** (`next@15.5.28`, `react@^18.3.1`, `@supabase/supabase-js@2.118.0`, Vercel) into an installable, local-first, cloud-synchronized Progressive Web App (PWA) under the owner's latest operational policy (60m heartbeat, 60m Dashboard/Display statistical refresh during `08:00–20:00 Asia/Dhaka`, daily/manual Organogram, ~`7`-day recent transaction window, and `10–20 KBps` Daily Entry).

### Core Feasibility Verdict
- **Installable PWA Without Rewrite — YES:** The existing Next.js 15.5 App Router architecture already separates client UI shells (`DailyEntryShell`, `DisplayRotation`, `DashboardClient`, `OrganogramClient`) from Server Actions/APIs and already maintains a substantial 5-version, 12-store IndexedDB engine ([`mcd_erp_daily_entry_v1`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts)). Converting to an installable PWA with **Serwist (`@serwist/next`)** + native `app/manifest.ts` + hardened IndexedDB + Web Workers requires **targeted extension, not an application rewrite**.
- **Prerequisite Gate (`Critical`):** PWA asset/offline activation **must wait** until Phase 0D/0C integrity and security defects are resolved—specifically `SCHEMA-001` (currently crashing `getOfflineStockHistorySyncAction()` at `daily-entry.ts:1724`), `ERROR-001` (false write confirmations removing unpersisted queue items), `DATA-001`/`PAGINATION-001`, `STOCK-001`/`DATE-001`, `RLS-001`/`RPC-SEC-001`, `RBAC-002`/`AUTH-004`, and `CACHE-SEC-001` (7 unpartitioned IndexedDB stores).

### Explicit Answers to All 25 Mandatory Questions

| # | Mandatory Audit Question | Answer | Supporting Evidence, Conditions & Limitations |
|---:|---|---|---|
| 1 | Can the existing Next.js application become an installable PWA without a complete rewrite? | **YES** | App Router natively supports `app/manifest.ts`; `DailyEntryShell` & `DisplayRotation` already run local state + IndexedDB v5 (`daily-entry-db.ts`). Needs manifest, icons, SW (`Serwist`), and prerequisite fixes (`Sec 39`). |
| 2 | Which PWA implementation approach is most suitable? | **Serwist (`@serwist/next` Config Mode / Webpack) + Native Web App Manifest & Browser APIs** (`Option B + Native IDB`) | `next-pwa` is deprecated/broken on Next 15 (`docs verified 2026-12-15`). Serwist supports App Router & Turbopack Config Mode (`@serwist/next/config`), letting existing custom IndexedDB v5 stay intact. |
| 3 | Can the existing IndexedDB infrastructure be reused? | **CONDITIONAL (YES after `v6` user-partitioning & `SCHEMA-001`/`STOCK-001`/`PAGINATION-001` fixes)** | `mcd_erp_daily_entry_v1` (v5, `12` stores) already handles drafts, queue, rolling baselines, & snapshots. **Must** partition `7` shared stores by `user_id` (`CACHE-SEC-001`), preserve `pending_queue` during migration, and fix line `1724` & `adjustment` math. |
| 4 | Which existing modules can work offline? | **Daily Entry (cached/draft/queued ops), Digital Display (last validated snapshot + `1s` slide rotation), Organogram (daily snapshot), & cached Dashboard/Reports (viewing only)** | Daily Entry already computes local stock (`getCachedNeedleSheet`) & queues ops. Digital Display & Organogram work read-only from cached snapshots until offline grace expires (`Policy Decision #3`). |
| 5 | Which modules must remain online? | **Login, Employee Admin, Roles/Permissions, System Settings, Audit Logs, Floor Transfers (`transferFloorStockAction` / edit / delete), & Authoritative Report Official Exports** | Security/admin mutations (`requirePermission`) & multi-floor atomic stock locks (`FOR UPDATE`) cannot be safely validated offline (`Sec 23`). |
| 6 | Which calculations can safely move to local hardware? | **UI stock delta preview (`present`), client search/filter/sort, non-moving/trend aggregation over already-authorized datasets, Organogram tree/zoom layout, profile thumbnail scaling (`128×128`), & local Excel/PDF rendering from validated server DTOs** | Already executed partially client-side (`jsPDF` at `daily-report-client.tsx:417`, `Organogram` layout, `daily-entry-db.ts`). Reduces Vercel CPU & payload overhead cleanly. |
| 7 | Which operations must remain on trusted servers? | **Auth (`getUser`/`getClaims`), active-account/RBAC enforcement, authoritative ledger `INSERT/UPDATE/DELETE`, stock sufficiency locking (`ISSUE` & Transfers), audit logging, & SQL checkpoint invalidation** | All 318 server `.from()` ops rely on server authorization (`service_role`); client storage/CPU must never assert authority. |
| 8 | Can Web Workers provide measurable benefits? | **CONDITIONAL (YES for ExcelJS generation, large batch jsPDF, and ~30-day IndexedDB stock aggregation; NO for simple grid renders)** | Moving `ExcelJS` (`actions/reports.ts`) + `jsPDF` (`daily-report-client.tsx`) + `daily-entry-db.ts` snapshot recomputations to Dedicated Web Workers avoids blocking main UI threads on low-end Android phones (`Sec 16`). Avoid over-engineering trivial sorts. |
| 9 | Can Excel and PDF generation utilize local processing? | **YES** | **`jsPDF` + `jspdf-autotable` ALREADY run client-side** (`daily-report-client.tsx:417`, `monthly-report-client.tsx:323`). Moving **`ExcelJS`** (`excel-present-balance.ts`, `excel-monthly-report.ts`, `excel-stock-report.ts`) into a client Web Worker driven by compact validated JSON DTOs preserves exact `.xlsx` formulas/styling while saving Vercel CPU & ~`50–80%` transfer size! |
| 10 | Can local storage substantially reduce repeated data downloads? | **YES** | Retaining stable `normal_master_cache` (`359`), `idle_master_cache` (`42`), `floor_assignments_cache` (`708`), `>7`-day checkpoints, hourly Display/Dashboard snapshots, and immutable-versioned daily Organogram avatars eliminates repetitive multi-page scans (`BL-041`). |
| 11 | Can persistent storage be requested reliably on the target platforms? | **CONDITIONAL (Supported in API across Chrome/Edge/Firefox/Safari, NOT guaranteed permanently on all OSes)** | `navigator.storage.persist()` is supported (`MDN verified 2026-12-15`), **except** Chrome grants silently by heuristic/PWA-install while Safari/iOS still applies eviction under OS storage pressure or 7-day inactivity in browser tabs. **Never** treat persistence as guaranteed! |
| 12 | Can Daily Entry eventually operate reliably at 10–20 KBps? | **CONDITIONAL (Architecturally Achievable ONLY with Code-Splitting + Warm Asset Cache + Incremental Sync + fixing `SCHEMA-001`)** | Uncached dev `.next/static` totals **`5.19 MB` gz** (`Dashboard` alone = `1.39 MB` gz due to Recharts/dev chunks!). At `10 KBps`, even `1 MB` takes `~102s` raw! Warm PWA shell (`0 KB` static download) + slim `<10–20 KB` incremental delta sync (`Phase 0B`) makes warm Daily Entry sub-`2s` at `10 KBps`, **but requires future staging verification (`test` unresolved today)**! |
| 13 | Can background synchronization work reliably across supported platforms? | **NO (Platform-Fragmented)** | Background Sync (`registration.sync`) & Periodic Background Sync are **unsupported on Safari/iOS/iPadOS and Firefox** (`MDN verified 2026-12-15`), and heavily throttled by Android Doze/battery savers. |
| 14 | What foreground fallback is required? | **Durable IndexedDB `pending_queue` + `online` / `focus` / `visibilitychange` triggers + Web Lock/BroadcastChannel cross-tab coordinator + bounded backoff timer** | Essential across iOS/Safari/Firefox/throttled Android (`Sec 24–25`). Must never purge unconfirmed items (`ERROR-001`). |
| 15 | Can the Digital Display operate as an installed PWA? | **YES (on Windows/Android/macOS/Linux; subject to Smart TV browser verification)** | `DisplayRotation.tsx` already uses client rotation (`1s` timer), reconnect guards, and `/api/digital-display` snapshot polling. Desktop Chrome/Edge `--kiosk` + standalone PWA work reliably; Smart TV embedded browsers vary (`UNVERIFIED`). |
| 16 | Can its statistics refresh hourly without affecting slide rotation? | **YES** | `DisplayRotation.tsx:136-157` (`setSlideState` 1s countdown) is already completely decoupled from `refreshPayload()` (`line 220`) and preserves current `screenId` across refreshes. |
| 17 | Can its operation be coordinated with the 08:00–20:00 schedule? | **CONDITIONAL (Client timers respect `08:00–20:00 Asia/Dhaka`; physical TV power requires OS/hardware scheduling)** | PWA JS checks Dhaka clock (`getDhakaBusinessDateParts`) to suspend `fetch` polling outside `08:00–20:00` and prevents catch-up bursts on wake (`Sec 27`), **but** OS Task Scheduler / Android Kiosk / TV timers are required to power on/wake sleeping hardware at `08:00`. |
| 18 | Can the Organogram be cached independently and refreshed daily or manually? | **YES** | Decoupling `loadOrganogramData()` (`src/lib/organogram/server.ts`) from `/api/digital-display` hourly stats into a dedicated daily-keyed (`Asia/Dhaka` date) IDB cache removes Organogram queries (`settings`, `roles`, `profiles`) from `11` hourly stats refreshes/day (`Sec 29`). |
| 19 | Can unchanged employee profile images be retained locally? | **YES** | `buildAvatarUrl()` (`profile-picture/validation.ts:20`) ALREADY appends versioned `?v=<filename>` and `avatar/route.ts:388` already sets **`Cache-Control: private, max-age=31536000, immutable`**! Local IndexedDB/Cache matching `v=<filename>` retains unchanged `20 MB`-capable portraits indefinitely across days, requiring explicit purge on employee deletion/logout (`Sec 30`). |
| 20 | Can Screen Wake Lock support Digital Display operation? | **CONDITIONAL (Supported in Chrome/Edge/Firefox/Safari 16.4+, active tab only)** | `navigator.wakeLock.request('screen')` prevents dimming while visible (`MDN 2026-12-15`), releases automatically when hidden/minimized (requires `visibilitychange` reacquire), and cannot bypass strict OS corporate sleep policies (`Sec 28`). |
| 21 | Which hardware capabilities are realistically available? | **Camera/`getUserMedia`, `BarcodeDetector` (Chrome Android & Safari 17+), `OPFS` + Workers (`all`), `Web Locks`/`BroadcastChannel` (`all`), USB-HID keyboard scanners (`universal`), `Screen Wake Lock` (`modern browsers`)** | Feature support varies by OS/browser (`Sec 9–15`); keyboard-emulating USB/BT barcode scanners work with **zero** specialized browser APIs! |
| 22 | What capabilities require native applications or OS configuration? | **Physical TV/PC power-on/off at `08:00`/`20:00`, locked unattended Kiosk mode, guaranteed background execution when app closed, Web Serial on Android/iOS, Web USB/Bluetooth on iOS Safari, & direct silent thermal/receipt printing** | OS kiosk configuration (Windows Assigned Access / Edge `--kiosk` / Android MDM) covers TV displays cleanly without Capacitor/Electron; only Android/iOS BLE/Serial hardware mandates native wrappers (`Option E` escalation). |
| 23 | What security problems must be resolved before implementation? | **`RLS-001`, `RPC-SEC-001`, `AUTH-004`, `RBAC-002`, `CACHE-SEC-001`, `PWA-SEC-001`, `SESSION-001`, plus `SCHEMA-001`, `ERROR-001`, `DATA-001`, `PAGINATION-001`, `STOCK-001`, `DATE-001`, `CONCURRENCY-001`** | Ranked & mapped to blockers in `Sec 39` (`AUTH-002` loop also addressed cleanly by hourly heartbeat + `401` handling). |
| 24 | How can pending transactions be protected during cache cleanup and updates? | **Separate replaceable caches from `user_id`-scoped `drafts`/`pending_queue`, block `skipWaiting` during active queue drains, quarantine pending items on logout/session expiry, and never drop unconfirmed items (`ERROR-001`)** | Detailed preservation lifecycle in `Sec 36` & `Sec 38`. |
| 25 | What architecture decisions remain for Phase 0B? | **Exact SQL checkpoint schema (`REQ-OPT-001`), server incremental delta sync protocol (`since` / tombstones), unified `updated_at` epoch invalidation rules, and multi-device conflict resolution protocol** | Handed off cleanly in `Sec 50`. |

---

## 2. Audit Scope and Restrictions

| Boundary / Constraint | Phase 0A Verified State |
|---|---|
| Audit Execution Mode | Strictly read-only repository, `.next` static artifact, MDN/Next.js/Serwist documentation, and architectural modeling |
| Remote Production API Calls Executed | **`0`** *(reused verified Phase 0 / 0.1 / 0D counts & metadata)* |
| Source Code / Config / Dependency / DB / IDB Modifications | **NONE** |
| Service Workers / Manifests / Web Workers / Permissions Created or Requested | **NONE** |
| Permitted New File in Repository | `site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md` |

---

## 3. Previous Reports Reviewed

- [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md)
- [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) (`BL-001..BL-030`, `ES256` JWKS, DB counts)
- [`PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) (`1.352 GB` Log Ingestion vs `1 GB` limit, `3.57 GB` Egress, `BL-031..BL-042`)
- [`PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0D_DATA_INTEGRITY_SCHEMA_PAGINATION_AUDIT.md) (`SCHEMA-001`, `DATA-001`, `FL-I=693`/`FL-H=691`, `STOCK-001`, `DATE-001`, `ERROR-001`, `BL-043..BL-055`)
- [`PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0C_AUTH_RBAC_RLS_REALTIME_HEARTBEAT_AUDIT.md) (`RLS-001`, `RPC-SEC-001`, `AUTH-002`, `AUTH-004`, `RBAC-002`, `CACHE-SEC-001`, `PWA-SEC-001`, `BL-056..BL-074`)
- Supporting feature reports inside [`site-reports/`](file:///e:/PROJECT/htdocs/mcdERP/site-reports): [`EMPLOYEE_SYSTEM_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/EMPLOYEE_SYSTEM_UPGRADE_REPORT.md), [`ORGANOGRAM_IMPLEMENTATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/ORGANOGRAM_IMPLEMENTATION_REPORT.md), [`ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md), [`PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md).

---

## 4. Updated Owner Requirements

1. **Historical Transaction Window (~7 Days Mutable Window + Checkpoints):** Transactions generally settle within 3–7 days; older data/closed months rarely change. Evaluate checkpoints + ~7-day incremental sync **without** blocking authorized historical edits.
2. **Background Activity Policy (60m Heartbeat / 60m Dashboard / 60m Display / Daily Organogram):**
   - **Application Heartbeat:** **Every 60 minutes** (lightweight, cross-tab deduplicated, decoupled from analytics).
   - **Dashboard & Digital Display Statistical Refreshes:** **Every 60 minutes** (Reports strictly **on-demand**; Daily Entry essential sync preserved; Auth & security checks unchanged).
3. **Digital Display Schedule (`08:00 AM – 08:00 PM` Asia/Dhaka, 12h):** Initial load at `08:00`, hourly stats (`09:00..19:00`), independent `1s` slide rotation, suspend polling outside `08:00–20:00` with zero catch-up bursts, fallback to last valid snapshot during outage.
4. **Independent Organogram Refresh (`1×/Day` or Manual):** Fetch/validate once on first daily startup (e.g., `08:00`), cache structure + unchanged profile images across the day & same-day restarts, exclude from hourly statistical refreshes.
5. **Low-Bandwidth Target:** Reliable Daily Entry at **10–20 KBps** upload & download (`80–160 kbps`).

---

## 5. Requirements Traceability and Superseded Recommendations

| Policy Area | Earlier Audit Proposal | Updated Owner Policy (Phase 0A Baseline) | Supersession Status |
|---|---|---|---|
| **Application Heartbeat** | Phase 0 optimization (`15m–30m`); **Phase 0C recommended complete removal (`H6`)** | **Hourly application heartbeat (`60m`, `1×/hour`), lightweight & deduplicated** | **SUPERSEDED by Owner Requirement `4.2`** (`60m` = `95%` reduction vs `3m`!) |
| **Digital Display Polling** | Phase 0C proposed `30m` (`1,800s`) | **Hourly statistical refresh (`60m` = `1×/hour`) during `08:00–20:00 Asia/Dhaka` (`12h`)** | **REFINED (`30m → 60m` + `12h` schedule)** |
| **Dashboard Background Refresh** | Phase 0C proposed `60m` + manual | **Hourly (`60m`) + manual/filter refresh; remove tx Realtime full reloads** | **CONFIRMED** |
| **Organogram Updates** | Co-bundled inside 95-req `/api/digital-display` every `60s` (`profiles`/`roles`/`designations` RT) | **Daily (`1×/day` on startup) or manual refresh, retained across same-day restarts** | **SUPERSEDED by Owner Requirement `4.4`** |
| **Historical Data Window** | Lifetime scans (`~7,231` rows) every load | **~`7`-day configurable active window + validated historical checkpoints (edits remain allowed)** | **CONFIRMED** |

---

## 6. Current Application Architecture

| Layer / Technology | Verified Workspace Reality | Execution Location |
|---|---|---|
| Framework & Runtime | `next@15.5.28` (`App Router`, webpack default for `next build`, `--turbopack` in `dev`), `react@^18.3.1`, Node `v24.15.0`, `npm 11.12.1` (`package-lock.json` present) | Browser + Vercel Node/Edge (`vercel.json`: `"framework": "nextjs"`) |
| Static Assets (`public/`) | **Only `public/logo.webp` (`15,186` bytes)** (`Inter` via `next/font/google`) | CDN / Static |
| Authentication & Middleware | `src/middleware.ts` (`Edge`) + `src/lib/auth/index.ts` (`Node`) + `@supabase/ssr@^0.5.2` / `@supabase/supabase-js@2.118.0` | Edge → Node → Supabase Auth |
| Offline & Caching | Custom IndexedDB `mcd_erp_daily_entry_v1` v5 (`12` stores) in `daily-entry-db.ts`; `React.cache()` server request memoization; **zero** Cache Storage / Service Worker | Browser Main Thread |
| Reports & Exports | **ExcelJS** (`^4.4.0`) executes **100% Server-Side** (`actions/reports.ts`, `api/reports/*/route.ts`); **jsPDF** (`^4.2.1`) + **jspdf-autotable** (`^5.0.9`) execute **Client-Side** (`daily-report-client.tsx`, `monthly-report-client.tsx`, `regular-report-client.tsx`) | Split Server/Client |
| Charts & Diagrams | `recharts@^3.10.1` across `11` Dashboard components & `3` Digital Display screens (`client-side` SVG + `chart-label-collision.tsx` DOM measurements) | Browser Main Thread |
| Existing Static Demo Artifact | Old `demo/` folder (`demo/manifest.json`, `demo/sw.js`) — static HTML prototype **unused by `src/` Next.js app** | Inactive Prototype |

```mermaid
flowchart TB
    subgraph Device["Local Browser / Device (Current)"]
        UI["React 18 Client UI<br/>Recharts + jsPDF + Organogram"]
        IDB[("IndexedDB v5 (12 stores)<br/>Daily Entry only")]
        LS["BroadcastChannel (Settings)<br/>+ 1s Slide Timer"]
        SW0["NO Manifest / NO SW / NO CacheStorage / NO Workers"]
    end
    subgraph Vercel["Vercel Serverless (Edge + Node)"]
        MW["Edge Middleware (getUser -> auth/v1/user)"]
        SA["RSC & Server Actions + ExcelJS<br/>getAdminClient() + Multi-pass Aggregators"]
    end
    subgraph Supa["Supabase Cloud"]
        DB[("PostgreSQL Ledger<br/>9,886+ tx rows")]
        AUTH["GoTrue Auth"]
        RT["Realtime (4 channels)"]
        ST["Storage (employee-avatars)"]
    end
    UI -->|Every nav/action/3m HB| MW --> SA
    SA -->|15-page scans| DB
    UI <-->|WS| RT
    UI -->|fetch /avatar| SA --> ST
```

---

## 7. Existing PWA Readiness

| Capability | Currently Implemented | Source Location | Readiness | Required Future Work |
|---|---|---|---|---|
| Installable Application | **No** | None (`demo/manifest.json` inactive) | Not Ready | Add `src/app/manifest.ts`, multi-size PNG icons, & SW |
| Web App Manifest | **No** (`icons` in `layout.tsx:20` only points to `/logo.webp`) | `src/app/layout.tsx` | Missing | Add `app/manifest.ts` (`192x192`, `512x512`, maskable icons, `start_url: '/needle/daily-entry'` or `'/dashboard'`, `display: 'standalone'`) |
| Service Worker (`PWA-001`) | **No** | `0` files in `src/` or `public/` | Missing | Implement Serwist/native SW (`sw.ts`) excluding auth/RSC/mutations |
| Static Asset Caching (`SW-001`) | Browser HTTP cache only | Next.js `/_next/static/*` | Partial | Versioned SW precache / Cache-First runtime cache |
| Offline Startup (`OFFLINE-002`) | **No** (browser offline error if uncached HTML) | `middleware.ts` blocks navigation offline | Not Ready | Safe unauthenticated offline shell (`/offline` or SW fallback routing into IDB Daily Entry) |
| IndexedDB (`STORAGE-001`) | **Yes (Advanced v5)** | `src/lib/offline/daily-entry-db.ts` (`2,309` lines) | Partial (`Blocked by SCHEMA-001 & CACHE-SEC-001`) | Partition by `user_id` (`v6`), extend stores for Display/Organogram/Dashboard |
| Persistent Storage | **No** | `0` `navigator.storage` calls | Missing | Add capability check + explicit user-prompted `persist()` where beneficial |
| Background Synchronization | Foreground 30s retry + `online`/`focus` listeners only | `daily-entry-shell.tsx:1034` | Partial | Add Web Locks cross-tab coordinator + optional Chromium `SyncManager` enhancement |
| Web Workers (`WORKER-001`) | **No** | `0` `Worker` files | Missing | Extract ExcelJS/PDF & large stock aggregation into Dedicated Workers |
| App Update Management (`UPDATE-001`) | **No** | None | Missing | Build `waiting` SW prompt that checks `pending_queue === 0` before activating |
| Local Hardware Access | `navigator.onLine`, `document.fullscreenElement` only | `daily-entry-shell.tsx`, `DisplayRotation.tsx` | Minimal | Progressive feature-detected `WakeLock`, USB-HID input, optional `BarcodeDetector` |

---

## 8. PWA Implementation Approach Comparison

Documentation verified `2026-12-15` against Next.js `nextjs.org`, Serwist (`@serwist/next` docs), and MDN Web Docs:

| Criterion | Opt A: Native Browser APIs (Hand-rolled SW + `manifest.ts`) | Opt B: **Serwist (`@serwist/next`) + Native IDB** *(Recommended)* | Opt C: Custom `workbox-build` CLI Script | Opt D: `next-pwa` *(Rejected)* | Opt E: Native Wrapper (`Capacitor` / `Tauri` / `Electron`) |
|---|---|---|---|---|---|
| **Next.js 15.5 App Router Compatibility** | High (`manifest.ts` native), manual asset manifest wiring fragile | **High:** Active successor built for App Router; Config Mode (`@serwist/next/config` + `@serwist/cli`) supports `--turbopack` too | High, requires custom post-build injection | **Deprecated / Broken** on Next 15 & Turbopack | Wraps hosted or static export (SSR App Router requires server URL!) |
| **Maintenance Status (`2026`)** | Browser standards | **Actively maintained** (`@serwist/next`) | Active (Workbox) | **Unmaintained / Deprecated** | Active |
| **Bundle / Install Complexity** | Minimal (`0` deps), high maintenance for hash precaching | **Low–Medium** (`~10–25 KB` SW runtime) | Medium–High custom scripts | Unusable cleanly | High (native build pipelines, Play Store / Windows EXE signing) |
| **RSC & Security Exclusion Control** | Full manual control (`fetch` handler) | **Full explicit route-matcher control** (`NetworkOnly` for `/api/*`, Server Actions, RSC) | Full control | Error-prone defaults | Native WebView cookie boundaries |
| **Vercel Compatibility** | Full | **Full** (`public/sw.js` generated on `next build`) | Full | Broken | Separate native distribution |
| **Local Storage & Hardware** | Reuses `daily-entry-db.ts` | Reuses `daily-entry-db.ts` + standard Web APIs | Reuses `daily-entry-db.ts` | Same | Adds native BLE/Serial/USB on iOS/Android if ever required |

**Recommendation:** Adopt **Option B (`@serwist/next` + native `app/manifest.ts` + existing IndexedDB v5→v6)** now, keeping **Option E (Capacitor/Tauri)** strictly as an escalation path if iOS WebBluetooth/Android WebSerial hardware becomes mandatory later.

---

## 9. Device and Browser Compatibility (`MDN Verified 2026-12-15`)

| Platform / Browser | Install & Standalone | Offline Startup (SW) | IndexedDB & CacheStorage | `storage.persist()` | Web Workers & `OffscreenCanvas` | `Web Locks` & `BroadcastChannel` | Background Sync / Periodic Sync | `Screen Wake Lock` | Camera & `BarcodeDetector` | File System Access vs `OPFS` | USB / BLE / Serial API |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Win 10/11 Chrome / Edge** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** *(Periodic: PWA only)* | **Supported** *(while visible)* | Camera Yes; `BarcodeDetector` OS/flag-dep. | **Both Supported** | **WebUSB / WebBLE / WebSerial Supported** |
| **Android Chrome** | **Supported** (WebAPK) | **Supported** | **Supported** | **Supported** (heuristic) | **Supported** | **Supported** | **Supported** *(OS Doze throttles)* | **Supported** | **Both Supported** *(GMS ML)* | OPFS **Yes**; Disk Picker **Limited** | WebUSB & WebBLE **Yes**; Serial **No** |
| **Android Samsung Internet** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** *(10.1+)* | **Supported** | Chromium-based / varies by ver. | **Supported** | Camera **Yes**; `BarcodeDetector` varies | OPFS **Yes**; Picker **Limited** | Browser-dependent |
| **iPhone / iPad Safari & Home-Screen PWA** | **Supported** *(Manual Share → Add to Home Screen)* | **Supported** | **Supported** *(evicted on pressure / 7d inactive in Safari tab)* | **API Supported** *(OS storage rules apply)* | **Supported** *(Safari 16.4+)* | **Supported** *(Safari 15.4+)* | **UNSUPPORTED (`❌`)** *(Foreground fallback mandatory!)* | **Supported** *(iOS 16.4+)* | Camera **Yes**; `BarcodeDetector` **Safari 17+** | OPFS **Yes** (`15.2+`); `showOpenFilePicker` **No** | **UNSUPPORTED (`❌`)** |
| **macOS Safari / Chrome** | Chrome **Yes**; Safari **macOS 14+ Web Apps** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | Chrome **Yes**; Safari **No** | **Supported** | Safari 17+ / Chrome varies | OPFS **Yes**; Disk Picker Chrome only | Chrome **Yes**; Safari **No** |
| **Linux Chromium** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | **Supported** | Camera **Yes**; `BarcodeDetector` limited | **Both Supported** | **Supported** |
| **Digital Display / Smart TVs** | **OS-Dependent** (`Win/Android` Yes; Smart TV **No/Unverified**) | Browser-dep. (Smart TV **Unverified**) | Browser-dep. | Often unsupported on TV OS browsers | Standard in Chromium TV | Standard in Chromium TV | **Unavailable/Unreliable** on embedded TV | Often ignored by TV firmware | N/A | N/A | N/A |

**Fallback Guarantees:** Unsupported Background Sync → foreground `online`/`focus`/timer drain (`Sec 24`); unsupported `BarcodeDetector` → USB-HID keyboard scanner input + manual dropdown search (`Sec 13–15`); unsupported `showOpenFilePicker` → `<input type="file">` & Blob `<a download>` triggers (`Sec 14`).

---

## 10. Local CPU and Processing Opportunities

| Workload | Current Execution | Data Input Size | Local Suitability | Expected Server / Bandwidth Impact | Integrity & Low-End Device Guard |
|---|---|---|---|---|---|
| Daily Entry `previous`/`present` grid math | Server + Client + IDB (`daily-entry-db.ts`) | ~`50–150` items (`~15 KB`) | **High** (fix `STOCK-001`) | Enables instant offline feedback | Server re-validates authoritative save/stock (`CONCURRENCY-001`) |
| Daily / Monthly **ExcelJS** Export | **100% Vercel Server** (`excel-*.ts`) | Compact JSON rows (`~15–40 KB`) vs `.xlsx` binary (`~50–150 KB`) | **High (`Web Worker`)** | Offloads Vercel CPU + shrinks response payload | Label offline exports clearly or pull authoritative server DTO while online |
| Daily / Monthly / Multi **jsPDF** Export | **Already Client Main Thread** (`daily-report-client.tsx`) | `DailyReportData` / `MonthlyReportData` | **High (Move batch PDF to Worker)** | Prevents 16-floor PDF UI freezes on mobile | Keep exact column templates & PDF appearance |
| Dashboard KPI / 12-Mo Trend Aggregation | Server (`dashboard-data-service.ts` scans 9.8k rows) | Pre-aggregated checkpoints (`<20 KB`) | **Medium** (pre-aggregate in Postgres RPC, refine filters locally!) | **Do NOT ship 9,886+ raw txs to browser for client aggregation (`10–20 KBps` failure!)** | Use SQL checkpoint RPCs first; filter/chart locally |
| Grid Search / Filter / Sort | Client (`React.useMemo`) | `<400` rows | **Already Optimal Locally** | Zero network cost | Keep client-side |
| Profile Picture Cropping / `128×128` Thumbnail | Inspect client/server (`avatar/route.ts` uses `sharp`? Check: upload route accepts dual blobs) | Max `20 MB` original → `<=50 KB` thumb | **Already Client/Dual-Ready** | Cuts mobile upload retries cleanly | Preserve exact `20 MB` & `128×128` limits |

---

## 11. Local RAM and Memory Analysis

- **Current Risk Areas:** React components hold full grid arrays (`158 KB` source in Daily Entry, `172 KB` in Dashboard, `157 KB` in Reports); multi-floor Report Studio PDF/Excel generation holds `16` floor arrays simultaneously; Organogram holding **`25`–`50` full-resolution profile pictures (`up to 20 MB` encoded -> `~40–100+ MB` decoded bitmap RAM each!)** can crash a **2–3 GB RAM low-end Android phone** if multiple uncompressed bitmaps render concurrently!
- **Mitigations (`Phase 0B`/Implementation):** Paginate/cap in-memory Organogram portraits using `decoding="async"`, `objectURL` revocation on slide/modal close, and prefer cached `128×128` (`<=50 KB`) thumbnails everywhere outside high-res zoom/TV screens; stream/release `DailyStockSnapshotRecord` arrays via cursor queries instead of `dailySnapStore.getAll()` (`daily-entry-db.ts:1636` loads **ALL** floors & dates into RAM!).

---

## 12. GPU and Rendering Feasibility

Recharts SVG charts + Tailwind CSS transitions (`DisplayHeader.tsx` progress bar) perform well natively via browser compositing. **OffscreenCanvas** is supported across Chrome/Edge/Safari/Samsung (`MDN 2026-12-15`) and could optionally render high-res chart thumbnails or avatar compression in a worker, **but Recharts outputs DOM `<svg>`** (`chart-label-collision.tsx:203` queries `svg.recharts-surface` directly). Switching Recharts to canvas has zero ROI today—keep DOM SVG rendering and avoid unnecessary WebGL/GPU dependencies.

---

## 13. Camera and Barcode / QR Capabilities

- `navigator.mediaDevices.getUserMedia` + `BarcodeDetector` are natively supported on **Android Chrome & Safari 17+** (`MDN 2026-12-15`), while `BarcodeDetector` is limited/OS-dependent on Linux and some Desktop builds.
- Optional future utility: scanning needle box codes (`item_code` / `tac_inventory_item_code`) or employee IDs directly in Daily Entry search inputs, **falling back cleanly** to standard file/camera input + manual filter if `BarcodeDetector` is absent. No barcode generation/scanning is authorized or requested yet.

---

## 14. Local File System and OPFS

- **Origin Private File System (`OPFS`):** Supported across **Chrome Android (`86+`) and Safari (`15.2+`)** (`MDN 2026-12-15`). Well suited inside a Web Worker for temporary large binary staging (multi-MB PDF/Excel streams or cached high-res Organogram image blobs without bloating IndexedDB transaction logs).
- **File System Access (`showOpenFilePicker` / `showSaveFilePicker`):** Desktop Chromium only (unsupported on Safari/iOS and restricted on Android). Standard `<a download>` blobs & `<input type="file">` remain mandatory cross-platform baselines.

---

## 15. Peripheral Hardware Capabilities

- **USB / Bluetooth HID Keyboard-Emulating Barcode Scanners:** Appear to the browser identically to fast keystrokes into focused `<input>` elements — **100% supported across Windows, Android, iOS, macOS, and Linux with ZERO permissions, ZERO WebUSB/WebBLE APIs, and ZERO browser compatibility gaps!**
- **Web Bluetooth / WebUSB / WebSerial:** Unsupported on Safari/iOS (`WebSerial` desktop Chromium only). Only pursue if custom non-HID BLE/Serial scales or direct thermal printers are mandated later (which would escalate Android/iOS to Capacitor `Option E`). Browser `window.print()` (`print:hidden` already implemented in `app-shell.tsx`, `sidebar.tsx`, `header.tsx`) handles local/network printers natively.

---

## 16. Web Worker Architecture

| Thread / Worker | Assigned Future Responsibility | Library Compatibility (`Verified`) | Justification |
|---|---|---|---|
| **Main Thread** | React 18 UI, Daily Entry input, SVG charts (`Recharts`), IDB tiny reads, `1s` Display slide countdown | Native | Required for DOM/SVG access |
| **Dedicated Web Worker #1 (`export-worker`)** | **ExcelJS** workbook creation + **jsPDF / autoTable** multi-floor PDF builds | `exceljs` & `jspdf` run pure JS/Uint8Array without DOM (`canvas` optional); avoids `100–500ms` mobile UI hangs | **High Benefit** (offloads Vercel server + prevents main-thread jank) |
| **Dedicated Web Worker #2 (`sync-stock-worker`)** | `daily-entry-db.ts` 30-day stock recomputation (`computeAndResolveRows`) + JSON diffing + optional OPFS image/blob staging | `IndexedDB` & `OPFS` synchronous handles natively supported inside Dedicated Workers (`MDN`) | Eliminates `getAll()` + 30-day chain loops blocking touch input on low-end Android |
| **Shared Worker (`Optional`)** | Cross-tab single heartbeat / sync leader | **NOT supported cleanly on Android Chrome (`Chrome Android lacks SharedWorker!`)** | **REJECT `SharedWorker`** in favor of universal `Web Locks API` + `BroadcastChannel`! |
| **Service Worker (`Serwist`)** | Precached hashed chunks, offline fallback routing, private header checks | Workbox/Serwist | Network & asset cache control |

---

## 17. Existing IndexedDB Architecture (`mcd_erp_daily_entry_v1` v5, 12 Stores)

Verified exact schema from `src/lib/offline/daily-entry-db.ts:56-168`:

| # | Object Store | `keyPath` | Indexes | Purpose & Data Source | Scope | Retention / Cleanup | Integrity & PWA Risk | Future Action (`v6`) |
|---:|---|---|---|---|---|---|---|---|
| 1 | `drafts` | `sheet_key` | None | Local unsaved grid cell edits (`userId:date:floor:cat`) | **User-Scoped** | Cleared by `clearSyncedDraftIfClean` | Safe; must survive updates | **Preserve** |
| 2 | `pending_queue` | `id` | `sheet_key`, `status`, `cell_lookup` (`[sheet_key, needle_item_id, field]`) | Outbound sync mutations w/ `client_operation_id` | **User-Scoped** (`user_id` field) | Removed after `batchSyncDailyEntryAction` confirm (`ERROR-001` risk!) | Index `user_id` missing (`getAll()` scans whole queue!) | **Preserve + Add `user_id` Index** |
| 3 | `normal_master_cache` | `id` | `item_code` | Server `normal_needle_items` (`359` rows) | **SHARED ORIGIN** | `clearStaleMasterCacheForUser` (`0` callers!) | Shared across users (`CACHE-SEC-001`) | Keep or namespace + clear on switch |
| 4 | `idle_master_cache` | `id` | `item_code` | Server `idle_needle_items` (`42` rows) | **SHARED ORIGIN** | Same | `CACHE-SEC-001` | Same |
| 5 | `floor_assignments_cache` | `id` | `floor_category`, `floor_id` | Server assignments (`708` rows) | **SHARED ORIGIN** | Same | Exposes floor catalog (`CACHE-SEC-001`) | **Partition by `user_id` (or clear safely)** |
| 6 | `sheet_snapshots_cache` | `sheet_key` | None | Legacy daily sheet snapshots | **User-Scoped** (`sheet_key`) | Cleared on `< v5` upgrade | `getAll()` (`1600`) loads all users into RAM! | Add `user_floor_cat` index / prune |
| 7 | `master_cache_meta` | `user_id` | None | Authorized floor IDs, cached combos, sync time | **User-Scoped** | Overwritten per user | Tracks only cached floors | **Extend w/ auth epoch & version** |
| 8 | `stock_baselines_cache` | `id` | `floor_category` | Prior opening balance at `windowStartDate` | **SHARED BY FLOOR+CAT** (`id = floor:cat:needle`) | Cleared only on manual rebuild | **Cross-user leak + `1724` `SCHEMA-001` blocks population!** | **Key by `user_id` (`v6`)** |
| 9 | `stock_movements_cache` | `id` | `floor_category_date`, `floor_category`, `needle_item_id`, `floor_cat_item_date` | Rolling 30-day (future ~`7`-day) tx ledger | **SHARED BY TX UUID** | `cleanExpiredStockCache` prunes `date < windowStartDate` | **Cross-user leak (`CACHE-SEC-001`) + unordered sync** | **Key by `user_id` (`v6`)** |
| 10 | `daily_sheet_headers_cache` | `id` | `floor_category`, `lookup` | Sheet `req_no` & status (`floor:cat:date`) | **SHARED ORIGIN** | Same | Missing `req_no` live (`SCHEMA-001`) | **Key by `user_id` (`v6`)** |
| 11 | `stock_cache_coverage` | `id` | `user_id`, `floor_category` | Coverage window (`[start, end]`) | **User-Scoped** | Re-stamped on sync | `record_count` overcounts (`1297`) | **Fix count overwrite** |
| 12 | `daily_stock_snapshots` | `id` | `floor_cat_date`, `floor_cat_needle`, `date`, `sync_batch_id` | Pre-computed daily `previous`/`present`/`bnr` rows | **SHARED ORIGIN** | `cleanExpiredStockCache` | `getAll()` at `1636` loads entire table; **`resolveDayValues` drops adjustments (`STOCK-001`)**! | **Key by `user_id` (`v6`) + Add `adjustment` parity** |

---

## 18. Local Storage Capacity and Persistence

- **Browser Mechanisms Evaluated:**
  - **`IndexedDB`:** Best for structured records (`drafts`, `pending_queue`, `~7d`/`30d` transactions, checkpoints, snapshots, Organogram JSON, Dashboard/Display hourly JSON).
  - **`Cache Storage`:** Best for Service Worker HTTP static assets (`/_next/static/*`, icons) and *strictly user-keyed / versioned* Organogram avatar image blobs (`OPFS` also viable inside workers).
  - **`localStorage` / `sessionStorage`:** Synchronous main-thread blocking, `~5–10 MB` cap — reserve strictly for tiny non-sensitive UI preferences (never transactions, JWTs, or PII).
- **Eviction & Persistence Policy (`MDN Verified`):** Desktop Chrome/Edge grant persistent origin quota up to large percentages of free disk (~`60–80%` Origin Quota on Chrome); **Safari/iOS imposes aggressive caps and may evict script-writable storage after ~7 days of no user interaction in browser tabs** unless added to Home Screen PWA (and still subject to OS low-disk pressure). **Therefore:** browser persistence (`navigator.storage.persist()`) is best-effort optimization ONLY—never a substitute for timely server synchronization of `pending_queue`.

---

## 19. Future Device Storage Budget

Calculated from actual repository asset dimensions, live database counts (`PHASE_0D`: `359` normal items, `42` idle items, `708` assignments, `~152.6` non-opening running tx/day, `~185` total tx/day across `16` floors, `25` profiles, `23` active), and transparent average JSON row sizes (`~350 B` raw / `~500 B` w/ IDB index overhead per row). *(Note: `.next` static chunks reflect unoptimized/dev `.next/static` observation and are marked accordingly alongside compressed estimates; Supabase DB size `0.039 GB` does NOT equal browser IDB footprint!)*

| Scenario | Static Shell (Est. Prod `SW` Gz Assets) | Master Catalog + Assigns | Operational Ledger Window (`7d` vs `30d` Sync) | Checkpoints + Hourly Snapshots (Dashboard / Display) | Organogram JSON + Images (`23` Active Employees) | **Total Today (`Yr 0`)** | **Yr 1 (`~67k` txs)** | **Yr 3 (`~200k` txs)** | **Yr 5 (`~335k` txs)** |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1. Minimum** *(1 Floor Daily Entry + `7d` sync + `0` images)* | ~`1.5–2.5 MB` | ~`150 KB` | ~`80–250 KB` (`~250–600` rows) | ~`100 KB` | `0 KB` | **~`2–3 MB`** | ~`2–3 MB` *(7d rolling caps size!)* | ~`2–3 MB` | ~`2–3 MB` |
| **2. Standard** *(Daily Entry `30d` view + Monthly Reports + Checkpoints)* | ~`2.5 MB` | ~`400 KB` | ~`0.5–1.5 MB` (`1–4` floors) | ~`0.5–1.0 MB` | ~`1 MB` *(thumbs)* | **~`5–6 MB`** | ~`6–8 MB` *(w/ monthly checkpoints)* | ~`8–12 MB` | ~`10–15 MB` |
| **3. Digital Display** *(`12h` Hourly Stats + Daily Organogram + HQ Portraits)* | ~`2.5 MB` | `0 KB` | `0 KB` *(pre-aggregated)* | ~`300 KB` (`16`-floor stats) | `~50 KB` JSON + **`5–15 MB`** *(avg ~250–600 KB/emp)* up to **`460 MB`** *(worst-case `23 × 20 MB`!)* | **~`8–18 MB` typ.** *(max ~465 MB)* | **~`8–20 MB` typ.** | **~`10–25 MB` typ.** | **~`10–30 MB` typ.** |
| **4. Extended / Site Admin** *(All 16 Floors, Reports, Thumbnails, 12m Trends)* | ~`3.0 MB` | ~`500 KB` | ~`1.2 MB` (`7d`) / ~`3.5 MB` (`30d` all floors) | ~`2–4 MB` | ~`1–15 MB` | **~`8–25 MB`** | **~`12–35 MB`** *(checkpoints prevent raw history growth!)* | **~`18–45 MB`** | **~`25–60 MB`** |

> [!TIP]
> **Key Budget Insight:** Keeping **`7`-day recent transactions + periodic checkpoints** (instead of caching multi-year raw ledgers across 3–5 years) caps browser IndexedDB growth at **`< 60 MB`** even in Year 5 (`0.33M` server rows), keeping even low-end `32 GB / 64 GB` Android phones comfortably within budget! Enforce explicit cap/eviction if Organogram portraits approach `>150 MB`.

---

## 20. Service Worker Architecture Feasibility

```mermaid
flowchart LR
    NAV["Browser Request"] --> SW{"Service Worker<br/>Fetch Router"}
    SW -->|"/_next/static/*, /logo*, /icons/*"| CS["Cache-First (Versioned Asset Cache)"]
    SW -->|"/api/auth/*, /auth/v1/*, Server Action POSTs"| NO["Network-Only<br/>(NEVER cache in SW!)"]
    SW -->|"/(protected)/* HTML or ?_rsc=*"| AUTH_CHK{"Online?"}
    AUTH_CHK -->|Yes| NET["Network-Only (SSR Fresh Auth/RBAC)"]
    AUTH_CHK -->|No| OFFLINE["Serve Static Offline Shell (/offline)<br/>Reads Authorized User IDB"]
    SW -->|"/api/employees/[id]/avatar?v=..."| IMG["User-Scoped Cache + Purge on Logout/Revoke"]
```

- **Next.js App Router Critical Nuance:** RSC payloads (`?_rsc=` header/query) & Server Actions (`Next-Action` header `POST`) contain serialized `CurrentUser` permissions and SSR props. **Never match RSC payloads or Server Actions in generic SW runtime caching** (`PWA-SEC-001`), and exclude `/api/*` from stale caches so `401`/`403`/redirects never freeze stale roles!

---

## 21. Cache Storage Strategy

| Resource Class | Recommended SW / Local Strategy | Verification & Safety Rule |
|---|---|---|
| Hashed JS & CSS (`/_next/static/*`) | **`Cache-First`** (Serwist precache / immutable versioned) | Safe: build hashes change every Vercel deploy |
| Public Logos, Icons, `logo.webp`, WebFonts | **`Cache-First` / Versioned** | Zero user data; fast `0 KB` warm startup |
| Safe Unauthenticated `/offline` App Shell | **`Precache`** | Zero SSR PII; mounts client IDB only after local user validation |
| Authenticated HTML & `?_rsc=` | **`Network-Only`** (offline navigates to `/offline` shell) | Prevents cross-user SSR HTML/permission leakage |
| `/api/auth/*`, Auth Tokens, Server Action POSTs | **`Network-Only`** | Auth & DB writes stay authoritative on server (`pending_queue` handles offline writes) |
| Operational Transactions, Checkpoints, Master Data, Dashboard, Display | **Structured IndexedDB (User-Partitioned `v6`)**, NOT SW CacheStorage | Eliminates SWR duplicate background fetches (`REQ-OPT-002`)! Explicit hourly/daily/sync refresh controls freshness cleanly |
| Employee Profile Images (`/api/employees/[id]/avatar?v=...`) | **Private User-Keyed Image Cache / HTTP Private Cache** | Retain unchanged `?v=<filename>` images cleanly across days; purge immediately on logout/revocation |

---

## 22. Offline Application Startup

Comparing offline startup strategies against `src/middleware.ts` & `/(protected)/layout.tsx`:
- **Why Naive Asset Caching Fails Offline:** Even if every JS chunk is cached in SW, navigating to `/needle/daily-entry` triggers an HTML document request intercepted by Edge `middleware.ts` (unreachable offline -> browser "No Internet" error!).
- **Comparison (`A` vs `B` vs `C`):**
  - **Approach A (Offline Daily Entry Shell Only):** Add a small static/unauthenticated `/offline` (or SW navigation fallback) shell loading `DailyEntryShell` + `mcd_erp_daily_entry_v1` for the authorized user within the approved offline grace window (`Sec 35`). Minimal refactor, satisfies 95% of factory outages!
  - **Approach B (Partial Offline ERP — *Recommended*):** Same clean offline fallback shell routing directly into offline-ready modules (**Daily Entry**, **Digital Display last snapshot**, **Daily Organogram snapshot**, & **Dashboard last snapshot**) while locking online-only admin/transfer routes cleanly behind an `"Offline — Connect to Internet"` banner.
  - **Approach C (Full Client Rewrite):** Rejected — unnecessary rewrite violating existing server/RBAC simplicity.

---

## 23. Module-Level Offline Capability Matrix

| Module | Offline View | Offline Calc | Offline Draft/Queue | Confirm DB Write | Notes / Prerequisites |
|---|---|---|---|---|---|
| **Login / Activate / Recover** | No | No | No | **Online Mandatory** | Initial identity & session tokens |
| **Daily Entry (Regular/New/Idle)** | **Yes** *(cached floors/window)* | **Yes** *(fix `STOCK-001`)* | **Yes** (`drafts` + `pending_queue`) | **Online Sync (`batchSyncDailyEntryAction`)** | Blocked until `SCHEMA-001`, `ERROR-001`, `DATA-001`, & `CACHE-SEC-001` fixed |
| **Digital Display** | **Yes** *(last hourly snapshot)* | Slide rotation (`1s` local) | N/A (read-only) | N/A | Shows "Offline — Last Validated Snapshot (`HH:mm BST`)" badge (`DisplayRotation.tsx:187` already supports!) |
| **Organogram** | **Yes** *(daily cached snapshot)* | Tree zoom/pan | N/A (read-only) | N/A | Uses daily JSON + cached `?v=` images |
| **Dashboard** | **Yes** *(last hourly snapshot)* | Filter cached view only | N/A | N/A | Must disable online filter re-query offline |
| **Daily & Monthly Reports / Report Studio** | **Optional View/Worker Export of Cached Range** | Worker Excel/PDF from validated dataset | N/A | **Official Export Recommended Online** (watermark `"Offline Cached Snapshot"` if permitted offline) | Prevent confusing stale cached reports with live audited totals |
| **Floor Transfers (Create / Edit / Delete)** | View cached note | No | No | **Online Authoritative Mandatory** | Requires `FOR UPDATE` multi-floor Postgres lock (`transfer-modal:289` already disables when `!isOnline`!) |
| **Employee Admin, Roles, Designations, Settings, Audit Logs, Needle Master Admin** | **No** | No | No | **Online Authoritative Mandatory** | High security & RBAC sensitivity |

---

## 24. Background Synchronization

- **Platform Reality (`MDN Verified 2026-12-15`):** `Background Sync` (`registration.sync`) and `Periodic Background Sync` work **only on Chromium (Windows/Android Chrome/Edge)** and are **completely unsupported on iPhone/iPad Safari & Firefox**, while Android Doze still defers closed-app network wakes.
- **Required Fallback Architecture:**
  1. Treat `Background Sync` solely as a progressive Chromium enhancement (re-checking active session cookies cleanly!).
  2. Rely primarily on the **Foreground Synchronization Coordinator**: `online` event + `visibilitychange` + bounded foreground timer (`30s`/exponential backoff, **NEVER** tight looping on `401`/permanent errors!), guarded by `navigator.locks` (`Web Locks API` supported on all browsers!).
  3. On restart/reopen after device power-off, startup immediately reads `pending_queue` + `drafts` from IndexedDB (`recoverStuckSyncingOps`) and resumes cleanly after active-session confirmation.

---

## 25. Multi-Tab and Multi-Device Coordination

- **Browser-Local Coordination (`Web Locks API` + `BroadcastChannel` — `100%` supported across Chrome, Edge, Safari, Samsung Internet):**
  - Elect 1 active coordinator tab via `navigator.locks.request('gms-erp-sync-lock', ...)` or timestamped lease in IndexedDB for: **(1) Hourly Heartbeat (`60m`)** — `5` open tabs on the same PC send **`1` heartbeat/hour instead of `5`!**; **(2) Pending Queue Drain** — prevents `focus` + `online` + Tab B firing duplicate `batchSyncDailyEntryAction` calls (`RENDER-002`); **(3) Dashboard / Display Hourly Refreshes** & **Daily Organogram Sync**; **(4) Cross-Tab Cache Invalidation** (`BroadcastChannel('gms-erp-sync-events')` notifies all open tabs when IndexedDB checkpoints/settings update).
- **Cross-Device Coordination:** BroadcastChannel & Web Locks are strictly single-browser-origin. Across distinct factory PCs/Android phones, preserve **Daily Entry Scoped Realtime (`floor_id` + category)** + `client_operation_id` idempotency + server transactional checks (`CONCURRENCY-001` fix).

---

## 26. Digital Display Local-First Architecture (`DISPLAY-001`)

Current [`DisplayRotation.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/DisplayRotation.tsx) already decouples visual slide countdown (`1s` timer, `line 136`) from `/api/digital-display` data polling (`line 220`) and preserves existing data on transient HTTP failure (`line 196`). However, it currently:
1. Polls every `60s` (`95` Supabase requests/tick) **24/7** with zero `08:00–20:00` schedule gating (`POLL-001`).
2. Subscribes to `8` unfiltered Realtime tables reloading the full dataset on any floor transaction or Organogram/disconnect event (`use-digital-display-realtime.ts`).
3. Forces `loadOrganogramData()` (`roles`, `profiles`, `system_settings`) inside every statistical reload (`display-data-service.ts`).

### Proposed Local-First Digital Display Flow
```text
Authorized Digital Display Startup (08:00 BST)
        │
        ├──> Restore Validated IDB Snapshots (Stats + Daily Organogram + Cached Images)
        │
        ├──> [Stats Track] Once at 08:00 + Every 60m during 08:00–20:00 BST
        │        └─> Fetch /api/digital-display?mode=stats (NO Organogram!)
        │
        ├──> [Organogram Track] Once on First Startup of Operational Day (or Manual Refresh)
        │        └─> Fetch /api/organogram + Only New/Changed `?v=` Portrait Blobs
        │
        └──> [Visual Track] Local 1s Countdown + SVG Charts + Cached Images (Works Offline!)
```

---

## 27. Digital Display Operating Schedule (`08:00–20:00 Asia/Dhaka`)

- **Schedule Window Enforced by Client Logic (`Asia/Dhaka UTC+06:00`):**
  - On mount at **`08:00`** (first launch of operational day): performs **Initial Startup Load** (`1` statistical snapshot + `1` daily Organogram check).
  - Between **`08:01` and `19:59 BST`**: aligns/schedules hourly statistical refreshes (**`11` scheduled hourly refreshes**: `09:00, 10:00, ..., 19:00` → **`12` total statistical fetches/day** including startup; **`0`** automatic polling at or after `20:00` close!).
  - Outside `08:00–20:00 BST`: suspends all routine statistical & Organogram polling timers cleanly while leaving manual Refresh functional.
  - **No Catch-Up Burst on Wake:** If the TV/PC sleeps from `12:00` to `15:10`, waking checks `now - lastSyncedAt >= 60m` → executes **at most `1` single reconciliation fetch**, never replaying 3 missed ticks!
- **Hardware / OS Boundary:** A PWA **cannot** power on a turned-off TV/PC at `08:00` or shut it down at `20:00`. Physical boot/sleep requires **Windows Task Scheduler / BIOS RTC Wake + Chromium `--kiosk` startup script**, Android MDM kiosk policies, or smart-plug/HDMI-CEC TV timers.

---

## 28. Screen Wake Lock and Kiosk Feasibility (`HARDWARE-001`)

- **Screen Wake Lock API (`navigator.wakeLock.request('screen')`):** Supported across **Chrome/Edge (Win/Android/Linux) and Safari (`16.4+` macOS/iOS)** (`MDN Verified 2026-12-15`).
  - **Strict Scoped Rules:** Acquire **only** on `/digital-display` while `document.visibilityState === 'visible'` and within approved display viewing (`never` globally in `AppShell`!). Re-acquire automatically on `visibilitychange` when tab regains visibility (browsers automatically release wake locks whenever a tab/window is backgrounded or battery saver intervenes).
- **Kiosk Comparison:**
  - *Browser Fullscreen (`requestFullscreen`):* Requires user gesture after page load (`DisplayRotation.tsx:290`).
  - *Installed PWA (`display: standalone`):* Launches cleanly without URL bar on Win/Android/macOS, **does not prevent Alt+Tab/home button**.
  - *OS Kiosk Mode (Windows Assigned Access / Edge `--kiosk` / Android Lock Task):* Only mechanism guaranteeing unattended 12-hour factory TV uptime across reboots!

---

## 29. Independent Daily Organogram Architecture (`ORGANOGRAM-CACHE-001`)

Checking [`src/lib/organogram/server.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/server.ts): `loadOrganogramData()` fetches `system_settings` (`ORGANOGRAM_KEYS`), `roles`, and `profiles` (`id, employee_id, name, role_id, avatar_path, account_state, deleted_at, designations(name)`) and builds a sanitized tree (`OrganogramPagePayload` ~`20–60 KB` JSON for `23–50` active employees).
- **Target Daily Lifecycle:**
  1. Split `/api/organogram` metadata + `lastSyncedDhakaDate` (`YYYY-MM-DD`) into an IndexedDB `organogram_cache` store keyed by `(userId, dhakaDate)`.
  2. At `08:00` (first Digital Display or `/organogram` visit of the Dhaka day), verify/fetch `/api/organogram` once.
  3. On `09:00–19:00` hourly Digital Display statistical refreshes, **skip Organogram completely** — read the valid today cache from IndexedDB.
  4. On same-day browser/TV restart, check `cached.dhakaDate === getDhakaToday()` → **reuse locally without re-downloading**.
  5. Preserve explicit **"Refresh Organogram"** manual button & `BroadcastChannel` settings sync for immediate same-day admin edits when needed.

---

## 30. Organogram Image Caching

Verified [`src/lib/profile-picture/validation.ts:4-37`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/validation.ts#L4-L37) & [`src/app/api/employees/[id]/avatar/route.ts:388`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts#L388):
- Header uses **128×128 thumbnail** (`TARGET 10–30 KB`, hard cap **`50 KB`**) via `?variant=thumbnail&v=<filename>`.
- Organogram & Profile allow high-res original portraits up to **`20 MB`** (`MAX_PROFILE_PICTURE_BYTES`) via `?v=<filename>`.
- Both routes already emit **`Cache-Control: private, max-age=31536000, immutable`** whenever `?v=` matches the stored DB filename!
- **Caching & Bandwidth Impact:**
  - *Today:* If Organogram page reloads or Digital Display TV restarts/clears cache, up to `23` portraits re-download (`23 × 500 KB typ. ≈ 11.5 MB`; `23 × 2 MB ≈ 46 MB`; `23 × 20 MB worst-case ≈ 460 MB`!).
  - *Future Daily PWA Cache:* By diffing `{ userId, avatar_path, avatar_thumbnail_path }` in the daily Organogram JSON against cached `?v=<filename>` entries in private user-scoped `CacheStorage`/`OPFS` (with `ETag`/version key), **unchanged employee portraits transfer `0 bytes`** across days and restarts — only newly added or updated `?v=` images fetch! Evict entries immediately when an employee is deleted (`deleted_at`), disabled, or on user logout/revocation.

---

## 31. Local Report Generation

- **Current Split Architecture (`Verified`):**
  - `jsPDF` + `jspdf-autotable` (`src/lib/reports/pdf-generator.ts`, `pdf-monthly-generator.ts`, `pdf-multi-generator.ts`) **already execute in the browser** (`daily-report-client.tsx:417`, `monthly-report-client.tsx:323`).
  - `ExcelJS` (`excel-present-balance.ts`, `excel-monthly-report.ts`, `excel-stock-report.ts`) **currently executes 100% on Vercel Server** (`actions/reports.ts` & `/api/reports/*/route.ts`), returning Base64 or binary streams.
- **PWA Opportunity:** Move **ExcelJS** + **multi-floor jsPDF** generation into a Dedicated Web Worker fed by compact, server-validated JSON report DTOs (`DailyReportData[]` / `MonthlyReportData[]`).
  - **Savings:** Offloads `ExcelJS` ZIP/XML CPU & memory pressure from Vercel Serverless Functions and cuts `~33%` Base64 encoding overhead (`actions/reports.ts:385, 655`).
  - **Integrity Guard:** Never calculate authoritative balances client-side for official accounting exports if the browser only holds partial history — **official exports must source validated server report DTOs (or clearly watermark `"OFFLINE CACHED SNAPSHOT"` if offline cached export is later approved by the owner)**.

---

## 32. Network Bandwidth and Startup Optimization (`BANDWIDTH-001`)

**Critical Metric Distinction:** `10 KBps = 10 Kilobytes/sec (≈ 80 kbps)`; `20 KBps = 20 Kilobytes/sec (≈ 160 kbps)`. Actual load latency = `Handshake/TTFB + (Transfer KB / Rate KBps) + Server SQL ms + Main-Thread Parse/Render`.

### Observed Workspace Bundle Evidence
- Public assets: `public/logo.webp = 15.2 KB`.
- Existing dev `.next/static` inspection (`measure_next_bundles.mjs`, **non-production dev build containing source maps & HMR**): total `23.7 MB` raw (`5.19 MB` gz incl. `.map` files; Dashboard dev chunks = `1.39 MB` gz). **Production `next build` bundle sizes (`BL-084`, `BL-085`) remain `UNAVAILABLE`** until measured in an isolated production build; however, because `src/components/needle/daily-entry/` does not import `recharts` (`dashboard` + `digital-display` only) or `exceljs` (`server-only` today), code-splitting keeps Daily Entry lean (~`250–450 KB` typical Next.js prod gzipped shell estimate `[ESTIMATED]`).

### Transfer-Only Time Model *(Excludes TLS/TTFB/CPU)*

| Scenario | Assumed Payload (`[ESTIMATED]` until `next build` HAR) | `5 KBps` | `10 KBps` *(Min Target)* | `20 KBps` *(Pref Min)* | `50 KBps` | `100 KBps` | Usability Verdict |
|---|---|---|---|---|---|---|---|
| **Cold Install** *(Unoptimized `~1.5 MB` prod shell + first data)* | `~1,500 KB` | ~300s | **~150s** *(>2.5m)* | **~75s** | ~30s | ~15s | Acceptable *only once* on first PWA install |
| **Warm PWA Startup** *(SW serves cached JS/CSS/logo; SSR/Auth only)* | `~15–35 KB` | ~3–7s | **~1.5–3.5s** | **~0.8–1.8s** | `<1s` | `<0.5s` | **Viable at 10–20 KBps** |
| **Warm Daily Entry** *(Current full 30-day sync / unpaginated load)* | `~150–400 KB` | ~30–80s | **~15–40s** *(Too slow!)* | **~7.5–20s** | ~3–8s | ~1.5–4s | Needs incremental `7`-day delta sync! |
| **Warm Daily Entry w/ `7`-Day Incremental Sync (`Phase 0B`)** | **`~5–15 KB`** | ~1–3s | **~0.5–1.5s** | **~0.25–0.75s** | `<0.3s` | `<0.2s` | **Reliable 10–20 KBps Usability** |
| **Single Cell Save / Batch Sync (`1–5` ops)** | `~1–3 KB` | `<1s` | **`~0.1–0.3s` transfer (+RTT)** | `<0.2s` | `<0.1s` | `<0.05s` | **Instant UI via Draft + Fast Sync** |
| **Offline Startup** *(Zero network)* | **`0 KB`** | N/A | **N/A (`~0.2s` IDB)** | **N/A** | N/A | N/A | Requires SW `/offline` shell (`Sec 22`) |

---

## 33. Historical Data and Recent Transaction Window

Separating four distinct concepts cleanly under `REQ-OPT-001` (4.1):
1. **Frequent Sync Window (`7` Days — Configurable):** Client pulls incremental deltas (`updated_at > since`) across `[today - 7d, today]`, drastically shrinking `10–20 KBps` payloads!
2. **Offline Viewing Window (`30` Days Existing):** Keep existing `daily_stock_snapshots` (`30` days) for operator historical lookup without increasing sync overhead (older days `8–30` remain locally cached unless invalidated by an edit!).
3. **Monthly Opening Checkpoints (`>30` Days / Completed Months):** Server computes/caches monthly closing balances `(floor, category, month, needle_item_id)` so historical scans never re-read lifetime rows (`9,886+ → O(7d)`).
4. **Authorized Editing Window (`Unrestricted`):** **Zero mandatory period locking!** Any authorized backdated edit (`<= 7d` or `> 7d`) executes normally and triggers server/checkpoint + local delta invalidation for `[edit_date, today]`.

---

## 34. Local Data Security (`CACHE-SEC-001`)

Carrying forward Phase 0C: `7` stores in `mcd_erp_daily_entry_v1` lack `user_id` isolation and `clearStaleMasterCacheForUser` (`daily-entry-db.ts:2191`) has `0` callers.
- **Required Fix:** Migrate to `user_id`-partitioned stores (`keyPath` prefix `${userId}:...` or per-user IDB `mcd_erp_daily_entry_v2_${userId}`) + wipe prior user's read caches cleanly on explicit logout/user switch while **never** touching unsynced `drafts`/`pending_queue`.
- **Honest Threat-Model Boundary:** IndexedDB / WebCrypto client encryption does **not** defend against physical DevTools access or malicious same-origin XSS while a user sits logged in; **OS screen locks, timely sign-out, CSP, and short offline grace windows** are the real defenses on shared factory PCs.

---

## 35. Offline Authentication and Authorization (Decision Tradeoff Matrix)

| Policy Option | Mechanics | Security Exposure | Low-Bandwidth / Outage Continuity | Recommended Audience |
|---|---|---|---|---|
| **A: Online Auth Always** | Reject startup if no network `/auth/v1/user` | Maximum security (`0m` stale access) | **Poor** — breaks offline startup (`0 KBps` outage blocks Daily Entry!) | High-risk Admin modules ONLY |
| **B: Session Cookie Lifetime Only** | Allow offline until JWT `exp` (`~1h`) | Low exposure (`~1h`) | Too short for `4–8h` factory ISP outages | Insufficient for shifts |
| **C: Configurable Offline Grace Window** | Last verified active user (`master_cache_meta.verified_at + graceHours`, e.g., **`12–24h`**) unlocks read/draft/queue | Bounded (`12–24h` stale risk on lost/revoked device; server still re-verifies on sync!) | **Excellent** for full factory shift continuity | **Daily Entry Operators & Display** |
| **D: Drafts Only Offline** | Allow new drafts offline, hide stock balances/reports | Prevents viewing prior balance | Confuses operators (`'—'` everywhere) | Fallback if device shared heavily |
| **E: Hybrid Policy *(Recommended)*** | **Policy C (`12–24h` grace)** for **Daily Entry & Digital Display / Organogram cached views**; **Policy A (Online Mandatory)** for **Admin, Transfers, Official Exports**; **Strict live server auth/RBAC re-check on every queue sync** | Balanced & defendable (`0` unauthorized DB commits!) | **Optimal factory shift reliability** | **Recommended for Owner Approval** |

---

## 36. Draft and Pending Transaction Preservation

Mandatory zero-data-loss invariants before PWA/SW conversion (`ERROR-001`, `CONCURRENCY-001`, `SESSION-001`):
1. **Separate Stores / Never Bulk-Reset:** Replaceable caches (`master`, `snapshots`, `hourly display`, `organogram`) live separately from `drafts` & `pending_queue`.
2. **Explicit Server Error Classification:** Distinguish **`401`/`AUTH_EXPIRED`** (pause drain, keep queue intact, prompt re-login), **`403`/`CONFLICT`/`VALIDATION`** (move to `'conflict'`/`failed` UI banner for operator resolution — **never** delete silently!), **`5xx`/Network Timeout** (preserve `'pending'` + exponential backoff), and **Confirmed DB Success** (`ERROR-001` fixed!).
3. **Never Clear on SW Update / Schema Migration:** IDB upgrades (`v5 → v6`) must copy/migrate existing `drafts` & `pending_queue` atomically inside `onupgradeneeded`!

---

## 37. Local Storage Management Feature Feasibility

A future lightweight **"Storage & Sync Status" panel** (Settings or User Drawer) can safely surface read-only diagnostics (`navigator.storage.estimate()`, `persisted()`, IDB cache sizes, `pending_queue.count()`, `lastSyncedAt`, app/SW version) plus safe buttons (**Sync Now**, **Refresh Organogram**, **Rebuild Read Caches**, **Check App Update**) — **strictly prohibiting** any button or cleanup routine from deleting non-empty `pending_queue` / `drafts` or another user's quarantined queue.

---

## 38. Application Update and Version Management (`UPDATE-001`)

Vercel deployments change Next.js `/_next/static` chunk hashes & Server Action IDs (`Deployment Skew Protection` recommended alongside PWA):
- **Prohibited Anti-Pattern:** Calling unconditional `skipWaiting()` + `clients.claim()` while an operator has unconfirmed mutations or active grid typing can break mismatched Server Action IDs (`Failed to find Server Action`).
- **Safe Update Lifecycle:**
  1. SW detects new build → enters **`waiting`** state (never mid-sync forced activation!).
  2. Client checks `pending_queue.length === 0` and no dirty active input → shows non-intrusive **"Update Available — Reload"** toast (auto-applies cleanly on Digital Display at `08:00` idle startup or between shifts!).
  3. On reload, new SW activates, clears obsolete prior build static caches, and runs non-destructive IDB schema check.

---

## 39. Security and Data Integrity Prerequisites

Mapping every blocking Phase 0D / 0C finding onto PWA rollout gates:

| Finding | Blocks Planning? | Blocks Installability / Asset SW? | Blocks Offline Daily Entry? | Blocks Expanded Cache & Multi-User PWA? | Requires DB Change? | Target Phase |
|---|---|---|---|---|---|---|
| **`SCHEMA-001`** (`needle_daily_sheets.req_no`) | No | No | **YES** *(crashes `1724`)* | **YES** | **Yes** (`20261024090000`) | **Phase 1A** |
| **`ERROR-001`** (False save success) | No | No | **YES** *(drops unpersisted queue ops!)* | **YES** | No | **Phase 1E** |
| **`DATA-001` & `PAGINATION-001`** (`1,000`-row risk / unordered sync) | No | No | **YES** (`>1,000` corrupts baseline) | **YES** | Optional SQL RPC | **Phase 1B** |
| **`STOCK-001` & `DATE-001`** (Adjustment & Dhaka midnight parity) | No | No | **YES** *(client/IDB drift)* | **YES** | No | **Phase 1D** |
| **`CONCURRENCY-001`** (Write races & future-date negative checks) | No | No | Partial | **YES** | Optional RPC | **Phase 1F** |
| **`RLS-001`, `RLS-002`, `RPC-SEC-001`** (`USING(true)` / RPC grants) | **Check live SQL first** | No | No *(uses Server Actions)* | **YES (`P0` before local-first expansion)** | **Yes (SQL)** | **Security `S1`** |
| **`AUTH-004` & `RBAC-002`** (Report routes & req-no actions) | No | No | No | **YES** | No | **Security `S1`** |
| **`CACHE-SEC-001` & `PWA-SEC-001` & `SESSION-001`** (Shared IDB / logout / `307`) | No | **Partial** | **YES** *(shared device leak)* | **YES** | No | **PWA Foundation 2** |
| **`AUTH-002`** (`180s` `400` loop) | No | No | **YES** *(loops stale session)* | **YES** | No | **Policy `60m` HB + `401` Fix** |

---

## 40. Local-First Architecture Comparison

| Dimension | Arch A: Installable + Static SW Only | Arch B: Offline Daily Entry PWA | Arch C: Full Local-First ERP | Arch D: Dedicated Digital Display Local Mode | Arch E: **Hybrid PWA *(Recommended)*** |
|---|---|---|---|---|---|
| **Code Reuse & Complexity** | Highest reuse / Lowest | High reuse / **Low–Med** | Low reuse / High rewrite | Targeted TV refactor | **High reuse (`next@15.5`, `daily-entry-db.ts`) / Medium staged** |
| **Supabase & Vercel Savings** | Static assets only (`0%` API) | Moderate (`Daily Entry`) | Maximum | Cuts TV polling **~97–98%** | **Maximum Practical Savings (`~90–95%+` w/ `Opt C/F`)** |
| **`10–20 KBps` Daily Entry** | Slow data loads | **Good** (with `7d` delta sync) | Best | N/A | **Good (`<2s` warm w/ `7d` delta)** |
| **Stock Accuracy & Security** | Unchanged | High (after `1A–1G`) | High if synced | High (snapshot) | **High** (Server authoritative writes + SQL checkpoints) |
| **Platform Compatibility (Win / Android / iOS)** | All | All | Hard on Safari quotas | Win/Android ideal; Smart TV unverified | **All (with universal foreground sync + fallback UI)** |

**Recommendation:** Select **Architecture E (Hybrid PWA)** — combines **Serwist (`Option B`)** asset shell + **Hardened IndexedDB v6 (`Arch B`)** + **Dedicated Display Schedule & Daily Organogram (`Arch D`)** + **Web Workers (`ExcelJS` / `jsPDF` / IDB calc)** while keeping Postgres + Server Actions strictly authoritative.

---

## 41. Recommended Preliminary Target Architecture

```text
                        GMS MCD ERP PWA (Hybrid Arch E)
                                       │
         ┌─────────────────────────────┼─────────────────────────────┐
         ▼                             ▼                             ▼
 Static Asset Shell            User-Partitioned Storage      Local Device Processing
  (@serwist/next SW)            (IndexedDB v6 + OPFS)         (Dedicated Workers)
  • Cache-First /_next/static   • userId:drafts/queue         • Worker 1: ExcelJS/jsPDF
  • Precache /offline fallback  • userId:7d-tx & 30d snaps    • Worker 2: Stock Chain
  • Network-Only auth/RSC/POST  • Hourly Display/Dash snaps   • 1s TV Countdown + SVG
                                • Daily Organogram + ?v=imgs
         └─────────────────────────────┼─────────────────────────────┘
                                       │
                  Local Tab Coordinator (Web Locks + BroadcastChannel)
                  • 1x/60m Heartbeat (deduplicated across tabs)
                  • Queue Sync Drain + Offline Grace Check (E)
                  • Display 08:00–20:00 BST Hourly Stats + 1x/Day Organogram
                                       │
                          Next.js / Vercel (Stateless Auth & RBAC)
                          • ActorContext + Edge getClaims() evaluation
                          • On-Demand Reports / Transfers / Admin
                                       │
                          Supabase (PostgreSQL + Storage + Scoped RT)
                          • Historical Checkpoints + <=7d Delta Queries
                          • Scoped Daily Entry Realtime (floor_id)
                          • Hardened RLS & service_role RPCs
```

*(Unified server-to-device caching wire protocol, exact SQL checkpoint schema, and delta invalidation rules are scoped cleanly for **Phase 0B**.)*

---

## 42. Digital Display and Background Request Budget (`08:00–20:00` Operating Policy)

Separating **Organogram-related Supabase queries (`~3` DB queries: `system_settings`, `roles`, `profiles` inside `loadOrganogramData()`)** from the prior `95`-request Digital Display calculation (`95 − 3 = ~92` statistical queries per full refresh before Phase 1 DB aggregation!).

### Modeled Request Budgets *(Using Pre-Optimization `92`-Req Stats / `3`-Req Organogram / `88`-Req Dashboard / `3`-Req Heartbeat Costs)*
- **Schedule Assumptions (`Explicit`):** Display runs **`08:00–20:00 Asia/Dhaka` (`12h`)**: **`1` startup load (`08:00`)** + **`11` scheduled hourly statistical refreshes (`09:00..19:00`)** = **`12` statistical cycles/day** (`0` refresh at `20:00` close, `0` missed-tick bursts); Organogram runs **`1×/day`** on `08:00` startup only; Heartbeat runs **`1×/hr` (`12` ticks/12h shift, `1×` per device via Web Locks across multiple tabs!)**.

| Workload Scenario | Current Baseline (`3m HB`, `60s TV`, `RT Dash`) | Target Policy **Before DB Agg (`Opt B/C`)** | Savings From **Schedule & Cadence Alone** | Target Policy **After DB Agg (`Opt C/F`)** *(Illustrative `[ESTIMATED]` `~3–6` reqs/cycle)* |
|---|---|---|---|---|
| **1 Digital Display TV (`12h` Day)** | `720 ticks × 95 = 68,400` reqs/day *(+RT reloads)* | `(12 × 92 stats) + (1 × 3 org) = ` **`1,107` reqs/day** *(note: `0` RT reloads!)* | **`-98.38%`** (`67,293` reqs eliminated!) | ~`40–75` reqs/day |
| **2 Digital Display TVs (`12h` Day)** | `136,800` reqs/day | **`2,214` reqs/day** | **`-98.38%`** | ~`80–150` reqs/day |
| **3 Digital Display TVs (`12h` Day)** | `205,200` reqs/day | **`3,321` reqs/day** | **`-98.38%`** | ~`120–225` reqs/day |
| **Employee Heartbeat (`10` Devices × `2` Tabs each = `20` Tabs, `8h` Shift)** | `20 × 8 × 60 = 9,600` reqs/day | `10 devices (tab-locked) × 8 × 3 = ` **`240` reqs/day** | **`-97.50%`** | `160–240` reqs/day *(with Edge `getClaims`: `~160`)* |
| **Dashboard (`10` Users × `8h` Shift, Hourly Auto)** | Unbounded RT reloads (`88` × every floor save!) + `10 × 88` init | `10 × (1 init + 7 hourly) × 88 = ` **`7,040` reqs/day** | Eliminates `100%` of RT/focus bursts | **`~300–500` reqs/day** (single-pass checkpoint RPC!) |

*(Organogram image downloads: `0` Supabase DB requests per reload when cached locally by `?v=<filename>`; `1×` storage hit only on new/changed portraits.)*

---

## 43. Browser Capability Diagnostics

Because no interactive browser session was attached during Phase 0A, live device capability readings remain `UNAVAILABLE`. Project owner can safely execute this **100% read-only console snippet** on factory Windows PCs, Android phones, and Digital Display TVs (triggers zero permission prompts & modifies zero storage):

```javascript
(async () => {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  const swRegs = navigator.serviceWorker?.getRegistrations ? await navigator.serviceWorker.getRegistrations() : [];
  console.table({
    userAgent: navigator.userAgent,
    isSecureContext: window.isSecureContext,
    serviceWorker: 'serviceWorker' in navigator,
    swRegistrations: swRegs.length,
    indexedDB: 'indexedDB' in window,
    caches: 'caches' in window,
    Worker: 'Worker' in window,
    SharedWorker: 'SharedWorker' in window,
    BroadcastChannel: 'BroadcastChannel' in window,
    webLocks: 'locks' in navigator,
    wakeLock: 'wakeLock' in navigator,
    BarcodeDetector: 'BarcodeDetector' in window,
    showOpenFilePicker: 'showOpenFilePicker' in window,
    bluetooth: 'bluetooth' in navigator,
    usb: 'usb' in navigator,
    serial: 'serial' in navigator,
    OffscreenCanvas: 'OffscreenCanvas' in window,
    quotaMB: est?.quota ? +(est.quota / 1048576).toFixed(1) : null,
    usageMB: est?.usage ? +(est.usage / 1048576).toFixed(2) : null,
    persisted
  });
})();
```

---

## 44. PWA Performance and Regression Test Plan

| Suite & Test IDs | Required Platform / Env | Execution & Acceptance Criteria |
|---|---|---|
| **`PWA-INST-01..04`** | Win Chrome/Edge, Android Chrome, iOS Safari (HTTPS staging) | Verify `manifest.ts` validation, `192`/`512` icons, standalone launch into ERP, clean uninstall leaving IDB/pending state notes. |
| **`PWA-OFF-01..06`** | Same + Airplane/Offline mode | Pre-cache user Daily Entry → close & reopen app offline → loads `/offline` shell into cached Daily Entry without network crash; save draft & queue op → restart browser → pending op intact (`0` data loss); reconnect → reauthorizes & commits identically to Postgres. |
| **`PWA-BW-01..05`** | Chrome DevTools / Network Proxy (`5 / 10 / 20 KBps`, high RTT, 5% packet loss) | Measure cold install vs warm startup vs warm `7`-day incremental Daily Entry (`Target: Warm Daily Entry interactive < 3–5s at 10 KBps`, zero silent timeout dropouts or duplicate commits). |
| **`PWA-DD-01..07`** | Windows Kiosk / Chrome Display + Android Tablet | Startup at `08:00 BST` fetches stats + daily Organogram; `09:00..19:00` fetches stats only (`0` Organogram JSON/image re-downloads); same-day restart reuses daily Organogram; outside `20:00–08:00` `0` polls; simulated `2h` sleep wakes with `<=1` poll (`0` burst); `1s` slide timer runs smoothly offline. |
| **`PWA-SEC-01..06`** | Multi-user Shared PC Staging | User A logs out with `0` pending ops → read caches wiped; User A logs out with `>0` pending ops → quarantined safely without User B seeing User A's balances; expired session triggers login without purging `pending_queue`. |
| **`PWA-UPD-01..04`** | Vercel Staging Deploy Skew | Deploy build v2 while v1 has dirty grid + `pending_queue` → SW waits rather than force-reloading mid-sync; activates after drain (`0` lost ops / `0` Server Action ID mismatch). |

---

## 45. Updated Master Baseline Metrics (`BL-075`–`BL-100`)

Preserving **`BL-001` through `BL-074`** intact (`BL-035`: `481/919 = 52.34%` paginated tx GETs; `BL-001`: `156,832`/`187,232` vs `156,432`/`186,832`; `BL-060`–`074`: Phase 0C metrics noting `60m` heartbeat policy supersedes Phase 0C `BL-074` `100%` removal target → revised below as **`BL-096`**!).

| Metric | Description | Baseline Value | Unit | Obs. Date | Evidence & Classification | Confidence | Limitations & Future Comparison |
|---|---|---:|---|---|---|---|---|
| **`BL-075`** | PWA installability readiness | **`0%`** *(Not installable)* | boolean/status | `2026-12-15` | `STATIC TRACE` (`0` manifest/SW) | **High** | Target `Installable` across Win/Android/iOS (`PWA Found. 3`). |
| **`BL-076`** | Existing Service Worker registrations | **`0`** | count | `2026-12-15` | `STATIC TRACE` (`src/` & `public/`) | **High** | Target `1` Serwist SW (`PWA Found. 4`). |
| **`BL-077`** | Existing web app manifest readiness | **`0`** *(inactive `demo/manifest.json` only)* | status | `2026-12-15` | `STATIC TRACE` | **High** | Target valid `src/app/manifest.ts`. |
| **`BL-078`** | Existing Web Worker count | **`0`** | count | `2026-12-15` | `STATIC TRACE` | **High** | Target `1–2` Dedicated Workers (`Export` + `Stock Sync`). |
| **`BL-079`** | Browser storage quota (Origin) | `UNAVAILABLE` | MB/GB | — | `UNAVAILABLE` *(no browser attached)* | Low | Measure via `Sec 43` `navigator.storage.estimate()`. |
| **`BL-080`** | Browser storage consumption | `UNAVAILABLE` | MB | — | `UNAVAILABLE` | Low | Measure on production operator & TV browsers. |
| **`BL-081`** | IndexedDB consumption (`mcd_erp_daily_entry_v1`) | `UNAVAILABLE` *(Model: ~`2–25 MB` today across profiles)* | MB | `2026-12-15` | `ESTIMATED` / `UNAVAILABLE` runtime | Med | Verify live bytes in Chrome DevTools Application tab. |
| **`BL-082`** | Cache Storage consumption | **`0`** | MB | `2026-12-15` | `STATIC TRACE` (`0` `caches` usage in `src/`) | **High** | Target ~`1.5–3 MB` static shell + portrait cache. |
| **`BL-083`** | Persistent storage status (`persisted()`) | **`UNAVAILABLE` (not requested)** | boolean | `2026-12-15` | `STATIC TRACE` (`0` `storage.persist()` calls) | **High** | Evaluate prompt on PWA install (`PWA Found. 6`). |
| **`BL-084`** | Cold application startup transfer (Prod `next build`) | `UNAVAILABLE` *(dev `.next/static` = `5.19 MB` gz w/ maps; `logo.webp = 15.2 KB`)* | KB | `2026-12-15` | `UNAVAILABLE` (`next build` not run) | High (`dev`) / Low (`prod`) | Measure prod `next build` HAR on staging. |
| **`BL-085`** | Warm application startup transfer | `UNAVAILABLE` | KB | — | `UNAVAILABLE` | Low | Compare pre- vs post-SW cache-first assets. |
| **`BL-086`** | Daily Entry startup at `10 KBps` | `UNAVAILABLE` *(Model: ~`15–40s` current full vs `~0.5–1.5s` w/ `7d` delta)* | seconds | `2026-12-15` | `ESTIMATED` (`UNAVAILABLE` runtime) | Med | Benchmark via Lighthouse/DevTools `10 KBps` throttle. |
| **`BL-087`** | Daily Entry startup at `20 KBps` | `UNAVAILABLE` *(Model: ~`7.5–20s` current vs `<1s` w/ `7d` delta)* | seconds | `2026-12-15` | `ESTIMATED` (`UNAVAILABLE` runtime) | Med | Same. |
| **`BL-088`** | Main-thread blocking duration | `UNAVAILABLE` *(server ExcelJS `0ms`; client jsPDF synchronous)* | ms | `2026-12-15` | `STATIC TRACE` / `UNAVAILABLE` | Low | Profile Long Tasks (`>50ms`) on batch PDF & IDB `getAll()`. |
| **`BL-089`** | Browser memory usage (`JS heap`) | `UNAVAILABLE` | MB | — | `UNAVAILABLE` | Low | Profile low-end Android & Digital Display 12h heap. |
| **`BL-090`** | Local report generation readiness | **Mixed:** `jsPDF` **Client (`100%`)**, `ExcelJS` **Server (`100%`)** | status | `2026-12-15` | `STATIC TRACE` | **High** | Move ExcelJS & batch jsPDF to Dedicated Worker. |
| **`BL-091`** | Offline-capable module count (Actual Today vs Target) | **`0`** functional offline today *(Daily Entry offline blocked by `SCHEMA-001` & missing SW)* → Target **`4`** (`Daily Entry`, `Display`, `Organogram`, `Dashboard` read) | modules | `2026-12-15` | `STATIC TRACE` + Phase 0D | **High** | Re-count against `Sec 23` matrix. |
| **`BL-092`** | User-isolated IndexedDB stores (`mcd_erp_daily_entry_v1` v5) | **`5 / 12`** *((`7` stores unpartitioned by `user_id`!)* | stores | `2026-12-15` | `STATIC TRACE` (`daily-entry-db.ts:64-152`) | **High** | Target **`12 / 12`** user-isolated (`CACHE-SEC-001`). |
| **`BL-093`** | Digital Display daily scheduled statistical refresh budget (`08:00–20:00`) | Current **`720`+/day (`60s` × 12h)** → Target **`12`/day (`1` startup + `11` hourly)** (`~1,104` pre-Opt C reqs; ~`36–72` post-Opt C) | ticks / reqs | `2026-12-15` | `CALCULATED` (`DisplayRotation.tsx`) | **High** | Separate from daily Organogram (`BL-094`). |
| **`BL-094`** | Organogram daily refresh budget | Current **`720+`/day** (bundled in Display `60s` + RT) → Target **`1`/day** (`3` DB reqs/day + manual) | ticks / reqs | `2026-12-15` | `CALCULATED` (`server.ts`, `DisplayRotation.tsx`) | **High** | Confirm same-day TV restart reuses IDB cache (`0` extra fetches). |
| **`BL-095`** | Organogram image transfer volume (Cold vs Daily Unchanged) | Typ. **`~5–15 MB`** cold (`23` emp avg), max `460 MB` (`23 × 20 MB` cap); Target **`0 KB`** when unchanged `?v=` | KB / MB | `2026-12-15` | `CALCULATED` (`validation.ts:4-11`) | **High** (Caps) | Measure actual storage object sizes in Phase 0B/1. |
| **`BL-096`** | Hourly application heartbeat request budget *(Supersedes `BL-074` 100% removal)* | Current **`60` req/hr/tab (`3m`)** → Target **`3` req/hr/device (`60m` tab-locked = `-95%` per tab; `-97.5%+` w/ multi-tab)** | req/hr | `2026-12-15` | `CALCULATED` (`4.2` policy) | **High** | Verify via 1h Log Explorer post-change. |
| **`BL-097`** | Historical checkpoint + 7d/30d local IDB storage estimate | **`~2–25 MB`** Year 0 → **`~2–60 MB`** Year 5 (across Minimum..Admin roles) | MB | `2026-12-15` | `ESTIMATED` (`9,886` base, `~185 tx/d`) | **Med** | Validate against staging IDB `storage.estimate()`. |
| **`BL-098`** | Seven-day operational incremental sync payload estimate | **`~5–15 KB` per floor/category** (~`75–110` rows/week on `FL-I`; deltas smaller!) | KB | `2026-12-15` | `CALCULATED` (`FL-I` growth rate) | **Med** | Verify actual gzipped JSON payload in Phase 0B. |
| **`BL-099`** | PWA security & data integrity prerequisites | **`15`** tracked blockers (`Sec 39`) | findings | `2026-12-15` | `STATIC TRACE` + `MEASURED` | **High** | Target **`0`** unresolved blockers before PWA activation. |
| **`BL-100`** | Target local hardware capability support (`Verified Platform APIs`) | Universal (`IDB`, `OPFS+Worker`, `Web Locks`, `BroadcastChannel`, `USB-HID`); Conditional (`WakeLock`, `BarcodeDetector`, `BackgroundSync`) | matrix | `2026-12-15` | `DOCUMENTATION VERIFIED` (`MDN 2026-12-15`) | **High** | Verify physical Smart TV & Android device support via `Sec 43`. |

---

## 46. Consolidated Findings Register (Phase 0A Additions)

| ID | Sev | Location | Current → Expected Behavior | Evidence | Root Cause | Impact (`Network`/`Storage`/`CPU`/`Sec`/`Integrity`) | Recommended Resolution & Risk | Deps |
|---|---|---|---|---|---|---|---|---|
| **`PWA-001`** | **P1** | Repo root / `src/app/` (`layout.tsx`) | No `manifest.ts` or multi-size PNG icons (`demo/manifest.json` unused) → Add `app/manifest.ts` + icons + standalone launch | `STATIC TRACE` | Not yet implemented | Blocks desktop/mobile PWA installation (`Low` risk) | Create `manifest.ts` & icons (`PWA Stage 3`) | Prerequisites `S1`/`1A` |
| **`SW-001`** | **P1** | `src/` & `public/` (`0` SW files) | Every reload/offline nav hits Vercel & `middleware.ts` → Add `@serwist/next` SW caching versioned `/_next/static/*` + `/offline` fallback, excluding auth/RSC/POST | `STATIC TRACE` + `DOCS` | No SW implemented | **Network/Startup:** High repeat static transfers; zero offline boot (`Med` risk if RSC leaked!) | Implement Serwist SW w/ strict `NetworkOnly` auth/RSC rules (`PWA Stage 4–5`) | `CACHE-SEC-001` |
| **`PWA-002`** | **P1** | `daily-entry-shell.tsx`, `middleware.ts` | No safe offline startup shell (`middleware.ts` redirects/fails offline) → Route uncached `(protected)` nav offline to static `/offline` shell backed by authorized IDB | `STATIC TRACE` | SSR-coupled auth layout | **Offline (`P1`):** Cannot open Daily Entry offline (`Med`) | Build `/offline` shell + grace window check (`PWA Stage 5`) | `SCHEMA-001`, `ERROR-001` |
| **`STORAGE-001`** | **P1** | `daily-entry-db.ts:64-152,1636` | `7` of `12` IDB stores unpartitioned by `user_id` (`CACHE-SEC-001`), `record_count` overcounts (`1297`), & `getAll()` (`1636`) loads whole snapshot table into RAM | `STATIC TRACE` | Missing `user_id` partitioning & indexed range reads | **Sec (`P1`) & RAM (`P2`)** on shared PCs & low-end Android | Migrate safely to IDB `v6` user-keyed stores + cursor queries preserving `pending_queue` (`Med`) | `PWA Stage 6` |
| **`STORAGE-002`** | **P2** | App-wide (`0` `navigator.storage` calls) | Browser treats IDB as `'best-effort'` (7-day Safari tab eviction risk) → Monitor `estimate()` + prompt `persist()` cleanly & warn users before sync gaps | `STATIC TRACE` + `DOCS` | Storage API unused | **Offline Durability:** Eviction risk under disk pressure (`Low`) | Add read-only diagnostics + conditional `persist()` (`PWA Stage 6/12`) | None |
| **`DISPLAY-001`** | **P0** | `DisplayRotation.tsx:220-286`, `use-digital-display-realtime.ts` | Polls `60s` 24/7 (`68k+` reqs/12h/TV) + 8-table RT reloads → Align to `08:00–20:00 Asia/Dhaka` hourly stats (`12` cycles/d), suspend after `20:00`, no wake burst | `MEASURED` (`CSV`) + `STATIC TRACE` | Built for instant polling before `REQ-OPT-002` | **Supabase Load (`P0`):** Largest production API/log driver (`Low` risk) | Update Display timer + remove tx RT reloads (`PWA Stage 10`) | Owner `S3` approval |
| **`ORGANOGRAM-CACHE-001`** | **P1** | `display-data-service.ts`, `organogram/server.ts`, `avatar/route.ts` | Re-queries Organogram inside every stats tick & lacks daily persistent image cache → Cache Organogram JSON + unchanged `?v=` portraits once per Dhaka day | `STATIC TRACE` | Coupled to `loadDigitalDisplayData()` | **Bandwidth/API:** Unnecessary portrait & `profiles` transfers (`Low`) | Decouple `/api/organogram` daily IDB store + purge on delete/logout (`PWA Stage 11`) | `DISPLAY-001` |
| **`WORKER-001`** | **P2** | `excel-*.ts` (server), `pdf-*.ts` (client main thread) | Batch PDF freezes mobile UI thread; ExcelJS runs exclusively on Vercel CPU → Move ExcelJS + multi-floor PDF + `daily-entry-db` stock loops into 2 Dedicated Workers | `STATIC TRACE` | No Workers configured | **CPU/UX (`P2`):** UI jank & server CPU waste (`Low–Med`) | Add Dedicated Workers cleanly (`PWA Stage 9`) | Report DTO endpoints |
| **`BANDWIDTH-001`** | **P1** | `daily-entry.ts` (30d full sync), `dashboard` heavy chunks | Full 30-day sync (~`150–400 KB`) & uncached cold chunks fail `10–20 KBps` sub-5s SLA → Pair SW warm shell + `<=7`-day incremental delta sync (`Phase 0B`) | `STATIC TRACE` + `CALC.` | Lifetime/30d full payload design | **Network (`P1`):** Prohibitive load time at `10–20 KBps` (`Med`) | Incremental `since` sync + checkpoints (`PWA Stage 8`) | `Phase 0B`, `SCHEMA-001` |
| **`HARDWARE-001`** | **P2** | `DisplayRotation.tsx` (no `WakeLock`), device compatibility | TV OS can sleep display mid-12h shift; Safari lacks BackgroundSync/WebUSB/Serial → Add visibility-scoped `WakeLock` on `/digital-display` + foreground fallback | `DOCS` (`MDN`) + `STATIC TRACE` | Browser hardware APIs unused | **TV Availability / Multi-OS** (`Low`) | Progressive feature-detected APIs + OS kiosk docs (`PWA Stage 13`) | HTTPS + TV browser check |
| **`OFFLINE-002` & `DEVICE-001`** | **P1** | `presence-provider.tsx`, multi-tab apps | Multi-tab duplicate heartbeats (`60m`), queue drains, & hourly refreshes → Add Web Locks + BroadcastChannel tab coordinator (NOT `SharedWorker`) | `STATIC TRACE` + `DOCS` | No tab leader/lock | **API/Concurrency (`P1`)** (`Low–Med`) | Add `navigator.locks` + `BroadcastChannel` coordinator (`PWA Stage 7`) | `ERROR-001` |
| **`UPDATE-001`** | **P1** | Vercel Deployments / Client Tabs | Uncoordinated SW activation drops pending sync or triggers Next.js Server Action skew errors → Deferred `waiting` SW prompt gated on `pending_queue === 0` | `STATIC TRACE` | Zero SW lifecycle versioning | **Integrity (`P1`):** Mid-sync disruption (`Low–Med`) | Build safe update prompt & IDB migration check (`PWA Stage 14`) | `SW-001` |

---

## 47. Owner Decision Matrix *(Only Unresolved Policy & Architecture Decisions)*

*(Already settled owner mandates — 60m heartbeat, 60m Dashboard, 60m Digital Display during `08:00–20:00 Asia/Dhaka`, daily/manual Organogram, ~7-day mutable window, and `10–20 KBps` Daily Entry — are NOT re-asked.)*

| Decision Topic | Unresolved Options | Security / Operational Tradeoff | Preliminary Audit Recommendation |
|---|---|---|---|
| **1. PWA Tooling** | `@serwist/next` (Config Mode/Webpack) vs Pure Hand-Rolled SW | Zero external pkg vs automatic asset-hash precaching for Next.js 15.5 | **`@serwist/next`** (`Option B`) |
| **2. Offline Auth Grace Window** | Online-always (`0h`) vs `~1h` JWT vs **`12–24h` shift grace** vs Drafts-only | Longer grace aids factory outages; increases stale local view window before reconnect reauth | **Hybrid Policy (`12–24h` Daily Entry & TV/Org view; Online-only Admin/Transfers)** |
| **3. Offline Report Exports** | Online-only vs Allowed locally from validated IDB w/ `"OFFLINE CACHED"` watermark | Offline PDF/Excel convenience vs risk of circulating stale cached stock sheets | **Watermark offline OR online-only for official sheets** |
| **4. Shared Workstation Logout Behavior** | Block sign-out if `pending_queue > 0` vs Quarantine under `user_id` & allow next user login | Blocking forces operator to wait for Wi-Fi; quarantine hides pending queue behind User A re-login | **Quarantine per `user_id` + visible warning badge** |
| **5. Organogram Cache Budget & Eviction** | Cache all `20 MB`-max originals on TV vs `150 MB` LRU cap vs thumbnails-only on phones | Full-res guarantees crisp zoomed TV cards; phones risk RAM/quota bloat | **TV caches full `?v=` (capped); Phones use `128×128` thumbnails + on-demand full-res** |
| **6. Daily Display Kiosk & Wake Lock** | Browser Wake Lock only vs OS Kiosk + Scheduled Boot/Sleep (`08:00–20:00`) | OS sleep overrides browser Wake Lock on idle TVs | **Wake Lock + OS Task Scheduler / Android MDM Kiosk** |
| **7. Optional Hardware Priority** | Keyboard-HID scanners only vs Camera `BarcodeDetector` vs Native BLE/Serial (`Option E`) | Camera `BarcodeDetector` works on Win/Android/iOS (`Safari 17+`) free; non-HID BLE/Serial fails iOS | **USB-HID immediately (`0` code); Camera QR optional later** |

---

## 48. Proposed PWA Implementation Roadmap (`PWA Foundation 1–15`)

*(Provisional Sequencing Pending Phase 0B Unified Caching Design & Owner Sign-Off — Do NOT Execute Now)*

| Stage | Scope & Findings Addressed | Primary Targets & Dependencies | Acceptance Gate / Rollback |
|---|---|---|---|
| **PWA Found. 1** | **Critical Data & Security Prerequisites** (`SCHEMA-001`, `ERROR-001`, `DATA-001`, `PAGINATION-001`, `STOCK-001`, `DATE-001`, `CONCURRENCY-001`, `RLS-001`, `RPC-SEC-001`, `AUTH-004`, `RBAC-002`) | Phase `1A–1G` + Security `S1` migrations & server checks | `0` truncation, `0` silent write losses, `0` wide-open RLS/RPCs |
| **PWA Found. 2** | **Safe Auth, Policy Timers & Tab Coordinator** (`AUTH-002`, `SESSION-001`, `60m` HB, `60m` Dash, `DISPLAY-001` `08–20`, `OFFLINE-002`) | `middleware.ts` (`401` on `/api`), `Presence`→`60m` Web Lock HB, `DisplayRotation.tsx` `12h` schedule, `useDashboardRealtime` removal | Verify `12h` TV schedule, `3 req/hr` tab-locked HB, clean `401` recovery |
| **PWA Found. 3** | **Web App Manifest & Icons** (`PWA-001`) | `src/app/manifest.ts`, `192×192` & `512×512` maskable PNGs in `public/` | Passes Chrome/Edge/Android installability audit |
| **PWA Found. 4–5** | **Serwist SW, Static Caching & Offline Fallback Shell** (`SW-001`, `PWA-002`) | `@serwist/next`, `src/app/sw.ts`, `src/app/offline/page.tsx` (`NetworkOnly` for auth/RSC/POST!) | Reopens offline cleanly into cached Daily Entry; zero auth/HTML cross-user leak |
| **PWA Found. 6–8** | **IndexedDB `v6` User Isolation, Persistence, Unified Sync & `7d` Delta/Checkpoints** (`STORAGE-001..002`, `BANDWIDTH-001`) | `daily-entry-db.ts` (`v6`), `Phase 0B` SQL checkpoints + `<=7d` `since` sync | `12/12` stores user-isolated; `<3s` warm Daily Entry at `10 KBps` |
| **PWA Found. 9** | **Dedicated Web Workers** (`WORKER-001`) | ExcelJS + multi-floor jsPDF + IDB stock chain workers | Zero UI frame drops (`>50ms`) on mobile report/sheet calc |
| **PWA Found. 10–11** | **Digital Display Local-First & Independent Daily Organogram** (`DISPLAY-001`, `ORGANOGRAM-CACHE-001`) | Split `/api/digital-display?mode=stats`, daily `organogram_cache` + `?v=` image store, `WakeLock` | `12` stats cycles + `1` Organogram cycle/day; unchanged images `0 KB` transfer |
| **PWA Found. 12–14** | **Storage Manager UI, Optional Barcode/HID & Safe Update Lifecycle** (`UPDATE-001`, `HARDWARE-001`) | Settings diagnostic modal, deferred `waiting` SW update banner gated on `pending_queue === 0` | Zero lost ops across Vercel deployment skew |
| **PWA Found. 15** | **End-to-End PWA Security, Offline, Display & `10–20 KBps` Regression Verification** | Full `Sec 44` test matrix in staging | Sign-off before production PWA rollout |

---

## 49. Missing Evidence and Limitations

1. **Production `next build` Bundle & HAR Measurements (`BL-084..088`):** `.next/` currently reflects a `next dev` session (`5.19 MB` gz incl. `.map` files); exact gzipped production JS chunks per route (`login`, `daily-entry`, `dashboard`, `digital-display`) and real `10–20 KBps` RTT timings require an isolated staging `next build && next start` Playwright/DevTools benchmark.
2. **Live Factory Browser & Smart TV Telemetry (`BL-079..083, 089`):** Live origin `navigator.storage.estimate()`, `persisted()`, IDB actual byte usage, Android low-RAM heap usage, and physical TV browser engine identity remain `UNAVAILABLE` until captured via the safe diagnostic script (`Section 43`).
3. **Actual Employee Portrait Storage Distribution (`BL-095`):** Live total byte sum of `employee-avatars` bucket files is unknown (screenshot showed `0 GB` rounded `<0.05 GB` Storage Usage in `PHASE_0.1`, confirming current footprint is small — likely `<50 MB` total!).
4. **Live `pg_policies` & `pg_proc` Grants (`Phase 0C Sec 44`):** Still require owner SQL Editor confirmation prior to Phase 1 / PWA execution.

---

## 50. Dependencies for Phase 0B (Unified Server and Device Caching Architecture)

Phase 0B must now design around these Phase 0A-confirmed inputs:
1. **Sync Protocol & Checkpoints:** Design configurable ~`7`-day incremental `updated_at` sync + tombstones (`DELETE` tracking!) + Postgres monthly/checkpoint stock tables supporting arbitrary authorized historical edits + invalidation cascade (`REQ-OPT-001`).
2. **Digital Display Endpoint Separation:** Split `/api/digital-display` statistical payload from `/api/organogram` daily endpoint so `09:00–19:00` stats fetches carry `0` Organogram queries (`BL-093`, `BL-094`).
3. **Report DTO Endpoint for Workers:** Define compact server-authorized JSON DTO responses if `ExcelJS` shifts into browser Web Workers (`WORKER-001`).
4. **Cross-User IndexedDB v6 Schema & Hourly Heartbeat Coordinator:** Finalize `v6` key structure (`user_id` isolation across all `12+` stores) + `navigator.locks` 60-minute heartbeat lease.

---

## 51. Phase 0A Completion Assessment

**Status: `COMPLETE WITH LIMITATIONS`**

Codebase architecture, `.next` module/library execution boundaries (`ExcelJS` server vs `jsPDF` client), `daily-entry-db.ts` (`v5`, `12` stores), Organogram & dual-image specs (`20 MB` / `50 KB` immutable `?v=`), authoritative `2026-12-15` Next.js 15.5 / Serwist / MDN browser platform compatibility, updated owner background/schedule budgets (`60m` HB/Dash/Display, `08:00–20:00`, daily Organogram), storage sizing models, `BL-075..100`, and a 15-stage roadmap are comprehensively verified. Physical device `storage.estimate()`, Smart TV browser identity, and production `next build` HAR benchmarks at `10–20 KBps` are explicitly recorded as unavailable limitations.

---

## 52. Repository Integrity Verification

| Verification Check | Pre-Audit State | Post-Audit Verified State |
|---|---|---|
| Git Branch | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** |
| Git HEAD Commit | `eac72e4` | **Unchanged** |
| Existing Source / Config / Migration / Dependency Files | Unmodified | **Unmodified (`0` edits)** |
| Existing Reports in `site-reports/` | Unmodified | **Unmodified** |
| Production DB / RLS / Realtime / Heartbeat / Refresh | Unmodified | **Unmodified (`0` remote calls)** |
| Service Workers / Manifests / Web Workers / IDB Edits | `0` created/modified | **`0` created/modified** |
| Permitted New File | — | `site-reports/PHASE_0A_PWA_LOCAL_HARDWARE_ARCHITECTURE_AUDIT.md` |

---

## 53. Implementation Approval Status

- **IMPLEMENTATION STATUS:** NOT STARTED
- **SOURCE CODE MODIFICATIONS:** NONE
- **DATABASE / INDEXEDDB MODIFICATIONS:** NONE
- **SERVICE WORKERS / MANIFESTS CREATED:** NONE
- **HARDWARE / PERSISTENCE PERMISSIONS REQUESTED:** NONE
- **EXISTING REPORT MODIFICATIONS:** NONE
- **STATUS:** Awaiting explicit owner decisions (`Section 47`) and review approval prior to launching **Phase 0B (Unified Server & Device Caching Architecture)** or any **Phase 1** implementation.
