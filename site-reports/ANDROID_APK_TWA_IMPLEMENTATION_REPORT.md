# GMS MCD ERP — ANDROID APK (TWA) IMPLEMENTATION REPORT

**Milestone:** Phase 10A — Android APK Packaging (Cloud Build via GitHub Actions)  
**Date (Asia/Dhaka):** 2026-12-24  
**Branch / Base Commit:** `implement-1.00-PWA-switching-supabase-optimization` @ `0526d7835ffe0f3c9142cb85c6d8349dece56820`  
**Owner-Approved Strategy:** Complete build-ready **Trusted Web Activity (TWA)** project + **GitHub Actions** cloud APK build workflow (**zero local Android/Java/Gradle/Bubblewrap installations**, zero commit/push/deploy).

---

## 1. Executive Summary

A complete, build-ready Android **Trusted Web Activity (TWA)** project (`android/twa/`), official GMS launcher & splash icon derivatives, dynamic **Digital Asset Links** endpoint (`/.well-known/assetlinks.json`), auth-middleware exclusion, and manual **GitHub Actions** APK build workflow (`.github/workflows/build-android-apk.yml`) have been implemented **without installing any Android development tools on the local workstation**.

- **Zero changes** to existing ERP business rules, Supabase database schema/RPCs, authentication architecture, Phase 8 server caching, Phase 9 Service Worker (`public/sw.js`), or Phase 10 IndexedDB (`mcd_erp_daily_entry_v1`, `mcd_erp_analytics_cache_v1`, `mcd_erp_reference_cache_v1`).
- **APK binary status:** **PENDING CLOUD BUILD** — per owner instruction, no Java/Android SDK/Gradle/Bubblewrap tools were installed locally, and no code has been pushed to GitHub. Pushing and running the `Build GMS MCD ERP Android APK` workflow will generate, sign, verify, and upload `GMS-MCD-ERP-android.apk` (or debug APK for testing) as a downloadable artifact.

---

## 2. Initial Repository State

- **Branch:** `implement-1.00-PWA-switching-supabase-optimization`
- **HEAD:** `0526d7835ffe0f3c9142cb85c6d8349dece56820`
- **Pre-existing uncommitted changes (preserved untouched):**
  - `src/components/dashboard/dashboard-client.tsx` (Phase 10)
  - `src/components/layout/sidebar.tsx` (Phase 10)
  - `src/lib/offline/local-data/` (Phase 10 + `P10-CLEAR-EPOCH-001` fix)
  - `tests/phase10-advanced-indexeddb.test.ts`
  - `site-reports/PHASE_10_*.md`
- **Local PC tooling checked:** `node` & `npm` installed; `java`, `javac`, `keytool`, `gradle`, `bubblewrap`, `adb`, `emulator`, `sdkmanager`, `apksigner`, `zipalign` all **not installed** (left untouched per owner request).

---

## 3. Exact ERP Production Origin

Confirmed directly by project owner (`.env.local` contained only `APP_URL=http://localhost:3000`):

- **Production HTTPS Origin:** `https://gms-mcd.vercel.app`
- **Host:** `gms-mcd.vercel.app`
- **Start URL:** `https://gms-mcd.vercel.app/`
- **Web Manifest URL:** `https://gms-mcd.vercel.app/manifest.webmanifest`
- **Service Worker URL / Scope:** `https://gms-mcd.vercel.app/sw.js` (scope `/`)

---

## 4. Android Packaging Technology

- **Technology:** Official Google **Trusted Web Activity (TWA)** using `com.google.androidbrowserhelper:androidbrowserhelper:2.5.0` (standard Bubblewrap-compatible Gradle structure, `fallbackType: "customtabs"`).
- **Build Toolchain (Cloud Only — GitHub Actions `ubuntu-latest`):**
  - JDK `17` (Temurin via `actions/setup-java@v4`)
  - Android SDK (`android-actions/setup-android@v3`), `platforms;android-35`, `build-tools;35.0.0`
  - Gradle `8.9` (`gradle/actions/setup-gradle@v4`)
  - Android Gradle Plugin `8.7.3`
  - `minSdk 23`, `targetSdk 35`, `compileSdk 35`
- **No custom WebView, no duplicated Next.js source, no second backend or auth system.**

---

## 5. Android Package Name

