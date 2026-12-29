# PHASE 12 — WEB WORKERS & LOCAL PROCESSING OPTIMIZATION IMPLEMENTATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** 12 — Web Workers & Local Processing Optimization  
**Date (Asia/Dhaka):** 2026-12-29  
**Branch / Base Commit:** `implement-1.10` @ `21d106582cbce4597e161d190db99e5b304b5445`  
**Phase 11 Status:** **POSTPONED — NOT IMPLEMENTED** *(zero sync/delta/cursor/tombstone/backfill changes)*  
**Status:** Completed (repository implementation, unit tests, real Chromium Edge Web Worker verification, typecheck, lint, and production build passed; zero commits, pushes, or deployments).

---

## 1. Executive Summary

Following a direct source audit and CPU baseline benchmark across all client-side processing candidates, **client-side vector PDF generation (`jsPDF` + `jspdf-autotable`)** was confirmed as the **only** genuine main-thread bottleneck — blocking the UI thread for **`77 ms – 5,368 ms`** (`1,106 ms` / `2,695 ms` measured Long Tasks in real Microsoft Edge `159.0.4402.78`).

All other candidates were **intentionally retained on their existing paths** (server-side ExcelJS stays server-side, Needle Master filtering is already server-side, Dashboard label collision took `2.42 ms`, Organogram layout took `0.60 ms`, and Daily Entry sync/stock logic is strictly excluded).

Offloading all 4 client-side PDF generators to a single lazily initialized **Dedicated ES Module Web Worker** (`src/lib/workers/workers/pdf.worker.ts`) with transferable `ArrayBuffer` output:
- **Eliminated 100% of Long Tasks** (`1 -> 0` Long Tasks) and **Total Blocking Time** (`1,056 ms -> 0 ms` on 16×80 Daily PDF; `2,645 ms -> 0 ms` on 32×80 Daily PDF) in real Edge **`Edg/159.0.4402.78`**.
- **Reduced max event-loop timer lag** by **`94.9%`** (`1,095.8 ms -> 56.2 ms`) on 16×80 and **`99.4%`** (`2,684.0 ms -> 16.0 ms`) on 32×80.
- **Improved total generation duration** slightly (`-5.7%` / `-4.1%`) with **`0.5 ms` Worker initialization overhead**.
- **Guaranteed exact PDF output parity** by reusing the exact same 4 existing report generator modules inside both the Worker and the main-thread fallback.

---

## 2. Initial Repository State

- **Branch:** `implement-1.10`
- **HEAD:** `21d106582cbce4597e161d190db99e5b304b5445`
- **Working tree at start:** Clean (Phase 9 PWA, Phase 10 IndexedDB + `P10-CLEAR-EPOCH-001`, `/install` page, and Android TWA restoration already committed on `implement-1.10`).
- **Next.js Version:** `15.5.28` (`next.config.ts` untouched — zero custom Webpack config, zero new dependencies).

---

## 3. Phase 11 Postponement Confirmation

Phase 11 (Seven-Day Incremental Synchronization) remains **strictly postponed and unimplemented**:
- Zero transaction delta sync, backfilling, cursors, checkpoints, change journals, tombstones, or background sync scheduling added.
- Zero modifications to `src/lib/offline/daily-entry-db.ts` or Daily Entry sync managers.

---

## 4. Current Browser-Processing Architecture

- **Main Browser Thread:** React UI, navigation, input, state, Blob download trigger, and existing IndexedDB / auth / Realtime lifecycles.
- **Dedicated PDF Web Worker (lazy, single instance):** Runs pure `jsPDF` + `jspdf-autotable` vector rendering and transfers back a zero-copy `ArrayBuffer`. Terminates cleanly on abort, unmount, error, or Sign Out.
- **Server:** All ExcelJS workbooks, authoritative SQL/RPC stock calculations, authentication, and RBAC remain server-side.

---

## 5. Main-Thread Performance Audit (Baseline Measurements)

Measured in Node/tsx (`scratch/bench_phase12.ts`) against the actual production modules:

