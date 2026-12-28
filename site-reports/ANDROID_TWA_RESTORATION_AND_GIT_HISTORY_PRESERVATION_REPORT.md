# GMS MCD ERP — Android TWA Restoration & Git History Preservation Report

**Date:** 2026-12-28  
**Branch:** `restore/android-twa-apk` (branched from `origin/main` at `33464917e655357d60c7b11f5bbeeb9547e2a952`)  
**Status:** Prepared locally (uncommitted, unpushed, unmerged, undeployed — awaiting owner review)

---

## A. Git History

1. **Initial Branch:** `main`
2. **Initial Local HEAD:** `2069c4318069fc8e90a8e3cf5c9e36ec9ee8a5eb` (`fix(needle): update needle table component` — 1 commit ahead of `origin/main`, untouched and preserved on local `main`)
3. **Initial `origin/main` HEAD:** `33464917e655357d60c7b11f5bbeeb9547e2a952` (`feat(pwa): add PWA installation page, helpers, report updates, and tests`)
4. **Current Repository State:** Clean working tree on initial inspection; no existing worktrees outside `E:/PROJECT/htdocs/mcdERP`.
5. **Original Android Commit Relationships:**
   - `0c4bcbd` — `feat(android): add Android TWA project, assetlinks endpoint, GitHub workflow, and tests` (introduced 38 Android-only files/edits).
   - `8cd8d76` — `Merge pull request #23 from rafiqul-islam77/implement-1.00-PWA-switching-supabase-optimization` (parents: `4c5d4e2` and `0c4bcbd`; brought only the 38 Android changes into `main`).
   - `240102e` — `Update build-android-apk.yml` (parent: `8cd8d76`; upgraded `android-actions/setup-android@v3` → `@v4` with `packages: platform-tools` to avoid the obsolete `tools` package error).
6. **Original Merge Commit Analysis:** `8cd8d76` contained zero unrelated ERP modifications. All 38 files belonged strictly to the Android TWA implementation.
7. **Identified Rollback Commits:**
   - `c7f5cb1` — `Revert "Update build-android-apk.yml"` (reverted `240102e`)
   - `00390bb` — `Revert "Merge pull request #23 from rafiqul-islam77/implement-1.00-PWA-switching-supabase-optimization"` (reverted `8cd8d76`)
8. **Subsequent Commits Preserved:**
   - `3346491` (on `origin/main`) — PWA installation page (`/install`), `PUBLIC_ROUTES` update in `src/middleware.ts`, and report/test updates.
   - `2069c43` (on local `main`, ahead of `origin/main`) — untouched on local `main`.

---

## B. Restoration

9. **Selected Restoration Strategy:** **Strategy B — Targeted File Restoration** on a new branch (`restore/android-twa-apk`) created from `origin/main` (`3346491`).
10. **Explanation:** Subsequent commit `3346491` modified `src/middleware.ts` to add `'/install'` to `PUBLIC_ROUTES`. Targeted restoration recovers the exact Android files from `240102e` (including the `@v4` SDK setup fix) and applies only the minimal 1-line `config.matcher` exception and 13-line `.gitignore` block, avoiding any conflict or overwrite of newer code.
11. **Android Files Restored (36 new/restored files):**
    - `.github/workflows/build-android-apk.yml` (from `240102e` with `android-actions/setup-android@v4`)
    - `android/twa/` (32 files: Gradle config, `AndroidManifest.xml`, `twa-manifest.json`, icons, splash, `README.md`, `.gitignore`, `proguard-rules.pro`, `res/xml/filepaths.xml`)
    - `src/app/.well-known/assetlinks.json/route.ts`
    - `site-reports/ANDROID_APK_TWA_IMPLEMENTATION_REPORT.md`
    - `tests/phase10a-android-twa.test.ts`
12. **Android Files Already Present:** None (all 36 files had been removed by `00390bb`).
13. **Middleware Changes:** Minimal 1-line update to `config.matcher` in `src/middleware.ts` adding `\.well-known/assetlinks\.json|`. `'/install'` in `PUBLIC_ROUTES` and all authenticated route protections remain untouched.
14. **GitHub Actions Workflow Restoration:** Restored from `240102e` (NOT obsolete `8cd8d76` `@v3`). Supports `workflow_dispatch`, JDK 17 (Temurin), Android SDK Platform 35, Build Tools 35.0.0, Gradle 8.9, debug and secret-signed release APKs, signature/metadata verification, Digital Asset Links fingerprint output, and artifact upload.
15. **Android SDK Compatibility:** Uses `android-actions/setup-android@v4` with `packages: platform-tools`; does not install the discontinued `tools` package. Actual cloud APK execution remains **PENDING** (requires owner-approved push and manual `workflow_dispatch`).
16. **Digital Asset Links Restoration:** `src/app/.well-known/assetlinks.json/route.ts` restored using `ANDROID_TWA_SHA256_FINGERPRINT` with no fake/placeholder fingerprints.
17. **Android Signing Preservation:** Restored GitHub Secrets references (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) and `.gitignore` exclusions (`*.jks`, `*.keystore`, `*.p12`, `signing.properties`, `android/twa/` build outputs). No credentials committed or generated.

