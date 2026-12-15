-- =============================================================================
-- Migration: 20261214000000_profile_picture_dual_image.sql
-- Description:
--   1. Add avatar_thumbnail_path column to public.profiles alongside existing
--      avatar_path for dual-image profile picture storage (high-res original +
--      128x128 WebP header thumbnail).
--   2. Preserve all existing avatar_path values non-destructively.
--   3. Increase private 'employee-avatars' Supabase Storage bucket limit from
--      1 MB (1048576 bytes) to 20 MB (20971520 bytes) while keeping strict
--      private access policies and allowed image MIME types intact.
-- =============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_thumbnail_path TEXT NULL;

COMMENT ON COLUMN public.profiles.avatar_path IS
  'Storage object path for the original high-resolution passport profile picture inside employee-avatars (never Base64).';

COMMENT ON COLUMN public.profiles.avatar_thumbnail_path IS
  'Storage object path for the optimized 128x128 header WebP thumbnail inside employee-avatars (never Base64).';

UPDATE storage.buckets
SET file_size_limit = 20971520,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'employee-avatars';

NOTIFY pgrst, 'reload schema';

COMMIT;
