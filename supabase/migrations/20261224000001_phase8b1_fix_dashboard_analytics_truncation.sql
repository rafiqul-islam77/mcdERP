-- =============================================================================
-- Migration: 20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql
-- Description: Phase 8B-1 (DATA-TRUNC-P6-001) — Eliminates silent 1,000-row
--              PostgREST truncation on Dashboard and Digital Display 12-month
--              trend and non-moving item analytics by adding a versioned RPC
--              `get_needle_dashboard_analytics_summary` that:
--                1. Filters to authoritative floor-category assignments inside
--                   PostgreSQL (exact parity with normalAssignMap/idleAssignMap
--                   including entry_type semantics),
--                2. Rolls up MONTH totals by month_index inside PostgreSQL
--                   (returns exactly N month entries instead of M*N rows), and
--                3. Returns a SINGLE JSONB row containing movements, months,
--                   and explicit count metadata — completely immune to
--                   PostgREST max_rows = 1,000 regardless of item/floor growth.
-- Compatibility: Additive only. Leaves `get_needle_dashboard_analytics_aggregates`
--                untouched so currently deployed clients continue working
--                during rolling deployments.
-- Security: STABLE SECURITY DEFINER with pinned search_path = pg_catalog, public;
--           EXECUTE revoked from PUBLIC, anon, authenticated; granted solely
--           to service_role.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_needle_dashboard_analytics_summary(
  p_category     TEXT,
  p_floor_ids    UUID[],
  p_as_of_date   DATE,
  p_month_starts DATE[],
  p_month_ends   DATE[]
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_cat          TEXT := UPPER(COALESCE(p_category, ''));
  v_table        TEXT;
  v_max_end      DATE;
  v_max_cutoff   DATE;
  v_month_count  INT;
  v_assign_sql   TEXT;
  v_result       JSONB;
BEGIN
  IF p_floor_ids IS NULL OR COALESCE(ARRAY_LENGTH(p_floor_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'movements', '[]'::jsonb,
      'months', '[]'::jsonb,
      'total_movement_count', 0,
      'total_month_count', 0
    );
  END IF;

  v_month_count := COALESCE(ARRAY_LENGTH(p_month_starts, 1), 0);
  IF v_month_count = 0 OR v_month_count <> COALESCE(ARRAY_LENGTH(p_month_ends, 1), 0) THEN
    RAISE EXCEPTION 'Month start and end arrays must have equal non-zero lengths.';
  END IF;

  IF v_cat = 'NEW' THEN
    v_table := 'needle_new_transactions';
    v_assign_sql := $a$
      SELECT DISTINCT a.floor_id, a.needle_item_id
      FROM public.normal_needle_floor_assignments a
      WHERE a.floor_id = ANY($1)
        AND UPPER(COALESCE(a.entry_type, '')) IN ('NEW', '')
    $a$;
  ELSIF v_cat = 'RUNNING' THEN
    v_table := 'needle_running_transactions';
    v_assign_sql := $a$
      SELECT DISTINCT a.floor_id, a.needle_item_id
      FROM public.normal_needle_floor_assignments a
      WHERE a.floor_id = ANY($1)
        AND UPPER(COALESCE(a.entry_type, '')) IN ('RUNNING', '')
    $a$;
  ELSIF v_cat = 'IDLE' THEN
    v_table := 'needle_idle_transactions';
    v_assign_sql := $a$
      SELECT DISTINCT a.floor_id, a.needle_item_id
      FROM public.idle_needle_floor_assignments a
      WHERE a.floor_id = ANY($1)
    $a$;
  ELSE
    RAISE EXCEPTION 'Invalid needle category: %', p_category;
  END IF;

  SELECT MAX(d) INTO v_max_end FROM UNNEST(p_month_ends) AS d;
  v_max_cutoff := GREATEST(p_as_of_date, v_max_end);

  EXECUTE format(
    $q$
    WITH assigned_pairs AS (
      %s
    ),
    scoped_tx AS (
      SELECT
        t.floor_id,
        t.needle_item_id,
        t.transaction_date,
        t.transaction_type,
        t.quantity,
        CASE
          WHEN t.transaction_type IN ('OPENING', 'RECEIVE', 'TRANSFER_IN', 'ADJUSTMENT_IN') THEN t.quantity
          WHEN t.transaction_type IN ('ISSUE', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') THEN -t.quantity
          ELSE 0
        END AS signed_qty
      FROM public.%I t
      INNER JOIN assigned_pairs ap
        ON ap.floor_id = t.floor_id
       AND ap.needle_item_id = t.needle_item_id
      WHERE t.floor_id = ANY($1)
        AND t.transaction_date <= $2
    ),
    movement_rows AS (
      SELECT
        s.floor_id,
        s.needle_item_id,
        MIN(s.transaction_date) AS first_tx_date,
        MAX(s.transaction_date) FILTER (
          WHERE s.transaction_type IN ('RECEIVE', 'ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT')
        ) AS last_qualifying_date
      FROM scoped_tx s
      WHERE s.transaction_date <= $3
      GROUP BY s.floor_id, s.needle_item_id
      ORDER BY s.floor_id ASC, s.needle_item_id ASC
    ),
    months AS (
      SELECT
        idx::INT AS month_index,
        $4[idx] AS m_start,
        $5[idx] AS m_end
      FROM generate_subscripts($4, 1) AS idx
    ),
    distinct_items AS (
      SELECT DISTINCT s.floor_id, s.needle_item_id
      FROM scoped_tx s
    ),
    prior_balances AS (
      SELECT
        s.floor_id,
        s.needle_item_id,
        COALESCE(SUM(s.signed_qty), 0)::NUMERIC AS prior_balance
      FROM scoped_tx s
      WHERE s.transaction_date < $4[1]
      GROUP BY s.floor_id, s.needle_item_id
    ),
    monthly_deltas AS (
      SELECT
        d.floor_id,
        d.needle_item_id,
        m.month_index,
        COALESCE(SUM(s.signed_qty), 0)::NUMERIC AS month_delta,
        COALESCE(SUM(CASE WHEN s.transaction_type = 'RECEIVE' THEN s.quantity ELSE 0 END), 0)::NUMERIC AS received,
        COALESCE(SUM(CASE WHEN s.transaction_type = 'ISSUE' THEN s.quantity ELSE 0 END), 0)::NUMERIC AS delivery
      FROM distinct_items d
      CROSS JOIN months m
      LEFT JOIN scoped_tx s
        ON s.floor_id = d.floor_id
       AND s.needle_item_id = d.needle_item_id
       AND s.transaction_date >= m.m_start
       AND s.transaction_date <= m.m_end
      GROUP BY d.floor_id, d.needle_item_id, m.month_index
    ),
    item_month_balances AS (
      SELECT
        md.month_index,
        (
          COALESCE(pb.prior_balance, 0)
          + SUM(md.month_delta) OVER (
              PARTITION BY md.floor_id, md.needle_item_id
              ORDER BY md.month_index ASC
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            )
        )::NUMERIC AS closing_stock,
        md.received,
        md.delivery
      FROM monthly_deltas md
      LEFT JOIN prior_balances pb
        ON pb.floor_id = md.floor_id
       AND pb.needle_item_id = md.needle_item_id
    ),
    rolled_up_months AS (
      SELECT
        m.month_index,
        COALESCE(SUM(imb.closing_stock), 0)::NUMERIC AS closing_stock,
        COALESCE(SUM(imb.received), 0)::NUMERIC AS received,
        COALESCE(SUM(imb.delivery), 0)::NUMERIC AS delivery
      FROM months m
      LEFT JOIN item_month_balances imb
        ON imb.month_index = m.month_index
      GROUP BY m.month_index
      ORDER BY m.month_index ASC
    )
    SELECT jsonb_build_object(
      'movements', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'floor_id', mr.floor_id,
            'needle_item_id', mr.needle_item_id,
            'first_tx_date', mr.first_tx_date,
            'last_qualifying_date', mr.last_qualifying_date
          )
          ORDER BY mr.floor_id ASC, mr.needle_item_id ASC
        )
        FROM movement_rows mr
      ), '[]'::jsonb),
      'months', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'month_index', rm.month_index,
            'closing_stock', rm.closing_stock,
            'received', rm.received,
            'delivery', rm.delivery
          )
          ORDER BY rm.month_index ASC
        )
        FROM rolled_up_months rm
      ), '[]'::jsonb),
      'total_movement_count', (SELECT COUNT(*)::INT FROM movement_rows),
      'total_month_count', (SELECT COUNT(*)::INT FROM rolled_up_months)
    )
    $q$,
    v_assign_sql,
    v_table
  )
  INTO v_result
  USING p_floor_ids, v_max_cutoff, p_as_of_date, p_month_starts, p_month_ends;

  RETURN COALESCE(
    v_result,
    jsonb_build_object(
      'movements', '[]'::jsonb,
      'months', '[]'::jsonb,
      'total_movement_count', 0,
      'total_month_count', 0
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
      AND p.proname = 'get_needle_dashboard_analytics_summary'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated;', v_proc.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', v_proc.sig);
  END LOOP;
END $$;

COMMIT;
