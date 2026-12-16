-- =============================================================================
-- Migration: 20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql
-- Description: Phase 5 — Durable Server Operation Receipts, Atomic Daily Entry
--              Cell Save RPC, Upgraded Atomic Floor Transfer RPCs (Create, Edit,
--              Delete) with Concurrency Advisory Locks & Payload-Hash Verification.
-- Security: Strictly preserves Phase 1C fail-closed RLS and service_role-only
--           EXECUTE privileges on mutating SECURITY DEFINER functions.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Table: needle_operation_receipts (Durable server-side idempotency log)
-- Preserves committed operation outcomes even if target rows are later updated
-- or deleted (e.g., set to 0 or transferred/edited).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.needle_operation_receipts (
  operation_id    UUID PRIMARY KEY,
  actor_user_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  operation_type  TEXT NOT NULL CHECK (
    operation_type IN (
      'DAILY_ENTRY_CELL',
      'DAILY_ENTRY_REQ_NO',
      'FLOOR_TRANSFER_CREATE',
      'FLOOR_TRANSFER_EDIT',
      'FLOOR_TRANSFER_DELETE'
    )
  ),
  category        TEXT NOT NULL CHECK (category IN ('NEW', 'RUNNING', 'IDLE')),
  floor_id        UUID NOT NULL,
  entry_date      DATE NOT NULL,
  needle_item_id  UUID,
  payload_hash    TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (status IN ('COMMITTED', 'CONFLICT', 'REJECTED')),
  result_json     JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_needle_op_receipts_actor_created
  ON public.needle_operation_receipts(actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_needle_op_receipts_scope
  ON public.needle_operation_receipts(floor_id, category, entry_date);

ALTER TABLE public.needle_operation_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_op_receipts ON public.needle_operation_receipts;
CREATE POLICY service_role_all_op_receipts
  ON public.needle_operation_receipts
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS authenticated_read_own_op_receipts ON public.needle_operation_receipts;
CREATE POLICY authenticated_read_own_op_receipts
  ON public.needle_operation_receipts
  FOR SELECT
  TO authenticated
  USING (
    actor_user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.profiles me
      JOIN public.roles r ON r.id = me.role_id
      WHERE me.id = auth.uid()
        AND me.deleted_at IS NULL
        AND me.account_state = 'active'
        AND r.active IS TRUE
    )
  );

GRANT ALL ON public.needle_operation_receipts TO service_role;
GRANT SELECT ON public.needle_operation_receipts TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Atomic RPC: upsert_daily_entry_cell_atomic
-- Atomically executes BNR / RECEIVE / ISSUE saves inside a single transaction
-- with advisory locks, authoritative chronological stock validation, durable
-- operation receipt verification/storage, and exact row-count verification.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_daily_entry_cell_atomic(
  p_operation_id          UUID,
  p_actor_id              UUID,
  p_category              TEXT,
  p_floor_id              UUID,
  p_entry_date            DATE,
  p_needle_item_id        UUID,
  p_field                 TEXT,
  p_value                 NUMERIC,
  p_req_no                TEXT DEFAULT NULL,
  p_payload_hash          TEXT DEFAULT NULL,
  p_expected_updated_at   TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_table               TEXT;
  v_receipt             RECORD;
  v_hash                TEXT;
  v_sheet_id            UUID;
  v_sheet_req_no        TEXT;
  v_target_type         TEXT;
  v_existing_bnr        RECORD;
  v_existing_tx         RECORD;
  v_affected            INTEGER := 0;
  v_previous            NUMERIC := 0;
  v_cur_received        NUMERIC := 0;
  v_cur_delivery        NUMERIC := 0;
  v_cur_transfer_in     NUMERIC := 0;
  v_cur_transfer_out    NUMERIC := 0;
  v_cur_adjustment      NUMERIC := 0;
  v_cur_bnr             NUMERIC := 0;
  v_available           NUMERIC := 0;
  v_stock_delta         NUMERIC := 0;
  v_check               RECORD;
  v_effective_req_no    TEXT;
  v_row_id              UUID;
  v_result_json         JSONB;
  v_tx                  RECORD;
BEGIN
  v_table := public.get_needle_tx_table_name(p_category);
  IF v_table IS NULL THEN
    RAISE EXCEPTION 'Invalid category: %', p_category;
  END IF;

  IF p_actor_id IS NULL OR p_floor_id IS NULL OR p_entry_date IS NULL OR p_needle_item_id IS NULL THEN
    RAISE EXCEPTION 'Missing required transaction parameters';
  END IF;

  IF p_field NOT IN ('received', 'delivery', 'bnr') THEN
    RAISE EXCEPTION 'Invalid Daily Entry field: %', p_field;
  END IF;

  IF p_value IS NULL OR p_value < 0 THEN
    RAISE EXCEPTION 'Value must be zero or greater';
  END IF;

  v_hash := COALESCE(
    NULLIF(TRIM(COALESCE(p_payload_hash, '')), ''),
    UPPER(p_category) || ':' || p_floor_id::text || ':' || p_entry_date::text || ':' || p_needle_item_id::text || ':' || p_field || ':' || p_value::text || ':' || COALESCE(NULLIF(TRIM(COALESCE(p_req_no, '')), ''), '')
  );

  -- 1. Lock and inspect durable receipt if client operation_id supplied
  IF p_operation_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('op:' || p_operation_id::text));

    SELECT * INTO v_receipt
    FROM public.needle_operation_receipts
    WHERE operation_id = p_operation_id
    LIMIT 1;

    IF v_receipt.operation_id IS NOT NULL THEN
      IF v_receipt.actor_user_id <> p_actor_id THEN
        RAISE EXCEPTION 'Unauthorized: operation receipt belongs to a different actor';
      END IF;
      IF v_receipt.payload_hash <> v_hash THEN
        RAISE EXCEPTION 'OPERATION_ID_PAYLOAD_MISMATCH: Operation ID (%) reused with a different payload', p_operation_id;
      END IF;
      RETURN v_receipt.result_json || jsonb_build_object('idempotent', true);
    END IF;
  END IF;

  -- 2. Serialize concurrent mutations on the same (category, needle, floor)
  PERFORM pg_advisory_xact_lock(
    hashtext(UPPER(p_category) || ':' || p_needle_item_id::text || ':' || p_floor_id::text)
  );

  -- 3. Ensure sheet session header exists atomically
  INSERT INTO public.needle_daily_sheets (
    entry_date, floor_id, category, status, created_by, updated_by
  ) VALUES (
    p_entry_date, p_floor_id, UPPER(p_category), 'draft', p_actor_id, p_actor_id
  )
  ON CONFLICT (entry_date, floor_id, category)
  DO UPDATE SET updated_by = EXCLUDED.updated_by
  RETURNING id, req_no INTO v_sheet_id, v_sheet_req_no;

  -- 4. BNR save (does not alter stock ledger)
  IF p_field = 'bnr' THEN
    SELECT id, quantity, updated_at INTO v_existing_bnr
    FROM public.needle_bnr_records
    WHERE record_date = p_entry_date
      AND floor_id = p_floor_id
      AND needle_item_id = p_needle_item_id
      AND category = UPPER(p_category)
    FOR UPDATE;

    IF p_expected_updated_at IS NOT NULL AND v_existing_bnr.id IS NOT NULL AND v_existing_bnr.updated_at > p_expected_updated_at THEN
      RETURN jsonb_build_object(
        'success', false,
        'is_conflict', true,
        'conflict_type', 'STALE_OVERWRITE',
        'error', 'Another employee modified this BNR entry after your last refresh. Please review latest data.'
      );
    END IF;

    IF p_value > 0 THEN
      INSERT INTO public.needle_bnr_records (
        record_date, daily_sheet_id, floor_id, needle_item_id, category, quantity, client_operation_id, created_by, updated_by
      ) VALUES (
        p_entry_date, v_sheet_id, p_floor_id, p_needle_item_id, UPPER(p_category), p_value, p_operation_id, p_actor_id, p_actor_id
      )
      ON CONFLICT (record_date, floor_id, needle_item_id, category)
      DO UPDATE SET
        quantity = EXCLUDED.quantity,
        daily_sheet_id = EXCLUDED.daily_sheet_id,
        client_operation_id = COALESCE(EXCLUDED.client_operation_id, public.needle_bnr_records.client_operation_id),
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()
      RETURNING id INTO v_row_id;

      GET DIAGNOSTICS v_affected = ROW_COUNT;
      IF v_affected = 0 THEN
        RAISE EXCEPTION 'Failed to persist BNR record';
      END IF;
      v_cur_bnr := p_value;
    ELSE
      IF v_existing_bnr.id IS NOT NULL THEN
        DELETE FROM public.needle_bnr_records WHERE id = v_existing_bnr.id;
        GET DIAGNOSTICS v_affected = ROW_COUNT;
        IF v_affected = 0 THEN
          RAISE EXCEPTION 'Failed to delete zero BNR record';
        END IF;
        v_row_id := v_existing_bnr.id;
      END IF;
      v_cur_bnr := 0;
    END IF;

    v_result_json := jsonb_build_object(
      'success', true,
      'idempotent', false,
      'sheet_id', v_sheet_id,
      'req_no', v_sheet_req_no,
      'row_id', v_row_id,
      'bnr', v_cur_bnr
    );

    IF p_operation_id IS NOT NULL THEN
      INSERT INTO public.needle_operation_receipts (
        operation_id, actor_user_id, operation_type, category, floor_id, entry_date, needle_item_id, payload_hash, status, result_json
      ) VALUES (
        p_operation_id, p_actor_id, 'DAILY_ENTRY_CELL', UPPER(p_category), p_floor_id, p_entry_date, p_needle_item_id, v_hash, 'COMMITTED', v_result_json
      )
      ON CONFLICT (operation_id) DO NOTHING;
    END IF;

    RETURN v_result_json;
  END IF;

  -- 5. Stock transaction save (RECEIVE or ISSUE)
  v_target_type := CASE WHEN p_field = 'received' THEN 'RECEIVE' ELSE 'ISSUE' END;

  -- Aggregate historical + current day stock under advisory lock
  FOR v_tx IN EXECUTE format(
    'SELECT id, transaction_date, transaction_type, quantity, req_no, updated_at FROM public.%I WHERE floor_id = $1 AND needle_item_id = $2 AND transaction_date <= $3 ORDER BY created_at ASC, id ASC FOR UPDATE',
    v_table
  )
  USING p_floor_id, p_needle_item_id, p_entry_date
  LOOP
    IF v_tx.transaction_date < p_entry_date THEN
      IF v_tx.transaction_type IN ('OPENING', 'RECEIVE', 'RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'PRODUCTION_IN') THEN
        v_previous := v_previous + COALESCE(v_tx.quantity, 0);
      ELSIF v_tx.transaction_type IN ('ISSUE', 'DELIVERY', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') THEN
        v_previous := v_previous - COALESCE(v_tx.quantity, 0);
      END IF;
    ELSE
      IF v_tx.transaction_type = 'RECEIVE' THEN
        v_cur_received := v_cur_received + COALESCE(v_tx.quantity, 0);
      ELSIF v_tx.transaction_type = 'ISSUE' THEN
        v_cur_delivery := v_cur_delivery + COALESCE(v_tx.quantity, 0);
      ELSIF v_tx.transaction_type = 'TRANSFER_IN' THEN
        v_cur_transfer_in := v_cur_transfer_in + COALESCE(v_tx.quantity, 0);
      ELSIF v_tx.transaction_type = 'TRANSFER_OUT' THEN
        v_cur_transfer_out := v_cur_transfer_out + COALESCE(v_tx.quantity, 0);
      ELSIF v_tx.transaction_type = 'ADJUSTMENT_IN' THEN
        v_cur_adjustment := v_cur_adjustment + COALESCE(v_tx.quantity, 0);
      ELSIF v_tx.transaction_type = 'ADJUSTMENT_OUT' THEN
        v_cur_adjustment := v_cur_adjustment - COALESCE(v_tx.quantity, 0);
      END IF;

      IF v_tx.transaction_type = v_target_type AND v_existing_tx.id IS NULL THEN
        v_existing_tx := v_tx;
      END IF;
    END IF;
  END LOOP;

  IF p_expected_updated_at IS NOT NULL AND v_existing_tx.id IS NOT NULL AND v_existing_tx.updated_at > p_expected_updated_at THEN
    RETURN jsonb_build_object(
      'success', false,
      'is_conflict', true,
      'conflict_type', 'STALE_OVERWRITE',
      'error', 'Another employee updated this cell after your snapshot. Reload before overwriting.'
    );
  END IF;

  v_available := GREATEST(0, v_previous + v_cur_received + v_cur_transfer_in - v_cur_transfer_out + v_cur_adjustment);

  IF p_field = 'delivery' AND p_value > v_available THEN
    RETURN jsonb_build_object(
      'success', false,
      'is_conflict', true,
      'conflict_type', 'INSUFFICIENT_STOCK',
      'available_stock', v_available,
      'error', format('Delivery quantity (%s) exceeds available stock (%s).', p_value, v_available)
    );
  END IF;

  -- Check chronological impact on subsequent dates whenever stock decreases
  IF p_field = 'received' THEN
    v_stock_delta := p_value - COALESCE(v_existing_tx.quantity, 0);
  ELSE
    v_stock_delta := COALESCE(v_existing_tx.quantity, 0) - p_value;
  END IF;

  IF v_stock_delta < 0 THEN
    SELECT * INTO v_check
    FROM public.validate_needle_floor_stock_after_delta(
      v_table, p_floor_id, p_needle_item_id, p_entry_date, v_stock_delta
    );
    IF NOT v_check.is_valid THEN
      RETURN jsonb_build_object(
        'success', false,
        'is_conflict', true,
        'conflict_type', 'CHRONOLOGICAL_STOCK',
        'available_stock', v_available,
        'error', format('Insufficient stock on subsequent date %s (projected balance: %s).', v_check.failing_date, v_check.min_projected_balance)
      );
    END IF;
  END IF;

  v_effective_req_no := NULLIF(TRIM(COALESCE(p_req_no, '')), '');
  IF v_effective_req_no IS NULL THEN
    v_effective_req_no := COALESCE(v_sheet_req_no, v_existing_tx.req_no);
  END IF;

  IF p_value > 0 THEN
    IF v_target_type = 'RECEIVE' AND v_effective_req_no IS NOT NULL THEN
      UPDATE public.needle_daily_sheets
      SET req_no = v_effective_req_no,
          updated_by = p_actor_id,
          updated_at = NOW()
      WHERE id = v_sheet_id;

      v_sheet_req_no := v_effective_req_no;

      EXECUTE format(
        'UPDATE public.%I SET req_no = $1, updated_by = $2, updated_at = NOW() WHERE daily_sheet_id = $3 AND transaction_type = ''RECEIVE'' AND req_no IS NULL',
        v_table
      )
      USING v_effective_req_no, p_actor_id, v_sheet_id;
    END IF;

    IF v_existing_tx.id IS NOT NULL THEN
      EXECUTE format(
        'UPDATE public.%I SET quantity = $1, daily_sheet_id = $2, updated_by = $3, client_operation_id = COALESCE($4, client_operation_id), req_no = CASE WHEN $5 = ''RECEIVE'' THEN COALESCE($6, req_no) ELSE req_no END, updated_at = NOW() WHERE id = $7 RETURNING id',
        v_table
      )
      INTO v_row_id
      USING p_value, v_sheet_id, p_actor_id, p_operation_id, v_target_type, v_effective_req_no, v_existing_tx.id;

      GET DIAGNOSTICS v_affected = ROW_COUNT;
      IF v_affected = 0 OR v_row_id IS NULL THEN
        RAISE EXCEPTION 'Failed to update transaction row';
      END IF;
    ELSE
      EXECUTE format(
        'INSERT INTO public.%I (transaction_date, floor_id, needle_item_id, transaction_type, quantity, req_no, daily_sheet_id, client_operation_id, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id',
        v_table
      )
      INTO v_row_id
      USING p_entry_date, p_floor_id, p_needle_item_id, v_target_type, p_value,
            CASE WHEN v_target_type = 'RECEIVE' THEN v_effective_req_no ELSE NULL END,
            v_sheet_id, p_operation_id, p_actor_id;

      GET DIAGNOSTICS v_affected = ROW_COUNT;
      IF v_affected = 0 OR v_row_id IS NULL THEN
        RAISE EXCEPTION 'Failed to insert transaction row';
      END IF;
    END IF;
  ELSIF v_existing_tx.id IS NOT NULL THEN
    v_row_id := v_existing_tx.id;
    EXECUTE format('DELETE FROM public.%I WHERE id = $1', v_table)
    USING v_existing_tx.id;

    GET DIAGNOSTICS v_affected = ROW_COUNT;
    IF v_affected = 0 THEN
      RAISE EXCEPTION 'Failed to delete zero transaction row';
    END IF;
  END IF;

  IF p_field = 'received' THEN
    v_cur_received := v_cur_received - COALESCE(v_existing_tx.quantity, 0) + p_value;
  ELSE
    v_cur_delivery := v_cur_delivery - COALESCE(v_existing_tx.quantity, 0) + p_value;
  END IF;

  v_result_json := jsonb_build_object(
    'success', true,
    'idempotent', false,
    'sheet_id', v_sheet_id,
    'row_id', v_row_id,
    'previous', v_previous,
    'received', v_cur_received,
    'delivery', v_cur_delivery,
    'transfer_in', v_cur_transfer_in,
    'transfer_out', v_cur_transfer_out,
    'adjustment', v_cur_adjustment,
    'present', GREATEST(0, v_previous + v_cur_received - v_cur_delivery + v_cur_transfer_in - v_cur_transfer_out + v_cur_adjustment),
    'req_no', v_sheet_req_no
  );

  IF p_operation_id IS NOT NULL THEN
    INSERT INTO public.needle_operation_receipts (
      operation_id, actor_user_id, operation_type, category, floor_id, entry_date, needle_item_id, payload_hash, status, result_json
    ) VALUES (
      p_operation_id, p_actor_id, 'DAILY_ENTRY_CELL', UPPER(p_category), p_floor_id, p_entry_date, p_needle_item_id, v_hash, 'COMMITTED', v_result_json
    )
    ON CONFLICT (operation_id) DO NOTHING;
  END IF;

  RETURN v_result_json;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Upgraded Atomic Floor Transfer Creation RPC (with Idempotency + Advisory Locks)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.transfer_needle_stock_atomic(TEXT, UUID, UUID, UUID, NUMERIC, DATE, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.transfer_needle_stock_atomic(
  p_category          TEXT,
  p_from_floor_id     UUID,
  p_to_floor_id       UUID,
  p_needle_item_id    UUID,
  p_quantity          NUMERIC,
  p_transaction_date  DATE,
  p_req_no            TEXT,
  p_receiver_name     TEXT,
  p_actor_id          UUID,
  p_operation_id      UUID DEFAULT NULL,
  p_payload_hash      TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_table             TEXT;
  v_receipt           RECORD;
  v_hash              TEXT;
  v_lock_floor        UUID;
  v_current_stock     NUMERIC := 0;
  v_check             RECORD;
  v_out_id            UUID;
  v_in_id             UUID;
  v_group_id          UUID := gen_random_uuid();
  v_from_floor_name   TEXT;
  v_to_floor_name     TEXT;
  v_result_json       JSONB;
BEGIN
  IF p_from_floor_id = p_to_floor_id THEN
    RAISE EXCEPTION 'Source and destination floors must be different.';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be greater than zero.';
  END IF;

  v_table := public.get_needle_tx_table_name(p_category);
  IF v_table IS NULL THEN
    RAISE EXCEPTION 'Invalid category: %', p_category;
  END IF;

  v_hash := COALESCE(
    NULLIF(TRIM(COALESCE(p_payload_hash, '')), ''),
    UPPER(p_category) || ':' || p_from_floor_id::text || ':' || p_to_floor_id::text || ':' || p_needle_item_id::text || ':' || p_quantity::text || ':' || p_transaction_date::text || ':' || COALESCE(TRIM(COALESCE(p_receiver_name, '')), '') || ':' || COALESCE(TRIM(COALESCE(p_req_no, '')), '')
  );

  IF p_operation_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('op:' || p_operation_id::text));

    SELECT * INTO v_receipt
    FROM public.needle_operation_receipts
    WHERE operation_id = p_operation_id
    LIMIT 1;

    IF v_receipt.operation_id IS NOT NULL THEN
      IF v_receipt.actor_user_id <> p_actor_id THEN
        RAISE EXCEPTION 'Unauthorized: transfer operation receipt belongs to a different actor';
      END IF;
      IF v_receipt.payload_hash <> v_hash THEN
        RAISE EXCEPTION 'OPERATION_ID_PAYLOAD_MISMATCH: Transfer operation ID reused with different payload';
      END IF;
      RETURN v_receipt.result_json || jsonb_build_object('idempotent', true);
    END IF;
  END IF;

  SELECT name INTO v_from_floor_name FROM public.floors WHERE id = p_from_floor_id AND active = true;
  IF v_from_floor_name IS NULL THEN
    RAISE EXCEPTION 'Source floor is invalid or inactive.';
  END IF;

  SELECT name INTO v_to_floor_name FROM public.floors WHERE id = p_to_floor_id AND active = true;
  IF v_to_floor_name IS NULL THEN
    RAISE EXCEPTION 'Destination floor is invalid or inactive.';
  END IF;

  IF UPPER(p_category) IN ('NEW', 'RUNNING') THEN
    IF NOT EXISTS (SELECT 1 FROM public.normal_needle_items WHERE id = p_needle_item_id) THEN
      RAISE EXCEPTION 'Needle item not found in normal catalog.';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.idle_needle_items WHERE id = p_needle_item_id) THEN
      RAISE EXCEPTION 'Needle item not found in idle catalog.';
    END IF;
  END IF;

  -- Deterministic lock ordering across source and destination floors prevents deadlocks
  FOR v_lock_floor IN
    SELECT DISTINCT fid
    FROM unnest(ARRAY[p_from_floor_id, p_to_floor_id]) AS fid
    ORDER BY fid ASC
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtext(UPPER(p_category) || ':' || p_needle_item_id::text || ':' || v_lock_floor::text)
    );
  END LOOP;

  EXECUTE format(
    $q$
    SELECT COALESCE(SUM(
      CASE
        WHEN transaction_type IN ('OPENING', 'RECEIVE', 'RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'PRODUCTION_IN') THEN quantity
        WHEN transaction_type IN ('ISSUE', 'DELIVERY', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') THEN -quantity
        ELSE 0
      END
    ), 0)
    FROM public.%I
    WHERE floor_id = $1
      AND needle_item_id = $2
      AND transaction_date <= $3
    $q$,
    v_table
  )
  INTO v_current_stock
  USING p_from_floor_id, p_needle_item_id, p_transaction_date;

  IF v_current_stock < p_quantity THEN
    RAISE EXCEPTION 'Transfer rejected: requested quantity (%) exceeds available stock (%) on %.',
      p_quantity, v_current_stock, v_from_floor_name;
  END IF;

  SELECT * INTO v_check
  FROM public.validate_needle_floor_stock_after_delta(
    v_table,
    p_from_floor_id,
    p_needle_item_id,
    p_transaction_date,
    -p_quantity
  );
  IF NOT v_check.is_valid THEN
    RAISE EXCEPTION 'Transfer rejected: insufficient stock on % for subsequent date % (projected balance: %).',
      v_from_floor_name, v_check.failing_date, v_check.min_projected_balance;
  END IF;

  EXECUTE format(
    $q$
    INSERT INTO public.%I (
      transaction_date, floor_id, needle_item_id, transaction_type, quantity,
      req_no, notes, transfer_group_id, created_by, updated_by
    ) VALUES ($1, $2, $3, 'TRANSFER_OUT', $4, $5, $6, $7, $8, $8)
    RETURNING id
    $q$,
    v_table
  )
  INTO v_out_id
  USING p_transaction_date, p_from_floor_id, p_needle_item_id, p_quantity, p_req_no,
        'To: ' || v_to_floor_name || ' | Receiver: ' || COALESCE(NULLIF(TRIM(p_receiver_name), ''), 'N/A'),
        v_group_id, p_actor_id;

  EXECUTE format(
    $q$
    INSERT INTO public.%I (
      transaction_date, floor_id, needle_item_id, transaction_type, quantity,
      req_no, notes, transfer_group_id, created_by, updated_by
    ) VALUES ($1, $2, $3, 'TRANSFER_IN', $4, $5, $6, $7, $8, $8)
    RETURNING id
    $q$,
    v_table
  )
  INTO v_in_id
  USING p_transaction_date, p_to_floor_id, p_needle_item_id, p_quantity, p_req_no,
        'From: ' || v_from_floor_name || ' | Receiver: ' || COALESCE(NULLIF(TRIM(p_receiver_name), ''), 'N/A'),
        v_group_id, p_actor_id;

  v_result_json := jsonb_build_object(
    'success', true,
    'idempotent', false,
    'transfer_out_id', v_out_id,
    'transfer_in_id', v_in_id,
    'transfer_group_id', v_group_id,
    'from_floor', v_from_floor_name,
    'to_floor', v_to_floor_name,
    'quantity', p_quantity,
    'remaining_stock', v_current_stock - p_quantity
  );

  IF p_operation_id IS NOT NULL THEN
    INSERT INTO public.needle_operation_receipts (
      operation_id, actor_user_id, operation_type, category, floor_id, entry_date, needle_item_id, payload_hash, status, result_json
    ) VALUES (
      p_operation_id, p_actor_id, 'FLOOR_TRANSFER_CREATE', UPPER(p_category), p_from_floor_id, p_transaction_date, p_needle_item_id, v_hash, 'COMMITTED', v_result_json
    )
    ON CONFLICT (operation_id) DO NOTHING;
  END IF;

  RETURN v_result_json;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Lock down new/upgraded RPCs exclusively to service_role (Phase 1C parity)
-- ---------------------------------------------------------------------------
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
        'upsert_daily_entry_cell_atomic',
        'transfer_needle_stock_atomic'
      ])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon;', v_proc.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated;', v_proc.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', v_proc.sig);
  END LOOP;
END $$;

COMMIT;
