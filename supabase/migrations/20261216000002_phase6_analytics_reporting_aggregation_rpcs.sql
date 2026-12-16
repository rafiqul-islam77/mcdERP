-- =============================================================================
-- Migration: 20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql
-- Description: Phase 6 — Set-based PostgreSQL aggregation RPCs for Daily Report,
--              Monthly Report, Report Studio, Dashboard, and Digital Display.
--              Eliminates full historical transaction downloads over PostgREST
--              while preserving exact signed stock calculation semantics.
-- Security: SECURITY DEFINER with pinned search_path = pg_catalog, public;
--           EXECUTE revoked from PUBLIC, anon, authenticated; granted solely
--           to service_role (called only after server-side RBAC/floor checks).
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Daily Report / Daily Stock Aggregation RPC
-- Single scan of the target category transaction table up to p_date, grouped
-- by (floor_id, needle_item_id). Preserves exact sign rules and deterministic
-- last-ID ordering for req_no and transfer notes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_needle_daily_tx_aggregates(
  p_category  TEXT,
  p_floor_ids UUID[],
  p_date      DATE
)
RETURNS TABLE (
  floor_id           UUID,
  needle_item_id     UUID,
  previous           NUMERIC,
  received           NUMERIC,
  delivery           NUMERIC,
  transfer_in        NUMERIC,
  transfer_out       NUMERIC,
  adjustment         NUMERIC,
  req_no             TEXT,
  receive_req_no     TEXT,
  last_transfer_note TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_cat   TEXT := UPPER(COALESCE(p_category, ''));
  v_table TEXT;
BEGIN
  IF p_floor_ids IS NULL OR COALESCE(ARRAY_LENGTH(p_floor_ids, 1), 0) = 0 THEN
    RETURN;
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

  RETURN QUERY EXECUTE format(
    $q$
    SELECT
      t.floor_id,
      t.needle_item_id,
      COALESCE(SUM(
        CASE
          WHEN t.transaction_date < $2 THEN
            CASE
              WHEN t.transaction_type IN ('OPENING', 'RECEIVE', 'TRANSFER_IN', 'ADJUSTMENT_IN') THEN t.quantity
              WHEN t.transaction_type IN ('ISSUE', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') THEN -t.quantity
              ELSE 0
            END
          ELSE 0
        END
      ), 0)::NUMERIC AS previous,
      COALESCE(SUM(CASE WHEN t.transaction_date = $2 AND t.transaction_type = 'RECEIVE' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS received,
      COALESCE(SUM(CASE WHEN t.transaction_date = $2 AND t.transaction_type = 'ISSUE' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS delivery,
      COALESCE(SUM(CASE WHEN t.transaction_date = $2 AND t.transaction_type = 'TRANSFER_IN' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS transfer_in,
      COALESCE(SUM(CASE WHEN t.transaction_date = $2 AND t.transaction_type = 'TRANSFER_OUT' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS transfer_out,
      COALESCE(SUM(
        CASE
          WHEN t.transaction_date = $2 THEN
            CASE
              WHEN t.transaction_type = 'ADJUSTMENT_IN' THEN t.quantity
              WHEN t.transaction_type = 'ADJUSTMENT_OUT' THEN -t.quantity
              ELSE 0
            END
          ELSE 0
        END
      ), 0)::NUMERIC AS adjustment,
      (ARRAY_AGG(t.req_no ORDER BY t.id DESC) FILTER (
        WHERE t.transaction_date = $2 AND t.req_no IS NOT NULL AND t.req_no <> ''
      ))[1]::TEXT AS req_no,
      (ARRAY_AGG(t.req_no ORDER BY t.id ASC) FILTER (
        WHERE t.transaction_date = $2 AND t.transaction_type = 'RECEIVE' AND t.req_no IS NOT NULL AND t.req_no <> ''
      ))[1]::TEXT AS receive_req_no,
      (ARRAY_AGG(t.notes ORDER BY t.id DESC) FILTER (
        WHERE t.transaction_date = $2
          AND t.transaction_type IN ('TRANSFER_IN', 'TRANSFER_OUT')
          AND t.notes IS NOT NULL
          AND t.notes <> ''
      ))[1]::TEXT AS last_transfer_note
    FROM public.%I t
    WHERE t.floor_id = ANY($1)
      AND t.transaction_date <= $2
    GROUP BY t.floor_id, t.needle_item_id
    $q$,
    v_table
  )
  USING p_floor_ids, p_date;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Monthly / Period Report Aggregation RPC
-- Single scan up to p_end_date returning opening balance (< p_start_date)
-- and period movement totals ([p_start_date, p_end_date]) per (floor, item).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_needle_period_tx_aggregates(
  p_category   TEXT,
  p_floor_ids  UUID[],
  p_start_date DATE,
  p_end_date   DATE
)
RETURNS TABLE (
  floor_id           UUID,
  needle_item_id     UUID,
  previous           NUMERIC,
  received           NUMERIC,
  delivery           NUMERIC,
  transfer_in        NUMERIC,
  transfer_out       NUMERIC,
  adjustment         NUMERIC,
  last_transfer_note TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_cat   TEXT := UPPER(COALESCE(p_category, ''));
  v_table TEXT;
BEGIN
  IF p_floor_ids IS NULL OR COALESCE(ARRAY_LENGTH(p_floor_ids, 1), 0) = 0 THEN
    RETURN;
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

  RETURN QUERY EXECUTE format(
    $q$
    SELECT
      t.floor_id,
      t.needle_item_id,
      COALESCE(SUM(
        CASE
          WHEN t.transaction_date < $2 THEN
            CASE
              WHEN t.transaction_type IN ('OPENING', 'RECEIVE', 'TRANSFER_IN', 'ADJUSTMENT_IN') THEN t.quantity
              WHEN t.transaction_type IN ('ISSUE', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') THEN -t.quantity
              ELSE 0
            END
          ELSE 0
        END
      ), 0)::NUMERIC AS previous,
      COALESCE(SUM(CASE WHEN t.transaction_date >= $2 AND t.transaction_date <= $3 AND t.transaction_type = 'RECEIVE' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS received,
      COALESCE(SUM(CASE WHEN t.transaction_date >= $2 AND t.transaction_date <= $3 AND t.transaction_type = 'ISSUE' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS delivery,
      COALESCE(SUM(CASE WHEN t.transaction_date >= $2 AND t.transaction_date <= $3 AND t.transaction_type = 'TRANSFER_IN' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS transfer_in,
      COALESCE(SUM(CASE WHEN t.transaction_date >= $2 AND t.transaction_date <= $3 AND t.transaction_type = 'TRANSFER_OUT' THEN t.quantity ELSE 0 END), 0)::NUMERIC AS transfer_out,
      COALESCE(SUM(
        CASE
          WHEN t.transaction_date >= $2 AND t.transaction_date <= $3 THEN
            CASE
              WHEN t.transaction_type = 'ADJUSTMENT_IN' THEN t.quantity
              WHEN t.transaction_type = 'ADJUSTMENT_OUT' THEN -t.quantity
              ELSE 0
            END
          ELSE 0
        END
      ), 0)::NUMERIC AS adjustment,
      (ARRAY_AGG(t.notes ORDER BY t.id DESC) FILTER (
        WHERE t.transaction_date >= $2
          AND t.transaction_date <= $3
          AND t.transaction_type IN ('TRANSFER_IN', 'TRANSFER_OUT')
          AND t.notes IS NOT NULL
          AND t.notes <> ''
      ))[1]::TEXT AS last_transfer_note
    FROM public.%I t
    WHERE t.floor_id = ANY($1)
      AND t.transaction_date <= $3
    GROUP BY t.floor_id, t.needle_item_id
    $q$,
    v_table
  )
  USING p_floor_ids, p_start_date, p_end_date;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Dashboard & Digital Display 12-Month Trend + Non-Moving Aggregates RPC
-- Returns compact aggregated rows:
--   record_kind = 'MOVEMENT': first/last movement dates up to p_as_of_date
--   record_kind = 'MONTH':    per-month (1..N) cumulative closing_stock,
--                             received, and delivery per (floor_id, needle_item_id)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_needle_dashboard_analytics_aggregates(
  p_category     TEXT,
  p_floor_ids    UUID[],
  p_as_of_date   DATE,
  p_month_starts DATE[],
  p_month_ends   DATE[]
)
RETURNS TABLE (
  record_kind          TEXT,
  floor_id             UUID,
  needle_item_id       UUID,
  month_index          INT,
  closing_stock        NUMERIC,
  received             NUMERIC,
  delivery             NUMERIC,
  first_tx_date        DATE,
  last_qualifying_date DATE
)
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
BEGIN
  IF p_floor_ids IS NULL OR COALESCE(ARRAY_LENGTH(p_floor_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  v_month_count := COALESCE(ARRAY_LENGTH(p_month_starts, 1), 0);
  IF v_month_count = 0 OR v_month_count <> COALESCE(ARRAY_LENGTH(p_month_ends, 1), 0) THEN
    RAISE EXCEPTION 'Month start and end arrays must have equal non-zero lengths.';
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

  SELECT MAX(d) INTO v_max_end FROM UNNEST(p_month_ends) AS d;
  v_max_cutoff := GREATEST(p_as_of_date, v_max_end);

  RETURN QUERY EXECUTE format(
    $q$
    WITH scoped_tx AS (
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
      WHERE t.floor_id = ANY($1)
        AND t.transaction_date <= $2
    ),
    movement_rows AS (
      SELECT
        'MOVEMENT'::TEXT AS record_kind,
        s.floor_id,
        s.needle_item_id,
        0::INT AS month_index,
        0::NUMERIC AS closing_stock,
        0::NUMERIC AS received,
        0::NUMERIC AS delivery,
        MIN(s.transaction_date) AS first_tx_date,
        MAX(s.transaction_date) FILTER (
          WHERE s.transaction_type IN ('RECEIVE', 'ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT')
        ) AS last_qualifying_date
      FROM scoped_tx s
      WHERE s.transaction_date <= $3
      GROUP BY s.floor_id, s.needle_item_id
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
    month_rows AS (
      SELECT
        'MONTH'::TEXT AS record_kind,
        md.floor_id,
        md.needle_item_id,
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
        md.delivery,
        NULL::DATE AS first_tx_date,
        NULL::DATE AS last_qualifying_date
      FROM monthly_deltas md
      LEFT JOIN prior_balances pb
        ON pb.floor_id = md.floor_id
       AND pb.needle_item_id = md.needle_item_id
    )
    SELECT * FROM movement_rows
    UNION ALL
    SELECT * FROM month_rows
    $q$,
    v_table
  )
  USING p_floor_ids, v_max_cutoff, p_as_of_date, p_month_starts, p_month_ends;
END;
$$;

-- Lock down execution exclusively to service_role (Phase 1C / Phase 6 parity)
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
        'get_needle_daily_tx_aggregates',
        'get_needle_period_tx_aggregates',
        'get_needle_dashboard_analytics_aggregates'
      ])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated;', v_proc.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', v_proc.sig);
  END LOOP;
END $$;

COMMIT;
