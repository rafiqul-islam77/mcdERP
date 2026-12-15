# PHASE 0 — ACTUAL SUPABASE API REQUEST AND RESOURCE CONSUMPTION BASELINE

**Project:** GMS MCD ERP (`gms-erp` v1.0.0)  
**Phase:** Phase 0 — Baseline Investigation, Verification & Documentation  
**Execution Mode:** **STRICTLY AUDIT ONLY — ZERO SOURCE, CONFIG, DB, OR PWA MODIFICATIONS**  
**Measurement Timestamp:** `2026-12-15 10:28:36+06:00` (`Asia/Dhaka`, UTC+06:00) / `2026-12-15T04:28:36Z` (`UTC`)  
**Phase 0 Completion Status:** **PARTIALLY COMPLETE — TELEMETRY REQUIRED**

---

## 1. Executive Summary

This Phase 0 baseline audit establishes an evidence-classified operational baseline for the GMS MCD ERP application prior to any optimization or Progressive Web App (PWA) conversion. All source files, database schemas, build artifacts, and authorized read-only Supabase metadata were inspected without modifying code, database state, or configurations.

### Key Findings & Major Corrections to the Previous Audit

1. **Live Production Telemetry Unavailable Locally (`UNAVAILABLE`):** No Supabase Dashboard session, Supabase CLI `access-token`, Supabase MCP connection, Vercel CLI/runtime logs, or `.har` captures exist in this workspace. Consequently, actual billed log ingestion (GB), actual Supabase API Gateway request totals, and quota exhaustion dates cannot be directly measured from the local machine and require manual owner export ([Section 32](#32-missing-telemetry-and-manual-collection-guide)).
2. **Actual Transaction Table Row Counts Are 4.6x–14.5x Larger Than Previous `P=1` Baseline (`MEASURED`):** Read-only `HEAD` (`Prefer: count=exact`) queries against the hosted Supabase database revealed:
   - [`needle_running_transactions`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261023100000_needle_daily_entry_v1.sql#L96): **`7,229` rows** (`P = 15` pages at `pageSize = 500`, vs `P = 1` assumed previously)
   - [`needle_new_transactions`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261023100000_needle_daily_entry_v1.sql#L57): **`2,302` rows** (`P = 5` pages)
   - [`normal_needle_floor_assignments`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261023000002_reset_separate_needle_catalogs.sql#L87): **`643` rows** (`P = 2` pages across 16 floors)
   - [`needle_idle_transactions`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261023100000_needle_daily_entry_v1.sql#L135): **`349` rows** (`P = 1` page)
   - [`needle_daily_sheets`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261023100000_needle_daily_entry_v1.sql#L22): **`1,066` rows** (`36` sheets on `2026-12-14`, `1` sheet on `2026-12-15` up to 10:28 AM Dhaka)
   - [`profiles`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20241001000001_profiles.sql#L34): **`25` total** (`23` active non-deleted; `21` missing `avatar_thumbnail_path`; `7` active today `2026-12-15` by 10:28 AM; `23` active in last 7 days)
3. **Digital Display & Dashboard Amplification Is Far Higher Per Refresh (`CALCULATED` from `MEASURED` Row Counts):**
   - A single all-16-floor **`GET /api/digital-display`** refresh executes **`95` Supabase HTTP requests** (`46` `needle_running_transactions`, `16` `needle_new_transactions`, `4` `needle_idle_transactions`, `5` `system_settings`, `4` `floors`, `4` `normal_needle_floor_assignments`, `3` `profiles`, `2` `auth/v1/user`, etc.)—**2.44x higher** than the previous audit's `39`-call `P=1` figure.
   - A single all-16-floor **`getDashboardDataAction()`** executes **`88` Supabase HTTP requests** (vs `32` at `P=1`). Cold `/dashboard` landing triggers **`180` requests** (`188` if the user has a thumbnail avatar).
4. **Critical Correction on `REALTIME-001` Heartbeat Amplification (`STATIC TRACE` + `MEASURED` RLS):**
   - While `20261207000000` DID add `public.profiles` (`REPLICA IDENTITY FULL`) to `supabase_realtime`, the only `SELECT` RLS policy on `public.profiles` for `authenticated` is [`authenticated_select_own_profile`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261125120000_employee_delete_and_avatar.sql#L36-L41) (`USING (auth.uid() = id AND deleted_at IS NULL)`).
   - Under Supabase Realtime RLS enforcement, a dedicated TV user **cannot receive other employees' `profiles.last_seen_at` heartbeat CDC events** (`0` cross-user heartbeat reloads, contradicting the previous audit's `120–140/hr` cross-employee heartbeat assumption). Only if a TV is logged in under the **same user ID** as an open ERP tab does its own `3`-minute heartbeat (`20/hr/tab`) trigger `GET /api/digital-display`.
   - **However**, even with **zero** cross-user heartbeat amplification, `60s` unconditional TV polling alone (`2 TVs × 12h/day × 60/hr = 1,440 refreshes/day × 95 requests`) generates **`136,800` Supabase requests/day**—nearly equal to the previous `156,000/day` estimate for the TV subsystem!
5. **Critical Production Findings Discovered / Confirmed:**
   - **Asymmetric `ES256` JWKS Already Live (`MEASURED`):** `GET /auth/v1/.well-known/jwks.json` returned HTTP `200` with an active `ES256` P-256 public key. Offline JWT claim verification (`getClaims()`) is already supported without migrating project signing keys.
   - **Latent `1,000`-Row Truncation Risk (`STATIC TRACE` + `MEASURED` `max_rows=1000`):** PostgREST returned `content-range: 0-999/7229` (`max_rows = 1000`). Unlike batch reports, [`getDailyEntrySheetAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L385-L390) does **not** paginate; once any single floor exceeds `1,000` rows in `needle_running_transactions` (current mean: `451.8`/floor), `PREV`/`PRESENT` calculations risk silent truncation.
   - **`SUSP-004` Confirmed in Production (`MEASURED`):** Legacy tables `needle_floor_assignments` and `needle_idle_floor_assignments` queried by [`getOfflineStockHistorySyncAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1628-L1653) return **HTTP `404`** on the live project.

---

## 2. Phase 0 Scope and Restrictions

All Phase 0 constraints were strictly enforced:

- **Zero code, configuration, or database mutations:** No source files, `package.json`, `.env*`, migrations, RLS policies, Realtime publications, indexes, polling timers, or IndexedDB schemas were altered.
- **Zero synthetic production writes or load tests:** No login, heartbeat, Daily Entry save, transfer, or slow-network stress test was run against the hosted Supabase database.
- **Read-only remote checks strictly bounded:** Only `37` lightweight `HEAD` (`Prefer: count=exact`) metadata checks, `1` read-only `GET` on non-PII `system_settings`, and `1` public `GET` on `/.well-known/jwks.json` were executed. Zero transaction histories, zero employee PII, and zero secrets were retrieved or printed.
- **Single repository deliverable:** Only [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) was created in the repository. Temporary analysis scripts were stored strictly outside the repository under `<appDataDir>/brain/1321d3c2-de21-4598-a053-57a1e04cc852/scratch/`.

---

## 3. Current Application and Deployment Environment

| Attribute | Observed Value | Evidence Classification | Source / Verification |
|---|---|---|---|
| **Repository Name** | `mcdERP` (`gms-erp` v1.0.0) | `MEASURED` | [`package.json`](file:///e:/PROJECT/htdocs/mcdERP/package.json#L2-L3), `git remote -v` |
| **Current Git Branch** | `implement-1.00-PWA-switching-supabase-optimization` | `MEASURED` | `git branch --show-current` |
| **Current HEAD Commit** | `eac72e4` (`2026-12-15 10:19:10 +0600` — `chore(docs): move implementation report markdown files into site-reports/`) | `MEASURED` | `git log -n 3 --oneline` |
| **Latest Code Commit (`src/` / `supabase/`)** | `3eac440` (`2026-12-14 22:01:36 +0600` — `feat(profile-picture): implement dual-image avatar upload...`) | `MEASURED` | `git diff 3eac440..eac72e4 --stat` (docs-only move) |
| **Production Deployment Commit** | Unknown locally (`vercel` CLI not installed/linked; **Note:** live DB already has `avatar_thumbnail_path` from `20261214000000` in `3eac440`) | `UNAVAILABLE` (commit SHA) / `MEASURED` (DB migration `20261214000000` applied) | `.env.local` DB check (`21` rows missing `avatar_thumbnail_path` returned `200`, not `400`) |
| **Pre-Existing Uncommitted Changes** | None (`working tree clean`) | `MEASURED` | `git status` |
| **Next.js Version** | `15.5.28` (`package.json`: `"15.5.28"`) | `MEASURED` | `node_modules/next/package.json` |
| **React / React DOM Version** | `18.3.1` (`package.json`: `"^18.3.1"`) | `MEASURED` | `node_modules/react/package.json`, `node_modules/react-dom/package.json` |
| **`@supabase/ssr` Version** | `0.5.2` (`package.json`: `"^0.5.2"`) | `MEASURED` | `node_modules/@supabase/ssr/package.json` |
| **`@supabase/supabase-js` Version** | `2.118.0` (`package.json`: `"^2.45.4"`) | `MEASURED` | `node_modules/@supabase/supabase-js/package.json` |
| **Node.js / npm Version** | Node `v24.15.0`, npm `11.12.1` | `MEASURED` | `node -v`, `npm -v` |
| **Hosting Environment** | Vercel target ([`vercel.json`](file:///e:/PROJECT/htdocs/mcdERP/vercel.json)) + Hosted Supabase (`*.supabase.co` in `.env.local`); local `APP_URL=http://localhost` | `MEASURED` | [`vercel.json`](file:///e:/PROJECT/htdocs/mcdERP/vercel.json), `.env.local` host check |
| **Local `.next` Build State** | `BUILD_ID: iO4ice11-BQc5U8eyFnyr` (`2026-12-14 19:02:13 +06:00`); **Dev Turbopack cache** (`app-build-manifest.json` lists 3 routes with `[turbopack]_browser_dev_hmr-client` chunks) | `MEASURED` | [`.next/BUILD_ID`](file:///e:/PROJECT/htdocs/mcdERP/.next/BUILD_ID), [`.next/app-build-manifest.json`](file:///e:/PROJECT/htdocs/mcdERP/.next/app-build-manifest.json) |
| **Supabase Project Region & Plan** | Region: `UNAVAILABLE`; Plan: Free Plan assumed in prior audit (unverified against billing API) | `UNAVAILABLE` | No CLI/Dashboard access |
| **Supabase Auth Signing Key** | Asymmetric **`ES256`** (`P-256`, `kid: 06dab9a5-...`) active on JWKS | `MEASURED` | `GET <supabase_url>/auth/v1/.well-known/jwks.json` (`200`) |
| **Existing Monitoring / Logging** | Application `public.audit_logs` (`917` rows); no Sentry/Datadog/OTel/Vercel Analytics SDK in [`package.json`](file:///e:/PROJECT/htdocs/mcdERP/package.json) | `MEASURED` | [`package.json`](file:///e:/PROJECT/htdocs/mcdERP/package.json), `HEAD /rest/v1/audit_logs` |
| **Measurement Date / Timezone** | `2026-12-15 10:28:36 +06:00` (`Asia/Dhaka`); UTC: `2026-12-15T04:28:36Z` | `MEASURED` | System clock |

**Environment Comparison Caveat:** Local `.next` contains a `next dev --turbopack` artifact (`3` routes, dev HMR chunks) rather than a clean `next build` production bundle, and `eac72e4` is `2` commits ahead of `a142fc7` (`3eac440` + doc move). While DB schema check proves migration `20261214000000` (part of `3eac440`) is live on the hosted DB, whether Vercel production currently runs `3eac440` vs `a142fc7` cannot be confirmed without Vercel deployment logs.

---

## 4. Available and Unavailable Telemetry

| Telemetry Source | Availability | Access Method / Reason | Impact on Phase 0 |
|---|---|---|---|
| **Source Code (`207` `.ts`/`.tsx` files) & Migrations (`32` `.sql` files)** | **Available** | Direct filesystem read | Full deterministic code trace |
| **Existing Audit & Feature Reports (`site-reports/*`)** | **Available** | Direct read of 5 reports in [`site-reports/`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/) | Verified prior claims & assumptions |
| **Hosted Supabase REST Metadata (`HEAD` `count=exact`)** | **Available (Read-Only)** | Authorized `.env.local` service role key (`HEAD` only, `0` rows returned) | Exact live row counts & schema checks |
| **Hosted Supabase `system_settings` (Non-PII)** | **Available (Read-Only)** | `GET ?select=setting_key,setting_value,section` | Confirmed live Digital Display & KPI settings |
| **Supabase Auth Public JWKS** | **Available (Read-Only)** | `GET /auth/v1/.well-known/jwks.json` | Confirmed `ES256` asymmetric signing |
| **Supabase Dashboard / Billing / Usage Quotas** | **Unavailable** | No browser session or Management API token | Quota GB, egress, MAU, RT peaks `UNAVAILABLE` |
| **Supabase API Gateway / Auth / Postgres / Realtime / Storage Logs** | **Unavailable** | No Log Explorer access or exported CSV/JSON logs | Endpoint-level production counts & latencies `UNAVAILABLE` |
| **Supabase CLI Auth (`access-token`) & Supabase MCP** | **Unavailable** | `supabase` CLI not installed; `~/.supabase` has no `access-token`; no MCP tools | Cannot query Management API or Logflare |
| **Vercel CLI / Deployment / Runtime Logs / Usage** | **Unavailable** | `vercel` CLI not installed; no `%APPDATA%\com.vercel.cli` | Cannot verify live deployment SHA or function invocations |
| **Existing Browser HAR / DevTools Captures** | **Unavailable** | Zero `.har`, `.csv`, or `.log` telemetry files in workspace | Browser wire bytes & runtime heap `UNAVAILABLE` |

---

## 5. Measurement Methodology

1. **Deterministic Static Code-Path Counting (`STATIC TRACE`):** Traced every server route, Server Action, Middleware gate, Service helper, and client hook (`src/middleware.ts`, `src/lib/auth/index.ts`, `src/lib/permissions/index.ts`, `src/app/actions/*`, `src/lib/dashboard/*`, `src/lib/digital-display/*`, `src/lib/reports/*`, `src/lib/organogram/*`, `src/components/*`).
2. **Read-Only Live DB Metadata Measurement (`MEASURED`):** Issued `HEAD /rest/v1/<table>?select=id` with `Prefer: count=exact` via `.env.local` to capture exact row counts (`content-range`) and PostgREST `max_rows` (`1000`), avoiding full-table fetches or mutations.
3. **Pagination-Adjusted Modeling (`CALCULATED`):** Applied actual measured row counts to [`fetchAllRowsPaginated`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L308-L332) (`pageSize = 500`, `P = max(1, ceil(N / 500))`) using [`verify_phase0_math.mjs`](file:///C:/Users/tazzi/.gemini/antigravity/brain/1321d3c2-de21-4598-a053-57a1e04cc852/scratch/verify_phase0_math.mjs).
4. **Strict Separation of Evidence:** Every metric is labeled `MEASURED`, `CALCULATED`, `STATIC TRACE`, `HISTORICAL`, `ESTIMATED`, or `UNAVAILABLE`. Zero simulated traffic was sent to production.

---

## 6. Observation Windows

Because live Supabase Log Explorer logs and Vercel runtime logs are `UNAVAILABLE`, historical time-series windows cannot be extracted directly. Instead, aggregate database timestamps (`HEAD` `count=exact` filters) provide partial evidence of operational cadence:

| Observation Window | Telemetry Status | Observable Production Indicators (`MEASURED`) | Missing Evidence |
|---|---|---|---|
| **5 minutes** | `UNAVAILABLE` | Burst patterns traced statically (Sidebar 15-link prefetch fan-out; Dashboard/Display `P=15` paginated loops) | Live gateway timestamps, sub-second burst counts |
| **15 minutes** | `UNAVAILABLE` | Background timers traced: `3m` heartbeat (`5/15m/tab`), `60s` TV poll (`15/15m/TV`) | Live idle vs active tab concurrency |
| **1 hour** | `UNAVAILABLE` | At `2026-12-15 10:28+06:00`, `7` users had `last_seen_at` today (`>= 00:00+06:00`) | Hourly request curves, shift-change spikes |
| **24 hours (`2026-12-14`)** | Partial (`DB aggregates`) | `36` daily sheets created/updated for `2026-12-14`; `23` `audit_logs` entries since `2026-12-14T00:00Z` | Exact API Gateway requests, overnight TV runs |
| **7 days (`2026-12-08..15`)** | Partial (`DB aggregates`) | `23` of `23` active profiles active (`last_seen_at >= 2026-12-08T00:00Z`) | Weekday vs weekend/holiday separation |
| **Current billing period (`Dec 2026`)** | Partial (`DB aggregates`) | `407` sheets, `2,687` running tx, `837` new tx, `106` idle tx, `243` BNR, `251` audit logs (`>= 2026-12-01`) | Actual GB log ingestion & API request totals |
| **Previous billing period (`Nov 2026`)** | `UNAVAILABLE` | Historical `needle_*` tables span earlier months (`7,229 - 2,687 = 4,542` prior running tx) | Previous period billing/usage metrics |

---

## 7. Supabase Usage and Quota Baseline

| Resource | Current Usage | Plan Allowance | Usage % | Measurement Date | Evidence Classification & Source |
|---|---:|---:|---:|---|---|
| **Log ingestion** | `UNAVAILABLE` | `UNAVAILABLE` *(Free Plan historically 1 GB / 28–31d; verify in Dashboard)* | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` (requires Billing/Usage export) |
| **Database size** | `UNAVAILABLE` | `UNAVAILABLE` *(verify in Dashboard; `12,732` total core rows observed)* | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` (size) / `MEASURED` (row counts) |
| **Database egress** | `UNAVAILABLE` | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` |
| **Cached egress** | `UNAVAILABLE` | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` |
| **Uncached egress** | `UNAVAILABLE` | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` |
| **Storage usage** | `UNAVAILABLE` (`employee-avatars` max `20 MB`/file, `21+` profiles w/ `avatar_path`) | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` (bytes) / `MEASURED` (profile count) |
| **Auth monthly active users** | `>= 23` active in last 7 days (`23` active profiles total) | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `MEASURED` (`last_seen_at` lower bound) / Quota `UNAVAILABLE` |
| **Realtime messages** | `UNAVAILABLE` | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` |
| **Realtime peak connections** | `UNAVAILABLE` | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `UNAVAILABLE` |
| **Edge Function invocations** | `0` (`supabase/functions` absent in repo) | `UNAVAILABLE` | `UNAVAILABLE` | `2026-12-15` | `STATIC TRACE` (no Edge Functions in repo) |

Current billing-period consumption, remaining allowance, daily ingestion rate, peak daily ingestion, projected end-of-period consumption, and time-to-exhaustion are **`UNAVAILABLE`** without Supabase Dashboard Billing/Usage screenshots or CSV exports (see [Section 32](#32-missing-telemetry-and-manual-collection-guide)).

---

## 8. Complete API Gateway Request Baseline

Because production Gateway logs are `UNAVAILABLE`, per-endpoint latency (`Avg`, `Median`, `P95`, `P99`), payload bytes, HTTP failure counts, and measured Gateway totals are `UNAVAILABLE`. Below is the **corrected deterministic (`CALCULATED`) model** using **actual measured DB row counts** (`P_running=15, P_new=5, P_idle=1, P_assign=2`) under two transparent operational TV configurations (assuming `8` ERP users × `8h/day`, `2` Dashboard tabs, `2` TVs × `12h/day`, `40` Daily Entry opens, `80` switches, `200` saves, `30` reports):

- **Model A (Dedicated TV Account — No Cross-User Heartbeat Reloads):** `2 TVs × 12h × 60 polls/hr = 1,440` polling refreshes + `~60` real tx/settings Realtime refreshes = **`1,500` TV refreshes/day** (`× 95` calls = `142,500` TV calls/day) + `~13,932` ERP-only calls/day = **`156,432` req/day**.
- **Model B (Shared Account on TV — Own 3m Heartbeat Triggers TV Realtime):** `1,500 + (2 × 8h × 20/hr = 320)` = **`1,820` TV refreshes/day** (`× 95` = `172,900` TV calls/day) + `~13,932` ERP calls/day = **`186,832` req/day**.

| Endpoint | Total Req/Day (Model A / Model B) | GET | POST | PATCH / DELETE | Success / Fail | Req/Min (Shift Avg) | Req/Hr (Shift) | Peak Req/Sec (`STATIC TRACE`) | Repeat Clusters / Est. Dupes | Latency & Payload |
|---|---:|---:|---:|---:|---|---:|---:|---:|---|---|
| `auth/v1/user` | `7,072` / `7,712` | `7,072` / `7,712` | `0` | `0` | `UNAVAILABLE` | `10.1` / `11.4` | `606` / `686` | `33+` (cold `/dashboard`) | High (`2x` per HTTP req + `15x` prefetches) | `UNAVAILABLE` |
| `profiles` | `7,692` / `8,652` | `7,052` / `8,012` | `0` | `640` PATCH | `UNAVAILABLE` | `10.9` / `12.9` | `657` / `777` | `32+` (cold `/dashboard`) | High (`2x` auth + `1x` org per TV refresh) | `UNAVAILABLE` |
| `role_permissions` / `permissions` | `2,248` / `2,568` | `2,248` / `2,568` | `0` | `0` | `UNAVAILABLE` | `2.9` / `3.6` | `177` / `217` | `16+` (cold `/dashboard`) | High (uncached per req + prefetches) | `UNAVAILABLE` |
| `floors` | `7,250` / `8,530` | `7,250` / `8,530` | `0` | `0` | `UNAVAILABLE` | `9.8` / `12.5` | `591` / `751` | `20+` (cold `/dashboard`) | High (`4x` per Dash/TV, `7x` Daily Entry) | `UNAVAILABLE` |
| `needle_running_transactions` | **`70,534` / `85,254`** | `70,134` / `84,854` | `~400` | `0` | `UNAVAILABLE` | `90.2` / `120.9` | `5,414` / `7,254` | `15` sequential/scan (`3x` Dash, `4x` TV) | **Critical (`3x/4x` scans × `P=15`)** | `UNAVAILABLE` |
| `needle_new_transactions` | **`24,624` / `29,744`** | `24,624` / `29,744` | `0` | `0` | `UNAVAILABLE` | `31.4` / `42.1` | `1,886` / `2,526` | `5` sequential/scan | **Critical (`3x/4x` scans × `P=5`)** | `UNAVAILABLE` |
| `needle_idle_transactions` | `6,124` / `7,404` | `6,124` / `7,404` | `0` | `0` | `UNAVAILABLE` | `7.8` / `10.5` | `468` / `628` | `1` per scan | High (`3x/4x` scans) | `UNAVAILABLE` |
| `needle_daily_sheets` | `1,988` / `2,308` | `1,788` / `2,108` | `~200` | `0` | `UNAVAILABLE` | `2.6` / `3.3` | `158` / `198` | `1`–`2` | Moderate (re-read in Daily Report & TV) | `UNAVAILABLE` |
| `normal_needle_items` | `3,436` / `4,076` | `3,436` / `4,076` | `0` | `0` | `UNAVAILABLE` | `4.5` / `5.8` | `268` / `348` | `2` (Dash/TV) | High (`2x` per Dash/TV/Daily Report) | `UNAVAILABLE` |
| `idle_needle_items` | `3,084` / `3,724` | `3,084` / `3,724` | `0` | `0` | `UNAVAILABLE` | `3.9` / `5.2` | `234` / `314` | `2` | High (`2x` per Dash/TV) | `UNAVAILABLE` |
| `normal_needle_floor_assignments` | **`6,208` / `7,488`** | `6,208` / `7,488` | `0` | `0` | `UNAVAILABLE` | `7.9` / `10.5` | `472` / `632` | `2` per scan | High (`2x` scans × `P=2` = `4` calls/refresh) | `UNAVAILABLE` |
| `idle_needle_floor_assignments` | `3,084` / `3,724` | `3,084` / `3,724` | `0` | `0` | `UNAVAILABLE` | `3.9` / `5.2` | `234` / `314` | `2` | High (`2x` per Dash/TV) | `UNAVAILABLE` |
| `needle_bnr_records` | `3,284` / `3,924` | `3,184` / `3,824` | `~100` | `0` | `UNAVAILABLE` | `4.2` / `5.6` | `254` / `334` | `2` | High (`2x` per Dash/TV) | `UNAVAILABLE` |
| `system_settings` | `7,664` / `9,264` | `7,664` / `9,264` | `0` | `0` | `UNAVAILABLE` | `9.6` / `13.0` | `578` / `778` | `3`–`5` per Dash/TV | **Very High (`5x` per TV refresh, `3x` Dash)** | `UNAVAILABLE` |
| `roles` | `1,500` / `1,820` | `1,500` / `1,820` | `0` | `0` | `UNAVAILABLE` | `1.8` / `2.5` | `110` / `150` | `1` | High (`1x` per TV Organogram load) | `UNAVAILABLE` |
| `designations` / `transfer_history` / `audit_logs` / `storage` / `rpc` | `~1,040` | `~500` | `~540` | `0` | `UNAVAILABLE` | `~1.3` | `~78` | `1`–`3` | Low | `UNAVAILABLE` |
| `realtime/v1/*` (WebSocket) | `~10–14` active sockets | N/A | N/A | N/A | `UNAVAILABLE` | WS frames | WS frames | `1` WS/tab | Presence churn on `[user]` re-render | `UNAVAILABLE` |
| **Total HTTP API Requests (`CALCULATED` Model A / B)** | **`~156,432` / `~186,832`** | `~154,952` / `~185,352` | `~840` | `~640` | `UNAVAILABLE` | `~208` / `~262` | `~12,487` / `~15,727` | `180` (cold Dash) | **~90%–96% avoidable** | `UNAVAILABLE` |

*(Classification: `CALCULATED` from `STATIC TRACE` + `MEASURED` row counts under documented workload assumptions; live Gateway counts, status codes, latencies, and payload bytes are `UNAVAILABLE`.)*

---

## 9. Highest Resource-Consuming Endpoints

Because live Gateway logs are `UNAVAILABLE`, rankings by **failed requests**, **network transfer bytes**, **response latency**, and **measured log ingestion** are `UNAVAILABLE` (except where static/DB structure predicts high cost). Below are the **Modeled Top 10 Endpoints by Total Request Volume (Model A)** and **Top Background Activity Drivers**:

```mermaid
xychart-beta
    title "Estimated Daily Supabase Requests by Endpoint (Model A: 156,432/day, P_run=15, P_new=5)"
    x-axis ["running_tx", "new_tx", "profiles", "system_settings", "floors", "auth/user", "norm_assign", "idle_tx", "norm_items", "bnr_records"]
    y-axis "Requests per Day" 0 --> 75000
    bar [70534, 24624, 7692, 7664, 7250, 7072, 6208, 6124, 3436, 3284]
```

| Rank | By Total Request Volume (`CALCULATED`, Model A) | Share (%) | Cumulative % | By Repeated/Duplicate Volume (`CALCULATED`) | By Background Activity (`CALCULATED`, Idle/TV/Heartbeat) |
|---:|---|---:|---:|---|---|
| **1** | `needle_running_transactions` (`70,534`) | `45.1%` | `45.1%` | `needle_running_transactions` (`3x/4x` scans × `15` pages) | `needle_running_transactions` (`69,000`/day TV polling) |
| **2** | `needle_new_transactions` (`24,624`) | `15.7%` | `60.8%` | `needle_new_transactions` (`3x/4x` scans × `5` pages) | `needle_new_transactions` (`24,000`/day TV polling) |
| **3** | `profiles` (`7,692`) | `4.9%` | `65.8%` | `system_settings` (`3x` Dash / `5x` TV per request) | `system_settings` (`7,500`/day TV polling) |
| **4** | `system_settings` (`7,664`) | `4.9%` | `70.7%` | `floors` (`4x` Dash/TV, `7x` Daily Entry, `14x` prefetches) | `floors` (`6,000`/day TV polling) |
| **5** | `floors` (`7,250`) | `4.6%` | `75.3%` | `profiles` (`2x` per HTTP req + `14x` prefetches) | `needle_idle_transactions` (`6,000`/day TV polling) |
| **6** | `auth/v1/user` (`7,072`) | `4.5%` | `79.8%` | `auth/v1/user` (`2x` per HTTP req + `15x` prefetches) | `normal_needle_floor_assignments` (`6,000`/day TV polling) |
| **7** | `normal_needle_floor_assignments` (`6,208`) | `4.0%` | `83.8%` | `normal_needle_floor_assignments` (`2x` × `2` pages) | `profiles` (`4,500` TV + `640` heartbeat UPDATEs + `1,280` auth) |
| **8** | `needle_idle_transactions` (`6,124`) | `3.9%` | `87.7%` | `needle_idle_transactions` (`3x/4x` scans) | `auth/v1/user` (`3,000` TV + `1,280` heartbeat auth) |
| **9** | `normal_needle_items` (`3,436`) | `2.2%` | `89.9%` | `normal_needle_items` (`2x` Dash/TV/Daily Report) | `normal_needle_items` / `idle_needle_items` / `assigns` / `bnr` (`3,000`/day each) |
| **10** | `needle_bnr_records` (`3,284`) | `2.1%` | `92.0%` | `role_permissions` (`16x` cold Dash + uncached Actions) | `needle_daily_sheets` / `role_permissions` / `roles` (`1,500`/day each) |

**Concentration Finding:** The **top 2 transaction tables** (`needle_running_transactions` + `needle_new_transactions`) account for **`60.8%`** of all modeled requests due to `P=15` and `P=5` pagination loops repeated `3x–4x` per Dashboard/TV refresh; the **top 10 endpoints** account for **`92.0%`** of total volume. Rankings by failures, latency, transfer bytes, and exact log ingestion bytes remain **`UNAVAILABLE`**.

---

## 10. Repeated Request and Burst Analysis

Static code analysis identifies **5 distinct burst mechanisms** producing multiple identical or overlapping Supabase requests within `< 100 ms` to `< 5 s`:

| Burst Window | Initiating Feature | Endpoints Hit in Burst | Exact Count & Scope | Classification |
|---|---|---|---|---|
| **100 ms – 1.5 s** | **Cold `/dashboard` Sidebar Prefetch Fan-Out** ([`sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L81-L89)) | `auth/v1/user` (`29`), `profiles` (`28`), `floors` (`14`), `role_permissions`/`permissions` (`14`) | `14` protected `_rsc` + `1` `/digital-display` `_rsc` = **`85` redundant auth/RBAC calls** in parallel for one user | **Confirmed duplicate requests** (`STATIC TRACE`) |
| **10 ms – 500 ms** | **Per-HTTP-Request Auth/RBAC Split** ([`middleware.ts:51`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L51) → [`auth/index.ts:14,28`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L14) → [`permissions/index.ts:15`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L15)) | `auth/v1/user` (`2x`), `profiles` (`2x`) | Every protected SSR page, Server Action, and API route executes back-to-back duplicates for the same user in <500ms | **Confirmed duplicate requests** (`STATIC TRACE`) |
| **500 ms – 5 s** | **Dashboard / Digital Display Multi-Pass Scan** ([`dashboard-data-service.ts:187-316`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts#L187-L316), [`display-data-service.ts:622-660`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/digital-display/display-data-service.ts#L622-L660)) | `needle_running_transactions` (`45–46`), `needle_new_transactions` (`15–16`), `floors` (`4`), `system_settings` (`3–5`), `items`/`assigns` (`10`) | Sequential `500`-row `.range()` pages (`15` back-to-back GETs for running, `5` for new) repeated `3x` (Dash) / `4x` (TV) | **Required pagination** (`15` pages) × **Confirmed duplicate scans** (`2x–3x` extra passes) |
| **100 ms – 2 s** | **Daily Entry Mount Waterfall & Reconnect/Focus Races** ([`daily-entry-shell.tsx:232,254,601,1002,1077,1109,1117`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L232)) | `auth/v1/user` (`8`), `profiles` (`8`), `floors` (`7`), `role_permissions` (`4`), `needle_daily_sheets` (`1–2`) | `3` parallel mount actions (`Context` + `MasterCache` + `Sheet`); `online` + `onReconnect` double `loadSheetData`; `visibilitychange` + `focus` race `drainPendingQueue` | **Confirmed duplicate requests** / **Retry/Recovery** |
| **30 s – 60 s** | **Background Timers & Retry Loop** | `/api/auth/heartbeat` (`180s`), `/api/digital-display` (`60s`), `batchSyncDailyEntryAction` (`30s`) | Multiple TVs or multiple tabs per user fire uncoordinated polling/heartbeats | **Background polling** / **Retry requests** |

---

## 11. Verification of Previous Audit Findings

| Finding ID | Previous Audit Claim | Source-Code Evidence | Production / DB Evidence | Observed Frequency (`CALCULATED` w/ Live DB) | Est. Resource Impact | Confidence | Verification Status |
|---|---|---|---|---|---|---|---|
| **`REALTIME-001`** | Heartbeat `last_seen_at` → `profiles` RT → `~120–140/hr` TV reloads (`39+` calls/tick) | [`20261207000000:141,153`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261207000000_digital_display_settings_and_permissions.sql#L141); [`use-digital-display-realtime.ts:106`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/use-digital-display-realtime.ts#L106); [`authenticated_select_own_profile`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261125120000_employee_delete_and_avatar.sql#L36) | `digital_display.enabled=true`, `refresh_interval=60`, `show_organogram=true`; `profiles` RLS restricts RT to `auth.uid() = id` | `0/hr` cross-user heartbeats on dedicated TV; `20/hr` if TV shares ERP user; **`95` calls/refresh** | Very High (`95` calls/tick, `136.8k+/day` w/ polling) | High (code/RLS); Medium (TV account topology) | **Partially verified** *(cross-user claim contradicted by RLS; `95`-call tick confirmed worse)* |
| **`API-001`** | Sidebar `15–16` `<Link>`s cause `85` prefetch calls on `/dashboard` | [`sidebar.tsx:81-89,272,334,366`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx#L81); [`loading.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/loading.tsx) | `16` open links for full-perm user | `85` calls per cold `/dashboard` open (`14×6 + 1×1`) | High burst (`85` calls in `<1s`) | High | **Confirmed by static analysis only** |
| **`API-002`** | `3x` Dashboard / `4x` Display transaction scans (`32`/`39` at `P=1`) | [`dashboard-data-service.ts:187-316`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts#L187); [`display-data-service.ts:254,622`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/digital-display/display-data-service.ts#L254) | `7,229` running (`P=15`), `2,302` new (`P=5`), `643` assign (`P=2`) | **`88`** calls/Dash load; **`95`** calls/TV refresh | **Dominant driver (`>70%` of TV/Dash queries)** | High | **Partially verified** *(table sizes `MEASURED`; call count `CALCULATED`)* |
| **`AUTH-001`** | `2x` `auth/v1/user` per HTTP request (MW + `getCurrentUser`) | [`middleware.ts:51`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L51); [`auth/index.ts:14`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L14) | `ES256` JWKS live at `/auth/v1/.well-known/jwks.json` | `2x` per every protected HTTP request | `50%` of all `auth/v1/user` calls avoidable | High | **Confirmed by static analysis only** *(JWKS `MEASURED`)* |
| **`RBAC-001`** | `2x` `profiles` per req + Site Admin `permissions` scan | [`auth/index.ts:28-35`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L28); [`permissions/index.ts:15,43,50`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L15) | `108` `permissions`, `337` `role_permissions` | `2` `profiles` + `1` RBAC query per uncached HTTP req | `50%` of auth `profiles` + `~90%` RBAC | High | **Confirmed by static analysis only** |
| **`POLL-001`** | `60s` TV poll + `3m` heartbeat + Dash `visibilitychange` | [`DisplayRotation.tsx:219`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/DisplayRotation.tsx#L219); [`presence-provider.tsx:42`](file:///e:/PROJECT/htdocs/mcdERP/src/components/presence/presence-provider.tsx#L42); [`dashboard-client.tsx:141`](file:///e:/PROJECT/htdocs/mcdERP/src/components/dashboard/dashboard-client.tsx#L141) | `refresh_interval = 60` (`MEASURED` in `system_settings`) | `60/hr/TV` (`5,700` req/hr/TV); `20/hr/tab` heartbeat (`60` req/hr/tab) | **Critical (`136.8k/day` TV polling alone)** | High | **Partially verified** *(config `MEASURED`; runtime `UNAVAILABLE`)* |
| **`API-003`** | Daily Entry fires 3 mount actions (`36` calls) ignoring SSR props | [`needle/daily-entry/page.tsx:22-49`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/needle/daily-entry/page.tsx#L22); [`daily-entry-shell.tsx:232,254,601`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L232) | `daily_sheets` = `1,066` (`36` on Dec 14) | `36` calls per Daily Entry mount (`P=1`) | High on mobile/slow links | High | **Confirmed by static analysis only** |
| **`API-004`** | `getDailyReportData()` re-queries `floors`, `sheets`, `items` (`15` calls) | [`daily-report-service.ts:144-233`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L144) | Single-floor sheet unpaginated (`<=1000`) | `15` calls per single Daily Report switch | Moderate (`3–4` dup queries/load) | High | **Confirmed by static analysis only** |
| **`REALTIME-002`** | Unfiltered `useDashboardRealtime` triggers 3x reload on any edit | [`use-dashboard-realtime.ts:64-100`](file:///e:/PROJECT/htdocs/mcdERP/src/components/dashboard/use-dashboard-realtime.ts#L64) | `2,687` Dec running tx (~192/day) | `88` calls per debounced (3s) Dash reload | High during shift entry | High | **Confirmed by static analysis only** |
| **`CACHE-001`** | Zero cross-request server caching on reference catalogs | [`daily-entry.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts), [`display-data-service.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/digital-display/display-data-service.ts), [`organogram/server.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/server.ts) | `16` floors, `359` normal, `42` idle, `28` settings, `6` roles | `100%` cache miss server-side (`no-store`/Admin) | High (`~20k+/day` reference queries) | High | **Confirmed by static analysis only** |
| **`CLIENT-001`** / **`RENDER-001`** | `PresenceProvider` `[user]` dep churns WS + inline context value | [`presence-provider.tsx:26-64`](file:///e:/PROJECT/htdocs/mcdERP/src/components/presence/presence-provider.tsx#L26) | N/A | Reconnects `erp-presence` on every `router.refresh()` | Realtime log churn + re-renders | High | **Confirmed by static analysis only** |
| **`RENDER-002`** | Reconnect double fetch + `visibility`/`focus` race + `pendingCount` dep | [`daily-entry-shell.tsx:1001,1077,1109,1117,1142`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L1001) | N/A | `2x` sheet fetch on reconnect; 5 listener rebinds/edit | Race risk + duplicate sync POSTs | High | **Confirmed by static analysis only** |
| **`SYNC-001`** | `30s` retry loop resets `'failed'` to `'pending'` without backoff | [`daily-entry-shell.tsx:1033-1060`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/daily-entry-shell.tsx#L1033) | N/A | `120/hr` per stuck tab (`× 10–12` calls) | Bounded risk if auth expires | High | **Confirmed by static analysis only** |
| **`API-005`** | `revalidatePath` called `7x` / `11x` / `5x` / `6x` per save/transfer | [`daily-entry.ts:804,976,1464`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L804); [`floor-transfers.ts:86`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/floor-transfers.ts#L86) | `1` transfer history row (`HEAD`) | Every cell save/transfer revalidates duplicate paths | Moderate RSC overhead | High | **Confirmed by static analysis only** |
| **`RENDER-003`** / **`RENDER-004`** | Empty mount state triggers extra client POST Server Actions | [`dashboard-client.tsx:125`](file:///e:/PROJECT/htdocs/mcdERP/src/components/dashboard/dashboard-client.tsx#L125); [`daily-report-client.tsx:47,159`](file:///e:/PROJECT/htdocs/mcdERP/src/components/reports/daily-report-client.tsx#L47); [`monthly-report-client.tsx:62,171`](file:///e:/PROJECT/htdocs/mcdERP/src/components/reports/monthly-report-client.tsx#L62) | N/A | `+1` HTTP round-trip on Dash/Reports open | `+6` auth/RBAC queries + LCP delay | High | **Confirmed by static analysis only** |

---

## 12. Digital Display Amplification Analysis

### 12.1 Verified Configuration & Device Scope
- **Configured Settings (`MEASURED` from `system_settings`):** `digital_display.enabled = "true"`, `digital_display.refresh_interval = "60"` (`60s`), `digital_display.show_organogram = "true"`, `digital_display.auto_rotate = "true"`, `digital_display.show_stock_alerts = "true"`.
- **Active TV Device Count & Operating Hours:** `UNAVAILABLE` from logs (`2` TVs × `12h/day` retained as scenario assumption).

### 12.2 RLS & Heartbeat Amplification Verification (`REALTIME-001` Correction)
Tracing the exact proposed loop:
1. `PresenceProvider` ([`presence-provider.tsx:42-48`](file:///e:/PROJECT/htdocs/mcdERP/src/components/presence/presence-provider.tsx#L42-L48)) fires `POST /api/auth/heartbeat` every `180s` (`20/hr/tab`) inside `(protected)/layout.tsx`. (`/digital-display` is outside `(protected)`, so TV tabs do **not** run `PresenceProvider`.)
2. `updateLastSeen(user.id)` ([`auth/index.ts:202-219`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L202-L219)) updates `public.profiles.last_seen_at` via `service_role`.
3. `20261207000000` added `public.profiles` (`REPLICA IDENTITY FULL`) to `supabase_realtime`, and [`useDigitalDisplayRealtime`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/use-digital-display-realtime.ts#L106-L109) subscribes to `postgres_changes` on `public.profiles` -> `triggerOrganogram` (`1.5s` debounce) -> `refreshPayload()` (`GET /api/digital-display`).
4. **RLS Gate Verification:** Across all `32` migrations, the **only** `SELECT` policy for `TO authenticated` on `public.profiles` is [`authenticated_select_own_profile`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261125120000_employee_delete_and_avatar.sql#L36-L41): `USING (auth.uid() = id AND deleted_at IS NULL)`.
   - **Can Digital Display users receive other employees' profile heartbeat events?** **NO** under migration-defined RLS (unless an unrecorded `SELECT` policy was added manually in live Postgres, which must be verified in Dashboard).
   - **When do heartbeats trigger TV reloads?** Only when the TV is authenticated as the **same user ID** that also has an open `(protected)` ERP browser tab (`20/hr` per tab, coalesced by `1.5s` debounce only if two tabs fire within `1.5s`).
   - **Do multiple TVs independently repeat identical requests?** **YES** — each TV calls `GET /api/digital-display` independently (`no-store`), executing the full `95`-query pipeline with zero shared server snapshot or `singleflight` deduplication.
   - **Do Realtime and polling overlap?** **YES** — [`DisplayRotation.tsx:219-225`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/DisplayRotation.tsx#L219-L225) runs `setInterval(..., 60000)` unconditionally even when Realtime status is `'subscribed'`.

### 12.3 Exact Per-Refresh Query Breakdown (`CALCULATED` at Live DB Row Counts, All 16 Floors)

```mermaid
flowchart TD
    TV["GET /api/digital-display (1 HTTP call)"] --> MW["Middleware: auth/v1/user (1)"]
    TV --> ACT["getActiveApiActor(): auth/v1/user (1), profiles (2), floors (1), role_perms (1)"]
    TV --> SET["getDigitalDisplaySettings(): system_settings (1)"]
    TV --> SCP["resolveDigitalDisplayScope(): floors (1)"]
    TV --> DWR["getDashboardDataWithReports(): 81 queries"]
    DWR --> FK["facilityKpis: system_settings (1)"]
    DWR --> BD["getBatchDailyReportData: 30 queries (running=15, new=5, assign=2, idle=1, ...)"]
    DWR --> BM["getBatchMonthlyReportData: 29 queries (running=15, new=5, assign=2, idle=1, ...)"]
    DWR --> PR["preloadedTransactions: 21 queries (running=15, new=5, idle=1)"]
    TV --> TRF["computeDeduplicatedDailyTransfers(): running (1) + new (1) + idle (1)"]
    TV --> ORG["loadOrganogramData() [showOrganogram=true]: system_settings (1), roles (1), profiles (1)"]
```

| Digital Display Metric | Previous Audit (`P=1` / `P=3`) | Phase 0 Recalculated (Live DB Counts) | Evidence Class |
|---|---:|---:|---|
| **Supabase requests per TV refresh** | `39` / `79` | **`95`** *(46 running, 16 new, 5 settings, 4 floors, 4 norm_assign, 4 idle, 3 profiles, 2 auth, 2 norm_item, 2 idle_item, 2 idle_assign, 2 bnr, 1 sheets, 1 role_perms, 1 roles)* | `CALCULATED` |
| **Polling-only refreshes / TV / hour** | `60` | **`60`** (`refresh_interval = 60` `MEASURED`) | `CALCULATED` |
| **Requests / TV / hour (polling only)** | `2,340` | **`5,700`** (`60 × 95`) | `CALCULATED` |
| **Requests / TV / hour (w/ 1 shared-user tab heartbeat + ~2.5 tx RT/hr)** | `~8,580` *(assumed 8 users)* | **`~7,838`** (`(60 + 20 + 2.5) × 95`) | `ESTIMATED` |
| **Requests / TV / day (`12h`, polling + ~30 tx RT/day)** | `~78,000` | **`~71,250`** (`750 × 95`) — or `86,450` w/ shared-user heartbeat | `ESTIMATED` |
| **Total Daily Digital Display Requests (`2` TVs × `12h`)** | `156,000` | **`142,500` (Model A)** / **`172,900` (Model B)** | `ESTIMATED` |
| **Digital Display % of Modeled Factory Requests** | `92.4%` | **`91.1%` (Model A)** / **`92.5%` (Model B)** | `ESTIMATED` |

---

## 13. Sidebar Prefetch Analysis

Tracing [`src/components/layout/sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx):

- **Default Open Sections (`lines 81-89`):** `needleManagement: true` (`2` links), `needle: true` (`3` links), `locationManagement: true` (`2` links), `admin: true` (`5` links), plus `3` top-level links (`/dashboard`, `/digital-display`, `/organogram`) and `1` footer link (`/profile`) = **`16` visible `<Link>` elements** for a Site Admin / full-permission user (`0` have `prefetch={false}`). (`broken`, `idle`, and `reportStudio` default `false`.)
- **Automatic Prefetch Fan-Out:** On initial load of `/dashboard` (cold Router Cache), Next.js `<Link>` prefetches the **`15` non-active visible links**:
  - `14` `(protected)` links (`GET <route>?_rsc=...`): each executes [`src/middleware.ts:51`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L51) (`auth/v1/user`) + [`src/app/(protected)/layout.tsx:10`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/layout.tsx#L10) (`requireActiveAccount()` → `1 auth/v1/user`, `2 profiles`, `1 floors` [for 23/23 active users having `floor_id`], `1 permissions`/`role_permissions`) = **`6` Supabase calls × `14` = `84` calls**.
  - `1` `/digital-display` link (outside `(protected)`): executes `middleware.ts` only = **`1` Supabase call** (because `loading.tsx` streams `/digital-display/loading.tsx` without awaiting `DigitalDisplayPage`? Wait: if Next.js prefetches `/digital-display` and `digital-display/loading.tsx` exists, Next.js prefetches up to the `loading.tsx` boundary! Thus `/digital-display` prefetch hits Middleware `1 auth/v1/user` and stops at `loading.tsx`, matching the previous audit's `1` call—whereas pages **without** their own `loading.tsx` inherit `(protected)/loading.tsx`, so Next.js prefetches stop at `(protected)/layout.tsx`, running `requireActiveAccount()` = `5–6` calls!).
- **Verification of Previous Audit's `85`-Call Estimate:** **`84 + 1 = 85` calls confirmed by static trace** for a full-permission user with `floor_id`/`floor_ids` populated (for restricted operators with fewer visible links, prefetch volume scales down proportionally to visible `<Link>` count). Cold navigation fetches `loading.tsx` + page RSC; warm navigation within Next.js Router Cache (`30s` dynamic / `5m` static default) avoids repeat RSC prefetches until cache expiry or `router.refresh()`/`revalidatePath()`.

---

## 14. Authentication and RBAC Request Baseline

| Operation | Source Location | Per-Request Count | Necessary vs Duplicate | Security Boundary Notes |
|---|---|---|---|---|
| **Session guard (Middleware)** | [`src/middleware.ts:51`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L51) | `1` `auth/v1/user` | Essential token refresh & redirect gate | Intercepts `_rsc` prefetches, Actions, APIs |
| **User verification (App Handler)** | [`src/lib/auth/index.ts:12-16`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L12-L16) | `1` `auth/v1/user` | **Duplicate across MW→App boundary** (`React.cache()` isolated per stage) | Must not skip without cryptographic verification |
| **Actor profile & floor scope** | [`src/lib/auth/index.ts:22-60`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts#L22-L60) | `1` `profiles` + `1` `floors` (when `floorIds.length > 0`) | Essential (`account_state`, `deleted_at` live check) | `23/23` active profiles have `floor_id` (`MEASURED`) |
| **Account-state + role active** | [`src/lib/permissions/index.ts:10-38`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L10-L38) | `1` `profiles` (re-reads `role_id, deleted_at, roles(..., active)`) | **100% Intra-Request Duplicate** of `getCurrentProfile()` | Missing `roles.active` in `auth/index.ts:32` |
| **Role permission keys** | [`src/lib/permissions/index.ts:41-64`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L41-L64) | `1` `permissions` (Admin) or `1` `role_permissions` | Repeated on every HTTP request | Cacheable per `role_id` only with strict mutation invalidation |
| **Site Admin fallback** | [`src/lib/permissions/index.ts:79-103`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/index.ts#L79-L103) | `0` (short-circuited in `getCurrentUserFull`) | Short-circuited (`auth/index.ts:74-76`) | Safe |

**Modeled Daily Totals (Model A / Model B):**
- **Authentication (`auth/v1/user`):** `7,072` / `7,712` req/day (`50%` from duplicate Middleware + App check; `36%–46%` from TV refreshes; `17%–18%` from `3m` heartbeats).
- **Profiles (`profiles`):** `7,692` / `8,652` req/day (`2x` per protected request + `1x` per Organogram/TV + `640` heartbeat UPDATEs).
- **RBAC (`role_permissions` / `permissions`):** `2,248` / `2,568` req/day.

*(All authentication/RBAC shortcuts, `getClaims()` migration, HMAC identity handoff, and permission caching remain unimplemented and subject to separate security approval.)*

---

## 15. Database Row Counts and Pagination Analysis

Read-only `HEAD` (`Prefer: count=exact`) results captured `2026-12-15 10:30+06:00`:

| Table | Row Count | Exact / Estimated | Table Size | Recent Growth (Dec 1–15, 2026) | Pagination Pages (`pageSize=500`) |
|---|---:|---|---|---|---|
| `needle_running_transactions` | **`7,229`** | `EXACT` (`HEAD`, status `206`, `0-999/7229`) | `UNAVAILABLE` | `2,687` rows (`~192/day`) | **`15`** |
| `needle_new_transactions` | **`2,302`** | `EXACT` (`HEAD`, status `206`, `0-999/2302`) | `UNAVAILABLE` | `837` rows (`~60/day`) | **`5`** |
| `needle_idle_transactions` | **`349`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | `106` rows (`~7.5/day`) | **`1`** |
| `needle_daily_sheets` | **`1,066`** | `EXACT` (`HEAD`, status `206`, `0-999/1066`) | `UNAVAILABLE` | `407` rows (`36` on Dec 14) | `1` (date-filtered) |
| `needle_bnr_records` | **`660`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | `243` rows (Dec 1–31) | `1` (date/month-filtered) |
| `normal_needle_items` | **`359`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | N/A | **`1`** |
| `idle_needle_items` | **`42`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | N/A | **`1`** |
| `normal_needle_floor_assignments` | **`643`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | N/A | **`2`** (all floors) / `1` (1 floor) |
| `idle_needle_floor_assignments` | **`65`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | N/A | **`1`** |
| `needle_floor_transfer_history` | **`1`** | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | N/A | **`1`** |
| `profiles` | **`25`** (`23` active) | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | `21` missing thumbnail | `1` |
| `floors` / `roles` / `designations` / `system_settings` | `16` / `6` / `9` / `28` | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | N/A | `1` each |
| `permissions` / `role_permissions` / `audit_logs` | `108` / `337` / `917` | `EXACT` (`HEAD`, status `200`) | `UNAVAILABLE` | `251` audit logs in Dec | `1`–`2` |
| *Legacy `needle_floor_assignments`* | **N/A (`404`)** | Confirmed missing | N/A | N/A | **Breaks `SUSP-004`** |
| *Legacy `needle_idle_floor_assignments`* | **N/A (`404`)** | Confirmed missing | N/A | N/A | **Breaks `SUSP-004`** |

### Verification of `fetchAllRowsPaginated()` Behavior
Inspected [`src/lib/reports/daily-report-service.ts:308-332`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L308-L332):
- **Page size:** `pageSize = 500` (`from = 0`, `to = from + 499`).
- **Termination condition:** Stops if `!data || data.length === 0` OR `data.length < pageSize`. Thus an exact multiple of `500` issues `1` extra terminal empty query; non-multiples (`7,229` -> `229` on page `15`, `2,302` -> `302` on page `5`, `643` -> `143` on page `2`) terminate cleanly without an extra empty request.
- **Filtering:** `getBatchDailyReportData` and `getBatchMonthlyReportData` apply `.in('floor_id', floorIds).lte('transaction_date', cutoff)` with **no `gte` lower date bound** (required for cumulative ledger stock balances), so page counts grow indefinitely as months accumulate (`+1` page per `500` transactions = `+1` page every `~2.6` days in `needle_running_transactions` at `~192` rows/day, multiplied by `3x` in Dashboard and `3x` in Digital Display!).
- **Unpaginated Single-Floor Risk (`getDailyEntrySheetAction`):** [`daily-entry.ts:385-390`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L385-L390) fetches without pagination. Because PostgREST `max_rows = 1,000` (`content-range: 0-999/7229` observed), any single floor surpassing `1,000` running transactions (mean is `451.8`/floor) will face silent truncation.

---

## 16. Browser-to-Server Request Analysis

The browser only talks to Next.js/Vercel (`HTTPS`) plus direct Supabase Realtime WebSockets (`WSS`) and direct Storage signed uploads (`profile-picture-manager.tsx`).

| Operation | Browser HTTP Requests | Target Endpoints | Browser Transfer | Evidence Class |
|---|---:|---|---|---|
| **Cold `/dashboard` load** | `~18` HTTP (`1` doc + `15` `_rsc` prefetches + `1` Action POST + `0–1` avatar GET) + asset chunks + `2` WS channels | `/dashboard`, `15` Sidebar routes, `getDashboardDataAction` | Asset KB `UNAVAILABLE` (dev `.next` only) | `STATIC TRACE` |
| **Dashboard filter change** | `1` POST (`getDashboardDataAction`) | `/dashboard` (Next-Action) | `UNAVAILABLE` | `STATIC TRACE` |
| **Daily Entry open** | `4` (`1` SSR/RSC + `3` POST Actions) + `1` WS channel | `getAuthorizedContextAction`, `getAuthorizedNeedleMasterCacheAction`, `getDailyEntrySheetAction` | Sheet ~`2.5–3.8 KB` gz (`HISTORICAL` `2026-11-06`) | `STATIC TRACE` / `HISTORICAL` |
| **Daily Entry sheet switch** | `1` POST (`getDailyEntrySheetAction`) + `1` WS channel swap | `/needle/daily-entry` (Next-Action) | ~`2.5–3.8 KB` gz (`HISTORICAL`) | `STATIC TRACE` / `HISTORICAL` |
| **Digital Display steady state** | `1` GET/min (`60s` poll) + Realtime-triggered GETs + `1` WS channel | `/api/digital-display` | `UNAVAILABLE` | `STATIC TRACE` |
| **Idle protected tab (1 hr)** | `20` POSTs (`/api/auth/heartbeat` every `3m`) + `1` WS (`erp-presence`) | `/api/auth/heartbeat` | Minimal (`~few hundred bytes`/req) | `STATIC TRACE` |

---

## 17. Server-to-Supabase Request Analysis

Because Next.js executes Server Components, Server Actions, and Route Handlers on Vercel/Node, **1 browser HTTP request amplifies into 3 to 95 Supabase HTTP requests**:

```text
1 Browser GET /api/digital-display
   └─► Vercel Middleware (1 auth/v1/user)
         └─► Route Handler (1 auth/v1/user + 2 profiles + 1 floors + 1 role_perms)
               └─► loadDigitalDisplayData (89 domain queries across 15+ tables/pages)
                     = 95 Supabase HTTP Requests (1:95 amplification!)
```

| Browser Request | Next.js Middleware | Handler / Action | Total Server → Supabase Requests | Amplification Factor |
|---|---:|---:|---:|---:|
| `GET <sidebar_prefetch?_rsc>` | `1` (`auth/v1/user`) | `5` (`layout`) | **`6`** (`1` for `/digital-display`) | **6x** |
| `POST /api/auth/heartbeat` | `1` (`auth/v1/user`) | `2` (`getCurrentUser` + `updateLastSeen`) | **`3`** | **3x** |
| `POST getDashboardDataAction` (16 floors) | `1` (`auth/v1/user`) | `87` (`auth/RBAC` + `81` domain + `context`) | **`88`** (`32` at `P=1`) | **88x** |
| `GET /api/digital-display` (16 floors) | `1` (`auth/v1/user`) | `94` (`auth/RBAC` + `89` domain) | **`95`** (`39` at `P=1`) | **95x** |
| `POST getDailyEntrySheetAction` | `1` (`auth/v1/user`) | `10` (`4–5` auth/RBAC + `5` domain) | **`11`** | **11x** |
| `POST getDailyReportAction` (1 floor) | `1` (`auth/v1/user`) | `14` (`4–5` auth/RBAC + `9` domain) | **`15`** | **15x** |
| `POST getMonthlyReportAction` (1 floor) | `1` (`auth/v1/user`) | `11`–`12` (`4–5` auth/RBAC + `7–8` domain) | **`12`–`13`** | **12–13x** |

---

## 18. Application Scenario Measurements

*(Note: All Supabase request counts below are `CALCULATED` from `STATIC TRACE` + `MEASURED` live DB counts for a full-permission all-16-floor user unless noted. Runtime load durations and exact transfer bytes are `UNAVAILABLE` because synthetic production tests are prohibited.)*

| Scenario | Browser Reqs | Supabase Reqs (`P=1` / Live DB) | Loading Time / Bytes | Evidence Classification |
|---|---:|---:|---|---|
| **Cold application startup (`/login` → `/dashboard`)** | `~18` + chunks | `144` / **`192`** (`12` login+SSR + `180` cold Dash; `+8` w/ thumb) | `UNAVAILABLE` | `CALCULATED` |
| **Warm application startup (`/dashboard` cached)** | `2` (`doc` + `Action`) | `39` / **`95`** (`7` SSR + `88` `getDashboardDataAction`) | `UNAVAILABLE` | `CALCULATED` |
| **Login activity (`loginAction` → `/dashboard` SSR)** | `1` POST + `1` GET | **`12`** (`2` MW + `2` `getCurrentUser` + `4` `profiles` + `2` `floors` + `1` `role_perms` + `1` `audit`) | `UNAVAILABLE` | `CALCULATED` |
| **Dashboard load (`getDashboardDataAction`, 16 floors)** | `1` POST | `32` / **`88`** | `UNAVAILABLE` | `CALCULATED` |
| **Dashboard filter change (single floor vs all floors)** | `1` POST | **`32`–`38`** (1 floor) / **`88`** (all floors) | `UNAVAILABLE` | `CALCULATED` |
| **Sidebar navigation (warm vs cold to Daily Entry)** | `1` RSC + mount | `36` (Daily Entry) / `15` (Daily Report) / `12` (Monthly) | `UNAVAILABLE` | `CALCULATED` |
| **Regular / New / Idle Needle Daily Entry (initial load)** | `4` (`1` RSC + `3` Actions) | **`42`** (`6` layout + `6` `Context` + `12` `MasterCache` + `11` `Sheet` + page/dup auth; `36` for 3 actions) | `UNAVAILABLE` | `CALCULATED` |
| **Regular / New / Idle Needle Daily Entry (warm return)** | `1` RSC + `3` Actions | **`36`** (`3` mount actions still re-run unconditionally!) | `UNAVAILABLE` | `CALCULATED` |
| **Date / Floor / Category selection (Daily Entry)** | `1` POST (`Sheet`) | **`11`** (`12+` if floor exceeds `500` assignments) | `UNAVAILABLE` | `CALCULATED` |
| **Daily Report (initial load + date switch, 1 floor)** | `1` RSC + `1` POST | **`22`** initial (`7` SSR + `15` Action) / **`15`** switch | `UNAVAILABLE` | `CALCULATED` |
| **Monthly Report (initial load + month switch, 1 floor)** | `1` RSC + `1` POST | **`19`–`20`** initial / **`12`–`13`** switch | `UNAVAILABLE` | `CALCULATED` |
| **Report Studio (`/report-studio/regular` + export)** | `1` RSC + `1` Action/API | **`11`** SSR + **`36`–`66`** (`getDailyStockReportDataAction` / `Closing Stock`) | `UNAVAILABLE` | `CALCULATED` |
| **Employee Management (`/administration/employees`)** | `1` GET | **`11`** (`6` layout + `1` `floors/desig/roles`×3 + `1` `profiles` + `1` `tokens`) | `UNAVAILABLE` | `CALCULATED` |
| **Organogram (`/organogram`)** | `1` GET + `<=23` images | **`9`** (`6` layout + `3` `loadOrganogramData`) + avatar GETs (`8` per uncached image) | `UNAVAILABLE` | `CALCULATED` |
| **System Settings (`/administration/system-settings`)** | `1` GET | **`11`** (`6` layout + `1` settings + `3` org + `1` display settings) | `UNAVAILABLE` | `CALCULATED` |
| **Digital Display (`/digital-display`, per refresh)** | `1` GET | `39` / **`95`** | `UNAVAILABLE` | `CALCULATED` |
| **Idle foreground tab (1 hr, non-Dashboard/non-TV)** | `20` POSTs | **`60`/hr** (`20 × 3` heartbeats) + `1` WS | `UNAVAILABLE` | `CALCULATED` |
| **Idle background tab (1 hr)** | `20` POSTs | **`60`/hr** (`PresenceProvider` lacks `visibilityState` guard!) | `UNAVAILABLE` | `CALCULATED` |
| **Window focus / visibility return** | `0`–`1` Action | **`7`** on Dashboard (`getDashboardFacilityKpisAction`); `0`–`10+` on Daily Entry if pending queue | `UNAVAILABLE` | `CALCULATED` |
| **Multiple open tabs (same user, `N` tabs)** | `N × 20`/hr | **`N × 60`/hr** heartbeats + `N ×` independent Realtime listeners | `UNAVAILABLE` | `CALCULATED` |
| **Network reconnection (Daily Entry)** | `2`–`4` POSTs | **`22+`** (`handleOnline` + `onReconnect` double `Sheet`, + `MasterCache`, + `batchSync`) | `UNAVAILABLE` | `CALCULATED` |
| **Daily Entry save (`batchSyncDailyEntryAction`)** | `1` POST | **`~10–14+`** (auth `6` + sheet + tx select/upsert + recalculation `5` + `5x revalidatePath`) | `UNAVAILABLE` | `STATIC TRACE` |
| **Transfer create / edit / delete** | `1` POST | **`~10–14`** (auth + RPC + audit + `6x–11x revalidatePath`) + `reconcile` (**`404` on `SUSP-004`!**) | `UNAVAILABLE` | `STATIC TRACE` |
| **Employee or role modification** | `1` POST | **`~8–12`** + `router.refresh()` (**churns `PresenceProvider` WS!**) | `UNAVAILABLE` | `STATIC TRACE` |

---

## 19. Idle and Background Activity

| Tab State / Module | 5 min | 15 min | 30 min | 1 hour | Runs Hidden? | Multi-Tab Behavior |
|---|---:|---:|---:|---:|---|---|
| **Generic Protected Tab (Idle)** | `3`–`6` req | `15` req | `30` req | **`60` req** (`20` heartbeats × `3`) | **Yes** (`setInterval` unguarded) | Multiplies `× N` tabs |
| **Dashboard Open (Idle, no tx)** | `3`–`6` req | `15` req | `30` req | **`60` req** + `7` on every tab switch | **Yes** (heartbeat); `visibilitychange` on focus | Multiplies `× N` tabs |
| **Dashboard Open (Active factory shift, ~10–20 tx bursts/hr)** | `~91` req | `~279` req | `~558` req | **`~940`–`1,820` req** (`10–20 × 88` + `60`) | **Yes** (`postgres_changes` unfiltered) | Every tab reloads independently |
| **Daily Entry Open (Idle, clean queue)** | `3`–`6` req | `15` req | `30` req | **`60` req** (`retryInterval` skips if queue empty) | Heartbeat **Yes**; retry **No** | Incremental RT patches (`0` HTTP on normal edits) |
| **Daily Entry Open (Stuck `'failed'` op)** | `~105` req | `~315` req | `~630` req | **`~1,260` req** (`120 × ~10` + `60`) | Only when visible & online | Multiplies per affected sheet |
| **Digital Display TV (Off-Shift, Polling Only)** | `475` req | `1,425` req | `2,850` req | **`5,700` req** (`60 × 95`) | N/A (always foreground) | Multiplies `× N` TVs |

---

## 20. Realtime Resource Consumption

| Consumer / Channel | File & Line | Filter Scope | Channels / Tab | Events Listened | Triggers HTTP Refetch? | Traffic & Churn Assessment |
|---|---|---|---|---|---|---|
| **`erp-presence`** | [`src/lib/presence/index.ts:19`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/presence/index.ts#L19) | Global presence key `user.id` | `1` | `presence: sync` | **No** (state only) | **Churns** on every layout re-render (`[user]` dep in `PresenceProvider`) |
| **`daily-entry:{floor}:{cat}:{date}`** | [`use-daily-entry-realtime.ts:113`](file:///e:/PROJECT/htdocs/mcdERP/src/components/needle/daily-entry/use-daily-entry-realtime.ts#L113) | `floor_id=eq.${floorId}` | `1` (active sheet) | Active tx table, `bnr`, `daily_sheets` | **Minimal** (in-memory patches; HTTP only on `TRANSFER_*` fallback or `onReconnect`) | Well-scoped; note `USING (true)` RLS on tx tables |
| **`dashboard-realtime-{ts}`** | [`use-dashboard-realtime.ts:64`](file:///e:/PROJECT/htdocs/mcdERP/src/components/dashboard/use-dashboard-realtime.ts#L64) | **None (unfiltered)** | `1` | `running`, `new`, `idle`, `bnr`, `system_settings` | **YES (`88` reqs/3s debounce)** on *any* tx anywhere | High server amplification; settings triggers `7`-req KPI refresh |
| **`digital-display-{uid}`** | [`use-digital-display-realtime.ts:79`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/use-digital-display-realtime.ts#L79) | **None (unfiltered)** | `1` | `running`, `new`, `idle`, `bnr`, `system_settings`, **`profiles`**, `roles`, `designations` | **YES (`95` reqs/refresh)** on any tx, settings, or own `profiles` heartbeat | **Severe** (`profiles` restricted to own row by RLS; `onOrganogramChange` reloads full display!) |

All 4 channels share the singleton `_client` WebSocket (`1` WebSocket per browser tab) via [`src/lib/supabase/client.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/supabase/client.ts). Live peak concurrent connections, protocol heartbeats vs Postgres WAL CDC message counts are `UNAVAILABLE`.

---

## 21. Network Bandwidth Baseline

| Asset / Payload | Measured / Historical Size | Evidence Classification | Notes |
|---|---|---|---|
| **Static Brand Logo (`public/logo.webp`)** | `15,186` bytes (`14.8 KB`) | `MEASURED` | Used on login, sidebar, header, TV |
| **Root Hero Image (`gms_factory_hero.webp`)** | `198,586` bytes (`193.9 KB`) | `MEASURED` | File in root (not served from `public/`) |
| **Avatar Thumbnail (`128x128` WebP)** | `10–30 KB` target (`<= 50 KB` cap) | `STATIC TRACE` | `immutable` 1yr cache when `?v=` matches; `21/23` profiles lack thumbnail (`null` -> `0 KB`) |
| **Cold App JS/CSS Bundle (Pre-Digital-Display)** | `125 KB – 295 KB` gzipped | `HISTORICAL` (`2026-11-06`) | Current production `next build` bundle `UNAVAILABLE` (local `.next` is `next dev` Turbopack) |
| **Warm In-App RSC Navigation** | `2 – 12 KB` | `HISTORICAL` (`2026-11-06`) | Warm cache |
| **Daily Entry Sheet Action Payload** | `2.5 – 3.8 KB` gz (`23.5 KB` raw) | `HISTORICAL` (`2026-11-06`) | Scales linearly with assigned items per floor |
| **30-Day Offline Stock Sync Payload** | `13 – 28 KB` gz (`454 KB` raw) | `HISTORICAL` (`2026-11-06`) | Only on transfer reconcile (currently hits `404` on `SUSP-004`) |

---

## 22. Low-Bandwidth Performance at 10–20 KBps

**Target Requirement:** Reliable Daily Entry operation at **10–20 KBps** (`~80–160 kbps`).

| Bandwidth Profile | Download / Upload | Theoretical Time for `150 KB` Cold Bundle (`HISTORICAL`) | Theoretical Time for `295 KB` Heavy Bundle (`HISTORICAL`) | Current Production Readiness |
|---|---|---:|---:|---|
| **Extremely slow** | `5 KBps` (`40 kbps`) | `30.0 s` | `59.0 s` | **Unverified / Severe Prefetch Congestion** |
| **Minimum target** | `10 KBps` (`80 kbps`) | `15.0 s` | `29.5 s` | **Unverified** — `15` concurrent Sidebar `?_rsc=` prefetches + `3` mount Actions + `15 KB` logo compete for `10 KBps` pipe! |
| **Preferred minimum** | `20 KBps` (`160 kbps`) | `7.5 s` | `14.8 s` | **Unverified** — still severely impacted by `15` parallel prefetches |
| **Low speed** | `50 KBps` (`400 kbps`) | `3.0 s` | `5.9 s` | `UNAVAILABLE` (live measurement not run) |
| **Moderate** | `100 KBps` (`800 kbps`) | `1.5 s` | `3.0 s` | `UNAVAILABLE` |
| **Fast** | `1 MBps` (`8 Mbps`) | `0.15 s` | `0.30 s` | `UNAVAILABLE` |
| **Unrestricted** | Line rate | `< 0.1 s` | `< 0.2 s` | `UNAVAILABLE` |

**Explicit Compliance Statement:** **Daily Entry is NOT verified to support 10–20 KBps links.** Live slow-network testing was prohibited against production, and static traces show `15` parallel sidebar `?_rsc=` prefetches plus `3` redundant Daily Entry mount Server Actions will saturate a `10–20 KBps` (`80–160 kbps`) link and risk request timeouts before the sheet becomes usable.

---

## 23. Current Local Storage and IndexedDB Baseline

Inspected [`src/lib/offline/daily-entry-db.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts) and verified `src/`:

- **IndexedDB Database Verified:** `DB_NAME = 'mcd_erp_daily_entry_v1'`, `DB_VERSION = 5`, **`12` object stores** (`drafts`, `pending_queue`, `normal_master_cache`, `idle_master_cache`, `floor_assignments_cache`, `sheet_snapshots_cache`, `master_cache_meta`, `stock_baselines_cache`, `stock_movements_cache`, `daily_sheet_headers_cache`, `stock_cache_coverage`, `daily_stock_snapshots`).
- **PWA / Service Worker Status (`STATIC TRACE`):** Zero service worker registration (`navigator.serviceWorker`), zero `manifest.json`/`manifest.webmanifest`, zero `CacheStorage` (`caches.open`) usage, and zero Web Workers exist in `src/` or `public/`.

| Storage Mechanism | Existing Usage | Est. Size | Data Type | User Scope | Persistence | Evidence |
|---|---|---|---|---|---|---|
| **IndexedDB (`mcd_erp_daily_entry_v1` v5)** | Active in `DailyEntryShell` (`12` stores) | `UNAVAILABLE` *(~0.5–3 MB est.)* | Drafts, `pending_queue`, master items, assignments, snapshots, baselines, movements | Keyed by `userId` (`sheet_key`, `master_cache_meta`) | Best-effort (not `persist()`ed) | [`daily-entry-db.ts:20-35`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/offline/daily-entry-db.ts#L20-L35) |
| **Browser Cache Storage** | None (`0` SW caches) | `0 MB` | None | N/A | N/A | `STATIC TRACE` |
| **Browser HTTP Cache** | Only `/api/employees/[id]/avatar?v=...` (`immutable`, `1yr`) + `_next/static` | `UNAVAILABLE` | Thumbnails/portraits & static JS/CSS | Private per browser | Browser HTTP eviction | [`avatar/route.ts:388`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts#L388) |
| **Local / Session Storage** | Supabase Auth session tokens (cookies via `@supabase/ssr`) | `< 10 KB` | Auth JWT & refresh cookies | Per browser origin | Cookie expiry | [`server.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/supabase/server.ts) |
| **Service Worker / Manifest** | None | `0 MB` | None | N/A | None | `STATIC TRACE` |

*(Actual browser origin `navigator.storage.estimate()` / `persisted()` values are `UNAVAILABLE` without an isolated authenticated browser session.)*

---

## 24. Local Device Resource Utilization

Runtime browser memory (`JS heap`), CPU%, main-thread long tasks, and real-device low-end Android benchmarks are **`UNAVAILABLE`** (no live production browser profiling performed). Static architectural observations:
- **Client-side Heavy Workloads Identified (`STATIC TRACE`):**
  - `DailyReportClient` / `MonthlyReportClient` / `RegularReportClient` bundle `jspdf` + `jspdf-autotable` client-side for PDF generation.
  - `DashboardClient` mounts multiple `recharts` (`3.10.1`) SVG charts (`FloorReceiveDeliveryChart`, `ReceiveDeliveryPieChart`, `FloorStockChart`, `MonthlyStockChart`, `MonthlyMovementComboChart`, `TotalMonthlyStockChart`, `StockDistributionChart`, `StockRadialChart`).
  - `DigitalDisplay` (`DisplayRotation`) runs a `1`-second React state countdown timer (`DisplayRotation.tsx:136`) plus `1`-second `DisplayHeader` clock + periodic full `setPayload` re-renders across TV devices.
  - `DailyEntryShell` executes IndexedDB reads/writes on every cell edit and sync drain (`daily-entry-db.ts`).

---

## 25. Cold and Warm Cache Comparison

| Cache Scenario | Network / Supabase Requests | Locally Available Data | Server-Fetched Data | Cache Hits / Misses | Evidence |
|---|---|---|---|---|---|
| **1. First-time cold access (`/dashboard`)** | `180`–`188` Supabase reqs | None | All JS/CSS, all `15` prefetches, auth/RBAC, full Dashboard | `0%` hit | `CALCULATED` |
| **2. Returning user (warm HTTP assets, new session)** | `180`–`188` Supabase reqs | Static JS/CSS, `?v=` avatar | All RSC prefetches + auth/RBAC + Dashboard | Assets hit; Data/RSC `0%` hit | `CALCULATED` |
| **3. Warm browser + warm Next Router Cache (<30s)** | `0`–`1` HTTP; `88` if Dashboard re-mounts | Static assets + RSC payload (30s) | `getDashboardDataAction` re-runs on mount (`RENDER-003`) | Assets+RSC hit; Action miss | `STATIC TRACE` |
| **4. Existing IDB master cache (online Daily Entry)** | **`36` Supabase reqs** | Renders IDB snapshot first (`loadSheetData:575`) | **Still calls all `3` mount Actions unconditionally!** | IDB read + **100% network re-fetch** | `STATIC TRACE` |
| **5. Existing IDB sheet snapshot (offline Daily Entry)** | `0` Supabase reqs | Master items, assignments, drafts, snapshots | None (`navigator.onLine === false`) | IDB `100%` hit (if cached) | `STATIC TRACE` |
| **6. Existing authenticated session (idle tab)** | `60` req/hr (`3m` heartbeat) | Presence WS state | `auth/v1/user` (`2x`) + `profiles` (`1x`) every `3m` | Zero auth cache | `STATIC TRACE` |
| **7. Expired cache / Hard reload** | Same as Scenario 1 (`180`–`188`) | IDB drafts/queue preserved | Full re-download | Assets miss | `STATIC TRACE` |

---

## 26. Actual Log Ingestion Analysis

- **Actual Monthly / Daily Log Ingestion (GB / MB) & Service Breakdown:** **`UNAVAILABLE`** (requires Supabase Dashboard Billing/Usage and Log Explorer).
- **Verification of Previous Audit's `1.5 KB/request` Modeling Assumption (`ESTIMATED`):**
  - The previous audit assumed `~1.5 KB` total Logflare ingestion per API request (`4,390,568 × 1.5 KB = 6.59 GB/month`).
  - **Architectural Critique:** Each Next.js → Supabase HTTP call hits **API Gateway** (`cloudflare` edge log) **AND** the target backend service (**Auth `GoTrue`** or **PostgREST** + optional **Postgres** query log), while Realtime WebSockets emit **Realtime** connection/event logs independently of HTTP requests. Thus the true billable ingestion multiplier per HTTP request may differ from `1.5 KB` (e.g., `1.0–3.0 KB+` combined across Gateway + service logs).
  - **Illustrative Sensitivity Range (using Model A `156,432` req/day × `26` workdays = `4.07M` req/month, `ESTIMATED`):**
    - Conservative (`1.0 KB/req`): `~4.07 GB/month` (`~156 MB/day` workdays)
    - Expected (`1.5 KB/req` assumption): `~6.10 GB/month` (`~235 MB/day` workdays)
    - High (`2.5 KB/req` incl. Auth/PostgREST/Realtime): `~10.17 GB/month` (`~391 MB/day` workdays)
  - All three scenarios far exceed a `1 GB/month` (`~33 MB/day`) Free Plan ceiling if TVs run `12h/day` at `60s` polling with `95` queries/refresh.

---

## 27. Operational Workload Verification

| Workload Factor | Previous Assumption | Actual Observation / Live DB Evidence | Difference / Status | Evidence |
|---|---:|---|---|---|
| **Active ERP users (total / daily)** | `8` concurrent / day | `25` profiles (`23` active in last 7d; **`7` active by 10:28 AM on Dec 15**) | `7` early-morning users observed (`~8` plausible; shift peak unverified) | `MEASURED` (`HEAD` `last_seen_at`) |
| **Working hours / user / day** | `8` h | `UNAVAILABLE` | Retained as scenario assumption | `UNAVAILABLE` |
| **Active Dashboard tabs** | `2` tabs | `UNAVAILABLE` | Retained as scenario assumption | `UNAVAILABLE` |
| **Active Digital Display TVs** | `2` TVs | `UNAVAILABLE` (`digital_display.enabled=true` confirmed) | Retained as scenario assumption | `MEASURED` (enabled) / `UNAVAILABLE` (count) |
| **Digital Display operating hours** | `12` h/day | `UNAVAILABLE` (`refresh_interval=60` confirmed) | Retained as scenario assumption | `MEASURED` (60s) / `UNAVAILABLE` (hours) |
| **Daily Entry batch saves / day** | `200` / day | `~260` new tx rows/day avg in Dec (`3,630` across 14 days); `36` sheets on Dec 14 | Consistent with `~150–250` saves/day | `MEASURED` (DB row rate) |
| **Daily Entry page opens / day** | `40` / day | `UNAVAILABLE` | Retained as scenario assumption | `UNAVAILABLE` |
| **Floor / date switches / day** | `80` / day | `36` daily sheets active on Dec 14 across `16` floors | Plausible (`~2.2` switches/sheet) | `MEASURED` (36 sheets) |
| **Report views / day** | `30` / day | `UNAVAILABLE` | Retained as scenario assumption | `UNAVAILABLE` |
| **Working days / month** | `26` days | `UNAVAILABLE` (Dec 1–15 has `407` sheets / `243` BNR) | Retained as scenario assumption | `UNAVAILABLE` |

---

## 28. Corrections to Previous Audit Estimates

| Previous Audit Metric | Previous Value | Recalculated / Corrected Value | Explanation | Evidence |
|---|---:|---:|---|---|
| **Source / Migration File Counts** | `220` TS/TSX, `44` SQL | **`207`** TS/TSX, **`32`** migrations (`41` total SQL) | Direct filesystem count (`node_modules` excluded) | `MEASURED` |
| **Pagination Factor `P` (Tx Tables)** | `P = 1` (`<=499` rows), `P = 3` (`~1,200`) | **`P_run = 15`** (`7,229`), **`P_new = 5`** (`2,302`), **`P_idle = 1`** (`349`), **`P_assign = 2`** (`643`) | Live DB `HEAD` `count=exact` at `pageSize=500` | `MEASURED` + `CALCULATED` |
| **Digital Display Single Refresh** | `39` (`P=1`) / `79` (`P=3`) | **`95` requests** (`16` floors, `showOrganogram=true`) | `3×15 + 1` running + `3×5 + 1` new + `2×2` normal_assign | `CALCULATED` |
| **Dashboard Warm Load (`16` floors)** | `32` (`P=1`) / `66` (`P=3`) | **`88` requests** (all floors) / `~32–38` (1 floor) | `3×15` running + `3×5` new + `2×2` normal_assign | `CALCULATED` |
| **Cold `/dashboard` Load (`16` floors)** | `132` (`P=1`) / `166` (`P=3`) | **`180` requests** (`188` w/ avatar thumbnail) | `21/23` users have `avatar_thumbnail_path = NULL` (no avatar GET) + `88` Dash | `CALCULATED` |
| **TV Heartbeat Amplification (`REALTIME-001`)** | `~120–140/hr/TV` from `8` users (`4,000` TV GETs/day) | **`0/hr` cross-user** on dedicated TV; `20/hr` only if TV shares user tab (`1,500`–`1,820` TV GETs/day) | `profiles` RLS (`auth.uid() = id`) blocks other users' `profiles` CDC events | `STATIC TRACE` |
| **Total Daily API Requests (w/ 2 TVs)** | `168,868 / day` | **`156,432 / day` (Model A)** / **`186,832 / day` (Model B)** | Fewer TV refreshes (`1,500`–`1,820` vs `4,000`) offset by `95` req/refresh (vs `39`) | `CALCULATED` |
| **Total Monthly Requests (`26` days)** | `4,390,568 / mo` | **`4,067,232 / mo` (Model A)** / **`4,857,632 / mo` (Model B)** | `26 ×` recalculated daily totals (`UNAVAILABLE` live logs) | `CALCULATED` |
| **`SUSP-004` Legacy Assignment Tables** | Suspected mismatch | **Confirmed `404` missing tables** (`needle_floor_assignments`, `needle_idle_floor_assignments`) | Live PostgREST `HEAD` returned `404` | `MEASURED` |
| **`SUSP-005` Missing Thumbnails** | Suspected unbackfilled profiles | **`21` of `23` active profiles** missing `avatar_thumbnail_path` | Live DB `HEAD` `count=exact` | `MEASURED` |
| **JWT Signing Key Algorithm** | Unknown (Phase 7 migration) | **`ES256` (`P-256`) already live** on JWKS | `GET /auth/v1/.well-known/jwks.json` returned `ES256` JWK | `MEASURED` |

*(Note: Arithmetic check of the previous audit's own Section 24.2 table confirmed internal consistency at `P=1`: `14,760 + 4,736 + 12,040 + 17,218 + 16,874 + 16,324 + 16,324 + 4,488 + 8,436 + 20,384 + 37,284 = 168,868`, `× 26 = 4,390,568`, `168,868 - 12,868 = 156,000 = 4,000 × 39`.)*

---

## 29. Master Baseline Metrics

| Metric ID | Metric | Current Baseline | Unit | Evidence Class | Measurement Method | Future Comparison Target |
|---|---|---:|---|---|---|---|
| **BL-001** | Total Supabase API requests per day | `156,432` *(Model A)* / `186,832` *(Model B)* (`UNAVAILABLE` live) | requests | `CALCULATED` / `UNAVAILABLE` | Live Log Explorer 24h weekday sum | `<= 8,000`–`12,000` (after optimization) |
| **BL-002** | Total API requests per billing period | `4,067,232` *(Model A)* (`UNAVAILABLE` live) | requests | `CALCULATED` / `UNAVAILABLE` | Live Log Explorer billing sum | `<= 250,000`–`350,000` |
| **BL-003** | Log ingestion per day | `UNAVAILABLE` *(est. `~156`–`391` workday MB)* | MB | `UNAVAILABLE` / `ESTIMATED` | Billing / Usage 24h delta | `<= 20` MB/day (`< 33 MB` ceiling) |
| **BL-004** | Log ingestion per billing period | `UNAVAILABLE` *(est. `~4.1`–`10.2` GB)* | GB | `UNAVAILABLE` / `ESTIMATED` | Billing / Usage monthly total | `< 0.50` GB/month |
| **BL-005** | Cold Dashboard load (`16` floors) | `180` *(no thumb)* / `188` *(w/ thumb)* | requests | `CALCULATED` | HTTP interceptor on `next start` | `<= 6`–`8` requests |
| **BL-006** | Warm Dashboard load (`16` floors) | `88` *(all floors)* / `~32`–`38` *(1 floor)* | requests | `CALCULATED` | HTTP interceptor on `next start` | `<= 1`–`8` requests |
| **BL-007** | Daily Entry initial load | `36` *(3 mount actions)* / `42` *(w/ SSR)* | requests | `CALCULATED` | HTTP interceptor (`next start`) | `<= 6`–`8` requests |
| **BL-008** | Daily Entry sheet switch | `11` | requests | `CALCULATED` | HTTP interceptor (`next start`) | `<= 4`–`6` requests |
| **BL-009** | Daily Report load (1 floor) | `15` *(switch)* / `22` *(initial)* | requests | `CALCULATED` | HTTP interceptor (`next start`) | `<= 5`–`7` requests |
| **BL-010** | Monthly Report load (1 floor) | `12`–`13` *(switch)* / `19`–`20` *(initial)* | requests | `CALCULATED` | HTTP interceptor (`next start`) | `<= 4`–`6` requests |
| **BL-011** | Digital Display refresh (`16` floors) | `95` | requests | `CALCULATED` | Server HTTP counter on `/api/digital-display` | `<= 10`–`14` requests |
| **BL-012** | Digital Display requests per hour | `5,700` *(poll only)* / `~7,838` *(shared user)* | requests | `CALCULATED` / `ESTIMATED` | `60 × BL-011` + RT reloads | `<= 100`–`180` requests/hr |
| **BL-013** | Idle foreground requests per hour | `60` *(generic)* | requests | `CALCULATED` | 60m idle tab observation | `<= 4`–`8` requests/hr |
| **BL-014** | Idle background requests per hour | `60` *(un-gated 3m heartbeat)* | requests | `CALCULATED` | 60m hidden tab observation | `0` requests/hr |
| **BL-015** | Authentication requests per day | `7,072` *(Model A)* (`UNAVAILABLE` live) | requests | `CALCULATED` / `UNAVAILABLE` | Log Explorer `auth/v1/*` | `<= 500`–`900` requests/day |
| **BL-016** | Profile requests per day | `7,692` *(Model A)* (`UNAVAILABLE` live) | requests | `CALCULATED` / `UNAVAILABLE` | Log Explorer `rest/v1/profiles` | `<= 700`–`1,100` requests/day |
| **BL-017** | Role permission requests per day | `2,248` *(Model A)* (`UNAVAILABLE` live) | requests | `CALCULATED` / `UNAVAILABLE` | Log Explorer `role_permissions` + `permissions` | `<= 100`–`300` requests/day |
| **BL-018** | Realtime peak connections | `UNAVAILABLE` *(est. `~10`–`14`)* | connections | `UNAVAILABLE` / `ESTIMATED` | Supabase Realtime Usage chart | `<= 30` (well below `200` cap) |
| **BL-019** | Realtime messages per day | `UNAVAILABLE` | messages | `UNAVAILABLE` | Supabase Realtime Usage chart | `-70%+` via dropping `profiles` CDC |
| **BL-020** | Cold application transfer | `UNAVAILABLE` *(`125–295 KB` gz `HISTORICAL`)* | KB | `UNAVAILABLE` / `HISTORICAL` | DevTools / Playwright HAR (`next start`) | `< 150 KB` critical path |
| **BL-021** | Warm application transfer | `UNAVAILABLE` *(`2–12 KB` RSC `HISTORICAL`)* | KB | `UNAVAILABLE` / `HISTORICAL` | DevTools / Playwright HAR (`next start`) | `< 5 KB` (SW precache) |
| **BL-022** | Daily Entry usability at 10 KBps | `UNAVAILABLE` | seconds | `UNAVAILABLE` | Isolated `10 KBps` throttled test | `<= 3–5 s` (PWA warm) / `<= 15 s` (cold) |
| **BL-023** | Daily Entry usability at 20 KBps | `UNAVAILABLE` | seconds | `UNAVAILABLE` | Isolated `20 KBps` throttled test | `<= 2–3 s` (PWA warm) / `<= 8 s` (cold) |
| **BL-024** | IndexedDB storage consumption | `UNAVAILABLE` *(`12` stores `mcd_erp_daily_entry_v1` v5)* | MB | `UNAVAILABLE` / `STATIC TRACE` | `navigator.storage.estimate()` | Track growth under PWA offline |
| **BL-025** | Application asset cache consumption | `0` *(no Service Worker)* | MB | `STATIC TRACE` | `caches.keys()` / SW audit | `~1–3 MB` (precached app shell) |
| **BL-026** | Total browser-origin storage consumption | `UNAVAILABLE` | MB | `UNAVAILABLE` | `navigator.storage.estimate()` | Track quota & `persisted()` |
| **BL-027** | Pending synchronization queue size | `UNAVAILABLE` *(0 idle, coalesced per cell)* | operations | `UNAVAILABLE` / `STATIC TRACE` | IDB `pending_queue` count | `0` steady-state |
| **BL-028** | Browser memory usage | `UNAVAILABLE` | MB | `UNAVAILABLE` | Chrome Task Manager / `measureUserAgentSpecificMemory()` | No growth over 8h shift |
| **BL-029** | Daily Entry synchronization latency | `UNAVAILABLE` *(`800ms` debounce + 1 POST)* | seconds | `UNAVAILABLE` / `STATIC TRACE` | Client edit-to-ACK timestamp | `<= 2 s` at `>= 20 KBps` |
| **BL-030** | Cross-device data propagation latency | `UNAVAILABLE` *(floor-filtered WS)* | seconds | `UNAVAILABLE` / `STATIC TRACE` | Op1 save → Op2 RT patch | `<= 2–3 s` |

---

## 30. Reproducible Future Measurement Protocol

Every future optimization phase (`Phase 1..N` and `PWA`) must be measured against this standardized procedure to prevent workload drift from distorting comparisons:

1. **Controlled Metadata Snapshot (Before & After):** Record Git branch & commit SHA, Vercel deployment ID, Next.js/Supabase SDK versions, exact row counts (`HEAD` `count=exact`) for `needle_*_transactions` (`P_run`, `P_new`, `P_idle`), `normal_needle_floor_assignments`, `profiles`, `floors`, browser version, device spec, user role (`Site Admin` vs single-floor operator), and cache state (`Cold` disposable profile vs `Warm` IDB/SW).
2. **Two-Layer Request Counting (Staging `next build && next start`):**
   - **Browser Layer:** Playwright HAR / `page.on('request')` capturing HTTP requests, byte transfer (`encodedDataLength`), WebSocket frames, and LCP/TTI across `3` runs (report median) at `Unrestricted`, `20 KBps` (`160 kbps`), and `10 KBps` (`80 kbps`, `300 ms` RTT).
   - **Server-to-Supabase Layer:** Instrument `globalThis.fetch` in an isolated staging test run to count outbound HTTP calls to `*.supabase.co` grouped by `(method, pathname, query_filter)`.
3. **Production Telemetry Normalization:** Compare matching `24h` weekday shifts (`08:00–20:00 Asia/Dhaka`) with active TV count and active user count recorded; normalize per-TV-hour and per-active-user-hour rates.
4. **Standard Formulas:**
   - $\text{Request reduction (\%)} = \frac{\text{Baseline requests} - \text{New requests}}{\text{Baseline requests}} \times 100$
   - $\text{Bandwidth reduction (\%)} = \frac{\text{Baseline bytes} - \text{New bytes}}{\text{Baseline bytes}} \times 100$
   - $\text{Log ingestion reduction (\%)} = \frac{\text{Baseline ingestion} - \text{New ingestion}}{\text{Baseline ingestion}} \times 100$
   - $\text{Loading time improvement (\%)} = \frac{\text{Baseline time} - \text{New time}}{\text{Baseline time}} \times 100$
   - *(Where baseline is `0` or `UNAVAILABLE`, report absolute delta only.)*

---

## 31. Evidence-Based Optimization Priorities

*(Ranked strictly on verified impact; **NO implementation authorized in Phase 0**. Security-sensitive items require separate review & explicit approval.)*

| Priority | Target Optimization | Current Impact | Evidence Strength | Est. Request / Log Reduction | Bandwidth Impact | Complexity / Risk | Security / Consistency Notes & Dependencies |
|---:|---|---|---|---|---|---|---|
| **1 (P0)** | **Single-Pass Dashboard & Display Pipeline + `singleflight` (`API-002`)** | **`95` calls/TV** & **`88` calls/Dash** (`70%+` of modeled traffic!) | **High** (`MEASURED` row counts + `STATIC TRACE`) | **~68%–80%** per refresh (`95` → `~18–24`, or `<=5` w/ cache) | High (cuts redundant TV payloads) | Med / Med | Preserve strict `(floorScope, catScope)` isolation; verify numeric JSON parity |
| **2 (P0)** | **TV Polling Gate + Organogram Decoupling + `profiles` RT Cleanup (`POLL-001` / `REALTIME-001`)** | `60/hr/TV` unconditional poll (`136.8k/day`) + full reload on organogram/`profiles` | **High** (`MEASURED` `60s` config + `STATIC TRACE`) | **~85%–90%** of TV refresh frequency (`60/hr` → `6/hr` healthy WS) | Very High (TV idle) | Low / Low | Keep `60s` fallback when WS disconnected; `ALTER PUBLICATION` needs DB review |
| **3 (P0)** | **Sidebar `prefetch={false}` (`API-001`)** | `85` burst calls on cold `/dashboard` | **High** (`STATIC TRACE`) | **-94%** cold startup bursts | High on **`10–20 KBps`** links! | Trivial / Very Low | Zero security risk; immediate PWA & slow-link win |
| **4 (P1)** | **Auth & Profile Intra-Request + Boundary Deduplication (`AUTH-001`, `RBAC-001`)** | `2x` `auth/v1/user` + `2x` `profiles` per HTTP request | **High** (`STATIC TRACE` + `MEASURED` `ES256` JWKS) | **-50%** `auth/v1/user` & `profiles` auth reads (up to `-90%` w/ `getClaims()`) | Low | Med / **High** | **Separate Security Review Required:** `getClaims()`, HMAC handoff, `account_state` check |
| **5 (P1)** | **Tagged Server Reference Cache (`CACHE-001`)** | `floors`, `system_settings`, `items`, `role_permissions` uncached | **High** (`STATIC TRACE`) | **-85%–95%** reference table queries | Low | Med / Med | Filter `floors` per actor *after* cache lookup; invalidate on mutations |
| **6 (P1)** | **Daily Entry SSR Hydration, IDB TTL & Reconnect Mutex (`API-003`, `RENDER-002`, `SYNC-001`)** | `36` mount calls + double reconnect + `30s` unbounded retry | **High** (`STATIC TRACE`) | **-70%–80%** Daily Entry mount calls | High on **`10–20 KBps`** + offline PWA | Low-Med / Med | Preserve IDB queue & conflict isolation; fix `SUSP-004` separately |
| **7 (P1)** | **Presence `[user?.id]` Stability & `15m` Visible Heartbeat (`CLIENT-001`, `POLL-001`)** | `60` req/hr/tab idle + WS churn | **High** (`STATIC TRACE`) | **-85%–93%** idle protected tab calls | Low | Low / Low | Preserves `user.id` switch handling |
| **8 (P2)** | **Dashboard Scoped Realtime & SSR Initial Payload (`REALTIME-002`, `RENDER-003/004`, `API-004/005`)** | Unfiltered Dash RT + duplicate Daily Report queries + `revalidatePath` | **High** (`STATIC TRACE`) | Eliminates multi-tab Dash storms & extra round-trips | Moderate | Low-Med / Low | Keep floor isolation |
| **9 (P2/3)** | **Latent `1,000`-Row Sheet Pagination & DB Indexes (`SUSP-006`)** | Single-floor sheet unpaginated (`max_rows=1000`); no `(floor_id, date, item, id)` composite index | **Medium-High** (`MEASURED` `max_rows=1000`) | Prevents future silent truncation & Postgres slow-query logs | N/A | Med / **DB Review** | **Separate DB/Index Review Required** |

---

## 32. Missing Telemetry and Manual Collection Guide

Because live Supabase Dashboard, Log Explorer, and Vercel logs are `UNAVAILABLE`, the project owner should collect the following **read-only** artifacts (redacting project IDs, bearer tokens, cookies, and employee emails/names before sharing):

### 32.1 Manual Supabase Dashboard Collection Steps
1. **Billing & Quota Usage:** Open **Supabase Dashboard → Organization / Project Settings → Billing → Usage** (current billing cycle & previous cycle if shown). Capture screenshots or CSV values for: **Log Ingestion (GB)**, **Database Size (MB/GB)**, **Database Egress**, **Cached vs Uncached Egress**, **Storage Size**, **Auth MAU**, **Realtime Messages**, and **Realtime Peak Connections**.
2. **Database Table Sizes:** Open **Database → Tables** (or SQL Editor read-only `SELECT relname, n_live_tup, pg_total_relation_size(relid) FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;`) to record physical MB per table.
3. **Log Explorer Exports:** Open **Logs → API Gateway** (plus **Auth**, **Postgres**, **Realtime**, **Storage**). Select **Last 24 hours** (full working day) and **Last 7 days** (or max plan retention window, e.g., 24h on Free Plan). Export CSV/JSON or run read-only counts.
4. **Vercel Metrics:** Open **Vercel Dashboard → Project → Deployments** (record active Production commit SHA) and **Monitoring / Usage / Logs** (24h Function Invocations & Edge Requests).
5. **Browser HAR / Storage Capture (Non-Production or Read-Only Observer):** In an authenticated incognito Chrome profile on `/dashboard` (15s after load) and `/needle/daily-entry`, export **Network → Save all as HAR with content** (strip `Cookie` / `Authorization` headers!) and run in DevTools Console: `await navigator.storage.estimate(); await navigator.storage.persisted();` (do **not** call `persist()`).

### 32.2 Supabase Log Explorer SQL Templates
> **⚠️ IMPORTANT:** The local workspace has no access to Supabase Logflare table schemas. These queries are **Illustrative Templates** — verify exact table/column names (`edge_logs`, `metadata`, `request.path`, etc.) in the Supabase Dashboard Log Explorer UI before running. Never include `Authorization` or `apikey` headers in `SELECT`.

```sql
-- ILLUSTRATIVE TEMPLATE: API Gateway requests by normalized path & HTTP method (last 24h)
SELECT
  request.method AS method,
  REGEXP_REPLACE(request.path, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', '<uuid>', 'g') AS path_norm,
  COUNT(*) AS total_requests,
  COUNTIF(response.status_code >= 400) AS failed_requests,
  AVG(response.origin_time) AS avg_ms,
  APPROX_QUANTILES(response.origin_time, 100)[OFFSET(50)] AS p50_ms,
  APPROX_QUANTILES(response.origin_time, 100)[OFFSET(95)] AS p95_ms
FROM edge_logs
CROSS JOIN UNNEST(metadata) AS m
CROSS JOIN UNNEST(m.request) AS request
CROSS JOIN UNNEST(m.response) AS response
WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 24 HOUR)
GROUP BY method, path_norm
ORDER BY total_requests DESC
LIMIT 50;

-- ILLUSTRATIVE TEMPLATE: Requests per minute (burst detection, last 1h, UTC)
SELECT
  TIMESTAMP_TRUNC(timestamp, MINUTE) AS minute_utc,
  COUNT(*) AS requests_per_min
FROM edge_logs
WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 HOUR)
GROUP BY minute_utc
ORDER BY minute_utc DESC;
```

*(Also inspect **Postgres** `pg_policies` via read-only `SELECT tablename, policyname, cmd, qual FROM pg_policies WHERE schemaname = 'public';` to confirm no manual `SELECT` policy exists on `public.profiles` beyond `authenticated_select_own_profile`.)*

---

## 33. PWA-Relevant Baseline Findings

1. **Strong Existing Offline Foundation:** `mcd_erp_daily_entry_v1` (IndexedDB v5, `12` stores) already isolates user sheets by `userId`, maintains optimistic drafts, coalesces cell edits, and isolates stock conflicts.
2. **Zero App-Shell Caching Today:** `0` Service Workers, `0` CacheStorage entries, and `0` Web App Manifests exist—meaning every cold launch downloads full JS/CSS/fonts/images over the wire.
3. **10–20 KBps Bottleneck Is Prefetch + Mount Waterfalls, Not Just JS Size:** `15` parallel Sidebar `?_rsc=` prefetches + `3` redundant Daily Entry mount Server Actions (`36` calls) contend on slow `80–160 kbps` cellular links.
4. **Avatar & Static Assets Ready for Precaching:** `public/logo.webp` (`15.2 KB`) is compact; `128×128` WebP header thumbnails (`10–30 KB` `immutable`) are cache-friendly once backfilled for the `21` pending profiles.
5. **Server Actions (`POST`) Require Explicit Offline Sync Discipline:** Next.js Server Actions cannot be transparently cached by a Service Worker GET cache; the future PWA must preserve `DailyEntryShell`'s IndexedDB mutation queue (`pending_queue`) while migrating initial shell + reference catalogs to local-first sync.

---

## 34. Remaining Issues and Limitations

1. **No Live Supabase Log / Billing Telemetry:** Actual GB log ingestion, exact Gateway vs Auth vs PostgREST vs Realtime splits, response latencies (`P50/P95/P99`), and HTTP failure rates remain `UNAVAILABLE`.
2. **No Live `next build` Bundle or Low-Bandwidth Browser Run:** Local `.next` holds a `next dev` Turbopack cache (`3` routes), and `.env.local` targets the hosted production DB, preventing safe live `10–20 KBps` browser runs without risking production writes/traffic.
3. **Unknown Active TV & Concurrent Tab Counts:** Exact count of mounted TVs, whether TVs share an ERP operator login or use dedicated accounts, and peak concurrent operator tabs cannot be read from DB metadata alone.
4. **Confirmed Latent Bugs Requiring Future Triage (Not Fixed Here):**
   - `SUSP-004`: [`getOfflineStockHistorySyncAction`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1628-L1653) queries non-existent (`404`) tables `needle_floor_assignments` / `needle_idle_floor_assignments`.
   - `1,000`-row ceiling in [`getDailyEntrySheetAction`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L385-L390) against live PostgREST `max_rows = 1000` (`7,229` total running rows across `16` floors).

---

## 35. Phase 0 Completion Assessment

**Selected Status: `PARTIALLY COMPLETE — TELEMETRY REQUIRED`**

**Justification:**
- **Completed:** Full environment audit, static code-path trace across `207` TypeScript files and `32` migrations, live read-only production DB row counts (`HEAD` `count=exact`) for all target tables, live `system_settings` inspection, live `ES256` JWKS verification, `SUSP-004`/`SUSP-005` confirmation, audit math correction (`95` TV calls/refresh, `88` Dash calls, `profiles` RLS correction), IndexedDB inventory, and full Master Baseline + Future Measurement Protocol.
- **Missing Essential Production Measurements:** Actual Supabase Billing/Usage quota consumption (GB/month), API Gateway/Auth/Realtime/Postgres historical logs (`5m`, `15m`, `1h`, `24h`, `7d`), Vercel deployment SHA & runtime logs, and isolated `next build` production bundle + `10–20 KBps` runtime timings. Because these cannot be fabricated, Phase 0 cannot be marked `COMPLETE` until the owner provides the items in [Section 32](#32-missing-telemetry-and-manual-collection-guide).

---

## 36. Repository Integrity Verification

| Check | Initial State (Pre-Phase 0) | Final State (Post-Phase 0) | Verification Result |
|---|---|---|---|
| **Current Git Branch** | `implement-1.00-PWA-switching-supabase-optimization` | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** |
| **HEAD Commit** | `eac72e4` | `eac72e4` | **Unchanged (0 commits created)** |
| **Modified Tracked Files** | None (`working tree clean`) | None (`0` modified tracked files) | **Zero source/config/report edits** |
| **New Files in Repository** | None | `PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md` **only** | **Strictly compliant** |
| **Database / RLS / Publications / Data** | Production state | Read-only `HEAD` counts + `system_settings` GET only | **Zero DB writes/DDL** |
| **Local Storage / Service Workers / Deps** | Untouched | Untouched | **Zero changes** |
| **Scratch Scripts Location** | N/A | Stored strictly outside repo in `<appDataDir>/brain/.../scratch/` | **Clean repository** |

*(Final `git status` and `git diff --stat` executed after report creation confirm repository integrity.)*

---

## 37. Implementation Approval Status

- **PHASE 0 STATUS:** **PARTIALLY COMPLETE — TELEMETRY REQUIRED**
- **IMPLEMENTATION STATUS:** **NOT STARTED**
- **SOURCE CODE MODIFICATIONS:** **NONE** (`0` files modified)
- **DATABASE MODIFICATIONS:** **NONE**
- **PWA IMPLEMENTATION:** **NOT STARTED**
- **NEXT STEP:** **AWAITING USER REVIEW, MANUAL TELEMETRY COLLECTION (SECTION 32), AND EXPLICIT APPROVAL BEFORE PHASE 0A/0B OR PHASE 1**
