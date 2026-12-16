# PHASE 4 — REALTIME, PRESENCE AND SUPABASE CLIENT LIFECYCLE OPTIMIZATION REPORT

**Project:** GMS MCD ERP (`gms-erp`)  
**Phase:** Phase 4 of 16-Phase Consolidated Optimization & PWA Roadmap  
**Execution Date (Asia/Dhaka):** 2026-12-16 12:11 +06:00  
**Scope:** Browser Supabase Client Singleton & Channel Cleanup, Presence Lifecycle, Daily Entry Realtime Recovery, Logout/Account-Switch Cache-Epoch Isolation, Obsolete Hook Removal  

---

## 1. Executive Summary

Phase 4 stabilizes the browser Supabase client, Presence WebSocket subscription, and Daily Entry Realtime lifecycle while deleting obsolete analytical Realtime hooks unused since Phase 3:

1. **Presence Object-Churn Fix:** Replaced the unstable `[user]` object dependency in `PresenceProvider` (`src/components/presence/presence-provider.tsx`) with primitive `[userId, employeeId, userName]`, preventing `'erp-presence'` channel teardown, `untrack()`, resubscription, and re-`track()` on ordinary Next.js layout rerenders and navigation.
2. **Strict Mode & Duplicate-Channel Guards:** Added post-cleanup `isActive` guards and pre-creation duplicate channel cleanup (`supabase.getChannels()`) to `createPresenceChannel` (`src/lib/presence/index.ts`) and `useDailyEntryRealtime` (`src/components/needle/daily-entry/use-daily-entry-realtime.ts`).
3. **Browser Client Cleanup & Cache-Epoch Isolation:** Added `removeAllBrowserRealtimeChannels()` in `src/lib/supabase/client.ts` (called on logout in `sidebar.tsx` and when `userId` becomes empty in `PresenceProvider`) and added `analyticsCacheEpoch` / `activeAnalyticsUserId` guards in `src/lib/offline/phase3-cache-db.ts` so late in-flight responses from a previous account cannot overwrite or delete a newly signed-in user's IndexedDB cache.
4. **Daily Entry Offline/Reconnect & `DELETE` Reconciliation:** Gated `useDailyEntryRealtime` cleanly on browser `online` status (eliminating offline WebSocket reconnect churn) and added authoritative fallback reconciliation (`loadSheetDataRef.current()`) in `daily-entry-shell.tsx` when Postgres `DELETE` events arrive with incomplete `old` row data (`REPLICA IDENTITY DEFAULT`).
5. **Obsolete Hook Removal:** Deleted `src/components/dashboard/use-dashboard-realtime.ts` and `src/components/digital-display/use-digital-display-realtime.ts` (`0` callers).

---

## 2. Confirmed Lifecycle Problems

| ID / Area | Confirmed Defect | Evidence |
|---|---|---|
| `PresenceProvider` `[user]` dep | `useEffect(..., [user])` recreated `'erp-presence'` and re-tracked whenever layout rerenders supplied a new `user` object reference | `Confirmed through source-code inspection` (`presence-provider.tsx:34-52`) |
| `createPresenceChannel` Strict Mode race | No `isActive` guard around async `SUBSCRIBED -> track()` or `sync`; lingering `'erp-presence'` channel was not cleaned prior to re-subscribing | `Confirmed through source-code inspection` (`presence/index.ts`) |
| Browser channel cleanup on logout | Logout in `sidebar.tsx` did not call `removeAllChannels()` on the browser Supabase singleton | `Confirmed through source-code inspection` |
| Account-switch / logout cache race | Late Dashboard/Organogram responses from Account A calling `writeDashboardCache` / `writeOrganogramCache` could trigger `purgeForeignUserEntriesInDb` on Account B's cache | `Confirmed through source-code inspection` (`phase3-cache-db.ts`) |
| `useDailyEntryRealtime` offline & `DELETE` edge cases | Subscribed even when `navigator.onLine === false`; `daily-entry-shell.tsx` dropped `DELETE` payloads lacking `old.needle_item_id` or `transaction_date` / `record_date` | `Confirmed through source-code inspection` |
| Obsolete Realtime hooks | `use-dashboard-realtime.ts` (`112` lines) and `use-digital-display-realtime.ts` (`148` lines) remained dead code after Phase 3 | `Confirmed through source-code inspection` |

---

## 3. Before-and-After Architecture

