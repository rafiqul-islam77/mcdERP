-- =============================================================================
-- Migration: 20261207000000_digital_display_settings_and_permissions.sql
-- Description:
--   1. Register read-only digital_display.view permission and assign to Site Admin.
--   2. Seed Digital Display Board defaults in public.system_settings.
--   3. Enable REPLICA IDENTITY FULL & supabase_realtime publication on
--      profiles, roles, and designations for live Organogram sync on the TV board.
-- Safe, additive, and idempotent.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Read-only Digital Display Permission
-- ---------------------------------------------------------------------------
INSERT INTO public.permissions (key, module, page, action, label, description)
VALUES (
  'digital_display.view',
  'digital_display',
  'digital_display',
  'view',
  'Digital Display Board - View',
  'Read-only access to view the fullscreen GMS MCD Live Digital Display Board'
)
ON CONFLICT (key) DO NOTHING;

-- Grant digital_display.view to Site Admin by default
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'Site Admin'
  AND p.key = 'digital_display.view'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Default Digital Display Settings in public.system_settings
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (
  setting_key,
  setting_value,
  setting_type,
  section,
  label,
  description
)
VALUES
  (
    'digital_display.enabled',
    'true',
    'boolean',
    'digital_display',
    'Enable Digital Display',
    'Enable or temporarily disable the wall-mounted Digital Display Board (/digital-display)'
  ),
  (
    'digital_display.title',
    'DIGITAL DISPLAY BOARD',
    'string',
    'digital_display',
    'Display Title',
    'Banner title shown in the shared header of the Digital Display Board'
  ),
  (
    'digital_display.theme',
    'dark-navy',
    'string',
    'digital_display',
    'Display Theme',
    'Visual industrial TV color theme (dark-navy, industrial-charcoal, midnight-indigo)'
  ),
  (
    'digital_display.auto_rotate',
    'true',
    'boolean',
    'digital_display',
    'Enable Automatic Rotation',
    'Automatically rotate across all enabled Digital Display screens'
  ),
  (
    'digital_display.screen1_duration',
    '30',
    'integer',
    'digital_display',
    'Screen 1 Duration (Seconds)',
    'Display duration in seconds for Screen 1 (Live Daily Operations)'
  ),
  (
    'digital_display.screen2_duration',
    '25',
    'integer',
    'digital_display',
    'Screen 2 Duration (Seconds)',
    'Display duration in seconds for Screen 2 (Stock & Inventory Monitoring)'
  ),
  (
    'digital_display.screen3_duration',
    '25',
    'integer',
    'digital_display',
    'Screen 3 Duration (Seconds)',
    'Display duration in seconds for Screen 3 (Operational Performance & Alerts)'
  ),
  (
    'digital_display.screen4_duration',
    '40',
    'integer',
    'digital_display',
    'Screen 4 Duration (Seconds)',
    'Display duration in seconds for Screen 4 (Department Leadership & Organogram)'
  ),
  (
    'digital_display.refresh_interval',
    '60',
    'integer',
    'digital_display',
    'Automatic Refresh Interval (Seconds)',
    'Periodic background reconciliation polling interval in seconds'
  ),
  (
    'digital_display.show_stock_alerts',
    'true',
    'boolean',
    'digital_display',
    'Show Stock Alerts',
    'Show the Stock Alerts panel on Screen 3 (Zero Stock, Non-Moving Items, Threshold status)'
  ),
  (
    'digital_display.show_organogram',
    'true',
    'boolean',
    'digital_display',
    'Show Organogram Screen',
    'Include Screen 4 (Department Leadership & Organizational Structure) in the display board rotation'
  )
ON CONFLICT (setting_key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Enable Supabase Realtime for Employee & Organogram Updates
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles REPLICA IDENTITY FULL;
ALTER TABLE public.roles REPLICA IDENTITY FULL;
ALTER TABLE public.designations REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'roles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.roles;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'designations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.designations;
  END IF;
END $$;

COMMIT;