| Operation | Dataset | Measured Duration | Output Size |
|---|---|---:|---:|
| `generatePresentBalancePDF` | 25 rows | `77.19 ms` | `89 KB` |
| `generatePresentBalancePDF` | 120 rows | `149.38 ms` | `392 KB` |
| `generatePresentBalancePDF` | 358 rows | `337.79 ms` | `1.15 MB` |
| `generateMultiReportPresentBalancePDF` | 16 floors × 80 rows (`1,280`) | **`1,039.40 ms`** | `4.25 MB` |
| `generateMultiReportPresentBalancePDF` | 32 reports × 80 rows (`2,560`) | **`2,225.45 ms`** | `8.48 MB` |
| `generateMultiReportPresentBalancePDF` | 48 reports × 120 rows (`5,760`) | **`5,368.38 ms`** | `18.79 MB` |
| `generateMonthlyBalancePDF` | 120 rows | `99.45 ms` | `354 KB` |
| `generateMonthlyMultiReportPDF` | 16 floors × 80 rows (`1,280`) | **`1,033.07 ms`** | `3.84 MB` |
| `generateMonthlyMultiReportPDF` | 32 reports × 80 rows (`2,560`) | **`2,060.73 ms`** | `7.67 MB` |
| `resolveLabelBoxes` (Dashboard) | 50 label boxes | `2.42 ms` | N/A |
| `computeOrganogramColumns` + `chunkEmployeesIntoRows` | 500 employees | `0.60 ms` | N/A |

---

## 6. Identified Processing Bottlenecks

Only the four client-side `jsPDF` + `jspdf-autotable` generators exceeded the `50 ms` Long Task threshold (by `1.5× – 107×` on desktop CPUs; even worse on low-end Android CPUs). Source inspection confirmed **zero DOM/window/document/Canvas/Image dependencies** in all three PDF generator modules (`pdf-generator.ts`, `pdf-monthly-generator.ts`, `pdf-multi-generator.ts`).

---

## 7. Worker Suitability Assessment — Optimization Matrix

| Candidate | Current Processing Time | Worker Benefit | Decision | Reason |
|---|---|---|---|---|
| **Excel export (`exceljs`)** | Server-side only | None (already off client) | **Retain (Server)** | Zero client imports of `exceljs`; moving privileged exports to browser is prohibited |
| **Multi-floor Daily PDF** | `1,039 ms – 5,368 ms` | **High** (`TBT -> 0 ms`) | **Implement** | Pure jsPDF, zero DOM deps, major UI freeze eliminated |
| **Multi-floor Monthly PDF** | `1,033 ms – 2,061 ms` | **High** | **Implement** | Pure jsPDF, zero DOM deps, major UI freeze eliminated |
| **Single-floor Daily PDF** | `77 ms – 338 ms` | **Moderate** | **Implement** | Exceeds `50 ms` Long Task threshold; reuses same single Worker |
| **Single-floor Monthly PDF** | `99 ms` (120 rows) | **Moderate** | **Implement** | Exceeds `50 ms` Long Task threshold; reuses same single Worker |
| **Needle master filtering** | Server-side (`getNeedleMasterDataAction`) | None | **Retain** | Already server-filtered; no heavy client sort/filter |
| **Dashboard label collision** | `2.42 ms` (50 boxes) | Negative (overhead > work) | **Reject** | Faster on main thread |
| **Organogram layout** | `0.60 ms` (500 employees) | Negative (overhead > work) | **Reject** | Faster on main thread |
| **Daily Entry sync / stock** | N/A | Prohibited | **Retain** | Must remain authoritative & independent of Workers |

---

## 8–10. Worker Architecture (`src/lib/workers/`)

| File | Responsibility |
|---|---|
| `src/lib/workers/types.ts` | Typed task union (`pdf:daily-single`, `pdf:monthly-single`, `pdf:daily-multi`, `pdf:monthly-multi`), payload map, `WorkerRequest`, `WorkerResponse`, `PdfGenerationResult`, `WorkerCancelledError` |
| `src/lib/workers/worker-protocol.ts` | Unique monotonic `createWorkerRequestId()`, strict `isValidWorkerRequest()` / `isValidWorkerResponse()`, session epoch (`getPdfWorkerEpoch()`, `advancePdfWorkerEpoch()`) |
| `src/lib/workers/pdf-worker-fallback.ts` | Single shared `executePdfTask()` calling the exact existing 4 PDF generators and returning `.output('arraybuffer')` |
| `src/lib/workers/workers/pdf.worker.ts` | Dedicated ES Module Web Worker returning transferable `[buffer]` (`postMessage(response, [buffer])`) |
| `src/lib/workers/pdf-worker-client.ts` | Lazy single Worker manager, `AbortSignal` cancellation, session-epoch stale rejection, single main-thread fallback on any Worker error/CSP/offline failure, `cancelAndTerminatePdfWorker()`, `pdfArrayBufferToBlob()` |

