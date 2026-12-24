-- =============================================================================
-- Migration: 20261224000002_phase8b2_closing_stock_activity_dates_rpc.sql
-- Description: Phase 8B-2 (PIPE-001) — Adds read-only PostgreSQL aggregation
--              RPC `public.get_needle_closing_stock_activity_dates` returning
--              the latest RECEIVE and ISSUE transaction dates (<= p_cutoff_date)
--              per (floor_id, needle_item_id) as a single JSONB payload with
--              explicit `total_row_count` metadata.
--              Eliminates downloading all historical RECEIVE/ISSUE rows over
--              PostgREST while remaining completely immune to max_rows = 1,000.
-- Compatibility: Additive only. Does not alter any table, historical record,
--                or existing Phase 6 / Phase 8B-1 RPC.
-- Security: STABLE SECURITY DEFINER with pinned search_path = pg_catalog, public;
--           EXECUTE revoked from PUBLIC, anon, authenticated; granted solely
--           to service_role.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_needle_closing_stock_activity_dates(
  p_category    TEXT,
  p_floor_ids   UUID[],
  p_cutoff_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_cat    TEXT := UPPER(COALESCE(p_category, ''));
  v_table  TEXT;
  v_result JSONB;
BEGIN
  IF p_floor_ids IS NULL OR COALESCE(ARRAY_LENGTH(p_floor_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'rows', '[]'::jsonb,
      'total_row_count', 0
    );
  END IF;

  IF p_cutoff_date IS NULL THEN
    RAISE EXCEPTION 'Cutoff date is required.';
  END IF;

  IF v_cat = 'NEW' THEN
    v_table := 'needle_new_transactions';
  ELSIF v_cat = 'RUNNING' THEN
    v_table := 'needle_running_transactions';
  ELSIF v_cat = 'IDLE' THEN
    v_table := 'needle_idle_transactions';
  ELSE
    RAISE EXCEPTION 'Invalid needle category: %', p_category;
  END IF;

  EXECUTE format(
    $q$
    WITH activity_rows AS (
      SELECT
        t.floor_id,
        t.needle_item_id,
        MAX(t.transaction_date) FILTER (WHERE t.transaction_type = 'RECEIVE') AS last_receive_date,
        MAX(t.transaction_date) FILTER (WHERE t.transaction_type = 'ISSUE')   AS last_delivery_date
      FROM public.%I t
      WHERE t.floor_id = ANY($1)
        AND t.transaction_type IN ('RECEIVE', 'ISSUE')
        AND t.transaction_date <= $2
      GROUP BY t.floor_id, t.needle_item_id
      ORDER BY t.floor_id ASC, t.needle_item_id ASC
    )
    SELECT jsonb_build_object(
      'rows', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'floor_id', ar.floor_id,
            'needle_item_id', ar.needle_item_id,
            'last_receive_date', ar.last_receive_date,
            'last_delivery_date', ar.last_delivery_date
          )
          ORDER BY ar.floor_id ASC, ar.needle_item_id ASC
        )
        FROM activity_rows ar
      ), '[]'::jsonb),
      'total_row_count', (SELECT COUNT(*)::INT FROM activity_rows)
    )
    $q$,
    v_table
  )
  INTO v_result
  USING p_floor_ids, p_cutoff_date;

  RETURN COALESCE(
    v_result,
    jsonb_build_object(
      'rows', '[]'::jsonb,
      'total_row_count', 0
    )
  );
END;
$$;

-- Lock down execution exclusively to service_role (Phase 1C / Phase 6 / Phase 8B-1 parity)
DO $$
DECLARE
  v_proc RECORD;
BEGIN
  FOR v_proc IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'get_needle_closing_stock_activity_dates'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated;', v_proc.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', v_proc.sig);
  END LOOP;
END $$;

COMMIT;