```text
BEFORE PHASE 4:
  Layout rerender (new `user` ref) ──► PresenceProvider tears down & recreates 'erp-presence' + re-tracks
  Logout / Account Switch          ──► Browser singleton retains channels; late fetch could purge new user's IDB
  Daily Entry offline              ──► Subscribes WebSocket offline; incomplete DELETE silently ignored
  Unused dead files                ──► use-dashboard-realtime.ts & use-digital-display-realtime.ts in repo

AFTER PHASE 4:
  Layout rerender (same userId)    ──► Zero Presence teardown/recreation ([userId, employeeId, userName] stable)
  Logout / Account Switch          ──► removeAllBrowserRealtimeChannels() + analyticsCacheEpoch blocks stale writes
  Daily Entry offline/online       ──► Pauses subscription offline; single clean subscribe on online; DELETE falls back safely
  Obsolete hooks                   ──► Deleted cleanly (-260 lines dead code)
```

---

## 4. Supabase Client Management Corrections

- **Preserved Singleton:** `src/lib/supabase/client.ts` continues returning a single module-level `_client` across `createClient()` and `getSupabaseBrowserClient()`, preserving Supabase Auth token renewal and preventing duplicate client/WebSocket initialization (`Confirmed through automated tests`).
- **Server & Service-Role Separation Preserved:** `src/lib/supabase/server.ts` remains per-request cookie-scoped; `src/lib/supabase/admin.ts` remains strictly server-side (`Confirmed through source-code inspection`).
- **Added Lifecycle Helpers:** Added `removeAllBrowserRealtimeChannels()` (`await _client.removeAllChannels()`) and `getBrowserRealtimeChannelCount()` without destroying `_client` or altering environment configuration (`Confirmed through source-code inspection`).

---

## 5. Realtime Subscription Corrections

- **Stable Channel Identity & Duplicate Prevention:** `useDailyEntryRealtime` (`src/components/needle/daily-entry/use-daily-entry-realtime.ts`) checks `supabase.getChannels()` for matching `daily-entry:${floorId}:${category}:${date}` topics before calling `supabase.channel(channelName)`, preventing Strict Mode or rapid floor/category/date switches from stacking duplicate subscriptions (`Confirmed through source-code inspection`).
- **Clean Unmount & Strict Mode Handling:** Cleanup uses `isSubscribed = false` + `supabase.removeChannel(channel).catch(() => {})` cleanly.
- **No Competing Retry Timers:** WebSocket reconnection relies on the Supabase SDK's built-in exponential backoff rather than custom polling loops (`Confirmed through source-code inspection`).

---

## 6. Presence Lifecycle Corrections

- **Primitive Effect Dependencies:** `PresenceProvider` (`src/components/presence/presence-provider.tsx`) now depends on `[userId, employeeId, userName]` (`Confirmed through source-code inspection & automated tests`).
- **Post-Cleanup Guard:** `createPresenceChannel` (`src/lib/presence/index.ts`) tracks `let isActive = true`, clears any stale `'erp-presence'` channel first, aborts `sync` and `SUBSCRIBED -> channel.track()` when `!isActive`, and clears `onlineUserIds` on cleanup (`Confirmed through source-code inspection`).
- **Four Independent Mechanisms Preserved:**
  1. Application HTTP heartbeat (`60 minutes`, `presence-provider.tsx`)
  2. Supabase Realtime Presence (`'erp-presence'`)
  3. WebSocket protocol heartbeat (SDK-managed)
  4. Supabase authentication token renewal (SDK/middleware-managed)

---

## 7. Reconnection and Cleanup Behavior

- **Offline Gate:** `useDailyEntryRealtime` tracks `isOnline` via `window` `online`/`offline` events; when offline, it cleanly sets `status` to `CLOSED` and avoids futile socket creation (`Confirmed through source-code inspection`).
- **Controlled Recovery:** `hasSubscribedOnce` prevents initial mount or clean unmount `CLOSED` transitions from firing `onReconnectRef.current()`. When a subscribed session drops (`CHANNEL_ERROR`, `TIMED_OUT`, `CLOSED`) and later returns `SUBSCRIBED`, it invokes `onReconnectRef.current()` once (`loadSheetDataRef.current()`).
- **Logout / Account-Switch Cleanup:**
  - `sidebar.tsx` Sign Out form calls `clearHeartbeatMeta(user.id)`, `clearAnalyticsCache()`, and `removeAllBrowserRealtimeChannels()`.
  - `PresenceProvider` calls `setActiveAnalyticsCacheUser(userId)` and invokes `removeAllBrowserRealtimeChannels()` if `!userId`.
  - `phase3-cache-db.ts` tracks `analyticsCacheEpoch` and `activeAnalyticsUserId`, verified in `tests/phase4-realtime-presence.test.ts` to block late responses from a previous account without deleting the new account's cache (`Confirmed through automated tests`).