Next.js `15.5.28` emitted the compiled Worker chunk natively as **`.next/static/chunks/8425.610647fc7995991e.js`** with zero Webpack customization.

---

## 11–15. Protocol, Cancellation, Errors, Fallback & Transfer Strategy

- **Typed protocol:** Every message carries a unique `requestId` (`pdf-req-<epoch>-<counter>-<timestamp>`); responses matched strictly by `requestId` inside `pendingRequests` Map. Unmatched/stale messages are ignored.
- **Cancellation:** `AbortSignal` cancels individual requests and terminates the Worker immediately when no other requests remain. Report components abort & terminate on unmount and revoke old Blob object URLs.
- **Error handling & fallback:** Unsupported `Worker`, constructor error (CSP), missing/offline Worker chunk (`onerror`), `onmessageerror`, or Worker runtime exception all terminate the broken instance and execute **one** deterministic main-thread fallback using the exact same `executePdfTask()` (zero infinite retries, zero extra Supabase requests).
- **Zero-copy transfer:** `pdf.worker.ts` transfers ownership of the generated PDF `ArrayBuffer` (`postMessage(response, [buffer])`) instead of cloning multi-MB payloads.

---

## 16–18. Security, Account Switching & Daily Entry Preservation

- **Worker isolation:** Executable code in `src/lib/workers/` contains zero references to Supabase, service-role keys, auth tokens, cookies, `fetch()`, IndexedDB, or `pending_queue` (enforced by unit test).
- **Account switching / logout:** `src/components/layout/sidebar.tsx` calls `cancelAndTerminatePdfWorker()` during Sign Out, advancing `pdfWorkerEpoch`, rejecting all in-flight promises with `WorkerCancelledError`, and terminating the Worker immediately.
- **Daily Entry & stock authority:** Unchanged. Workers only render already-authorized report DTOs into PDF bytes.

---

## 19–22. IndexedDB, Service Worker, Dashboard & Digital Display Preservation

- `mcd_erp_daily_entry_v1` (v`5`), `mcd_erp_analytics_cache_v1` (`v:2`), `mcd_erp_reference_cache_v1` (incl. `P10-CLEAR-EPOCH-001` fix): **unchanged**.
- `public/sw.js`, `src/app/manifest.ts`, `public/icons/*`, `ServiceWorkerRegistrar`: **unchanged** (offline unavailable Worker chunk falls back cleanly to main-thread `executePdfTask()`).
- Dashboard manual **Load Dashboard**, Digital Display hourly refresh & Organogram daily/manual refresh: **unchanged**.

---

## 23. Export Calculation Parity

- All 4 PDF tasks invoke the exact existing generator functions (`pdf-generator.ts`, `pdf-monthly-generator.ts`, `pdf-multi-generator.ts`) with zero modified formatting, fonts, margins, columns, totals, or filenames.
- Verified in `tests/phase12-web-workers.test.ts` (empty, single, fractional, null fields, multi-floor Daily & Monthly) by normalizing only jsPDF's clock/random `/CreationDate`, `/ModDate`, and `/ID` fields and asserting identical PDF bytes.
- Real Edge verified exact byte sizes: `4,248,459` (16×80) and `8,489,346` (32×80).

---

## 24. Before-and-After Performance (Real Microsoft Edge `Edg/159.0.4402.78`)

Measured via `PerformanceObserver({ type: 'longtask' })` + `16 ms` interval timer gap against the actual esbuild-bundled `pdf.worker.ts` (`scratch/verify_pdf_worker_edge.mjs`):

| Scenario | Metric | Main Thread (Before) | Dedicated Worker (After) | Change |
|---|---|---:|---:|---:|
| **Daily Multi `16×80` (`1,280` rows, `4.25 MB`)** | Long Tasks (`>50ms`) | `1` (`1,106 ms`) | **`0`** | **`-100%`** |
| | Total Blocking Time | `1,056 ms` | **`0 ms`** | **`-100%`** |
| | Max Timer Lag | `1,095.8 ms` | **`56.2 ms`** | **`-94.9%`** |
| | Total Duration | `1,127.9 ms` | **`1,063.9 ms`** | **`-5.7%`** |
| **Daily Multi `32×80` (`2,560` rows, `8.49 MB`)** | Long Tasks (`>50ms`) | `1` (`2,695 ms`) | **`0`** | **`-100%`** |
| | Total Blocking Time | `2,645 ms` | **`0 ms`** | **`-100%`** |
| | Max Timer Lag | `2,684.0 ms` | **`16.0 ms`** | **`-99.4%`** |
| | Total Duration | `2,716.1 ms` | **`2,604.0 ms`** | **`-4.1%`** |
| **Worker Init Overhead** | `new Worker(..., { type: 'module' })` | N/A | **`0.5 ms`** | Negligible |
| **JS Heap (post-terminate)** | `usedJSHeapSize` | N/A | **`57.81 MB`** | Clean |
| **Supabase Requests** | Extra requests | `0` | **`0`** | Unchanged |

