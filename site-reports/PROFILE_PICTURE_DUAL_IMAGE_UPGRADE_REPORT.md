# Profile Picture Dual-Image & 20 MB Upload Upgrade Report

## 1. Previous Implementation Analysis

Prior to this upgrade, the profile picture subsystem worked as follows:

- **Upload Limit & Processing:** [`src/lib/profile-picture/validation.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/validation.ts) capped uploads at **1 MB** (`1048576` bytes), and [`src/components/profile/profile-picture-manager.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/profile/profile-picture-manager.tsx) downscaled every cropped portrait to a fixed `525 × 675` canvas and recompressed images down to fit under 1 MB.
- **Transport:** `ProfilePictureManager` submitted `multipart/form-data` directly to `POST /api/employees/[id]/avatar` ([`src/app/api/employees/[id]/avatar/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts)), which would hit Vercel's **4.5 MB** serverless request-body limit for high-resolution uploads.
- **Single-File Storage & Header Usage:** `public.profiles` stored a single `avatar_path`, and [`src/components/layout/header.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/header.tsx) called `buildAvatarUrl(user.id, avatarPath)` — causing the global header avatar on every page to download the same image file intended for full portrait displays.
- **Storage Bucket:** Private Supabase Storage bucket `employee-avatars` (`supabase/migrations/20261125120000_employee_delete_and_avatar.sql`) enforced `file_size_limit = 1048576`.

---

## 2. New Upload Limit (20 MB)

- Updated `MAX_PROFILE_PICTURE_BYTES` to **`20 * 1024 * 1024` (20 MB)** and `MAX_PROFILE_PICTURE_LABEL` to `'20 MB'` across:
  - [`src/lib/profile-picture/validation.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/validation.ts) (`validateAvatarFileMetadata`, `inspectAndValidateImageBuffer`)
  - [`src/app/api/employees/[id]/avatar/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts) (`prepare`, `commit`, and `multipart/form-data` fallback)
  - [`src/components/profile/profile-picture-manager.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/profile/profile-picture-manager.tsx) (UI hints, validation errors, crop preview text)
  - [`supabase/migrations/20261214000000_profile_picture_dual_image.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261214000000_profile_picture_dual_image.sql) (`storage.buckets.file_size_limit = 20971520`)
- Supported image formats remain **JPG, JPEG, PNG, and WebP**, validated by file extension, normalized MIME type, binary magic bytes, total byte length (`<= 20 MB`), and structural image dimensions (`1..16000` px).

---

## 3. Original Image Handling

- **Resolution & Quality Preservation:** Removed the fixed `525 × 675` downscale in `ProfilePictureManager` and introduced `computePortraitCropBoxes` in [`src/lib/profile-picture/validation.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/validation.ts):
  - When no zoom/pan offset was applied and the source image already matches the `35:45` (`7:9`) passport aspect ratio within `<= 1.5%`, the **unmodified original `File` bytes** are uploaded directly.
  - When cropped or panned, the cropped region is exported at **native cropped pixel resolution** (clamped only if pixel area exceeds browser-safe `16,000,000` px), preserving `35:45` proportions cleanly with high-quality export (lossless PNG for PNG sources, `0.96` quality for JPEG/WebP; only stepping compression or switching format if lossless PNG crop output exceeds 20 MB).
- Used exclusively on the **Organogram** (`buildAvatarUrl`), **Individual Employee Profile Page** (`ProfilePictureManager`), and **Digital Display** (`Organogram` data source).

---

## 4. Thumbnail Generation Methodology

- Automatically generated in the browser during the same save action using native HTML5 `<canvas>` (zero external/heavy image libraries added):
  - `computePortraitCropBoxes` extracts an upper-weighted `1:1` square crop (`thumbSy = sy + (sh - squareSide) * 0.16`) from the user's selected passport framing so circular avatars frame faces properly without stretching or clipping.
  - Drawn cleanly to `128 × 128` (`THUMBNAIL_WIDTH = 128`, `THUMBNAIL_HEIGHT = 128`) with `imageSmoothingQuality = 'high'`.
  - Encoded as **WebP** iterating qualities `[0.9, 0.84, 0.76, 0.68, 0.58, 0.46]` aiming within the **`10–30 KB`** target (`TARGET_THUMBNAIL_MAX_BYTES = 30720`), with a strict hard ceiling of **`50 KB`** (`MAX_THUMBNAIL_BYTES = 51200`) verified on both frontend and backend.
  - Defensive JPEG fallback only if a browser lacks `canvas.toBlob(..., 'image/webp')` support, still enforcing exact `128 × 128` and `<= 50 KB`.

---

## 5. Storage and Database Changes

- **Migration:** [`supabase/migrations/20261214000000_profile_picture_dual_image.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261214000000_profile_picture_dual_image.sql)
  - Additive column `public.profiles.avatar_thumbnail_path TEXT NULL` (existing `avatar_path` rows untouched).
  - Updated private bucket `employee-avatars` `file_size_limit` from `1048576` to `20971520` (20 MB).
  - Kept `public = false` and existing strict `storage.objects` RLS policies untouched.
- **Type Update:** Added `avatar_thumbnail_path?: string | null` to `Profile` in [`src/types/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/types/index.ts). Because `getCurrentProfile()` ([`src/lib/auth/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/auth/index.ts)) selects `*, ...`, `avatar_thumbnail_path` loads with existing session data without extra DB queries on page navigation.
- **Storage Object Naming Convention (inside existing private `employee-avatars` bucket):**
  - High-res original: `<userId>/original-<versionUuid>.<ext>`
  - Header thumbnail: `<userId>/thumbnail-<versionUuid>.webp`

