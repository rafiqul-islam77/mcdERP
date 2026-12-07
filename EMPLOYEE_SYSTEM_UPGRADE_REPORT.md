# Employee Management System Upgrade Report

**Project:** GMS Needle Management ERP (`gms-erp`)  
**Date:** 2026-11-25  
**Scope:** Employee Soft Deletion, Passport Profile Picture Management, and Default Employee ID Sorting

---

## 1. Initial Audit Findings

Before writing any code, an end-to-end audit of the employee management, profile, authentication, RBAC, storage, and database migration layers identified the following:

1. **Database Schema & Foreign-Key Topology (`supabase/migrations/`)**:
   - `public.profiles.id` mirrors `auth.users.id` with `ON DELETE CASCADE`.
   - `public.profiles.created_by` and `public.profiles.updated_by` reference `auth.users(id)` without `ON DELETE SET NULL`.
   - `public.user_access_tokens.user_id` references `public.profiles(id) ON DELETE CASCADE`, and `created_by` references `auth.users(id)` without `ON DELETE SET NULL`.
   - `public.audit_logs.actor_user_id` and `target_user_id` reference `auth.users(id) ON DELETE SET NULL`, and `src/app/(protected)/administration/audit/page.tsx` joins `actor:actor_user_id(employee_id, name)` and `target:target_user_id(employee_id, name)`.
   - `public.needle_daily_sheets`, `public.needle_new_transactions`, `public.needle_running_transactions`, `public.needle_idle_transactions`, `public.needle_bnr_records`, `public.needle_floor_transfer_history`, and `public.system_settings` all reference `public.profiles(id) ON DELETE SET NULL`, and `src/lib/reports/daily-report-service.ts` joins `profiles!needle_daily_sheets_created_by_fkey(name)` to render historical report operator names.
2. **Employee Roster & Detail Pages**:
   - `src/app/(protected)/administration/employees/page.tsx` sorted profiles by `created_at DESC`, and `src/components/admin/employee-table.tsx` sliced paginated results without sorting by `employee_id`.
   - `EmployeeTable` had action menu items for View Details, Edit Employee, Reset Credentials, and Disable/Enable Account, with no delete option or `admin.users.delete` RBAC permission.
3. **Individual Profile Pages & Storage**:
   - Both `/profile` (`src/app/(protected)/profile/_components/profile-client.tsx`) and `/administration/employees/[id]` (`src/app/(protected)/administration/employees/[id]/_components/employee-detail-client.tsx`) lacked profile picture display/upload capabilities.
   - No Supabase Storage bucket or `storage.objects` security policies existed in `supabase/migrations/`.
   - Next.js Server Actions enforce a default 1 MB multipart body limit (`next.config.ts` does not override it), which can reject valid ~1 MB uploads due to multipart headers; therefore, an authenticated Route Handler (`/api/employees/[id]/avatar`) is the safest transport layer.
4. **Employee ID Formats**:
   - Existing IDs follow alphanumeric + zero-padded numeric formats (e.g., `ADMIN-001`, `MCD-1094` through `MCD-3599`, `EMP-001`).

---

## 2. Implemented Features

### 2.1 Employee Delete Feature
- Added a **Delete Employee** option to the `EmployeeTable` row action menu (`SlidersHorizontal` dropdown), gated by `canDelete` (`Site Admin` or `admin.users.delete` permission).
- Disabled the delete control with descriptive tooltips for the currently signed-in administrator (`emp.id === currentUserId`) and for protected system accounts (`emp.role_is_system === true`).
- Implemented a confirmation dialog using the shared `Modal` component displaying the target employee's **full name** and **Employee ID**, impact summary, `Cancel`, and `Delete Employee` actions.
- Implemented `deleteEmployeeAction(userId)` in `src/app/actions/employees.ts` enforcing backend authorization, UUID validation, self-deletion prevention, protected system account (`Site Admin` / `is_system`) prevention, token revocation, Supabase Auth banning/password randomization, avatar object removal, and `USER_DELETED` audit logging.
- Updated `EmployeeTable` to remove deleted rows from local state immediately upon confirmation (clamping pagination if the current page becomes empty), display success/error toasts, and trigger `router.refresh()`.