---

## C. Preservation

18. **Phase 8 Compatibility:** Preserved and verified (`phase8b1`, `phase8b2`, `phase8b3` tests pass).
19. **Phase 9 Compatibility:** Preserved and verified (`src/app/manifest.ts`, `public/sw.js`, `public/offline.html`, `public/icons/*`; all 5 tests pass).
20. **Phase 10 Compatibility:** Preserved and verified (`src/lib/offline/local-data/*`, `P10-CLEAR-EPOCH-001`; all 6 tests pass).
21. **Existing `/install` Page Compatibility:** Fully preserved (`src/app/install/page.tsx`, `src/components/pwa/install-page-client.tsx`, `src/lib/pwa/install-helpers.ts`, `'/install'` in `PUBLIC_ROUTES`, all 4 tests pass).
22. **Subsequent Commit Preservation:** `3346491` is the direct base of `restore/android-twa-apk`; `2069c43` remains untouched on local `main`.
23. **Unrelated Source-File Changes:** None.
24. **Git Ancestry Verification Status:** `git merge-base --is-ancestor 3346491 HEAD` succeeded (exit code `0`). Working tree changes remain uncommitted pending owner review.

---

## D. Testing

25. **TypeScript (`npm run typecheck`):** **PASS** (exit code `0`).
26. **ESLint (`npm run lint`):** **PASS** (exit code `0`, pre-existing `@typescript-eslint/no-explicit-any` warnings only; zero errors).
27. **Production Build (`npm run build`):** **PASS** (exit code `0`, 52/52 static pages generated; `/.well-known/assetlinks.json`, `/install`, and `/manifest.webmanifest` all built cleanly).
28. **Regression Tests (`npx tsx --test ...`):** **37 / 37 PASS** (exit code `0`):
    - `tests/phase10a-android-twa.test.ts` (3/3)
    - `tests/phase9-pwa-foundation.test.ts` (5/5)
    - `tests/phase10-advanced-indexeddb.test.ts` (6/6, including `P10-CLEAR-EPOCH-001`)
    - `tests/pwa-install-page.test.ts` (4/4)
    - `tests/phase8b1-dashboard-truncation.test.ts` (7/7)
    - `tests/phase8b2-historical-retrieval.test.ts` (5/5)
    - `tests/phase8b3-reference-caching.test.ts` (4/4)
    - `tests/critical-sync-hotfix.test.ts` (3/3)
29. **Android Workflow Validation:** YAML structure, `workflow_dispatch`, JDK 17, `setup-android@v4`, Gradle 8.9, signing secrets, and APK verification steps confirmed.
30. **Remaining Android Cloud-Build Requirements:** Pushing `restore/android-twa-apk` (after owner approval), configuring the 4 signing secrets in GitHub Actions (for `release` builds), triggering `workflow_dispatch`, and setting `ANDROID_TWA_SHA256_FINGERPRINT` in Vercel.

---

## E. Final Status

31. **Git Diff Summary:** Only the 36 restored Android files, 2 minimal edits (`.gitignore`, `src/middleware.ts`), and this report.
32. **Files Added:** `.github/workflows/build-android-apk.yml`, `android/twa/*` (32 files), `src/app/.well-known/assetlinks.json/route.ts`, `site-reports/ANDROID_APK_TWA_IMPLEMENTATION_REPORT.md`, `tests/phase10a-android-twa.test.ts`, `site-reports/ANDROID_TWA_RESTORATION_AND_GIT_HISTORY_PRESERVATION_REPORT.md`.
33. **Files Modified:** `.gitignore` (+13 lines), `src/middleware.ts` (`config.matcher` only).
34. **Files Removed:** None.
35. **Uncommitted Changes Preserved:** None existed before starting; all restoration changes are intentionally left uncommitted for review.
36. **Remaining Risks:** Note that local `main` has 1 unpushed commit (`2069c43` on `src/components/needle/needle-table.tsx`). If you merge `restore/android-twa-apk` via PR to `origin/main`, pull/rebase local `main` carefully so `2069c43` is retained.
37. **Required Owner Approvals:** Commit, push, PR/merge, and manual GitHub Actions APK build trigger.
38. **Final Readiness Assessment:** **READY FOR OWNER REVIEW**