- **Application ID / Package Name:** `com.gms.mcderp` (owner-approved permanent identity)
- **App Name:** `GMS MCD ERP`
- **Home Screen Short Label:** `MCD ERP`
- **Orientation:** Responsive / unrestricted (`android:screenOrientation="unspecified"`)
- **Theme / Colors:** Matched to `src/app/manifest.ts` — `#0F172A` (status/nav bar) & `#F8FAFC` (background/splash/adaptive icon background).

---

## 6. Application Version

- **Initial `versionName`:** `1.0.0`
- **Initial `versionCode`:** `1`
- Overridable per GitHub Actions run via workflow inputs (`-PversionName=... -PversionCode=...`).
- Future native APK updates **must** reuse `com.gms.mcderp` + the **same release keystore** and strictly increase `versionCode` (`2`, `3`, ...). Normal web/ERP/PWA changes deploy through Vercel without needing a new APK.

---

## 7. Application Icon Configuration

Reused the existing official GMS icons from `public/icons/` (`colorType: 2` opaque 8-bit RGB PNGs: `icon-512x512.png`, `icon-maskable-512x512.png`). No new logo or unrelated colors were introduced.

Generated crisp Android launcher & splash PNGs under `android/twa/app/src/main/res/`:

| Density / Resource | Dimensions | File(s) |
|---|---|---|
| `mipmap-mdpi` | `48x48` / `108x108` fg | `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` |
| `mipmap-hdpi` | `72x72` / `162x162` fg | `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` |
| `mipmap-xhdpi` | `96x96` / `216x216` fg | `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` |
| `mipmap-xxhdpi` | `144x144` / `324x324` fg | `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` |
| `mipmap-xxxhdpi` | `192x192` / `432x432` fg | `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png` |
| `mipmap-anydpi-v26` | Adaptive XML | `ic_launcher.xml`, `ic_launcher_round.xml` (`#F8FAFC` bg) |
| `drawable-nodpi` | `512x512` | `splash.png` (exact copy of `public/icons/icon-512x512.png`) |

---

## 8. Android Source Project

Isolated completely from Next.js under `android/twa/`:

- `android/twa/.gitignore`
- `android/twa/twa-manifest.json`
- `android/twa/settings.gradle`
- `android/twa/build.gradle`
- `android/twa/gradle.properties`
- `android/twa/gradle/wrapper/gradle-wrapper.properties`
- `android/twa/app/build.gradle`
- `android/twa/app/proguard-rules.pro`
- `android/twa/app/src/main/AndroidManifest.xml`
- `android/twa/app/src/main/res/**` (XML configs + all mipmap & splash PNGs)
- `android/twa/README.md` (complete keystore, secrets, build, Asset Links, install, and update guide)

Cloud build workflow: `.github/workflows/build-android-apk.yml`

---

## 9. Digital Asset Links Integration

Implemented as a Next.js App Router dynamic Route Handler at **`src/app/.well-known/assetlinks.json/route.ts`**:

- Confirmed built cleanly in `npm run build`: `ƒ /.well-known/assetlinks.json`.
- Excluded from auth redirect in **`src/middleware.ts`** (`\\.well-known/assetlinks\\.json` added to `config.matcher` negative lookahead); verified via regex unit test that `/.well-known/assetlinks.json` bypasses middleware while `/dashboard` and `/needle/daily-entry` remain protected.
- Reads **`ANDROID_TWA_SHA256_FINGERPRINT`** environment variable (supports comma-separated values for future key rotation), validates exact `32` colon-separated hex-byte SHA-256 format, and normalizes uppercase.
- **Zero fake or placeholder fingerprints:** returns HTTP `200 application/json` `[]` until the actual release certificate SHA-256 fingerprint is configured in Vercel.
- The GitHub Actions workflow automatically extracts the **actual** SHA-256 certificate digest from the signed APK via `apksigner verify --print-certs` and outputs a ready-to-use `assetlinks.json` artifact alongside the APK.

---

## 10. Android Signing Configuration

