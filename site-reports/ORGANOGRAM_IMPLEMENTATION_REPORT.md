# Organogram Implementation Report

## 1. Pre-Implementation Architecture Analysis

Before implementing the dynamic role-based Organogram module, the following existing subsystems were analyzed:

- **Database & Settings Storage (`supabase/migrations/`, `src/app/actions/system-settings.ts`):** Existing application settings are stored as key-value rows in `public.system_settings` (`setting_key`, `setting_value`, `setting_type`, `section`, `label`, `description`, `updated_by`) with Realtime enabled and `service_role` write access.
- **Employee & Role Data Model (`src/types/index.ts`, `src/app/(protected)/administration/employees/page.tsx`):** Employees live in `public.profiles` (`id`, `employee_id`, `name`, `role_id`, `designation_id`, `avatar_path`, `account_state`, `deleted_at`) linked to `public.roles` (`id`, `name`, `is_system`, `active`) and `public.designations` (`id`, `name`). Soft-deleted users carry `deleted_at` and suspended accounts carry `account_state = 'disabled'`. No dedicated `department` column exists on `profiles`.
- **Profile Picture Delivery (`src/lib/profile-picture/validation.ts`, `src/app/api/employees/[id]/avatar/route.ts`):** Employee passport portraits (`35:45` ratio) are stored in the private `employee-avatars` bucket and streamed through `/api/employees/[id]/avatar?v=<filename>` with private browser caching (`max-age=3600`) and cache-busting query keys. Previously, `GET` for other employees only allowed `admin.users.view`.
- **RBAC & Navigation (`src/lib/permissions/keys.ts`, `src/lib/permissions/index.ts`, `src/components/admin/role-editor.tsx`, `src/components/layout/sidebar.tsx`):** Permissions follow `module.page.action` or `module.action` (`dashboard.view` for single-page modules). `RoleEditor` renders checkboxes from `MODULE_GROUPS`, and `Sidebar` filters nav items dynamically using `has(permission)`.
- **Reference Image Note:** No image file was attached to the prompt; the visual tree layout, passport-ratio cards, color-coded role level banners, and hierarchical connectors were designed directly against all functional and visual specifications in the prompt.

---

## 2. Database Schema & Migration Changes

Created idempotent migration [`supabase/migrations/20261206000000_organogram_module.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261206000000_organogram_module.sql):

1. Inserts permission key `organogram.view` (`module = 'organogram'`, `page = 'organogram'`, `action = 'view'`) into `public.permissions` (`ON CONFLICT (key) DO NOTHING`).
2. Grants `organogram.view` exclusively to the `'Site Admin'` role in `public.role_permissions` (`ON CONFLICT DO NOTHING`). No non-admin role is auto-granted access.
3. Seeds default Organogram settings in `public.system_settings` (`ON CONFLICT (setting_key) DO NOTHING`):
   - `organogram.title` (`MCD Department Organogram`)
   - `organogram.subtitle` (`Role-Based Organizational Structure`)
   - `organogram.department_name` (`MCD Department`)
   - `organogram.show_employee_id` (`true`)
   - `organogram.show_designation` (`true`)
   - `organogram.show_department` (`false`)
   - `organogram.hierarchy_config` (`[]`)

> **Deployment Note:** Because this workspace targets a hosted Supabase database, execute `supabase/migrations/20261206000000_organogram_module.sql` in the Supabase SQL Editor before deploying or granting `organogram.view` to non-admin roles. Server loaders handle pre-migration missing settings rows gracefully without crashing.

---

## 3. Organogram Settings & Configuration Storage Design

- Stored under `section = 'organogram'` in `public.system_settings`, avoiding unnecessary schema proliferation while reusing audit logging (`SYSTEM_SETTING_UPDATED`) and validation.
- Each hierarchy node in `organogram.hierarchy_config` is keyed by immutable `roleId` (`roles.id` UUID) rather than `roles.name`, preserving custom `displayLabel`, `parentRoleId`, `displayOrder`, and `visible` flags even when a role is renamed in Role Management.

---

## 4. Hierarchy Validation & Circular Relationship Prevention

Implemented in [`src/lib/organogram/hierarchy.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/hierarchy.ts):

- **`wouldCreateHierarchyCycle(nodes, roleId, candidateParentRoleId)`:** Used by the System Settings UI dropdown to disable parent options that would introduce self-links or ancestor loops before submission.
- **`validateOrganogramHierarchyConfig(nodes, validRoleIds?)`:** Enforced on both client preview and server save (`saveOrganogramSettingsAction`):
  - Rejects empty or duplicate `roleId` entries.
  - Validates non-empty `displayLabel` (<= 80 characters) and non-negative integer `displayOrder`.
  - Rejects self-parent (`parentRoleId === roleId`) and unconfigured/missing parent roles.
  - Runs 3-color DFS cycle detection across parent chains to reject 2-node and multi-node cycles (`A -> B -> C -> A`).
  - Verifies referenced roles exist and remain active (`active = true`) when persisting.

