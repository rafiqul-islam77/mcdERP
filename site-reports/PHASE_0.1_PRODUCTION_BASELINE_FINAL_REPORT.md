# PHASE 0.1 — PRODUCTION BASELINE REPORT FINALIZATION

**Project:** GMS MCD ERP (`gms-erp` v1.0.0)  
**Phase:** Phase 0.1 — Consolidated Production Baseline Finalization  
**Execution Mode:** **STRICTLY AUDIT ONLY — ZERO SOURCE, CONFIG, DB, REPORT, OR PWA MODIFICATIONS**  
**Timestamp:** `2026-12-15 11:05:00+06:00` (`Asia/Dhaka`, UTC+06:00) / `2026-12-15T05:05:00Z` (`UTC`)  
**Completion Status:** **COMPLETE WITH LIMITATIONS**

---

## 1. Executive Summary

Phase 0.1 integrates newly supplied production telemetry—the Supabase Usage Dashboard metrics and a `1,000`-row production log export ([`site-reports/supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv))—with the static traces and live database metadata from [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) and [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md).

### Critical Production Confirmations & New Findings

1. **Supabase Free Plan Log Ingestion Quota Exceeded (`135.2%`), Egress High (`71.4%`):**
   - **Log Ingestion:** `1.352 GB` used vs `1 GB` allowance (**`+0.352 GB` / `35.2%` over quota**).
   - **Uncached Egress:** `3.57 GB` used vs `5 GB` allowance (**`71.4%`** used; `1.43 GB` remaining), driven primarily by repeated full-history `limit=500` transaction table scans (`51.9%` of app GET traffic).
   - **Headroom Elsewhere:** Database size (`0.039 GB` / `500 MB`, `7.8%`), MAU (`25` / `50,000`, `0.05%`), Realtime peak connections (`9` / `200`, `4.5%`), and Realtime messages (`11,882` / `2M`, `0.59%`) all retain wide capacity.
2. **`supabase_logs.csv` Confirms `1,000`-Row Export Cap Over `20.11` Minutes (`47.00` App Gateway req/min):**
   - Contains `1,000` unique rows (`987` Edge Gateway + `13` Postgres) spanning `2026-12-15T04:24:15.955Z` to `04:44:22.438Z` (`10:24:15–10:44:22 Asia/Dhaka`).
   - Separating `37` Phase 0 `HEAD` checks, `2` Phase 0 `GET`s (`system_settings` + `jwks.json`), and `3` Supabase infrastructure checks leaves **`945` application Edge requests** (`919 GET`, `12 POST`, `12 PATCH`, `1 DELETE`, `1 OPTIONS`) and **`12` application HTTP `400` errors** (`1.27%`).
3. **Transaction Pagination + Repeated Historical Scans Account for `51.9%` of App GETs (`477` of `919`):**
   - `needle_running_transactions` (`336` GETs, `36.56%`), `needle_new_transactions` (`119`, `12.95%`), and `needle_idle_transactions` (`33`, `3.59%`) total **`488` GETs (`53.1%` of all GETs)**; **`481` used `limit=500`** (`583` across all tables).
   - **Empirically Verified Digital Display Refresh Pattern:** `7` consecutive ~60-second ticks (`04:24:25Z`–`04:30:43Z`) generated `7 × 15 = 105` `running` calls per pass (`3` passes = `315` + `7` transfer scans = `322` `running` GETs) and `7 × 16 = 112` `new` GETs—matching Phase 0's **`95` requests/refresh** calculation cleanly.
   - **Empirically Confirmed `profiles` RLS Behavior (`REALTIME-001`):** Active heartbeats (`PATCH /rest/v1/profiles`) from `AnonUser_1` and `AnonUser_5` during `04:24–04:30Z` triggered **zero** extra Digital Display reloads (`1` TV session refreshed strictly on its ~60s poll timer).
4. **Two New Production Failures Discovered in CSV (`SCHEMA-001` & `AUTH-002`) + Elevated `DATA-001`:**
   - **`SCHEMA-001` (P1 — Confirmed in Production):** `5` `GET /rest/v1/needle_daily_sheets?select=id,status,req_no...` returned **HTTP `400` / Postgres `42703` (`column needle_daily_sheets.req_no does not exist`)** because migration [`20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) was never applied to the hosted database.
   - **`AUTH-002` (P1 — Confirmed in Production):** `7` `POST /auth/v1/token?grant_type=refresh_token` returned **HTTP `400`** from `Vercel Edge Functions` every **`180.0` seconds** (`04:24:30Z` to `04:42:31Z`) because an expired/invalid browser session continues firing `PresenceProvider`'s 3-minute `fetch('/api/auth/heartbeat')`, which silently follows Middleware's `/login` redirect without navigating the tab.
   - **`DATA-001` (P0 — Elevated Integrity Risk):** PostgREST `max_rows = 1,000` (`0-999/7229`) combined with unpaginated queries in [`getDailyEntrySheetAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L385-L390) (`7,229` running rows across `16` floors) requires urgent Phase 0D floor-level verification.
5. **Phase 0 Arithmetic Discrepancy Resolved:** Phase 0's Section 8 endpoint rows summed to **`156,832`** (Model A) and **`187,232`** (Model B)—`400` higher than its bottom totals (`156,432` / `186,832`) because `400` Daily Entry `POST`s were counted in both `needle_running_transactions` and `"Other"`.

---

## 2. Phase 0.1 Scope and Restrictions

- **Strictly Audit Only:** Zero modifications to source files, configurations, database schemas, RLS policies, Realtime publications, indexes, dependencies, IndexedDB, or existing reports in [`site-reports/`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/).
- **Zero Synthetic Production Traffic or Load Tests:** No runtime probes or writes were executed against Supabase or Vercel during Phase 0.1.
- **Permitted Artifact:** Exclusively [`site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md). Analysis scripts reside strictly outside the repository under `<appDataDir>/brain/.../scratch/`.
- **Redaction:** All UUIDs, host refs, session identifiers, and tokens are redacted (`<uuid>`, `AnonUser_1..5`).

---

## 3. Previous Reports Reviewed

All reports in [`site-reports/`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/) were inspected and preserved untouched:

| Report | Scope & Relevance to Phase 0.1 |
|---|---|
| [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md) | 15 static-code findings (`REALTIME-001`, `API-001`..`005`, `AUTH-001`, `RBAC-001`, `POLL-001`, `CACHE-001`, `CLIENT-001`, `RENDER-001`..`004`, `SYNC-001`), `6` suspected items (`SUSP-001`..`006`), `P=1` model (`168,868/day`, `4.39M/mo`). |
| [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) | Live DB `HEAD` row counts (`7,229` running, `2,302` new, `349` idle, `1,066` sheets, `16` floors, `25`/`23` profiles), `ES256` JWKS verification, `SUSP-004` `404`, `BL-001`..`BL-030`, and `95`/`88` request-per-refresh calculations. |
| [`EMPLOYEE_SYSTEM_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/EMPLOYEE_SYSTEM_UPGRADE_REPORT.md) | Soft-delete schema (`deleted_at`, `avatar_path`), `authenticated_select_own_profile` RLS, and `/api/employees/[id]/avatar` design. |
| [`PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md) | Dual `original` + `128×128` WebP thumbnail (`avatar_thumbnail_path`), `immutable` `?v=` caching, and `21/23` unbackfilled thumbnails. |
| [`ORGANOGRAM_IMPLEMENTATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/ORGANOGRAM_IMPLEMENTATION_REPORT.md) & [`ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/ORGANOGRAM_LAYOUT_MODIFICATION_REPORT.md) | `loadOrganogramData()` (`system_settings`, `roles`, `profiles` 3-query load) and TV Organogram integration. |

---

## 4. New Production Evidence

1. **Supabase Usage Dashboard Metrics (Supplied Screenshot Values):** `13` resource usage figures covering Log Ingestion (`1.352 GB`), Egress (`3.57 GB`), Log Query (`52.262 GB`), Database Size (`0.039 GB`), Realtime Peak Connections (`9`), Realtime Messages (`11,882`), Cached Egress (`0.009 GB`), MAU (`25`), Storage (`0 GB` displayed), Third-Party/SSO MAU (`0`), Edge Functions (`0`), and Storage Image Transformations (`0`).
2. **Production Log Export ([`site-reports/supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv)):** `1,000` rows (`1,001` lines incl. header; `746,772` bytes), columns `id, date, method, pathname, status, timestamp, level, event_message, log_type, log_count, logs, auth_user`, covering `20.108` minutes on `2026-12-15` (`04:24:15.955Z` – `04:44:22.438Z` UTC / `10:24:15` – `10:44:22` Asia/Dhaka).

---

## 5. Actual Supabase Usage and Quota Consumption

Verified Free Plan allowances against official Supabase documentation (`supabase.com/docs` & `supabase.com/pricing`):

| Resource | Actual Displayed Usage | Free Plan Allowance | Utilization % | Remaining / Excess | Status & Assessment |
|---|---:|---:|---:|---:|---|
| **Log Ingestion** | **`1.352 GB`** | `1 GB` / month | **`135.2%`** | **`+0.352 GB` OVER (`+35.2%`)** | **EXCEEDED — Immediate Optimization Required** |
| **Egress (Uncached)** | **`3.57 GB`** | `5 GB` / month | **`71.4%`** | `1.43 GB` remaining | **HIGH UTILIZATION — Optimization Needed** |
| **Log Query** | **`52.262 GB`** | `100 × Log Ingest` (`100 GB` base) | `52.26%` (of `100 GB`) | Scales dynamically (`135.2 GB` at `1.352 GB` ingest) | Not billed directly; drops automatically as Log Ingestion drops |
| **Database Size** | **`0.039 GB`** | `500 MB` (`0.500 GB`) | **`7.8%`** | `0.461 GB` remaining | **Healthy Capacity** |
| **Realtime Peak Connections** | **`9`** | `200` concurrent | **`4.5%`** | `191` remaining | **Healthy Capacity** |
| **Realtime Messages** | **`11,882`** | `2,000,000` / month | **`0.59%`** | `1,988,118` remaining | **Healthy Capacity** |
| **Cached Egress** | **`0.009 GB`** | `5 GB` / month | **`0.18%`** | `4.991 GB` remaining | **Healthy Capacity** (distinct from browser cache) |
| **Monthly Active Users** | **`25`** | `50,000` MAU | **`0.05%`** | `49,975` remaining | **Healthy Capacity** (matches `25` DB profiles) |
| **Storage Size** | **`0 GB`** *(displayed)* | `1 GB` | `~0%` | `~1 GB` remaining | **Healthy Capacity** (rounded `< 0.0005 GB`) |
| **Edge Function Invocations** | **`0`** | `500,000` / month | **`0%`** | `500,000` remaining | Unused (`0` Edge Functions in repo) |
| **Third-Party / SSO MAU / Image Transforms** | **`0` / `0` / `0`** | Plan-gated / `0` used | `0%` | N/A | Unused |

**Metric Boundaries & Screenshot Limitations:**
- **Distinct Quotas:** `Log Ingestion` (`1.352 GB`) measures Logflare log storage/ingestion, whereas `Log Query` (`52.262 GB`) measures bytes scanned when querying logs in Studio/API; `Egress` (`3.57 GB`) is uncached DB/API wire transfer (driven by `500`-row JSON transaction payloads), whereas `Cached Egress` (`0.009 GB`) is Supabase CDN-cached storage/asset delivery (not browser IndexedDB/HTTP cache); `Realtime Messages` (`11,882`) are WebSocket protocol/CDC messages, not HTTP Gateway calls.
- **Screenshot Scope Limitations:** The supplied usage figures do not establish exact billing-period start/end dates, elapsed days in the cycle, or whether organization-level quotas (`Log Ingestion`, `Egress`) include any second project in the same Supabase organization. Unsupported daily/monthly extrapolation from these totals is intentionally omitted.

---

## 6. CSV Data Validation and Observation Period

Independent parsing of [`site-reports/supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv) via [`analyze_supabase_csv.mjs`](file:///C:/Users/tazzi/.gemini/antigravity/brain/1321d3c2-de21-4598-a053-57a1e04cc852/scratch/analyze_supabase_csv.mjs) verified every preliminary reference value:

| Metric | Preliminary Value | Independently Verified | Details / Notes |
|---|---:|---:|---|
| **Total log records** | `1,000` | **`1,000`** | `1,000` unique UUID `id` values (`1,001` lines incl. header) |
| **Observation start (`UTC` / `Dhaka`)** | N/A | `2026-12-15T04:24:15.955Z` (`10:24:15.955+06:00`) | Truncated at oldest row of `1,000`-row export cap |
| **Observation end (`UTC` / `Dhaka`)** | N/A | `2026-12-15T04:44:22.438Z` (`10:44:22.438+06:00`) | Active morning factory window (`20.108` min / `1,206.483` s) |
| **API Gateway (`edge`) records** | `987` | **`987`** | `49.08` Edge records/min average over `20.108` min |
| **PostgreSQL (`postgres`) records** | `13` | **`13`** | `8` `00000` WAL checkpoints + `5` `42703` column errors |
| **HTTP methods (`edge`)** | `923` GET, `37` HEAD, `13` POST, `12` PATCH, `1` DELETE, `1` OPTIONS | **`923` GET, `37` HEAD, `13` POST, `12` PATCH, `1` DELETE, `1` OPTIONS** | Exact match (`923+37+13+12+1+1 = 987`) |
| **HTTP status codes (`edge`)** | N/A | `101`: `2`, `200`: `954`, `204`: `13`, `206`: `4`, `400`: `12`, `404`: `2` | `954+13+4+2+12+2 = 987` |
| **HTTP error responses (`>= 400`)** | `14` | **`14`** | `7` `POST /auth/v1/token 400` + `5` `GET needle_daily_sheets 400` + `2` audit `HEAD 404` |
| **PostgreSQL error records** | `5` | **`5`** | All `5` are `42703`: `column needle_daily_sheets.req_no does not exist` |
| **Peak Edge records / minute** | `149` | **`149`** | Minute `04:31Z` (includes `20` Phase 0 `HEAD`s + `1` Phase 0 `GET` -> **`128` app-only**) |
| **Peak Edge requests / second** | `10` | **`10`** | `2026-12-15T04:29:42Z` (pure app traffic) |

**Sample Limitation:** Exactly `1,000` rows confirm a standard Supabase Log Explorer `1,000`-row export cap spanning only **20.11 minutes**. It is not a full 24-hour or monthly sample (notice `04:31:43Z` onward saw Digital Display polling stop, dropping rate from `68–128`/min down to `1–14`/min). Also, `log_count` and `logs` columns are `null`/`[]` across all `1,000` rows, so per-request billable log byte size cannot be measured from this CSV.

---

## 7. Raw and Adjusted Production Request Counts

Separating Phase 0 read-only audit calls (`04:30:58Z–04:34:23Z`, `UA=node`) and Supabase platform infrastructure probes from genuine application traffic:

| Traffic Segment | Edge Records | GET | HEAD | POST | PATCH | DELETE | OPTIONS | HTTP Errors (`>=400`) | Rate (`req/min` over `20.11m`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Raw CSV Edge Total** | **`987`** | `923` | `37` | `13` | `12` | `1` | `1` | `14` (`1.42%`) | `49.08` |
| **Phase 0 Audit Traffic** *(excluded from app baseline)* | **`39`** | `2` *(`system_settings` full read + `jwks.json`)* | `37` *(`35` × `200`/`206` + `2` × `404`)* | `0` | `0` | `0` | `0` | `2` (`HEAD 404` `SUSP-004`) | — |
| **Supabase Platform Infra Probes** *(`@supabase-infra/mgmt-api`)* | **`3`** | `2` (`/rest-admin/v1/ready`, `/auth/v1/health`) | `0` | `1` (`/admin/v1/network-bans/retrieve`) | `0` | `0` | `0` | `0` | — |
| **Adjusted Application Baseline** | **`945`** | **`919`** | **`0`** | **`12`** | **`12`** | **`1`** | **`1`** | **`12` (`1.27%`)** | **`47.00`** *(peak `128`/min at `04:31Z`)* |

*(Note: All `13` `postgres` log rows—`8` system checkpoints + `5` `42703` app SQL errors—are non-HTTP Postgres logs and remain untouched in [`supabase_logs.csv`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/supabase_logs.csv).)*

---

## 8. Endpoint-Wise Request Distribution

```mermaid
xychart-beta
    title "Adjusted App GET Requests in 20.11-Min Sample (Total App GETs = 919)"
    x-axis ["running_tx", "new_tx", "auth/user", "profiles", "floors", "role_perms", "settings", "norm_assign", "idle_tx", "bnr/norm_it"]
    y-axis "GET Count" 0 --> 350
    bar [336, 119, 83, 76, 50, 49, 38, 35, 33, 21]
```

| Endpoint | Raw GET | Adjusted App GET | Share of App GETs (`919`) | Category | Query / Traffic Characteristics |
|---|---:|---:|---:|---|---|
| `/rest/v1/needle_running_transactions` | `336` | `336` | **`36.56%`** | Transaction | `331` `limit=500` paginated (`15` pages/scan × `22` scans + `1` `7x` transfer check) + `5` unpaginated |
| `/rest/v1/needle_new_transactions` | `119` | `119` | **`12.95%`** | Transaction | `118` `limit=500` paginated (`5` pages/scan × `22` scans + `1` `7x` transfer check + `2`-floor) + `1` unpaginated |
| `/auth/v1/user` | `83` | `83` | **`9.03%`** | Auth | `5` distinct `auth_user`s (`Vercel Edge`: `33`, `Next.js MW`: `2`, `node`: `48`) |
| `/rest/v1/profiles` | `76` | `76` | **`8.27%`** | Auth / Org | `2x` per protected HTTP req + `7` Organogram scans *(plus `12` `PATCH` heartbeats)* |
| `/rest/v1/floors` | `50` | `50` | **`5.44%`** | Reference | Repeated across auth context, scope resolution, and Batch Daily/Monthly |
| `/rest/v1/role_permissions` | `49` | `49` | **`5.33%`** | RBAC | Uncached per HTTP request |
| `/rest/v1/system_settings` | `39` | `38` | **`4.13%`** | Reference | `7` TV ticks (`5x` each = `35`) + `1` Dashboard (`3x`) *(excludes `1` Phase 0 GET)* |
| `/rest/v1/normal_needle_floor_assignments` | `35` | `35` | **`3.81%`** | Reference | `30` `limit=500` (`P=2` × `15` Batch scans) + `5` single-floor/master reads |
| `/rest/v1/needle_idle_transactions` | `33` | `33` | **`3.59%`** | Transaction | `32` `limit=500` (`P=1`) + `1` unpaginated |
| `/rest/v1/needle_bnr_records` | `21` | `21` | **`2.29%`** | Transaction/BNR | `16` `limit=500` + `5` unpaginated |
| `/rest/v1/normal_needle_items` | `21` | `21` | **`2.29%`** | Reference | `16` `limit=500` + `5` unpaginated |
| `/rest/v1/idle_needle_items` | `18` | `18` | **`1.96%`** | Reference | `16` `limit=500` + `2` unpaginated |
| `/rest/v1/idle_needle_floor_assignments` | `18` | `18` | **`1.96%`** | Reference | `16` `limit=500` + `2` unpaginated |
| `/rest/v1/needle_daily_sheets` | `13` | `13` | **`1.41%`** | Sheet Header | `8` `200` (Batch Daily `limit=500`) + **`5` `400`** (`SCHEMA-001`) |
| `/rest/v1/roles` | `7` | `7` | **`0.76%`** | Reference / Org | `7` Organogram reads during `7` TV ticks |
| `/realtime/v1/websocket` (`101`) | `2` | `2` | **`0.22%`** | Realtime WS | `2` Android Chrome (`Chrome/158`) socket upgrades (`04:31:23Z`, `04:35:45Z`) |
| Other (`infra` + `jwks.json`) | `4` | `0` | `0%` | Excluded | `2` Supabase infra GETs + `1` Phase 0 `jwks.json` + `1` Phase 0 `system_settings` |
| **Total** | **`923`** | **`919`** | **`100.0%`** | — | **Top 2 tables = `49.51%`; Top 6 endpoints = `77.58%`** |

**Domain Grouping (`919` App GETs):**
- **Transaction tables (`running` + `new` + `idle`):** `488` GETs (**`53.10%`**) — plus `21` `bnr` + `13` `daily_sheets` = **`522` ledger GETs (`56.80%`)**.
- **Auth & RBAC (`auth/v1/user` + `profiles` + `role_permissions`):** `208` GETs (**`22.63%`**) — plus `12` `profiles` `PATCH` + `12` `auth/v1/token` `POST` = **`232` auth/RBAC requests (`24.55%` of `945` app Edge requests)**.
- **Reference catalogs (`floors` + `system_settings` + `normal/idle` items & assignments + `roles`):** `187` GETs (**`20.35%`**).

---

## 9. Repeated Request and Pagination Analysis

Independent grouping of `event_message` query URLs confirms **exact alignment** with Phase 0's static trace:

1. **Paginated Transaction Scans (`481` of `488` tx GETs use `limit=500`; `583` across all tables):**
   - **Pattern 1 (`105x` = `7 × 15` pages):** `needle_running_transactions?select=id,needle_item_id,floor_id,transaction_date,transaction_type,quantity,req_no,notes&floor_id=in.(16 floors)&transaction_date=lte.2026-12-15&order=id.asc&offset=0..7000&limit=500` → [`getBatchDailyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L552-L559) across **7 Digital Display refreshes**.
   - **Pattern 2 (`105x` = `7 × 15` pages):** `needle_running_transactions?select=id,needle_item_id,floor_id,transaction_date,transaction_type,quantity,notes&...&transaction_date=lte.2026-12-15...` → [`getBatchMonthlyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/monthly-report-service.ts#L334-L341) across the **same 7 refreshes**.
   - **Pattern 3 (`105x` = `7 × 15` pages):** `needle_running_transactions?select=needle_item_id,floor_id,quantity,transaction_type,transaction_date&...&transaction_date=lte.2026-12-31...` → `preloadedTransactions` in [`getDashboardDataWithReports()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/dashboard/dashboard-data-service.ts#L283-L290) across the **same 7 refreshes**.
   - **Pattern 4 (`7x` = `7 × 1` page):** `needle_running_transactions?...transaction_date=eq.2026-12-15&transaction_type=in.(TRANSFER_OUT,TRANSFER_IN)...` → [`computeDeduplicatedDailyTransfers()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/digital-display/display-data-service.ts#L257-L267).
   - **Mirrored on `needle_new_transactions` (`35x + 35x + 35x + 7x = 112` GETs at `P=5`) and `needle_idle_transactions` (`7x + 7x + 7x + 7x = 28` GETs at `P=1`), plus a `2`-floor Dashboard load at `04:31Z` (`3×3 = 9` `running` GETs, `3×1 = 3` `new` GETs, `3×1 = 3` `idle` GETs).**
2. **Necessary Pagination vs Avoidable Duplication:**
   - Within a single scan of `7,229` rows (`max_rows = 1,000`), paginating `500`-row chunks (`15` pages) is **mechanically required by `fetchAllRowsPaginated`**, NOT duplicate traffic.
   - However, **repeating the identical 15-page historical scan `3` times inside every single refresh (`45` GETs instead of `15`—or `1` SQL aggregation RPC!)** and repeating it every `60s` across unchanging historical months (`<= 2026-11-30` is immutable unless backdated!) is **avoidable architectural redundancy**, inflating both **Log Ingestion** (`3x` Gateway+PostgREST logs) and **Uncached Egress** (`3.57 GB`, `71.4%` of quota).
3. **Future Optimization Mechanisms (Recommendations Only):** Single-pass shared ledger fetch (`66%` immediate cut on tx scans), scoped `10–15s` `singleflight` snapshot caching, incremental/baseline-cached monthly rollups, and Postgres SQL aggregation RPCs (subject to Phase 0B/0D verification).

---

## 10. Digital Display Polling Verification

- **Observed TV Session Evidence (`MEASURED` from CSV):** Exactly **`1` active Digital Display session (`AnonUser_4`)** ran during `04:24:20Z`–`04:31:07Z`, producing **`7` complete refreshes** spaced at `77.79s` (initial + 1st poll), **`60.27s`**, **`60.23s`**, **`58.89s`**, **`58.56s`**, and **`62.50s`**—confirming [`DisplayRotation.tsx:219-225`](file:///e:/PROJECT/htdocs/mcdERP/src/components/digital-display/DisplayRotation.tsx#L219-L225)'s `60`-second `refresh_interval` poll.
- **Confirmed `95`-Query Refresh Cost:** Each tick emitted `5` `system_settings` reads (`digital_display.*`, `total_needle_booth`, `organogram.*`, `daily_report.*` ×2), `1` `roles` read, `46` `needle_running_transactions` GETs (`3×15 + 1`), `16` `needle_new_transactions` GETs (`3×5 + 1`), and `4` `needle_idle_transactions` GETs (`3×1 + 1`), directly corroborating Phase 0's **`95`-request** code-path calculation (`7 × 95 = 665` requests, or **`70.4%` of all `945` app Edge requests** during the 20-minute window despite stopping after minute 7!).
- **Confirmed `profiles` RLS Isolation (`REALTIME-001`):** `AnonUser_1` and `AnonUser_5` emitted `PATCH /rest/v1/profiles` heartbeats at `04:26:22Z`, `04:26:27Z`, `04:29:21Z`, and `04:29:27Z` during the active TV window with **zero** triggered TV refreshes.
- **Unconfirmed in CSV:** Exact count of TVs normally active across a full 12-hour factory day (only `1` TV was active in this 20-minute slice; `2` TVs remains an unverified assumption), and whether any TV shares an operator login in other shifts.
- **Future Requirement Preserved:** Administrator-configurable `digital_display.refresh_interval` (`60s` fallback when disconnected) and live Organogram updates (via `/api/organogram` decoupling, not removal) remain mandatory requirements.

---

## 11. Authentication and RBAC Request Analysis

- **Observed Auth Split (`MEASURED`):** `83` `GET /auth/v1/user` calls across `5` anonymized users (`33` `Vercel Edge Functions` + `2` `Next.js Middleware` = `35` Middleware hops; `48` `node` = App/Action/API hops). Notice [`src/app/api/auth/heartbeat/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/auth/heartbeat/route.ts) consistently produced `Vercel Edge Functions` (`auth/v1/user`) → `node` (`auth/v1/user`) → `node` (`PATCH /rest/v1/profiles`) within ~`1.5s` every `3` minutes (`AnonUser_1`: `04:26:20..22Z`, `04:29:20..21Z`, `04:32:20..22Z`, `04:35:20..21Z`, `04:38:20..21Z`, `04:41:20..22Z`, `04:44:20..22Z`).
- **`ES256` JWKS Confirmed (`MEASURED`):** `2026-12-15T04:34:23.775Z` `GET /auth/v1/.well-known/jwks.json` (`200`) confirms `ES256` asymmetric signing is active, supporting future evaluation of `supabase.auth.getClaims()` in **Phase 0C**.
- **Security Guardrail:** `getClaims()` alone does not verify `profiles.account_state === 'active'`, `deleted_at IS NULL`, or revoked sessions/role permissions; all auth/RBAC optimizations (`getClaims()`, HMAC headers, permission TTL caching) remain deferred to Phase 0C security audit.

---

## 12. Recurring Authentication Failure — `AUTH-002`

- **Observed CSV Evidence (`MEASURED`):** `7` identical failures from `UA = Vercel Edge Functions`:
  - `POST /auth/v1/token?grant_type=refresh_token` → **HTTP `400`** (`level: warning`)
  - Exact UTC timestamps: `04:24:30.769Z`, `04:27:30.744Z`, `04:30:30.402Z`, `04:33:30.394Z`, `04:36:30.418Z`, `04:39:30.393Z`, `04:42:31.129Z` (intervals: `179.98s`, `179.66s`, `179.99s`, `180.02s`, `179.98s`, `180.74s` — **every `3.00` minutes**).
- **Root-Cause Hypothesis (`STATIC TRACE` + Correlated Interval):**
  1. [`PresenceProvider`](file:///e:/PROJECT/htdocs/mcdERP/src/components/presence/presence-provider.tsx#L42-L48) executes `await fetch('/api/auth/heartbeat', { method: 'POST' })` every `180,000 ms` (`3` min).
  2. When a browser tab holds an **expired/rotated/revoked refresh token** (e.g., an abandoned/overnight tab or multi-tab refresh-token rotation race), [`src/middleware.ts:51`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L51) calls `supabase.auth.getUser()`, triggering `@supabase/ssr` to call `POST /auth/v1/token?grant_type=refresh_token`, which fails with `400`.
  3. Middleware then returns `307 Redirect → /login?redirectTo=/api/auth/heartbeat` ([`middleware.ts:54-58`](file:///e:/PROJECT/htdocs/mcdERP/src/middleware.ts#L54-L58)), which `fetch()` silently follows in the background without navigating the page or clearing the `setInterval`—causing an infinite `20/hr` loop of `400` token refresh failures per orphaned tab!
- **Distinction:** Exact interval correlation is `MEASURED`; exact Auth error body (`refresh_token_already_used` vs `invalid_grant`) is `UNAVAILABLE` in Gateway CSV (requires Auth logs in Phase 0C).

---

## 13. Database Schema Mismatch — `SCHEMA-001`

- **Observed CSV Evidence (`MEASURED`):**
  - `5` HTTP `400` errors on `GET /rest/v1/needle_daily_sheets?select=id%2Cstatus%2Creq_no&entry_date=eq.2026-12-15&floor_id=eq.<uuid>&category=eq.<RUNNING|NEW|IDLE>` (`04:24:20.115Z`, `04:34:27.646Z`, `04:34:41.020Z`, `04:34:49.385Z`, `04:35:00.804Z`).
  - `5` matching Postgres `error` logs (`status=42703`): `column needle_daily_sheets.req_no does not exist`.
- **Root Cause (`STATIC TRACE`):** Migration [`20261024090000_daily_sheets_req_no.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261024090000_daily_sheets_req_no.sql) (`ALTER TABLE public.needle_daily_sheets ADD COLUMN IF NOT EXISTS req_no TEXT;`) exists in Git/repo, **but was never executed on the hosted production database**.
- **Exact Affected Source Code & Operational Impact:**
  - [`getDailyEntrySheetAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L367-L380): `.select('id, status, req_no')` fails with `42703`, leaving `sheetId = null` and `sheetStatus = 'draft'` (since only `42P01`/`PGRST205` are checked, not `42703`); `requisitionNo` falls back to `RECEIVE` transactions (`lines 509-516`), masking the failure on sheets with existing `RECEIVE` rows.
  - [`getDailyReportData()`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/reports/daily-report-service.ts#L144-L202): Consumes `sheetId` from `getDailyEntrySheetAction()`; because `sheetId` is `null`, it **skips `needle_daily_sheets.created_by` operator lookup and substitutes the viewer's own `actor.profile.name`**. *(Note: `getBatchDailyReportData()` does NOT select `req_no`, so Dashboard, Digital Display, Batch Daily/Monthly Reports, and Report Studio return `200`.)*
  - [`saveDailyEntryCellAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L586-L629,L727), [`batchSyncDailyEntryAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1212-L1247,L1400), [`updateSheetRequisitionNoAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1028-L1046), [`updateRowRequisitionNoAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1107-L1111): Header `req_no` writes silently fail (Supabase JS returns `{ error }` without throwing) and header `SELECT`s force extra unique-conflict `INSERT`→fallback cycles.
- **Phase 0D Investigation Scope:** Verify migration history on hosted Postgres (`supabase_migrations` / `information_schema.columns`) and plan controlled execution of `20261024090000_daily_sheets_req_no.sql` after approval.

---

## 14. Legacy Assignment Table Mismatch — `SUSP-004`

- **CSV Verification (`MEASURED`):** The `2` HTTP `404` responses in `supabase_logs.csv` (`04:31:01.625Z` and `04:31:01.920Z`) were **exclusively Phase 0 audit `HEAD` checks** on `/rest/v1/needle_floor_assignments` and `/rest/v1/needle_idle_floor_assignments`—proving those legacy table names do **not** exist in production, while zero employee-triggered transfer edits/deletes hit those tables during the 20-minute sample.
- **Code Impact (`STATIC TRACE`):** [`getOfflineStockHistorySyncAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1626-L1658) (invoked via `reconcileAfterTransferMutation()` on transfer edit/delete) still queries `needle_idle_floor_assignments` and `needle_floor_assignments` instead of `idle_needle_floor_assignments` / `normal_needle_floor_assignments`, which will fail whenever an operator edits or deletes a floor transfer (`needle_floor_transfer_history` currently has `1` row). Deferred to **Phase 0D**.

---

## 15. Stock History Truncation Risk — `DATA-001`

- **Verified Facts (`MEASURED` + `STATIC TRACE`):**
  - Live table counts (`7,229` `needle_running_transactions`, `2,302` `needle_new_transactions`, `349` `needle_idle_transactions` across `16` active floors) and live PostgREST `max_rows = 1,000` (`content-range: 0-999/7229`).
  - [`getDailyEntrySheetAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L385-L390) (`select(...).eq('floor_id', ...).in('needle_item_id', ...).lte('transaction_date', ...)`) and single-item stock validation inside [`saveDailyEntryCellAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L675-L680), [`batchSyncDailyEntryAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L1342-L1347), and [`transferFloorStockAction()`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/daily-entry.ts#L885-L890) do **not** use `fetchAllRowsPaginated`.
- **Nuanced Risk Assessment:** Truncation has **not** been proven to have occurred yet because per-floor row counts are unmeasured (`7,229 / 16 = 451.8` mean rows/floor, and single-item checks are much smaller). However, if any high-volume floor already exceeds `1,000` rows in `needle_running_transactions`, `getDailyEntrySheetAction()` (and `getDailyReportData()`, which delegates to it) will silently truncate historical transactions (`PREV`, `PRESENT`, `transfer` balances, and offline snapshot cache). **Top Priority for Phase 0D** read-only per-floor `HEAD` verification.

---

## 16. Realtime Resource Consumption

- **Measured Headroom:** `9` peak concurrent connections (`4.5%` of `200` Free Plan cap) and `11,882` Realtime messages (`0.59%` of `2M` monthly cap); `2` Android Chrome `/realtime/v1/websocket` (`101`) upgrades observed in the CSV.
- **Architectural Implication:** Headroom exists for **scoped** multi-device synchronization (e.g., `daily-entry:{floor}:{cat}:{date}` and targeted invalidation signals), **provided** `public.profiles` is removed from `supabase_realtime` (eliminating `REPLICA IDENTITY FULL` WAL overhead on every heartbeat) and `PresenceProvider`'s `[user]` churn is stabilized. Expanding unfiltered `postgres_changes` listeners without scoped filters or debouncing would needlessly increase WAL/RLS evaluation cost.

---

## 17. Corrections to Previous Audit Calculations

Independent audit of [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) and [`SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/SUPABASE_API_REQUEST_OPTIMIZATION_AUDIT.md):

| Audit Metric | Prior Reported Value | Verified / Corrected Value | Cause of Discrepancy |
|---|---:|---:|---|
| **Phase 0 Model A Daily Total** | `156,432` (total) vs `156,832` (row sum) | **`156,832` (row sum) / `156,432` (intended)** | `400` Daily Entry `POST`s double-counted in both `needle_running_transactions` (`+400`) and `"Other"` (`1,040` vs `640`). |
| **Phase 0 Model B Daily Total** | `186,832` (total) vs `187,232` (row sum) | **`187,232` (row sum) / `186,832` (intended)** | Same `+400` double-count between `needle_running_transactions` and `"Other"`. |
| **Phase 0 Monthly Projections (`× 26`)** | `4,067,232` / `4,857,632` | `4,077,632` (sum) / `4,067,232` (intended) | Carries the `400/day × 26 = 10,400/mo` difference; both remain `ESTIMATED` models, not measured monthly logs. |
| **Active Digital Display TVs (20m sample)** | `2` TVs assumed (`156k–173k`/day) | **`1` TV active for `7` ticks (`04:24–04:31Z`)** | CSV proves `1` TV (`665` reqs in 7m) during this slice; `2` TVs × `12h/day` remains an unverified scenario assumption. |
| **Raw vs App CSV Error Count** | `14` raw HTTP errors (`CSV`) | **`12` app HTTP `400`s (`1.27%`)** | `2` of `14` were Phase 0 audit `HEAD 404` checks (`SUSP-004`). |
| **Raw vs App CSV Edge Rate** | `49.08` Edge req/min (`987`) | **`47.00` App req/min (`945`)** | Excludes `37` Phase 0 `HEAD`s, `2` Phase 0 `GET`s, and `3` Supabase infra checks. |

---

## 18. Measured vs Estimated Baseline Comparison

| Dimension | Measured Production Usage / CSV Sample | Measured DB Metadata | Calculated Code-Path / Modeled Estimate | Status |
|---|---|---|---|---|
| **Log Ingestion** | **`1.352 GB`** (`135.2%` of `1 GB`) | N/A | `~4.1–10.2 GB/mo` (`ESTIMATED` at `1.0–2.5 KB/req`) | **Measured Quota Exceeded** |
| **Uncached Egress** | **`3.57 GB`** (`71.4%` of `5 GB`) | `7,229` running + `2,302` new rows | Heavy `limit=500` JSON scans | **Measured High** |
| **Gateway Request Rate** | **`945` app reqs in `20.11m`** (`47.0`/min; peak `128`/min, `10`/s) | N/A | `156,432–186,832`/day (`2` TVs × `12h` model) | **20m Sample Measured / Daily Estimated** |
| **Digital Display Refresh** | **`7` ticks (~60s)**, **`665` reqs** (`~95`/tick) | `refresh_interval = 60`, `show_organogram = true` | **`95` req/refresh** (`CALCULATED`) | **Empirically Confirmed** |
| **Tx Pagination Share** | **`53.1%` of app GETs** (`488/919`; `481` `limit=500`) | `P_run=15`, `P_new=5`, `P_idle=1` | `~64.7%` in Model A | **Confirmed Dominant Driver** |
| **Heartbeat Cadence** | **`12` `PATCH /profiles` + `7` `400` token retries** (`3.00m`) | `23` active profiles (`7` today) | `60` req/hr/tab (`20 × 3`) | **Empirically Confirmed** |

---

## 19. Consolidated Findings Register

| Finding ID | Title | Sev | Evidence Class | Source | Affected Modules | Root Cause | Resource Impact | Security Impact | Data Integrity Impact | PWA Impact | Recommended Solution | Verification Status | Target Phase |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **`DATA-001`** | Potential 1,000-Row Tx Truncation | **P0** | `MEASURED` + `STATIC` | Phase 0 DB (`7,229` rows, `max_rows=1000`), `daily-entry.ts:385` | Daily Entry, Daily Report | Unpaginated `.from(tx)` queries hit PostgREST `1,000` cap | Low extra reqs when paginated (`+1–2`) | None | **Critical** (`PREV`/`PRESENT` corruption if floor >1,000) | Corrupts offline stock sync | Paginate or SQL balance RPC | Risk confirmed; per-floor >1k unverified | **Phase 0D** → **Phase 1** |
| **`SCHEMA-001`** | Missing `needle_daily_sheets.req_no` | **P1** | `MEASURED` | CSV (`5× 42703` / `HTTP 400`), `daily-entry.ts:368` | Daily Entry, Daily Report | Migration `20261024090000` unapplied on live DB | `5` failed SQL+HTTP calls per sheet opens | None | `sheetId=null`, wrong operator fallback on Daily Report | Breaks sheet header sync | Apply `20261024090000` cleanly after Phase 0D audit | **Confirmed in Production** | **Phase 0D** → **Phase 1** |
| **`SUSP-004`** | Legacy Assignment Table Names (`404`) | **P1** | `MEASURED` + `STATIC` | Phase 0 `HEAD 404`, `daily-entry.ts:1628,1643` | Transfer Edit/Delete Reconcile | Queries dropped `needle_*_floor_assignments` | `404` errors on reconcile | None | Stale offline assignment cache after transfer edit/del | Breaks offline reconcile | Update to `normal_needle_*` / `idle_needle_*` | **Table 404 Confirmed**; runtime transfer untested | **Phase 0D** → **Phase 1** |
| **`AUTH-002`** | Recurring `3m` `auth/v1/token` `400` | **P1** | `MEASURED` + `STATIC` | CSV (`7× POST 400` @ `180s`), `presence-provider.tsx:44` | Auth, Middleware, Presence | Expired refresh token + `fetch` follows `/login` redirect silently | `20/hr` wasted Edge+Auth logs/tab | Stale session not redirected cleanly | Pending sync may fail silently | Offline auth recovery loop | Inspect status/redirect on heartbeat; clear/redirect on 401 | **Confirmed in Production** (body in Phase 0C) | **Phase 0C** → **Phase 1** |
| **`API-002`** | Multi-Pass `3x–4x` Historical Tx Scans | **P0** | `MEASURED` + `STATIC` | CSV (`481` `limit=500`, `105×` 15p loops), `dashboard/display` services | Dashboard, Display, Reports | `getDashboardDataWithReports` scans tx `3x` (`4x` TV) | **~52–65% of all HTTP**, major `Egress` (`3.57 GB`) | Preserves floor scope | Parity critical on refactor | Slows cold/warm sync | Single-pass consolidated fetch + scoped cache / SQL RPC | **Confirmed in Production** | **Phase 0B/0D** → **Phase 2–4** |
| **`POLL-001`** | Unconditional `60s` TV Poll & `3m` Heartbeat | **P0** | `MEASURED` + `STATIC` | CSV (`7` `60s` TV ticks, `12` `PATCH`es), `DisplayRotation.tsx:219` | Digital Display, Presence, Dash | Polling ignores RT health; heartbeat ignores hidden tab | **`70.4%` of CSV sample** (`~91%` modeled) | Low | Freshness via RT + 600s fallback | Drains mobile battery/data | Gate TV poll on RT health; `15m` visible-only heartbeat | **Confirmed in Production** | **Phase 0B** → **Phase 1/5** |
| **`REALTIME-001`** | `profiles` in TV RT + Full Reload on Org | **P1** | `MEASURED` + `STATIC` | CSV (`0` cross-user reloads), `20261207000000`, `use-digital-display-realtime.ts` | Digital Display, Organogram | `profiles` `REPLICA IDENTITY FULL` + `onOrganogramChange` reloads all 95 queries | Own-user heartbeat reload (`20/hr`) + WAL | `authenticated_select_own_profile` blocks others | Keep live Organogram via `/api/organogram` | Unnecessary payload reload | Remove `profiles` from TV RT; route org changes to `/api/organogram` | **RLS isolation confirmed** | **Phase 0C** → **Phase 1** |
| **`API-001`** | Sidebar `<Link>` Prefetch Fan-Out | **P0** | `STATIC TRACE` | `sidebar.tsx:81-89,272,334,366` | Navigation, Auth/RBAC | `16` `<Link>`s without `prefetch={false}` | `85` burst calls on cold open | None | None | **Blocks `10–20 KBps`** startup | Set `prefetch={false}` on Sidebar `<Link>`s | Static confirmed | **Phase 0B** → **Phase 1** |
| **`AUTH-001`** | Per-Request `2x` `auth/v1/user` | **P0** | `MEASURED` + `STATIC` | CSV (`83` calls MW+Node), `middleware.ts:51`, `auth/index.ts:14` | All Protected Routes/APIs | MW → App Router boundary re-runs `getUser()`; `ES256` JWKS live | **`50%` of all Auth calls** | **Critical** (spoof/revocation guard) | None | Doubles auth RTT on `10–20 KBps` | Evaluate `getClaims()` / HMAC handoff in Phase 0C | **Confirmed in Production** | **Phase 0C** → **Phase 2** |
| **`RBAC-001`** | Intra-Request `2x` `profiles` & Uncached Perms | **P1** | `MEASURED` + `STATIC` | CSV (`76` `profiles`, `49` `role_permissions`), `permissions/index.ts:15` | Auth, RBAC | `getCurrentProfile` omits `roles.active`; no role perm cache | `50%` auth `profiles` + `49` RBAC GETs | **Critical** (revocation lag) | None | Extra DB hops | Join `roles.active` once; tag-cached role perms | **Confirmed in Production** | **Phase 0C/0B** → **Phase 2–3** |
| **`CACHE-001`** | Zero Server Reference Caching | **P1** | `MEASURED` + `STATIC` | CSV (`50` `floors`, `38` `settings`, `35` `norm_assign`, `39` `items`) | Dashboard, Display, Entry, Reports | `no-store`/Admin queries on static catalogs | **`~20%` of app GETs** | Filter floors per actor *after* cache | Mutation invalidation required | Critical for slow links | Tagged server TTL cache + mutation invalidation | **Confirmed in Production** | **Phase 0B** → **Phase 3** |
| **`API-003` / `RENDER-002`** | Redundant Daily Entry Mount & Reconnect Races | **P1** | `STATIC TRACE` | `daily-entry-shell.tsx:232,254,1001,1077,1142` | Daily Entry | Ignores SSR props; double reconnect; `pendingCount` listener thrash | `36` mount calls + double sync | Preserves server auth on save | Race window on concurrent drain | **Hurts `10–20 KBps`** & offline queue | Reuse SSR props, 6h IDB TTL, drain mutex | Static confirmed | **Phase 0A/0B** → **Phase 1/5** |
| **`SYNC-001`** | Unbounded `30s` Retry Without Backoff | **P2** | `STATIC TRACE` | `daily-entry-shell.tsx:1033-1060` | Daily Entry Offline Queue | Resets `'failed'` → `'pending'` every `30s` forever | `120/hr` per stuck tab | Pause & alert on 401/403 | Prevents silent data loss | Core PWA sync reliability | Exponential backoff + auth error pause | Static confirmed | **Phase 0A** → **Phase 5** |
| **`CLIENT-001` / `RENDER-001`** | `PresenceProvider` `[user]` Churn | **P1** | `STATIC TRACE` | `presence-provider.tsx:26-64` | Presence, AppShell | Object ref `[user]` restarts WS & timer on `router.refresh()` | Realtime churn + re-renders | Preserves `user.id` switch | None | Unstable mobile WS | Primitive `[user?.id, ...]` deps + `useMemo` | Static confirmed | **Phase 0B** → **Phase 1** |
| **`REALTIME-002`** | Unfiltered Dashboard Realtime | **P1** | `STATIC TRACE` | `use-dashboard-realtime.ts:64-100` | Dashboard | No `floor_id` filter; triggers full `88`-req reload | `88` reqs per shift edit | Keeps server filter | Live KPI consistency | Heavy shift traffic | Consolidate backend + filter single floor | Static confirmed | **Phase 0B/0C** → **Phase 6** |
| **`API-004` / `API-005` / `RENDER-003`..`004`** | Report Duplicates, `revalidatePath` Spam & Mount Fetch | **P2** | `STATIC TRACE` | `daily-report-service.ts:144-233`, `daily-entry.ts:804,976`, `dashboard-client.tsx:125` | Daily/Monthly Reports, Dash | Re-reads sheets/items/settings; `11x revalidatePath`; empty mount | `3–15` extra reqs/action | None | Operator attribution gap w/ `SCHEMA-001` | Extra round-trips | Single-pass report, dedupe `revalidatePath`, SSR hydrate | Static confirmed | **Phase 0B** → **Phase 4–5** |
| **`SUSP-005`** | `21/23` Profiles Missing Thumbnails | **P3** | `MEASURED` | Phase 0 DB (`21/23` `avatar_thumbnail_path IS NULL`) | Profile, Header, Organogram | Dual-image migration `20261214000000` applied without backfill run | One-time backfill calls | None | Header falls back to initials | Pre-cached thumbs improve PWA | Run `scripts/backfill-avatar-thumbnails.ts` after review | **Confirmed in DB** | **Phase 1 / Ops** |

---

## 20. Updated Master Baseline Metrics

Preserving `BL-001` through `BL-030` from Phase 0 and adding `BL-031` through `BL-041` from CSV/usage evidence:

| Metric ID | Metric | Updated Baseline Value | Unit | Obs. Window | Evidence Source & Class | Confidence | Limitations & Future Comparison Method |
|---|---|---:|---|---|---|---|---|
| **BL-001** | Total Supabase API requests per day | `156,832` *(Mod A sum)* / `187,232` *(Mod B sum)*; `UNAVAILABLE` live 24h | req/day | Model (24h `UNAVAIL.`) | Phase 0 math corrected (`CALCULATED`) | Medium | Compare matching 24h weekday Log Explorer count |
| **BL-002** | Total API requests per billing period | `UNAVAILABLE` *(est. `4.08M–4.87M`)* | req/period | Billing | Corrected `× 26` (`ESTIMATED`) | Low-Med | Full billing export required |
| **BL-003** | Log ingestion per day | `UNAVAILABLE` *(cycle avg unknown w/o start date)* | MB/day | Billing | Screenshot lacks dates (`UNAVAILABLE`) | Low | Compare 24h Billing delta after deploy |
| **BL-004** | Log ingestion per billing period | **`1.352`** *(135.2% of 1 GB)* | **GB** | Billing cycle | **Usage Screenshot (`MEASURED`)** | **High** | Cycle dates & org scope unstated; compare Billing UI |
| **BL-005**–**BL-010** | Cold Dash / Warm Dash / DE Init / DE Switch / Daily Rep / Monthly Rep | `180–188` / `88` (`2`-flr `~32–38`) / `36–42` / `11` / `15–22` / `12–20` | requests | Per op | Phase 0 `CALCULATED` + CSV `2`-flr check | High | Measure median of 3 staging runs via fetch counter |
| **BL-011** | Digital Display refresh (`16` floors) | **`95`** *(verified `~95/tick` in 7 ticks)* | requests | Per refresh | **CSV + Phase 0 (`MEASURED`/`CALC.`)** | **High** | Verify in isolated `/api/digital-display` trace |
| **BL-012** | Digital Display requests per hour | **`~5,700`** *(poll-only `60×95`; `665` in `7`m CSV)* | req/hr/TV | 7m / 1h | **CSV + Phase 0 (`MEASURED`/`CALC.`)** | **High** | Compare 1h staging TV trace |
| **BL-013**–**BL-014** | Idle foreground / background reqs per hour | **`60`** (`20 × 3`) + `20` `400` retries if stale session | req/hr/tab | 20.1m CSV | **CSV (`PATCH` 3m) + `STATIC` (`MEASURED`)** | **High** | Verify 60m visible & hidden tab capture |
| **BL-015**–**BL-017** | Auth / Profile / Role Perm reqs per day | `UNAVAILABLE` live *(CSV `83` / `88` / `49` in 20.1m)* | req/day | 20.1m CSV | **CSV (`MEASURED`)** / 24h `UNAVAILABLE` | High (20m) | Normalize per-hour/24h via Log Explorer |
| **BL-018** | Realtime peak concurrent connections | **`9`** *(4.5% of 200)* | connections | Billing | **Usage Screenshot (`MEASURED`)** | **High** | Track in Usage dashboard |
| **BL-019** | Realtime messages per billing period | **`11,882`** *(0.59% of 2M)* | messages | Billing | **Usage Screenshot (`MEASURED`)** | **High** | Track in Usage dashboard |
| **BL-020**–**BL-023** | Cold/Warm transfer & `10`/`20 KBps` usability | `UNAVAILABLE` *(`125–295 KB` / `2–12 KB` `HIST.`)* | KB / sec | N/A | `UNAVAILABLE` | Low | Measure via Playwright HAR on `next start` |
| **BL-024**–**BL-030** | IDB, Asset Cache, Origin Storage, Queue, RAM, Sync/RT Latency | `0` SW cache; IDB `v5` `12` stores; runtime `UNAVAIL.` | MB / ops / s | N/A | `STATIC TRACE` / `UNAVAILABLE` | High (struct.) | Capture `storage.estimate()` & HAR on staging |
| **BL-031** | **CSV sample app Edge request count** | **`945`** *(raw `987` − `42` audit/infra)* | requests | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Compare matching `20m` peak window |
| **BL-032** | **CSV observation duration & avg rate** | **`20.11`** min (`47.00` app req/min; `49.08` raw) | min / req/m | `04:24–04:44Z` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Full 24h Log Explorer export preferred |
| **BL-033** | **Peak requests per calendar second** | **`10`** *(`04:29:42Z`)* | req/s | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Peak 1s bucket in Log Explorer |
| **BL-034** | **Peak app requests per minute** | **`128`** *(raw `149` at `04:31Z`; `123` at `04:29Z`)* | req/min | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Peak 1m bucket in Log Explorer |
| **BL-035** | **Transaction GET traffic percentage** | **`53.10%`** (`488 / 919` app GETs; `51.90%` paginated) | % of GETs | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | `(running+new+idle GETs) / app GETs` |
| **BL-036** | **Authentication-related traffic share** | **`22.63%`** of GETs (`208/919`); **`24.55%`** of Edge (`232/945`) | % | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | `(user+token+profiles+role_perms) / total` |
| **BL-037** | **Recurring `AUTH-002` failure frequency** | **`7`** failures (`20.0 / hr` per stale tab, `180s` cadence) | failures | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Count `POST /auth/v1/token status=400` |
| **BL-038** | **Schema-related HTTP failures (`SCHEMA-001`)** | **`5`** (`GET needle_daily_sheets 400`, `42703`) | failures | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Target **`0`** post-migration |
| **BL-039** | **PostgreSQL error occurrences** | **`5`** (`100%` `SCHEMA-001` `42703`; `0` other SQL errors) | errors | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Target **`0`** |
| **BL-040** | **Audit-generated request count in CSV** | **`39`** (`37` `HEAD` + `2` `GET`) | requests | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Excluded from `BL-031` |
| **BL-041** | **Repeated historical scan loop (`running`)** | **`7`** full `15`-page × `3`-pass loops (`315` + `7` txfr = `322`) | GETs | `20.108 min` | **`supabase_logs.csv` (`MEASURED`)** | **High** | Verify `<= 1` pass per refresh |
| **BL-042** | **Uncached Egress (Billing)** | **`3.57`** *(71.4% of 5 GB)* | **GB** | Billing cycle | **Usage Screenshot (`MEASURED`)** | **High** | Track alongside `BL-004` |

---

## 21. PWA-Relevant Findings and Dependencies

Before adding a Service Worker, Web App Manifest, or advanced offline precaching (`10–20 KBps` target), the following prerequisites are confirmed:

1. **Must Fix Integrity & Schema Bugs First:** `DATA-001` (`1,000`-row truncation risk on `getDailyEntrySheetAction`), `SCHEMA-001` (missing `needle_daily_sheets.req_no`), and `SUSP-004` (`404` legacy tables in `getOfflineStockHistorySyncAction`) must be resolved in Phase 0D/Phase 1 so local IndexedDB (`mcd_erp_daily_entry_v1` v5, `12` stores) never persists truncated balances or fails transfer reconciliation.
2. **Must Resolve `AUTH-002` Before Background Sync:** A Service Worker or Background Sync queue cannot safely run while stale tabs loop `POST /auth/v1/token 400` every 3 minutes; offline-capable auth expiry detection must pause pending queue drains and prompt re-authentication cleanly.
3. **Must Eliminate Prefetch & Mount Congestion for `10–20 KBps`:** `15` concurrent Sidebar `?_rsc=` prefetches (`API-001`) + `3` redundant mount Server Actions (`API-003`) will starve `80–160 kbps` connections regardless of Service Worker shell caching.
4. **Cross-User Isolation & Permission Revocation:** `mcd_erp_daily_entry_v1` already prefixes `sheet_key` by `userId`, but any Service Worker runtime cache (`CacheStorage`) must **never** cache authenticated RSC/JSON responses across user sign-outs (`Clear-Site-Data` / explicit cache wipe on logout or user switch).

---

## 22. Revised Optimization Priorities

Re-ordered strictly by **Data Integrity & Correctness → Schema/Auth Reliability → High-Volume Query/Egress Reduction → Bandwidth & PWA Readiness**:

| Priority | Item | Category | Risk / Complexity | Target Implementation Phase |
|---:|---|---|---|---|
| **1** | **`DATA-001` Stock History Pagination Audit & Fix** (`getDailyEntrySheetAction` + per-floor checks) | Data Integrity (`P0`) | Low-Med / Low | Phase 0D → Phase 1 |
| **2** | **`SCHEMA-001` Apply `20261024090000_daily_sheets_req_no.sql`** | Schema Integrity (`P1`) | Low (SQL DDL) / Low | Phase 0D → Phase 1 |
| **3** | **`SUSP-004` Fix Legacy Assignment Table Names** in `getOfflineStockHistorySyncAction` | Offline Integrity (`P1`) | Low / Low | Phase 0D → Phase 1 |
| **4** | **`AUTH-002` Heartbeat `400` / Redirect Loop Fix** (`PresenceProvider` checks session failure) | Auth Reliability (`P1`) | Low / Low | Phase 0C → Phase 1 |
| **5** | **`API-002` Single-Pass Historical Transaction Pipeline + Scoped Snapshot** | Request & Egress (`P0`) | Med / Med (**Parity Tests**) | Phase 0B/0D → Phase 4 |
| **6** | **`POLL-001` & `REALTIME-001` Digital Display RT-Gated Polling + Organogram Decoupling** | Request & Log (`P0`) | Low / Low (preserve 60s config) | Phase 0B/0C → Phase 1/5 |
| **7** | **`API-001` Sidebar `prefetch={false}`** (Immediate Quick Win) | Startup & `10–20 KBps` (`P0`) | Trivial / Very Low | Phase 1 |
| **8** | **`API-003`, `RENDER-002`, `SYNC-001` Daily Entry SSR Reuse, Mutex & Backoff** | Offline & `10–20 KBps` (`P1`) | Low-Med / Med | Phase 0A/0B → Phase 1/5 |
| **9** | **`CLIENT-001` / `RENDER-001` `PresenceProvider` Stability + `15m` Visible Heartbeat** | Realtime & Idle (`P1`) | Low / Low | Phase 1/5 |
| **10** | **`AUTH-001` & `RBAC-001` Auth/Profile Deduplication (`getClaims()` / HMAC / Role Cache)** | Auth/RBAC (`P0/P1`) | Med / **High Security** | **Phase 0C** → Phase 2–3 |
| **11** | **`CACHE-001`, `API-004/005`, `REALTIME-002` Tagged Reference Cache & Scoped RT** | Caching & Invalidation (`P1/P2`) | Med / Med | **Phase 0B** → Phase 3–6 |
| **12** | **PWA Foundation (Manifest, Service Worker Shell, Offline Sync Architecture)** | PWA Conversion | High | **Phase 0A/0B** → PWA Phases |

---

## 23. Updated Preliminary Audit Roadmap

```mermaid
flowchart LR
    P0["Phase 0 + 0.1<br/>Baseline Complete w/ Limitations"] --> P0D["Phase 0D (NEXT)<br/>Data Integrity, Schema & Pagination"]
    P0 --> P0C["Phase 0C<br/>RLS, Auth (AUTH-002/ES256) & RT Security"]
    P0D --> P0B["Phase 0B<br/>Unified Server & Device Caching"]
    P0C --> P0B
    P0 --> P0A["Phase 0A<br/>PWA Feasibility & Hardware Audit"]
    P0A --> P0B
    P0B --> P1["Phase 1+ (Separately Approved)<br/>Phased Implementation"]
```

| Phase | Scope | Key Inputs & Dependencies |
|---|---|---|
| **Phase 0** *(Done)* | Static trace, live DB counts, initial `BL-001..030` | Completed in [`PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0_SUPABASE_PRODUCTION_BASELINE_REPORT.md) |
| **Phase 0.1** *(Done)* | Consolidated CSV (`1,000` rows) + Usage screenshot baseline | This document |
| **Phase 0D** *(Recommended Next)* | Per-floor row counts (`DATA-001`), migration audit (`SCHEMA-001`), `SUSP-004` verify, `tx` index review | Read-only SQL / `HEAD` checks; blocks safe stock-pipeline refactoring |
| **Phase 0C** | Live `pg_policies`, Auth error logs (`AUTH-002`), `ES256` `getClaims()` security boundary, Realtime RLS | Depends on owner Postgres policy/Auth log snippet; gates Phase 2–3 |
| **Phase 0A** | PWA Service Worker constraints, IDB v5 audit, `navigator.storage` & `10–20 KBps` browser test plan | Isolated staging `next build && next start` |
| **Phase 0B** | Unified server `unstable_cache`/tags + IDB TTL + invalidation matrix | Depends on Phase 0A, 0C, 0D |
| **Phase 1+** | Separately approved implementation phases | Requires explicit user sign-off |

**Recommended Next Phase:** **Phase 0D — Data Integrity, Schema Mismatch, and Pagination Audit** (to immediately verify per-floor transaction row counts against `max_rows = 1,000`, `needle_daily_sheets.req_no`, and `SUSP-004` before any optimization work).

---

## 24. Remaining Telemetry Requirements

| Missing Evidence | Why It Matters | Blocks Planning? | Blocks Implementation? | Safe Collection Method |
|---|---|---|---|---|
| **Full 24h weekday API Gateway counts & full billing totals** | `supabase_logs.csv` covers only `20.11m` (`1,000`-row cap) | No | No (needed for post-deploy before/after) | Run Log Explorer SQL aggregation (`COUNT(*) GROUP BY path` over 24h) |
| **Billing-cycle start/end dates & Project vs Org usage scope** | Confirms daily ingestion burn rate & whether `1.352 GB` is single-project | No | No | Screenshot Billing page header & project selector |
| **Active TV device count, hours & account topology** | CSV showed `1` TV active for `7`m; 12h/2-TV assumption unverified | No | No | Operational confirmation from factory/admin |
| **Vercel active deployment commit SHA & runtime invocations** | Confirms whether `3eac440` or `a142fc7` is live on Vercel | No | Partial (for `SUSP-005` / deploy diff) | Vercel Dashboard → Deployments screenshot/SHA |
| **Service-level Log Ingestion breakdown & Auth `400` error text** | Quantifies Gateway vs Auth vs Postgres share & exact `AUTH-002` error code | No | Phase 0C (`AUTH-002` confirmation) | Supabase Logs → Auth (`status=400` `event_message` redacted) |
| **Per-floor transaction row counts (`DATA-001`)** | Determines if any single floor already exceeds `1,000` rows | **Yes (Phase 0D)** | **Yes (Phase 1 `DATA-001`)** | `16` read-only `HEAD` `count=exact` queries or SQL `GROUP BY floor_id` |
| **Verified live `pg_policies` & `supabase_realtime` publication tables** | Confirms no manual RLS drift on `profiles` or `needle_*` | **Yes (Phase 0C)** | **Yes (Phase 2 / RT changes)** | Read-only SQL Editor query on `pg_policies` & `pg_publication_tables` |
| **Isolated `next build` bundle, IDB/RAM & `10–20 KBps` timings** | Required `BL-020..028` baseline for PWA (`10–20 KBps` target) | **Yes (Phase 0A)** | **Yes (PWA phases)** | Run against isolated staging/local Supabase (never production `.env.local`) |

---

## 25. Phase 0.1 Completion Assessment

**Selected Status: `COMPLETE WITH LIMITATIONS`**

**Justification:**
- All supplied production evidence (`1,000`-row `supabase_logs.csv` and Usage Dashboard metrics) has been independently parsed, validated, reconciled against Phase 0 DB counts and source code, and cleanly separated from audit-generated traffic (`39` calls) and Supabase infra probes (`3` calls).
- New critical findings (`SCHEMA-001`, `AUTH-002`, `DATA-001`) are fully documented with exact file/line references and incorporated into a unified 17-item findings register, updated `BL-001..BL-042` baseline table, revised optimization priorities, and `0D → 0C → 0A → 0B` audit roadmap.
- **Documented Limitations:** `supabase_logs.csv` represents a `20.11`-minute (`1,000`-row capped) window rather than a full 24-hour or monthly log; billing-cycle dates, Vercel deployment SHA, per-floor transaction counts, Auth error details, live `pg_policies`, and isolated `10–20 KBps` runtime captures remain unavailable and are queued cleanly into Phases 0D/0C/0A.

---

## 26. Final Recommendations

1. **Approve Phase 0D next** to inspect per-floor row counts (`DATA-001`), confirm `needle_daily_sheets` migration state (`SCHEMA-001`), and verify `SUSP-004` before touching any stock or UI code.
2. **Preserve functional requirements during optimization:** Keep server-side floor/category/account-state authorization strict, retain admin-configurable Digital Display refresh intervals, and retain automatic Organogram updates (decoupled cleanly to `/api/organogram`).
3. **Target quick, zero-security-risk log & egress reducers first after 0D/0C approval:** Fixing `DATA-001`/`SCHEMA-001`/`SUSP-004`/`AUTH-002`, adding `prefetch={false}` to Sidebar links, gating Display polling on Realtime health, and consolidating the `3x–4x` transaction scans directly address both the **`1.352 GB` (`135.2%`) Log Ingestion overage** and the **`3.57 GB` (`71.4%`) Egress consumption**.

---

## 27. Repository Integrity Verification

| Check | Pre-Phase 0.1 State | Post-Phase 0.1 State | Verification Result |
|---|---|---|---|
| **Branch** | `implement-1.00-PWA-switching-supabase-optimization` | `implement-1.00-PWA-switching-supabase-optimization` | **Unchanged** |
| **HEAD Commit** | `eac72e4` | `eac72e4` | **Unchanged (`0` commits)** |
| **Tracked Source / Config / Migration Files** | Clean (`0` modified) | Clean (`0` modified) | **Unchanged** |
| **Existing Reports (`site-reports/*`) & `supabase_logs.csv`** | Untouched | Untouched (`0` edits) | **Unchanged** |
| **New File Created** | N/A | [`site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/site-reports/PHASE_0.1_PRODUCTION_BASELINE_FINAL_REPORT.md) **only** | **Strictly compliant** |
| **Database / RLS / Publications / Local Storage / Deps** | Untouched | Untouched | **Zero changes** |
| **Scratch Analysis Scripts** | N/A | Stored strictly outside repo in `<appDataDir>/brain/.../scratch/` | **Clean tree** |

---

## 28. Implementation Approval Status

- **PHASE 0.1 STATUS:** **COMPLETE WITH LIMITATIONS**
- **IMPLEMENTATION STATUS:** **NOT STARTED**
- **SOURCE CODE MODIFICATIONS:** **NONE**
- **DATABASE MODIFICATIONS:** **NONE**
- **EXISTING REPORT MODIFICATIONS:** **NONE**
- **PWA IMPLEMENTATION:** **NOT STARTED**
- **AWAITING USER REVIEW AND EXPLICIT APPROVAL**
