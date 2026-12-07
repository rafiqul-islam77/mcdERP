-- ============================================================================
-- Migration: Dynamic Role-Based Employee Organogram Module
-- Adds:
--   1. organogram.view permission & grants it to Site Admin only
--   2. Default organogram settings in public.system_settings
-- Safe, additive, and idempotent.
-- ============================================================================

-- 1. Seed organogram.view permission
INSERT INTO public.permissions (key, module, page, action, label, description)
VALUES (
  'organogram.view',
  'organogram',
  'organogram',
  'view',
  'Organogram - View',
  'View the dynamic role-based employee organogram page'
)
ON CONFLICT (key) DO NOTHING;

-- Grant organogram.view exclusively to Site Admin by default
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'Site Admin'
  AND p.key = 'organogram.view'
ON CONFLICT DO NOTHING;

-- 2. Seed default Organogram system settings
INSERT INTO public.system_settings (setting_key, setting_value, setting_type, section, label, description)
VALUES
  (
    'organogram.title',
    'MCD Department Organogram',
    'string',
    'organogram',
    'Organogram Title',
    'Main heading displayed at the top of the Organogram page'
  ),
  (
    'organogram.subtitle',
    'Role-Based Organizational Structure',
    'string',
    'organogram',
    'Organogram Subtitle',
    'Subtitle or descriptive tagline displayed below the Organogram title'
  ),
  (
    'organogram.department_name',
    'MCD Department',
    'string',
    'organogram',
    'Department Name',
    'Department name displayed on the Organogram when enabled'
  ),
  (
    'organogram.show_employee_id',
    'true',
    'boolean',
    'organogram',
    'Show Employee ID',
    'Display each employee''s Employee ID badge on Organogram cards'
  ),
  (
    'organogram.show_designation',
    'true',
    'boolean',
    'organogram',
    'Show Designation',
    'Display each employee''s designation title on Organogram cards'
  ),
  (
    'organogram.show_department',
    'false',
    'boolean',
    'organogram',
    'Show Department',
    'Display the configured Department Name badge on the Organogram'
  ),
  (
    'organogram.hierarchy_config',
    '[]',
    'json',
    'organogram',
    'Organogram Role Hierarchy',
    'JSON configuration defining role hierarchy, parent relationships, display labels, ordering, and visibility'
  )
ON CONFLICT (setting_key) DO NOTHING;