- **Never committed:** `*.jks`, `*.keystore`, `*.p12`, `signing.properties`, `local.properties`, `*.apk`, `*.aab` are explicitly ignored in **both** root `.gitignore` and `android/twa/.gitignore`.
- **Environment-driven Gradle signing (`android/twa/app/build.gradle`):** reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` strictly from environment variables.
- **GitHub Actions Secrets required for `release` builds:**
  1. `ANDROID_KEYSTORE_BASE64`
  2. `ANDROID_KEYSTORE_PASSWORD`
  3. `ANDROID_KEY_ALIAS`
  4. `ANDROID_KEY_PASSWORD`
- **Secret safety:** Keystore is decoded to `$RUNNER_TEMP/release.keystore` (`chmod 600`), never echoed, `keytool` uses `-storepass:env`, and an `if: always()` step shreds/deletes the file after the build.
- **Debug builds (`build_type: debug`):** work without signing secrets for early testing only (clearly named `GMS-MCD-ERP-android-debug.apk` — **not** for production distribution).

---

## 11. Actual APK Generation Status

- **Status:** **BLOCKED (Locally by design) / READY FOR GITHUB ACTIONS CLOUD BUILD**
- No local Android SDK / JDK / Gradle / Bubblewrap installed per owner directive (`A3`).
- Repository has not been pushed yet (pushing without owner approval is prohibited).
- Full workflow `.github/workflows/build-android-apk.yml` is committed-ready (`workflow_dispatch`, 270 lines, 0 tabs, input regex validation, `apksigner verify`, `aapt` permission gate, artifact upload).

---

## 12. APK Output Path (Upon Cloud Build)

- **Release artifact:** GitHub Actions artifact `gms-mcd-erp-android-release-v<version>-c<code>` -> **`GMS-MCD-ERP-android.apk`** + **`assetlinks.json`**
- **Debug artifact (testing only):** GitHub Actions artifact `gms-mcd-erp-android-debug-v<version>-c<code>` -> **`GMS-MCD-ERP-android-debug.apk`** + **`assetlinks-debug.json`**

---

## 13. APK File Size

- **Not yet generated** (pending first GitHub Actions cloud build). Typical `androidbrowserhelper:2.5.0` TWA APK size is ~`2–5 MB` (estimate only — exact size will appear in the GitHub Actions run summary).

---

## 14. APK Signing Verification

- **Local:** Pending cloud build.
- **Automated in workflow:** runs `apksigner verify --verbose --print-certs`, verifies a valid SHA-256 certificate digest exists, checks `aapt dump badging`, and fails the build if any dangerous Android permission appears in `aapt dump permissions`.

---

## 15. Installation Results

- **Status:** **Not Tested** (no APK generated locally; no Android device/emulator connected).
- Direct installation guide (no Google Play required) is documented in `android/twa/README.md`: download APK -> tap file -> allow **Install unknown apps** -> Install -> open **GMS MCD ERP** (`MCD ERP`).

---

## 16. Android Runtime Results

- **Verified on real Android:** Not Tested (pending cloud APK build).
- **Verified on emulator:** Not Tested.
- **Verified by static/build inspection:** Project structure, Gradle config, manifest attributes, icon PNG dimensions, Digital Asset Links route, middleware matcher, and Next.js production build (**PASS**).
- **Pending live HTTPS deployment:** `/.well-known/assetlinks.json` deployment on `https://gms-mcd.vercel.app` and `ANDROID_TWA_SHA256_FINGERPRINT` configuration.

---

## 17. Authentication Compatibility

- Preserved 100%. The TWA launches `https://gms-mcd.vercel.app/` directly in Chrome's engine; Employee ID login, logout, session cookies, Supabase Auth `getUser()`, Role Matrix, floor/category permissions, and middleware protection remain authoritative and unmodified.
- Only `/.well-known/assetlinks.json` bypasses `src/middleware.ts`.

---

## 18. IndexedDB Compatibility

- All three IndexedDB databases remain completely untouched inside Chrome/TWA origin storage:
  - `mcd_erp_daily_entry_v1` (v`5`, `12` stores)
  - `mcd_erp_analytics_cache_v1` (v`1`, `2` stores, `schemaVersion: 2`)
  - `mcd_erp_reference_cache_v1` (v`1`, `1` store, incl. `P10-CLEAR-EPOCH-001` fix)

---

## 19. Existing PWA Compatibility

- `public/sw.js`, `src/app/manifest.ts`, `src/components/pwa/service-worker-registrar.tsx`, and `public/offline.html` were **not modified**.
- `tests/phase9-pwa-foundation.test.ts`: **5 / 5 PASS**.

---

## 20. Offline Limitations

- A TWA does not add new native offline synchronization; it preserves the exact Phase 9/10 PWA offline behavior (offline fallback `/offline.html` for uncached full-page navigations and existing Daily Entry local draft/queue storage). Phase 11 incremental sync has **not** been started.