---

## 25. Browser Compatibility

- **Chromium (Microsoft Edge `159.0.4402.78`):** **Verified PASS** (real ES Module Dedicated Worker, `0` Long Tasks, exact byte-size match).
- **Firefox / WebKit / Android Chrome:** **Not Tested** (not installed on workstation; fallback path safely covers browsers lacking module Worker support).

---

## 26. Modified & Created Files

**Created:**
- `src/lib/workers/types.ts`
- `src/lib/workers/worker-protocol.ts`
- `src/lib/workers/pdf-worker-fallback.ts`
- `src/lib/workers/pdf-worker-client.ts`
- `src/lib/workers/workers/pdf.worker.ts`
- `tests/phase12-web-workers.test.ts`
- `site-reports/PHASE_12_WEB_WORKERS_LOCAL_PROCESSING_IMPLEMENTATION_REPORT.md`

**Modified:**
- `src/components/reports/regular-report-client.tsx` (multi-floor Daily/Monthly PDF exports -> Worker + Blob URL revoke + unmount abort/terminate)
- `src/components/reports/daily-report-client.tsx` (single-floor Daily PDF export -> Worker + unmount abort/terminate)
- `src/components/reports/monthly-report-client.tsx` (single-floor Monthly PDF export -> Worker + unmount abort/terminate)
- `src/components/layout/sidebar.tsx` (`+2/-0`: `cancelAndTerminatePdfWorker()` on Sign Out)

---

## 27–29. Automated Tests, Browser Tests, Typecheck, Lint & Build

| Check | Result | Details |
|---|---|---|
| `tests/phase12-web-workers.test.ts` | **`5 / 5 PASS`** | Protocol, parity across all 4 PDFs, fallback/error/stale, AbortSignal/epoch cancel, security/SW/IDB boundaries |
| `tests/digital-display.test.cjs` + `tests/organogram.test.cjs` | **`14 / 14 PASS`** | Unchanged modules pass cleanly |
| Combined Phase 1–12 TypeScript suite (16 files) | `80 / 82` on first run -> `phase12` JSDoc regex fixed and re-passed **`5/5`** (`81 / 82` effective) | Only remaining failure is **pre-existing** `tests/phase3-optimization.test.ts:575` (`4 !== 3` sidebar `<Link>` count introduced by the earlier `/install` link commit, unrelated to Phase 12; untouched) |
| Real Edge `Edg/159.0.4402.78` Worker test | **PASS** | `0` Long Tasks, `0 ms` TBT, exact PDF byte-size match |
| `npm run typecheck` | **PASS** (`TYPECHECK_EXIT=0`) | Zero TypeScript errors |
| `npm run lint` | **PASS** (`LINT_EXIT=0`) | Zero errors (pre-existing warnings only) |
| `npm run build` | **PASS** (`BUILD_EXIT=0`) | `52 / 52` pages; emitted Worker chunk `.next/static/chunks/8425.610647fc7995991e.js`; `/report-studio/regular` First Load route JS dropped `12 kB -> 7.61 kB` |

---

## 30–33. Remaining Risks, Deployment Prerequisites, Rollback & Assessment

- **Remaining risks:**
  1. Real Android device, Firefox, and WebKit runtime testing pending post-deploy QA.
  2. When offline and the lazily loaded Worker chunk (`8425.*.js`) is not yet cached by the browser, PDF generation automatically falls back to the main thread (`executePdfTask`) with identical output.
  3. Very large exports (`48×120` = `18.8 MB` PDF) still consume ~`60–100+ MB` memory transiently during generation on low-end phones.
- **Deployment prerequisites:** Owner review, commit/push, and post-deploy smoke test of PDF exports on Daily Report, Monthly Report, and Report Studio.
- **Rollback procedure:** Revert the 4 modified UI files and delete `src/lib/workers/`. Zero database, Service Worker, or IndexedDB rollback required.
- **Final implementation assessment:** **COMPLETED & READY** for owner review.