---

## 6. Hosting and Upload Limitations

- **Vercel Serverless Payload Cap (`4.5 MB`):** [`vercel.json`](file:///e:/PROJECT/htdocs/mcdERP/vercel.json) targets Next.js on Vercel, where Route Handlers and Server Actions reject request bodies above `4.5 MB`.
- **Direct-to-Storage Signed Upload Flow:** Implemented a secure 3-step pipeline on `POST /api/employees/[id]/avatar`:
  1. **`prepare` (small JSON request):** Verifies auth (`getActiveApiActor`), RBAC (`self` or `admin.users.edit`), metadata (`<= 20 MB` original, `<= 50 KB` thumbnail), checks/syncs bucket `file_size_limit`, and mints short-lived signed upload URLs (`createSignedUploadUrl`).
  2. **Browser Direct Upload:** Browser calls `uploadToSignedUrl` via [`src/lib/supabase/client.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/supabase/client.ts), transferring up to 20 MB straight to private Supabase Storage without transiting Vercel function payloads.
  3. **`commit` (small JSON request):** Backend verifies object prefixes (`<userId>/original-...`, `<userId>/thumbnail-...`), downloads and validates binary headers/magic numbers/dimensions/byte limits on both objects, updates DB atomically via optimistic compare-and-swap, deletes old objects, logs audit details, and revalidates `/profile`, `/administration/employees/[id]`, and `/organogram`.
  - Retained `multipart/form-data` handling on `POST` for local/test compatibility and small payloads (`<= 3.5 MB`).

---

## 7. Image Cleanup Lifecycle & Failure Recovery

Implemented in [`src/lib/profile-picture/storage-cleanup.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/storage-cleanup.ts), [`src/app/api/employees/[id]/avatar/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts), and [`src/app/actions/employees.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/employees.ts):

- **Initial Upload / Replacement:** Both files are uploaded and verified **before** DB references are committed; only after DB commit succeeds are superseded `oldAvatarPath` and `oldThumbnailPath` removed.
- **Failed Client Upload:** `abort` action removes partially staged objects safely while never touching currently committed `avatar_path` / `avatar_thumbnail_path`.
- **Failed Validation or DB Commit / Concurrent Conflict:** Backend deletes staged `[originalPath, thumbnailPath]` immediately and preserves previous committed pictures intact. Optimistic compare-and-swap (`commitDualAvatarWithCas`) reconciles concurrent updates cleanly without orphaned objects.
- **Manual Removal (`DELETE`):** Clears both `avatar_path` and `avatar_thumbnail_path` in `profiles` and removes both objects (plus any residual files in `<userId>/`).
- **Employee Soft Deletion (`deleteEmployeeAction`):** Clears both `avatar_path` and `avatar_thumbnail_path`, removes both files plus sweeps `<userId>/` (`sweepAllInFolder: true`), while preserving soft-deleted `profiles` row, needle transactions, sheets, and audit records.
- **Unignored Cleanup Failures & Self-Healing:** Failed storage deletions log warnings, write an audit trail record (`cleanup_status: 'failed_retry_pending'`), and obsolete unreferenced files older than 10 minutes inside `<userId>/` are swept automatically on subsequent operations.

---

## 8. Backward Compatibility & Controlled Backfill Procedure

- **Existing Pictures Remain Valid:** Legacy `avatar_path` references (`<userId>/<uuid>.<ext>`) continue serving at full quality on Profile and Organogram views.
- **Header Strict Isolation:** [`src/components/layout/header.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/header.tsx) calls **only** `buildAvatarThumbnailUrl(user.id, thumbnailPath)` and **never** falls back to `avatar_path`. Likewise, `GET /api/employees/[id]/avatar?variant=thumbnail` returns `404` when `avatar_thumbnail_path` is null (falling back cleanly to the existing letter avatar without downloading high-res images). Pre-migration databases missing `avatar_thumbnail_path` (`42703`) gracefully degrade on `read` and employee deletion.
- **Controlled Backfill Mechanism (Zero Repeated Execution):**
  1. **Automatic One-Time Client Backfill (Profile / Employee Detail):** On initial portrait `onLoad`, if `canManage && avatarPath && !thumbnailPath`, `ProfilePictureManager` generates the `128 × 128` WebP thumbnail once from the already-loaded `<img>` (`prepare-thumbnail` -> `commit-thumbnail` checking `avatar_thumbnail_path IS NULL`) without re-uploading `avatar_path`, then updates `Header` via `EMPLOYEE_AVATAR_UPDATED_EVENT`.
  2. **Bulk Admin CLI Backfill Script:** [`scripts/backfill-avatar-thumbnails.ts`](file:///e:/PROJECT/htdocs/mcdERP/scripts/backfill-avatar-thumbnails.ts) (`npx tsx scripts/backfill-avatar-thumbnails.ts [--dry-run]`) scans `deleted_at IS NULL AND avatar_path IS NOT NULL AND avatar_thumbnail_path IS NULL` and generates missing `128 × 128` WebP thumbnails using local Chromium/Edge headless canvas without modifying existing originals.

---

## 9. Modified and Newly Created Files

### Created
- [`supabase/migrations/20261214000000_profile_picture_dual_image.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261214000000_profile_picture_dual_image.sql)
- [`src/lib/profile-picture/storage-cleanup.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/storage-cleanup.ts)
- [`scripts/backfill-avatar-thumbnails.ts`](file:///e:/PROJECT/htdocs/mcdERP/scripts/backfill-avatar-thumbnails.ts)
- [`tests/profile-picture-dual-image.test.cjs`](file:///e:/PROJECT/htdocs/mcdERP/tests/profile-picture-dual-image.test.cjs)
- [`PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/PROFILE_PICTURE_DUAL_IMAGE_UPGRADE_REPORT.md)

### Modified
- [`src/types/index.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/types/index.ts)
- [`src/lib/profile-picture/validation.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/profile-picture/validation.ts)
- [`src/app/api/employees/[id]/avatar/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts)
- [`src/components/profile/profile-picture-manager.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/profile/profile-picture-manager.tsx)
- [`src/components/layout/header.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/header.tsx)
- [`src/app/(protected)/profile/_components/profile-client.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/profile/_components/profile-client.tsx)
- [`src/app/(protected)/administration/employees/[id]/_components/employee-detail-client.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/administration/employees/[id]/_components/employee-detail-client.tsx)
- [`src/app/actions/employees.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/employees.ts)
- [`tests/employee-upgrade.test.cjs`](file:///e:/PROJECT/htdocs/mcdERP/tests/employee-upgrade.test.cjs)

---

## 10. Network Performance Verification

- **Global Header Isolation:** `Header` renders strictly `buildAvatarThumbnailUrl(user.id, thumbnailPath)` (`/api/employees/<id>/avatar?variant=thumbnail&v=<filename>`), returning `null` if no thumbnail exists. No code path in `Header` references `buildAvatarUrl` or `avatar_path`.
- **Immutable Cache & Cache Busting:** Both variants include a unique filename `?v=` token matching the DB path (`original-<uuid>.<ext>` / `thumbnail-<uuid>.webp`); `GET` serves `Cache-Control: private, max-age=31536000, immutable` when `?v=` matches so page navigations never re-download thumbnails, while replacements produce new UUID filenames that automatically bust browser cache.
- **Organogram Isolation:** [`src/lib/organogram/server.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/server.ts) and [`src/lib/organogram/hierarchy.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/hierarchy.ts) continue requesting only `avatar_path` via `buildAvatarUrl` (high-resolution original), with `loading="lazy"`.
- **Unrelated Pages:** Daily Entry, Dashboard, Sidebar, Reports, and Employee Table contain zero avatar image tags or preloading calls.

---

## 11. Test Results

Executed cleanly after the final code edit:

- **Automated Unit & Integration Suites (`node --test` across 7 files):**
  `tests/profile-picture-dual-image.test.cjs`, `tests/employee-upgrade.test.cjs`, `tests/organogram.test.cjs`, `tests/auth-actions.test.cjs`, `tests/daily-entry-actions.test.cjs`, `tests/floor-transfer-edit-delete.test.cjs`, `tests/needle-actions.test.cjs`
  -> **59 / 59 passed, 0 failed**, including coverage for:
  - 20 MB acceptance & rejection (`> 20 MB`)
  - 128 × 128 WebP thumbnail validation & 50 KB cap
  - Native cropped passport resolution preservation (`computePortraitCropBoxes`)
  - Direct upload `prepare` -> `commit` lifecycle, replacement dual-file deletion, `abort` cleanup
  - Validation/DB commit failure recovery preserving old images without orphans
  - Audit logging on simulated storage delete failure & `409` duplicate backfill guard
  - Legacy `variant=thumbnail` returning `404` without high-res fallback
  - Soft-delete cleanup of both original & thumbnail while preserving transactions/sheets/audit logs
  - Header vs Organogram URL isolation
- **TypeScript (`npm run typecheck`):** Passed (exit code `0`).
- **Lint (`npm run lint`):** Passed (exit code `0`).
- **Production Build (`npm run build`):** Passed (exit code `0`, all 48 App Router routes built cleanly).
- **Module Export Smoke Check (`npx tsx`):** Confirmed runtime constant values (`128 × 128`, `30720` target, `51200` max).

---

## 12. Known Limitations

- Authenticated end-to-end browser network DevTools inspection on live Vercel/Supabase storage requires an active authenticated account after applying the database migration in Supabase (and executing the optional backfill script if bulk pre-generation is desired prior to users visiting `/profile`).
- Automated tests verify server routes and actions using in-memory mocked Supabase DB/Storage backends rather than live remote Supabase HTTP calls.
- Because the backend uses zero heavy native image dependencies (`sharp`/`canvas`), thumbnail generation relies on browser `<canvas>` at upload/backfill time or local Chromium/Edge when running the CLI batch backfill script.

---

## 13. Required Manual Configuration Steps

1. **Apply SQL Migration in Supabase SQL Editor:** Execute [`supabase/migrations/20261214000000_profile_picture_dual_image.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261214000000_profile_picture_dual_image.sql) to add `public.profiles.avatar_thumbnail_path` and raise `employee-avatars` `file_size_limit` to `20971520` bytes (20 MB).
2. **(Optional) Bulk Legacy Thumbnail Backfill:** Run `npx tsx scripts/backfill-avatar-thumbnails.ts --dry-run` to preview legacy employees needing thumbnails, then `npx tsx scripts/backfill-avatar-thumbnails.ts` to batch-generate their `128 × 128` WebP thumbnails (otherwise each employee's thumbnail is automatically generated once upon their next Profile visit).
3. **Browser Network Spot Check:** After deployment, sign in, open DevTools → Network tab on Dashboard/Daily Entry, and verify the global header requests `/api/employees/<id>/avatar?variant=thumbnail&v=...` (~`10–30 KB`, `image/webp`) while Organogram & Profile request `/api/employees/<id>/avatar?v=...` (original high-res).

---

## 14. Confirmation of Unrelated Functionality

Confirmed untouched: Organogram layout, hierarchy, and card design; global header geometry and layout; Role Matrix and permissions; Authentication flows; System Settings; Dashboard; Daily Entry; Daily Report; Monthly Report; Report Studio; Needle Management; stock calculation logic; and `globals.css`.
