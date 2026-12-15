-- ============================================================================
-- Migration: 20261215000002_phase1c_security_rls_rpc_hardening.sql
-- Phase 1C (RLS-001, RLS-002, RPC-SEC-001, REALTIME-003):
--   1. Create fail-closed authorization helper public.auth_can_access_floor_category
--      checking active non-deleted profile, active role, exact Site Admin
--      match (r.active AND r.is_system AND r.name = 'Site Admin'), floor
--      assignment (floor_id / floor_ids), and category permission.
--   2. Remove permissive authenticated FOR ALL / USING (true) RLS policies on
--      transaction tables, daily sheets, BNR records, system_settings,
--      needle_floor_transfer_history, and audit_logs.
--   3. Keep server-side service_role access intact and allow scoped read-only
--      SELECT for authorized Realtime subscribers on permitted floors/categories.
--   4. Revoke PUBLIC / anon / authenticated EXECUTE on internal/mutating
--      SECURITY DEFINER RPCs, retaining EXECUTE exclusively for service_role.
-- ============================================================================

BEGIN;

-- 1. Fail-closed authorization helper for RLS / Realtime scoping
CREATE OR REPLACE FUNCTION public.auth_can_access_floor_category(
  p_floor_id UUID,
  p_category TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_deleted_at TIMESTAMPTZ;
  v_account_state TEXT;
  v_role_id UUID;
  v_floor_id UUID;
  v_floor_ids UUID[];
  v_role_name TEXT;
  v_role_is_system BOOLEAN;
  v_role_active BOOLEAN;
  v_norm_category TEXT;
  v_has_perm BOOLEAN := FALSE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR p_floor_id IS NULL OR p_category IS NULL THEN
    RETURN FALSE;
  END IF;

  v_norm_category := UPPER(BTRIM(p_category));
  IF v_norm_category NOT IN ('RUNNING', 'NEW', 'IDLE') THEN
    RETURN FALSE;
  END IF;

  SELECT
    p.deleted_at,
    p.account_state,
    p.role_id,
    p.floor_id,
    p.floor_ids,
    r.name,
    r.is_system,
    r.active
  INTO
    v_deleted_at,
    v_account_state,
    v_role_id,
    v_floor_id,
    v_floor_ids,
    v_role_name,
    v_role_is_system,
    v_role_active
  FROM public.profiles p
  LEFT JOIN public.roles r ON r.id = p.role_id
  WHERE p.id = v_uid;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_deleted_at IS NOT NULL OR v_account_state IS DISTINCT FROM 'active' THEN
    RETURN FALSE;
  END IF;

  IF v_role_id IS NULL OR v_role_active IS NOT TRUE THEN
    RETURN FALSE;
  END IF;

  -- Strict Site Admin check (never trust is_system alone)
  IF v_role_is_system IS TRUE AND v_role_name = 'Site Admin' THEN
    RETURN TRUE;
  END IF;

  -- Floor scope enforcement
  IF NOT (
    p_floor_id = v_floor_id
    OR (v_floor_ids IS NOT NULL AND p_floor_id = ANY(v_floor_ids))
  ) THEN
    RETURN FALSE;
  END IF;

  -- Category permission enforcement via role_permissions
  SELECT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE rp.role_id = v_role_id
      AND (
        (v_norm_category = 'RUNNING' AND perm.key IN ('needle.daily_entry.view', 'needle.daily_report.view', 'needle.monthly_report.view'))
        OR (v_norm_category = 'NEW' AND perm.key IN ('broken.daily_entry.view', 'broken.daily_report.view', 'broken.monthly_report.view'))
        OR (v_norm_category = 'IDLE' AND perm.key IN ('idle.daily_entry.view', 'idle.daily_report.view', 'idle.monthly_report.view'))
      )
  ) INTO v_has_perm;

  RETURN COALESCE(v_has_perm, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.auth_can_access_floor_category(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.auth_can_access_floor_category(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.auth_can_access_floor_category(UUID, TEXT) TO authenticated, service_role;

-- 2. Harden needle_daily_sheets RLS (SELECT scoped by floor+category; writes server-only via service_role)
DROP POLICY IF EXISTS authenticated_write_nds ON public.needle_daily_sheets;
DROP POLICY IF EXISTS authenticated_read_nds ON public.needle_daily_sheets;
CREATE POLICY authenticated_read_nds
  ON public.needle_daily_sheets
  FOR SELECT
  TO authenticated
  USING (public.auth_can_access_floor_category(floor_id, category));

-- 3. Harden transaction tables RLS (SELECT scoped by floor+category; writes server-only via service_role)
DROP POLICY IF EXISTS authenticated_write_nnt ON public.needle_new_transactions;
DROP POLICY IF EXISTS authenticated_read_nnt ON public.needle_new_transactions;
CREATE POLICY authenticated_read_nnt
  ON public.needle_new_transactions
  FOR SELECT
  TO authenticated
  USING (public.auth_can_access_floor_category(floor_id, 'NEW'));

DROP POLICY IF EXISTS authenticated_write_nrt ON public.needle_running_transactions;
DROP POLICY IF EXISTS authenticated_read_nrt ON public.needle_running_transactions;
CREATE POLICY authenticated_read_nrt
  ON public.needle_running_transactions
  FOR SELECT
  TO authenticated
  USING (public.auth_can_access_floor_category(floor_id, 'RUNNING'));

DROP POLICY IF EXISTS authenticated_write_nit ON public.needle_idle_transactions;
DROP POLICY IF EXISTS authenticated_read_nit ON public.needle_idle_transactions;
CREATE POLICY authenticated_read_nit
  ON public.needle_idle_transactions
  FOR SELECT
  TO authenticated
  USING (public.auth_can_access_floor_category(floor_id, 'IDLE'));

-- 4. Harden needle_bnr_records RLS
DROP POLICY IF EXISTS authenticated_write_nbr ON public.needle_bnr_records;
DROP POLICY IF EXISTS authenticated_read_nbr ON public.needle_bnr_records;
CREATE POLICY authenticated_read_nbr
  ON public.needle_bnr_records
  FOR SELECT
  TO authenticated
  USING (public.auth_can_access_floor_category(floor_id, category));

-- 5. Harden needle_floor_transfer_history RLS (RLS-002)
DROP POLICY IF EXISTS "Allow read needle_floor_transfer_history for authenticated" ON public.needle_floor_transfer_history;
CREATE POLICY "authenticated_read_scoped_floor_transfer_history"
  ON public.needle_floor_transfer_history
  FOR SELECT
  TO authenticated
  USING (
    public.auth_can_access_floor_category(from_floor_id, category)
    OR public.auth_can_access_floor_category(to_floor_id, category)
  );

-- 6. Harden system_settings RLS (drop authenticated write policy; restrict SELECT to active non-deleted accounts)
DROP POLICY IF EXISTS authenticated_write_system_settings ON public.system_settings;
DROP POLICY IF EXISTS authenticated_read_system_settings ON public.system_settings;
CREATE POLICY authenticated_read_system_settings
  ON public.system_settings
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      JOIN public.roles r ON r.id = me.role_id
      WHERE me.id = auth.uid()
        AND me.deleted_at IS NULL
        AND me.account_state = 'active'
        AND r.active IS TRUE
    )
  );

-- 7. Harden audit_logs RLS (replace global USING (true) with Site Admin / admin.audit.view only)
DROP POLICY IF EXISTS "authenticated_select_audit_logs" ON public.audit_logs;
CREATE POLICY "authenticated_select_audit_logs"
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      JOIN public.roles r ON r.id = me.role_id
      WHERE me.id = auth.uid()
        AND me.deleted_at IS NULL
        AND me.account_state = 'active'
        AND r.active IS TRUE
        AND (
          (r.is_system IS TRUE AND r.name = 'Site Admin')
          OR EXISTS (
            SELECT 1
            FROM public.role_permissions rp
            JOIN public.permissions perm ON perm.id = rp.permission_id
            WHERE rp.role_id = me.role_id
              AND perm.key = 'admin.audit.view'
          )
        )
    )
  );

-- 8. Lock down SECURITY DEFINER & mutating RPC privileges to service_role only (RPC-SEC-001)
DO $$
DECLARE
  v_proc RECORD;
BEGIN
  FOR v_proc IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(ARRAY[
        'transfer_needle_stock_atomic',
        'edit_needle_floor_transfer_atomic',
        'delete_needle_floor_transfer_atomic',
        'validate_needle_floor_stock_after_delta',
        'resolve_needle_transfer_pair_locked',
        'get_needle_tx_table_name',
        'set_normal_needle_floors',
        'set_idle_needle_floors'
      ])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated;', v_proc.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', v_proc.sig);
  END LOOP;
END $$;

COMMIT;