### 2.2 Employee Profile Picture (Passport Portrait)
- Added `ProfilePictureManager` (`src/components/profile/profile-picture-manager.tsx`) mounted **only** on the two individual profile pages (`/profile` and `/administration/employees/[id]`):
  - Displays a `35:45` (`7:9`) passport portrait container (`object-cover`, zero distortion) or a clean default avatar fallback.
  - Supports **Upload Profile Picture**, **Replace Picture**, and **Remove** (with confirmation dialog).
  - Validates file format (`JPG`, `JPEG`, `PNG`, `WebP`), `<= 1 MB` (`1,048,576` bytes) limit, and image readability immediately on file selection (rejecting files over 1 MB without bypassing validation).
  - Provides an interactive, desktop- and mobile-compatible (`PointerEvent` drag + zoom slider + reset) `35:45` cropper with a live side-by-side `<canvas>` preview prior to saving, exporting a compact passport image (`525x675`, `<= 1 MB`) suitable for low-speed connections.
- Implemented `/api/employees/[id]/avatar` (`GET`, `POST`, `DELETE`) in `src/app/api/employees/[id]/avatar/route.ts`:
  - `GET`: Verifies active non-deleted session and read authorization (`self` or `admin.users.view`/`Site Admin`), streams private storage bytes with `X-Content-Type-Options: nosniff` and private immutable caching keyed by `?v=` filename.
  - `POST`: Verifies active non-deleted session and write authorization (`self` or `admin.users.edit`/`Site Admin`), re-validates file size (`<= 1 MB`), MIME/extension, and binary image magic bytes + structural dimensions (`src/lib/profile-picture/validation.ts`), uploads to `${id}/${uuid}.${ext}`, updates `profiles.avatar_path` (rolling back the uploaded object on DB failure), safely deletes the obsolete previous image, and logs `PROFILE_PICTURE_UPDATED`.
  - `DELETE`: Verifies write authorization, clears `profiles.avatar_path`, deletes the storage object, and logs `PROFILE_PICTURE_REMOVED`.
- Did **not** modify `Header`, `Sidebar`, `EmployeeTable`, `Dashboard`, or any unrelated page to load profile pictures.

### 2.3 Employee Table Default Sorting
- Implemented natural ascending Employee ID sorting (`compareEmployeeIds`, `sortEmployeesByEmployeeId`) in `src/lib/employees/sort.ts`.
- Applied sorting on both the server (`src/app/(protected)/administration/employees/page.tsx`) and client (`src/components/admin/employee-table.tsx`) inside `React.useMemo` **after filtering/searching and before pagination (`slice`)**, preserving leading zeros in displayed Employee IDs.

---

## 3. Modified and Newly Created Files

### Newly Created Files
| File | Purpose |
|---|---|
| `supabase/migrations/20261125120000_employee_delete_and_avatar.sql` | Adds soft-delete & avatar columns, RLS updates, `admin.users.delete` permission, and private `employee-avatars` bucket + storage policies |
| `src/lib/employees/sort.ts` | Natural ascending Employee ID comparator and sorter preserving leading zeros |
| `src/lib/profile-picture/validation.ts` | Shared 1 MB size, format, magic-byte, and dimension validators for JPG/JPEG/PNG/WebP |
| `src/app/api/employees/[id]/avatar/route.ts` | Authenticated `GET`/`POST`/`DELETE` endpoint for private profile picture storage |
| `src/components/profile/profile-picture-manager.tsx` | Passport `35:45` (`7:9`) avatar display, interactive cropper, live preview, replace, and remove UI |
| `tests/employee-upgrade.test.cjs` | Automated tests covering sorting, soft delete, auth blocking, validation, avatar API, and UI isolation |

### Modified Files
| File | Change Summary |
|---|---|
| `src/types/index.ts` | Added `avatar_path`, `deleted_at`, `deleted_by` to `Profile`; added `USER_DELETED`, `PROFILE_PICTURE_UPDATED`, `PROFILE_PICTURE_REMOVED` to `AuditEventType` |
| `src/lib/permissions/keys.ts` | Added `PERMISSIONS.ADMIN.USERS.DELETE` (`admin.users.delete`) |
| `src/lib/permissions/index.ts` | Excluded soft-deleted profiles (`deleted_at IS NOT NULL`) from `getUserPermissions` and `isSiteAdmin` |
| `src/components/admin/role-editor.tsx` | Added `'delete'` action to the `Employees & Users` row in the RBAC permission matrix |
| `src/lib/auth/index.ts` | Blocked soft-deleted profiles in `getCurrentProfile`, `requireActiveAccount`, `resolveEmployeeId`, `updateLastLogin`, `updateLastSeen`; added `getActiveApiActor()` |
| `src/app/actions/auth.ts` | Blocked login, activation, and password recovery for soft-deleted accounts |
| `src/app/(auth)/login/page.tsx` | Added explicit message handling for `?error=deleted` |
| `src/app/actions/employees.ts` | Added `deleteEmployeeAction` and guarded existing employee actions against modifying soft-deleted rows |
| `src/app/(protected)/administration/employees/page.tsx` | Filtered out soft-deleted profiles, applied natural Employee ID sort, evaluated `canDelete`, passed `currentUserId` |
| `src/components/admin/employee-table.tsx` | Added natural sorting before pagination, Delete action menu item, confirmation modal, and immediate table state update |
| `src/app/(protected)/administration/employees/[id]/page.tsx` | Excluded soft-deleted profiles (`notFound()`), computed `canManageAvatar` (`canEdit \|\| self`) |
| `src/app/(protected)/administration/employees/[id]/_components/employee-detail-client.tsx` | Embedded `ProfilePictureManager` in employee detail view |
| `src/app/(protected)/profile/_components/profile-client.tsx` | Embedded `ProfilePictureManager` in personal profile view |