---

## 8. Daily Entry Synchronization Preservation

- Regular (`RUNNING`), New (`NEW`), and Idle (`IDLE`) needle subscriptions, `needle_bnr_records`, `needle_daily_sheets`, `floor_id` filtering, transfer reconciliation, and pending-operation / offline draft preservation (`mcd_erp_daily_entry_v1`) remain intact (`Confirmed through automated tests`: `daily-entry-realtime-sync.test.cjs`, `daily-entry-sync-reliability.test.cjs`, `floor-transfer-edit-delete.test.cjs`).
- **Safe `DELETE` Reconciliation:** In `src/components/needle/daily-entry/daily-entry-shell.tsx`, both `handleRealtimeTransactionChange` and `handleRealtimeBnrChange` now fall back to `loadSheetDataRef.current().catch(() => {})` whenever a `DELETE` event lacks `needle_item_id` or `transaction_date`/`record_date` (`REPLICA IDENTITY DEFAULT`), preventing silent data drift (`Confirmed through source-code inspection & automated tests`).

---

## 9. Multi-Tab Optimization Outcome

**Outcome: Explicitly Deferred (1 shared singleton connection per active browser tab retained).**

- `useDailyEntryRealtime` subscribes to tab-specific `(floorId, category, date)` scopes, and `Presence` uses 1 shared `'erp-presence'` channel per active tab on the singleton client (`1` WebSocket connection per active tab, `0` duplicate connections within a tab).
- Cross-tab WebSocket proxying would require leader election, scope multiplexing across different floor/category tabs, missed-event replay, and auth-switch coordination across tabs, introducing unacceptable synchronization risk for Daily Entry. Deferring cross-tab socket sharing keeps correctness primary per Section 10.

---

## 10. Obsolete Code Removed

- Deleted `src/components/dashboard/use-dashboard-realtime.ts` (`-112` lines)
- Deleted `src/components/digital-display/use-digital-display-realtime.ts` (`-148` lines)

---

## 11. Before-and-After Performance Metrics

| Metric | Before Phase 4 | After Phase 4 | Verification Status |
|---|---|---|---|
| Browser Supabase client instances per tab | `1` singleton (`_client`) | `1` singleton (`_client`) | **Test-verified & source-verified** |
| Active WebSocket connections per tab | `1` per tab | `1` per tab | **Source-verified** (live telemetry **Pending production verification**) |
| Active Realtime channels per page | `1` (`'erp-presence'`) globally + `1` (`daily-entry:...`) on Daily Entry | `1` (`'erp-presence'`) globally + `1` (`daily-entry:...`) on Daily Entry (while online) | **Source-verified** |
| Duplicate subscriptions (same topic) | Possible during Strict Mode / rapid floor switch | Prevented via `supabase.getChannels()` pre-cleanup + `isActive` / `isSubscribed` guards | **Source-verified** |
| Presence channel recreation on layout rerenders | Recreated on every new `user` object ref | `0` recreations when `userId`, `employeeId`, `name` unchanged | **Source-verified** |
| Presence tracking calls per rerender | Repeated `channel.track()` on rerender | `1` per initial subscribe / SDK reconnect | **Source-verified** |
| Application-triggered offline reconnect churn | Attempted channel subscribe even offline | `0` channel subscribes while `navigator.onLine === false` | **Source-verified** |
| Unused channels retained after logout | Channels stayed on `_client` until page unload | `removeAllBrowserRealtimeChannels()` called on Sign Out / `!userId` | **Source-verified & test-verified** |

---

## 12. Modified and Newly Created Files