---

## 21. Security Findings

- **Permissions:** Only `android.permission.INTERNET` declared. Zero dangerous permissions (Camera, Microphone, Location, Contacts, SMS, Phone, External Storage). Workflow enforces an automated `aapt` check blocking dangerous permissions.
- **Secrets:** Zero Supabase credentials, service-role keys, keystores, or passwords anywhere in `android/twa/` or `.github/workflows/build-android-apk.yml`.
- **Origin trust:** Only `https://gms-mcd.vercel.app` is declared in `autoVerify` and `asset_statements`.
- **Workflow injection hardening:** `version_name` and `version_code` inputs are strictly validated with regex before passing to Gradle.

---

## 22. Modified & Created Files

**Modified:**
- `src/middleware.ts` (`+1/-1`: exclude `\\.well-known/assetlinks\\.json` in `config.matcher`)
- `.gitignore` (append Android signing/build ignore patterns)

**Created:**
- `src/app/.well-known/assetlinks.json/route.ts`
- `.github/workflows/build-android-apk.yml`
- `android/twa/.gitignore`
- `android/twa/twa-manifest.json`
- `android/twa/settings.gradle`
- `android/twa/build.gradle`
- `android/twa/gradle.properties`
- `android/twa/gradle/wrapper/gradle-wrapper.properties`
- `android/twa/app/build.gradle`
- `android/twa/app/proguard-rules.pro`
- `android/twa/app/src/main/AndroidManifest.xml`
- `android/twa/app/src/main/res/**` (XML configs + 16 launcher/adaptive/splash PNGs)
- `android/twa/README.md`
- `tests/phase10a-android-twa.test.ts`
- `site-reports/ANDROID_APK_TWA_IMPLEMENTATION_REPORT.md`

### Local Verification Results

| Check | Result |
|---|---|
| `tests/phase10a-android-twa.test.ts` | **`3 / 3 PASS`** (`0` fail) |
| Phase 1–10 suites (earlier run in session, unchanged files) | **`70 / 70 PASS`** (`0` fail) |
| `npm run typecheck` | **PASS** (`TYPECHECK_EXIT=0`) |
| `npm run lint` | **PASS** (`LINT_EXIT=0`, pre-existing warnings only) |
| `npm run build` | **PASS** (`BUILD_EXIT=0`, `51/51` pages, `ƒ /.well-known/assetlinks.json` present) |

---

## 23. Deployment Requirements (Owner Actions)

1. Review and approve committing & pushing the Phase 10 + Phase 10A changes to GitHub.
2. Generate the permanent release keystore once (see `android/twa/README.md` Section 1) and back it up securely outside Git.
3. Add the 4 GitHub Actions Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
4. Run **GitHub -> Actions -> Build GMS MCD ERP Android APK** (`build_type: release`, `version_name: 1.0.0`, `version_code: 1`) and download **`GMS-MCD-ERP-android.apk`** + **`assetlinks.json`**.
5. Set **`ANDROID_TWA_SHA256_FINGERPRINT`** in Vercel Production env vars to the actual release SHA-256 fingerprint and redeploy Vercel.
6. Verify `https://gms-mcd.vercel.app/.well-known/assetlinks.json` returns HTTP `200 application/json` publicly (no redirect to `/login`).
7. Install `GMS-MCD-ERP-android.apk` on a real Android phone and verify fullscreen standalone TWA launch, login, navigation, Back button, logout, account switching, offline fallback, and Daily Entry behavior.

---

## 24. Remaining Blockers

1. **Cloud APK build not yet triggered** (requires owner-approved Git push + GitHub Actions secrets for release signing).
2. **Release keystore & SHA-256 fingerprint not yet generated** (must be created and backed up securely by owner).
3. **Live Vercel deployment of `/.well-known/assetlinks.json` pending** (required for fullscreen standalone mode without browser URL bar).
4. **Real Android device installation & runtime QA pending** generated APK.

---

## 25. Final APK Readiness Assessment

- **Project & Cloud Build Pipeline:** **READY** (build-ready TWA Gradle project, official GMS launcher/splash icons, hardened GitHub Actions workflow, dynamic Digital Asset Links route, passing tests/typecheck/lint/build).
- **Installable APK & Fullscreen Verification:** **PENDING** owner push, release keystore secrets, GitHub Actions run, Vercel env var deployment, and real Android device QA.