---

## 4. Database Schema Changes

Defined in `supabase/migrations/20261125120000_employee_delete_and_avatar.sql`:
- `public.profiles`:
  - `deleted_at TIMESTAMPTZ NULL`
  - `deleted_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
  - `avatar_path TEXT NULL`
  - Partial index `idx_profiles_active_not_deleted ON public.profiles (employee_id) WHERE deleted_at IS NULL`
- `public.permissions` & `public.role_permissions`:
  - Added `'admin.users.delete'` and granted it to the `'Site Admin'` role.

---

## 5. Storage and Security Policy Changes

Defined in `supabase/migrations/20261125120000_employee_delete_and_avatar.sql`:
- Created private storage bucket `employee-avatars` (`public = false`, `file_size_limit = 1048576`, `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`).
- Added `storage.objects` RLS policies:
  - `service_role_all_employee_avatars`: unrestricted access for permission-checked server routes.
  - `authenticated_select_own_employee_avatar`, `authenticated_insert_own_employee_avatar`, `authenticated_update_own_employee_avatar`, `authenticated_delete_own_employee_avatar`: restrict authenticated browser access strictly to objects under `<auth.uid()>/...` and only while the user's `profiles` row has `deleted_at IS NULL` and `account_state = 'active'`.
- Updated `public.profiles` policy `authenticated_select_own_profile` to `USING (auth.uid() = id AND deleted_at IS NULL)`.

---

## 6. Employee Deletion Strategy & Historical Data Protection

- **Strategy Chosen:** **Soft Deletion** (`deleted_at`, `deleted_by`, `account_state = 'disabled'`) paired with token revocation and Supabase Auth user banning (`ban_duration: '876000h'` + credential randomization).
- **Why Permanent / Cascading Deletion Was Rejected:**
  1. `profiles.id` cascades from `auth.users.id`, which would trigger `ON DELETE SET NULL` across `needle_daily_sheets`, `needle_*_transactions`, `needle_bnr_records`, `needle_floor_transfer_history`, and `audit_logs`, erasing original operator/actor attribution on historical Daily Reports and audit trails.
  2. `profiles.created_by`, `profiles.updated_by`, and `user_access_tokens.created_by` reference `auth.users(id)` without `ON DELETE SET NULL`, which would cause FK constraint errors when deleting administrators who created other users.
- **Historical Data Protection Measures:**
  - The `profiles` row (`id`, `employee_id`, `name`) remains intact in PostgreSQL; no needle catalog, transaction, daily sheet, transfer history, stock calculation, or audit record is deleted or altered.
  - Server-side `admin` (`service_role`) joins in `daily-report-service.ts` and `administration/audit/page.tsx` continue resolving the deleted employee's historical `name` and `employee_id`.
  - Soft-deleted employees are excluded from active employee lists and detail pages (`.is('deleted_at', null)`), lose all RBAC permissions, cannot read their profile via RLS, and are rejected at login, activation, recovery, session validation, and heartbeat routes.

---

## 7. Employee ID Sorting Methodology

- Implemented `compareEmployeeIds(a, b)` in `src/lib/employees/sort.ts`, splitting each trimmed `employee_id` into numeric (`\d+`) and non-numeric (`\D+`) segments.
- Numeric segments are compared numerically using `BigInt` (so `MCD-9` precedes `MCD-10` and `MCD-1094`, and `002` precedes `0010`), with deterministic length/string tie-breakers if numeric values match (e.g., `01` vs `001`).
- Non-numeric segments are compared case-insensitively (`ADMIN-001` < `EMP-001` < `MCD-1094`).
- The original `employee_id` strings (including leading zeros) are preserved unchanged for display.
- Sorting executes on the server (`employees/page.tsx`) and on the client (`employee-table.tsx`) **after** search/filters and **before** pagination slicing (`15` rows/page).

---

## 8. Test Results

Executed after the final code edit:

1. **Automated Unit & Integration Tests (`node --test`)**:
   - Command ran `tests/employee-upgrade.test.cjs` together with 12 regression suites (`auth-actions.test.cjs`, `daily-entry-actions.test.cjs`, `daily-entry-conflict-resolution.test.cjs`, `daily-entry-dvld-stock-limit.test.cjs`, `daily-entry-offline-auto-30day-offline-download.test.cjs`, `daily-entry-offline-needle-list.test.cjs`, `daily-entry-offline-prev-present-parity.test.cjs`, `daily-entry-offline-sync.test.cjs`, `daily-entry-realtime-sync.test.cjs`, `daily-entry-sync-reliability.test.cjs`, `floor-transfer-edit-delete.test.cjs`, `needle-actions.test.cjs`).
   - **Result:** **94 passed, 0 failed, 0 skipped** (including all 8 tests in `tests/employee-upgrade.test.cjs` verifying natural Employee ID sorting, pre-pagination ordering, authorized soft deletion, unauthorized/self/system-account blocking, deleted login/token blocking, historical record preservation, `<= 1 MB` & JPG/JPEG/PNG/WebP magic-byte/dimension validation, upload/replace/obsolete-cleanup/remove API flows, cross-user authorization, and UI isolation).
   - *Note on excluded pre-existing test files:* Other pre-existing files in `tests/` (`opening-stock-import.test.cjs`, `daily-entry-migration.test.cjs`, `category-permission-authorization.test.cjs`, `daily-report-phase3.test.cjs`, `exports-validation.test.cjs`, `real-report-accuracy.test.cjs`, `report-batch-pagination.test.cjs`, `daily-entry-offline-date-stock.test.cjs`, `daily-entry-offline-stock-window.test.cjs`) require optional dependency `@electric-sql/pglite` or exhibit pre-existing CJS/TS path resolution/assertion failures when executed directly via `node --test`, and were left untouched per strict scope restrictions.
2. **Type Check (`npm run typecheck` / `tsc --noEmit`)**:
   - **Result:** Passed with **0 errors**.
3. **Linting (`npm run lint` / `next lint`)**:
   - **Result:** Passed with **0 errors** (only pre-existing `@typescript-eslint/no-explicit-any` / `react-hooks/exhaustive-deps` warnings).
4. **Production Build (`npm run build`)**:
   - **Result:** Passed cleanly; compiled and registered all **48** application routes including `/api/employees/[id]/avatar`.

---

## 9. Known Limitations

- Automated backend/API tests in `tests/employee-upgrade.test.cjs` exercise real application modules against mocked Supabase database/auth/storage adapters rather than a live remote Supabase instance.
- Interactive browser rendering (desktop/mobile touch cropper gestures, network refresh across two browser sessions) was verified via TypeScript compilation, Next.js production build, and structural tests rather than a live Playwright/browser session against the hosted Supabase database.

---

## 10. Required Manual Configuration / Migration Steps

Because the project connects to a hosted Supabase instance (`cuadzcoslojqdbawrnwr.supabase.co`), apply the new migration before using employee deletion or profile picture uploads in production:

1. Open the **Supabase SQL Editor** for your project.
2. Run the full contents of `supabase/migrations/20261125120000_employee_delete_and_avatar.sql`.
3. Verify that:
   - `public.profiles` contains `deleted_at`, `deleted_by`, and `avatar_path`.
   - `public.permissions` contains `'admin.users.delete'` and `'Site Admin'` is mapped to it in `public.role_permissions`.
   - Storage bucket `employee-avatars` exists with `public = false` and `file_size_limit = 1048576`.
4. (Optional) In **Administration → Roles & Permissions**, grant `Employees & Users → Delete` to any non-Site-Admin delegated administrator roles that should be permitted to delete employees.

---

## 11. Scope Compliance Confirmation

**Confirmed:** No unrelated functionality was modified. Dashboard, Daily Entry, Daily Report, Monthly Report, Report Studio, Needle Management, needle transaction logic, stock calculation logic, transfer functionality, System Settings, global styles, and unrelated UI components/routes/tables remain completely untouched.
