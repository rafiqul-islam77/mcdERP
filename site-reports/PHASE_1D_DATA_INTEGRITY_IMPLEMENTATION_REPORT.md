# GMS MCD ERP — Phase 1D Implementation Report: Pagination, Stock Calculation, Dashboard Alignment & Asia/Dhaka Consistency

**Document ID:** `PHASE_1D_DATA_INTEGRITY_IMPLEMENTATION_REPORT`  
**Implementation Date:** 2026-12-15 (Asia/Dhaka, UTC+06:00)  
**Consolidated Roadmap Alignment:** **Phase 1D** of the Owner's Revised 16-Phase Implementation Roadmap  
**Execution Status Matrix:**
- **Source Code Corrections (`DATA-001`, `PAGINATION-001`, `STOCK-001`, `REPORT-001`, `DATE-001`):** Implemented across shared helpers, Server Actions, UI recalculation/offline IndexedDB, reports, and dashboard aggregation
- **Automated Parity & Boundary Tests:** Passed (`17/17` tests covering `0`–`2,505` row pagination boundaries, mid-page errors, signed `ADJUSTMENT_IN - ADJUSTMENT_OUT` math, and `Asia/Dhaka` midnight/rollover boundaries)
- **Production Deployment:** Pending owner verification and deployment after SQL Packages A → B/C → D

---

## 1. Executive Summary

Phase 1D eliminates silent 1,000-row PostgREST truncation risks (`DATA-001`), consolidates range pagination behind one deterministic `.order('id', { ascending: true })` helper (`PAGINATION-001`), establishes 100% signed formula parity including `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` across server, client, offline IndexedDB, and report pipelines (`STOCK-001`), aligns Dashboard 12-month trend and non-moving item scoping with Monthly/Daily Report datasets (`REPORT-001`), and anchors all business-date defaults and cutoffs cleanly to `Asia/Dhaka` (`UTC+06:00`) (`DATE-001`).

---

## 2. `DATA-001` & `PAGINATION-001` — Consolidated Deterministic Range Pagination

### Shared Helper
Created [`src/lib/supabase/pagination.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/supabase/pagination.ts) (`fetchAllRowsPaginated`):
- Uses a 500-row page ceiling (`effectivePageSize = Math.min(requestedSize, 500)`), safely below PostgREST's 1,000-row cap.
- Advances `from += data.length` using actual returned rows rather than assuming full pages.
- Immediately throws on any Supabase error so truncated partial arrays are never returned.

### Call Sites Paginated & Deterministically Ordered (`.order('id', { ascending: true })`)
- [`src/app/actions/daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts):
  - `getAuthorizedNeedleMasterCacheAction()` (`normal_needle_floor_assignments`, `normal_needle_items`, `idle_needle_floor_assignments`, `idle_needle_items`)
  - `getDailyEntrySheetAction()` (assignments, master items, `needle_*_transactions`, `needle_bnr_records`)
  - `saveDailyEntryCellAction()` (`allTx` stock validation query)
  - `transferFloorStockAction()` (fallback `txs` stock check)
  - `batchSyncDailyEntryAction()` (`allTx` stock check)
  - `getOfflineStockHistorySyncAction()` (removed local duplicate helper; ordered active items, assignment tables, Step B prior tx, Step C window tx, Step D sheets, Step E BNR)