---

## 5. Dynamic Tree Construction & Role-Employee Mapping Logic

Implemented in `buildOrganogramTree` ([`src/lib/organogram/hierarchy.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/hierarchy.ts)) and `loadOrganogramData` ([`src/lib/organogram/server.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/server.ts)):

- Loads active roles (`roles.active !== false`) and non-deleted, non-disabled employees (`deleted_at IS NULL AND account_state <> 'disabled'`) alongside `organogram.*` settings in 3 parallel queries (no N+1 calls).
- Groups employees by `role_id` and sorts members within every role level ascending using existing `sortEmployeesByEmployeeId`.
- Handles multi-level trees, multiple sibling branches, multiple root roles, single-employee roles, large role groups (wrapping cleanly inside role group containers without synthetic employee-to-employee lines), and roles with 0 assigned employees (`"No active employees assigned"`).
- Gracefully skips deleted/inactive configured roles while promoting visible child subtrees to their nearest visible ancestor (both when intermediate roles are hidden with `visible: false` or deactivated).

---

## 6. Organogram Page & UI Design Summary

- **Route & Entry:** [`src/app/(protected)/organogram/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/organogram/page.tsx), [`loading.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/organogram/loading.tsx), and [`OrganogramPageClient`](file:///e:/PROJECT/htdocs/mcdERP/src/components/organogram/organogram-page-client.tsx).
- **Graphical Chart:** [`OrganogramChart`](file:///e:/PROJECT/htdocs/mcdERP/src/components/organogram/organogram-chart.tsx) features:
  - Level-coordinated gradient role group banners displaying custom `displayLabel`, active staff count, and optional `Department Name` badge.
  - Clean vertical & horizontal CSS connector lines linking parent role groups cleanly to child role groups regardless of card count or viewport width.
  - Passport-ratio (`aspect-[35/45]`) portrait containers using existing `/api/employees/[id]/avatar?v=...` URLs with automatic `onError` fallback to initials portraits.
  - Toolbar controls: **Zoom Out**, **Zoom %**, **Zoom In**, **Reset (100%)**, **Fit to Screen**, **Full Screen** (with fullscreen fallback overlay), and **Refresh** (re-fetching `/api/organogram`).
  - Drag-to-pan viewport and responsive horizontal/vertical scrolling across desktop, tablet, and mobile viewports.

---

## 7. Profile Picture & Fallback Handling

- Employee portraits reuse `buildAvatarUrl(id, avatar_path)` from `src/lib/profile-picture/validation.ts` (`35:45` passport frame, `object-cover object-top`).
- Extended `GET` authorization in [`src/app/api/employees/[id]/avatar/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts) so callers with `organogram.view` or `admin.settings.view` can read portraits for active, non-disabled, non-deleted employees without needing `admin.users.view`. Upload/replace/remove/storage cleanup (`POST`, `DELETE`) logic remains untouched.
- Missing portraits (`avatar_path = null`) or failed image loads trigger React state `onError` fallback to a styled initials box preserving exact `35:45` proportions.

---

## 8. Role Matrix & RBAC Enforcement

- Added `PERMISSIONS.ORGANOGRAM.VIEW` (`'organogram.view'`) in [`src/lib/permissions/keys.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/keys.ts).
- Added **ORGANOGRAM -> Organogram -> View** checkbox to Role Matrix in [`src/components/admin/role-editor.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/admin/role-editor.tsx).
- Enforced server-side across:
  - Sidebar item visibility (`permission: 'organogram.view'`) in [`src/components/layout/sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx).
  - `/organogram` page route via `requireActiveAccount()` + `requirePermission(user.profile.id, PERMISSIONS.ORGANOGRAM.VIEW)`.
  - `GET /api/organogram` via `getActiveApiActor()` + `hasPermission(..., PERMISSIONS.ORGANOGRAM.VIEW)`.
- Organogram Settings management remains strictly gated by `admin.settings.view` / `admin.settings.edit` (`organogram.view` grants zero edit capability).
- Non-sensitive data isolation: `sanitizeEmployeeForOrganogram` exposes only `{ id, employee_id, name, role_id, designation_name, avatar_url }` and strips `email`, auth/token fields, deleted records, and disabled accounts.

---

## 9. System Settings Integration Summary

- Added [`OrganogramSettingsSection`](file:///e:/PROJECT/htdocs/mcdERP/src/components/admin/organogram-settings-section.tsx) inside [`SystemSettingsClient`](file:///e:/PROJECT/htdocs/mcdERP/src/components/admin/system-settings-client.tsx) and wired SSR loading in [`src/app/(protected)/administration/system-settings/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/administration/system-settings/page.tsx).
- Supports editing general display settings (`Organogram Title`, `Organogram Subtitle`, `Department Name`, `Show Employee ID`, `Show Designation`, `Show Department`), adding/removing/reordering roles, assigning parent roles with cycle protection, toggling per-role visibility, cancelling unsaved changes, and opening a **Live Preview** modal before saving.
- Saving via `saveOrganogramSettingsAction` ([`src/app/actions/system-settings.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/system-settings.ts)) writes an audit trail entry, calls `revalidatePath('/administration/system-settings')` and `revalidatePath('/organogram')`, and emits a `BroadcastChannel` notification (`organogram-settings-updated`).

---

## 10. Performance & Caching Strategy

- Organogram page load executes 3 bounded server queries (`system_settings`, `roles`, `profiles` with `designations` join) in a single `Promise.all` batch.
- Portrait images leverage the existing `/api/employees/[id]/avatar?v=<file>` endpoint with `Cache-Control: private, max-age=3600` browser caching, `loading="lazy"`, and filename-based cache-busting on replacement.
- API refresh uses `Cache-Control: no-store` while leaving unrelated pages untouched.

---

## 11. Files Created and Modified

### Created
- [`supabase/migrations/20261206000000_organogram_module.sql`](file:///e:/PROJECT/htdocs/mcdERP/supabase/migrations/20261206000000_organogram_module.sql)
- [`src/lib/organogram/types.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/types.ts)
- [`src/lib/organogram/hierarchy.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/hierarchy.ts)
- [`src/lib/organogram/server.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/organogram/server.ts)
- [`src/components/organogram/organogram-chart.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/organogram/organogram-chart.tsx)
- [`src/components/organogram/organogram-page-client.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/organogram/organogram-page-client.tsx)
- [`src/components/admin/organogram-settings-section.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/admin/organogram-settings-section.tsx)
- [`src/app/(protected)/organogram/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/organogram/page.tsx)
- [`src/app/(protected)/organogram/loading.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/organogram/loading.tsx)
- [`src/app/api/organogram/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/organogram/route.ts)
- [`tests/organogram.test.cjs`](file:///e:/PROJECT/htdocs/mcdERP/tests/organogram.test.cjs)
- [`ORGANOGRAM_IMPLEMENTATION_REPORT.md`](file:///e:/PROJECT/htdocs/mcdERP/ORGANOGRAM_IMPLEMENTATION_REPORT.md)

### Modified
- [`src/lib/permissions/keys.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/lib/permissions/keys.ts)
- [`src/components/admin/role-editor.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/admin/role-editor.tsx)
- [`src/components/layout/sidebar.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/layout/sidebar.tsx)
- [`src/app/api/employees/[id]/avatar/route.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/api/employees/[id]/avatar/route.ts)
- [`src/app/actions/system-settings.ts`](file:///e:/PROJECT/htdocs/mcdERP/src/app/actions/system-settings.ts)
- [`src/app/(protected)/administration/system-settings/page.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/app/(protected)/administration/system-settings/page.tsx)
- [`src/components/admin/system-settings-client.tsx`](file:///e:/PROJECT/htdocs/mcdERP/src/components/admin/system-settings-client.tsx)

---

## 12. Verification Results

Executed after the final code edit:

- **Automated Unit & Security Tests (`node --test` across 6 suites):**
  `tests/organogram.test.cjs`, `tests/employee-upgrade.test.cjs`, `tests/auth-actions.test.cjs`, `tests/daily-entry-actions.test.cjs`, `tests/floor-transfer-edit-delete.test.cjs`, `tests/needle-actions.test.cjs`
  -> **54 / 54 passed, 0 failed** (including 7 Organogram test cases covering multi-level hierarchy, `employee_id` sorting, empty roles, missing/hidden roles, cycle rejection, custom label independence, non-sensitive field filtering, `admin.settings.edit` enforcement, `GET /api/organogram` RBAC, and `GET /api/employees/[id]/avatar` read access).
- **TypeScript (`npm run typecheck`):** Passed with exit code `0`.
- **Lint (`npm run lint`):** Passed with exit code `0`.
- **Production Build (`npm run build`):** Passed with exit code `0` (48 routes compiled cleanly, including `/organogram`, `/api/organogram`, and `/administration/system-settings`).
- *Note:* Runtime testing in tests uses mocked Supabase clients for server actions and API routes; live database verification depends on running `supabase/migrations/20261206000000_organogram_module.sql` in the target Supabase project.

---

## 13. Unrelated Functionality Confirmation

Confirmed untouched: Dashboard metrics and charts, Daily Entry, Daily Reports, Monthly Reports, Report Studio, Needle Management, Floor/Stock/Transfer workflows, Employee creation/soft-deletion workflows, Profile Picture upload/replace/remove/storage cleanup logic, Authentication flows, Header layout, `globals.css`, existing System Settings sections, and existing role permissions.
