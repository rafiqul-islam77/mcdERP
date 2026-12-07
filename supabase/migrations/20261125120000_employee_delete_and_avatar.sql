-- =============================================================================
-- Migration: 20261125120000_employee_delete_and_avatar.sql
-- Description:
--   1. Add soft-deletion columns (deleted_at, deleted_by) and avatar_path
--      reference column to public.profiles while preserving all historical
--      needle transactions, sheets, transfers, and audit logs.
--   2. Harden profiles RLS so soft-deleted users cannot read their own row.
--   3. Register admin.users.delete permission and assign it to Site Admin.
--   4. Create private Supabase Storage bucket 'employee-avatars' (1 MB max,
--      JPG/JPEG/PNG/WebP) with strict storage.objects access policies.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Soft Deletion & Profile Picture Reference Columns on public.profiles
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deleted_at  TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS deleted_by  UUID        NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS avatar_path TEXT        NULL;

COMMENT ON COLUMN public.profiles.deleted_at IS
  'Soft-deletion timestamp. Non-null rows are excluded from active rosters and blocked from authentication while preserving historical FK integrity.';
COMMENT ON COLUMN public.profiles.deleted_by IS
  'Profile UUID of the administrator who soft-deleted this employee.';
COMMENT ON COLUMN public.profiles.avatar_path IS
  'Storage object path inside the private employee-avatars bucket (never Base64 image data).';

CREATE INDEX IF NOT EXISTS idx_profiles_active_not_deleted
  ON public.profiles (employee_id)
  WHERE deleted_at IS NULL;

-- Update RLS policy so deleted users cannot read their own profile via user JWT
DROP POLICY IF EXISTS "authenticated_select_own_profile" ON public.profiles;
CREATE POLICY "authenticated_select_own_profile"
  ON public.profiles
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id AND deleted_at IS NULL);

-- ---------------------------------------------------------------------------
-- 2. Register Employee Delete Permission
-- ---------------------------------------------------------------------------
INSERT INTO public.permissions (key, module, page, action, label, description)
VALUES (
  'admin.users.delete',
  'admin',
  'users',
  'delete',
  'Employees - Delete',
  'Soft-delete non-system employee accounts while preserving historical records'
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'Site Admin'
  AND p.key = 'admin.users.delete'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Private Profile Picture Bucket & Access Control Policies
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'employee-avatars',
  'employee-avatars',
  false,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Service role full access (used by authenticated & permission-checked server API routes)
DROP POLICY IF EXISTS "service_role_all_employee_avatars" ON storage.objects;
CREATE POLICY "service_role_all_employee_avatars"
  ON storage.objects
  AS PERMISSIVE
  FOR ALL
  TO service_role
  USING (bucket_id = 'employee-avatars')
  WITH CHECK (bucket_id = 'employee-avatars');

-- Active authenticated users: read/write only inside their own UID folder
DROP POLICY IF EXISTS "authenticated_select_own_employee_avatar" ON storage.objects;
CREATE POLICY "authenticated_select_own_employee_avatar"
  ON storage.objects
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'employee-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.deleted_at IS NULL
        AND p.account_state = 'active'
    )
  );

DROP POLICY IF EXISTS "authenticated_insert_own_employee_avatar" ON storage.objects;
CREATE POLICY "authenticated_insert_own_employee_avatar"
  ON storage.objects
  AS PERMISSIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'employee-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.deleted_at IS NULL
        AND p.account_state = 'active'
    )
  );

DROP POLICY IF EXISTS "authenticated_update_own_employee_avatar" ON storage.objects;
CREATE POLICY "authenticated_update_own_employee_avatar"
  ON storage.objects
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'employee-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.deleted_at IS NULL
        AND p.account_state = 'active'
    )
  )
  WITH CHECK (
    bucket_id = 'employee-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.deleted_at IS NULL
        AND p.account_state = 'active'
    )
  );

DROP POLICY IF EXISTS "authenticated_delete_own_employee_avatar" ON storage.objects;
CREATE POLICY "authenticated_delete_own_employee_avatar"
  ON storage.objects
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'employee-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.deleted_at IS NULL
        AND p.account_state = 'active'
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