| Action | File | Summary |
|---|---|---|
| Modified | `src/lib/supabase/client.ts` (`+22 / -0`) | Added `removeAllBrowserRealtimeChannels()` & `getBrowserRealtimeChannelCount()` |
| Modified | `src/lib/presence/index.ts` (`+26 / -6`) | Added `isActive` post-cleanup guard & stale channel cleanup |
| Modified | `src/components/presence/presence-provider.tsx` (`+20 / -6`) | Stabilized Presence deps `[userId, employeeId, userName]`, logout cleanup, cache user sync |
| Modified | `src/components/needle/daily-entry/use-daily-entry-realtime.ts` (`+38 / -6`) | Offline gate, duplicate channel cleanup, Strict Mode `hasSubscribedOnce` guard |
| Modified | `src/components/needle/daily-entry/daily-entry-shell.tsx` (`+10 / -0`) | Authoritative reload fallback for incomplete `DELETE` Realtime payloads |
| Modified | `src/lib/offline/phase3-cache-db.ts` (`+52 / -0`) | Added `analyticsCacheEpoch` & `activeAnalyticsUserId` cross-account race guard |
| Modified | `src/components/dashboard/dashboard-client.tsx` (`+11 / -2`) | Captured & verified `expectedEpoch` on Dashboard cache writes |
| Modified | `src/components/organogram/organogram-page-client.tsx` (`+10 / -2`) | Captured & verified `expectedEpoch` on Organogram full cache writes |
| Modified | `src/components/digital-display/DisplayRotation.tsx` (`+9 / -1`) | Captured & verified `expectedEpoch` on Digital Display Organogram cache writes |
| Modified | `src/components/layout/sidebar.tsx` (`+2 / -0`) | Added `removeAllBrowserRealtimeChannels()` on Sign Out |
| Deleted | `src/components/dashboard/use-dashboard-realtime.ts` (`-112`) | Removed obsolete Dashboard Realtime hook |
| Deleted | `src/components/digital-display/use-digital-display-realtime.ts` (`-148`) | Removed obsolete Digital Display Realtime hook |
| Created | `tests/phase4-realtime-presence.test.ts` | Phase 4 client singleton, account-switch cache race, and lifecycle structural tests |
| Created | `site-reports/PHASE_4_REALTIME_PRESENCE_SUPABASE_CLIENT_OPTIMIZATION_REPORT.md` | This Phase 4 report |

---

## 13. Regression Test and Build Results

- **Automated Test Suite (`npx tsx --test`):** **67 passed, 0 failed** across:
  - `tests/phase4-realtime-presence.test.ts` (3/3 pass: browser singleton & channel cleanup, logout/account-switch epoch race, Phase 4 lifecycle invariants)
  - `tests/phase3-optimization.test.ts` (5/5 pass)
  - `tests/phase2-sidebar-prefetch.test.ts` (2/2 pass)
  - `tests/phase1-regression.test.ts` & `tests/phase1-actions-integration.test.ts` (15/15 pass)
  - `tests/daily-entry-realtime-sync.test.cjs` & `tests/daily-entry-sync-reliability.test.cjs` & `tests/floor-transfer-edit-delete.test.cjs` (28/28 pass)
  - `tests/digital-display.test.cjs` & `tests/organogram.test.cjs` (14/14 pass)
- **TypeScript (`npm run typecheck`):** **PASSED — Exit Code 0 (`0` errors)**.
- **ESLint (`npm run lint`):** **PASSED — Exit Code 0 (`0` errors; `0` warnings on Phase 4 files)**.
- **Isolated Production Build (`npx next build` in `scratch/iso_build`):** **PASSED — Exit Code 0** (`Compiled successfully in 68s`, `Generating static pages (48/48)`).

---

## 14. Remaining Limitations

1. Live WebSocket counts, multi-device latency, and production Realtime message reduction require post-deployment browser DevTools / Supabase Dashboard verification (**Pending production verification**).
2. Multi-tab WebSocket connection sharing remains deferred (`1` WebSocket per active tab) to avoid cross-tab floor/category multiplexing risks on Daily Entry.
3. Unrelated `tests/real-report-accuracy.test.cjs` was not re-run (previously noted pre-existing `cookies()` outside Next request store issue from Phase 1).

---

## 15. Safe Rollback Procedure

1. Revert modified files and restore deleted obsolete hooks only if needed (`git checkout -- src/ tests/`); delete `tests/phase4-realtime-presence.test.ts` if reverting Phase 4 entirely.
2. Zero database migrations, RLS policies, or `mcd_erp_daily_entry_v1` IndexedDB schemas were altered.

---

## 16. Phase 4 Completion Assessment

**COMPLETE IN REPOSITORY & ISOLATED PRODUCTION BUILD.** All Phase 4 lifecycle, Presence, client singleton, Daily Entry Realtime preservation, cache-epoch race, and obsolete code removal requirements are implemented and verified by 67/67 executed automated tests, TypeScript, ESLint, and isolated `next build`.

---

## 17. Phase 5 Readiness

**READY FOR PHASE 5:** With browser client reuse, Presence stability, offline-aware Daily Entry Realtime, and Phase 1–3 optimizations cleanly verified, the codebase is ready for Phase 5 upon owner review.