- [`src/app/actions/floor-transfers.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/floor-transfers.ts#L186-L200): `fetchFloorNeedleTransactions()`
- [`src/app/actions/needle.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/needle.ts#L15-L29): `fetchAllNeedleRows()` delegates to shared `fetchAllRowsPaginated`
- [`src/lib/reports/daily-report-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L298): re-exports shared `fetchAllRowsPaginated` instead of duplicating it
- [`src/lib/reports/monthly-report-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/monthly-report-service.ts#L290-L299): added missing `'id'` column selection alongside `.order('id', { ascending: true })`

Verified in `tests/phase1-regression.test.ts` across `0`, `499`, `500`, `501`, `999`, `1,000`, `1,001`, and `2,505` rows plus mid-pagination failure.

---

## 3. `STOCK-001` — Server, Client, Offline & Report Arithmetic Parity

### Root Cause
Server actions and reports already computed signed daily `adjustment` (`ADJUSTMENT_IN - ADJUSTMENT_OUT`) inside `present = previous + received + transfer_in - delivery - transfer_out + adjustment`, whereas `DailyEntryRowItem` omitted `adjustment`, causing client UI recalculations ([`daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx)), table delivery max validation ([`daily-entry-table.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-table.tsx)), and offline IndexedDB caching/reconstruction ([`daily-entry-db.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts)) to drop adjustments (`+ 0`). Additionally, Realtime historical adjustments in `daily-entry-shell.tsx` (`previous + delta`) clamped `Math.max(0, ...)` instead of preserving signed parity.

### Implemented Corrections
- Created shared pure helper [`src/lib/stock/calculation.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/stock/calculation.ts) (`computeEntryRowStockFromTransactions`, `computePresentBalance`, `computeAvailableStockForDelivery`).
- Added optional `adjustment?: number` to `DailyEntryRowItem` in [`src/types/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/types/index.ts#L376) and returned it from `getDailyEntrySheetAction()`.
- Updated all client optimistic/conflict/draft/Realtime recalculation sites in [`daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx) and validation checks in [`daily-entry-table.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-table.tsx) to use `computePresentBalance` / `computeAvailableStockForDelivery`.
- Updated [`daily-entry-db.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts#L928-L1920) (`saveSheetSnapshotToCache` and `resolveDayValues` / `getCachedNeedleSheet`) so `adjustment_in` and `adjustment_out` are preserved and accumulated in offline `delta` and `present` calculations.
- Removed premature `Math.max(0, r.previous + delta)` clamp on historical Realtime delta application in [`daily-entry-shell.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L912).

---

## 4. `REPORT-001` — Dashboard vs Monthly/Daily Report Consistency

Updated [`src/lib/dashboard/dashboard-data-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts#L254-L435) without changing Dashboard UI, chart structure, or existing valuation rules:
1. **Assigned Scope Alignment:** Restricted 12-month trend aggregation and `itemMovementMap` non-moving detection strictly to `assignedFloorItemKeys` (`${floorId}__${category}__${needle_item_id}`) derived from the same authoritative `dailyReports` and `monthlyReports` floor-assignment datasets.
2. **Ongoing Month Cutoff Alignment:** Clamped the ongoing current month's trend `endDate` to `getDhakaTodayStr()`, matching `getBatchMonthlyReportData()`.
3. **Signed Balance Parity:** Removed the category-level `Math.max(0, bBalance)` trend discrepancy so trend totals match Monthly Report `totalPresent` sums consistently.

---

## 5. `DATE-001` — Unified `Asia/Dhaka` (`UTC+06:00`) Business Date Handling

Created [`src/lib/date/dhaka.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/date/dhaka.ts) providing `getDhakaBusinessDateParts`, `getDhakaTodayStr`, `getDhakaMonthStr`, and timezone-safe pure calendar `shiftIsoDate`, and wired it into:
- [`src/lib/digital-display/display-settings.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/digital-display/display-settings.ts) (re-exported cleanly)
- [`src/app/(protected)/dashboard/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/dashboard/page.tsx) & [`src/components/dashboard/dashboard-client.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/dashboard/dashboard-client.tsx)
- [`src/lib/dashboard/dashboard-data-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts) & [`src/lib/dashboard/dashboard-aggregations.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-aggregations.ts) (`extractNonMovingItems` 60-day cutoff)
- [`src/lib/reports/monthly-report-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/monthly-report-service.ts#L149-L154)
- [`src/app/actions/daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L49) (`generateReqNo`, `getDatesInRange`, 30-day offline sync window)
- [`src/components/reports/regular-report-client.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/reports/regular-report-client.tsx) & [`src/lib/reports/pdf-multi-generator.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/pdf-multi-generator.ts)
- All `5` direct Excel API routes in `src/app/api/reports/*/route.ts`

Technical UTC audit/storage timestamps (`created_at`, `updated_at`, `deleted_at`) remain untouched in UTC ISO format.
