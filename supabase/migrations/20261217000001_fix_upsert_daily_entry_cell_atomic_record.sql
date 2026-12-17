-- =============================================================================
-- Migration: 20261217000001_fix_upsert_daily_entry_cell_atomic_record.sql
-- Description: Critical Hotfix — Replace unassigned RECORD variables
--              (v_existing_tx, v_existing_bnr, v_receipt, v_check) in
--              public.upsert_daily_entry_cell_atomic with properly initialized
--              typed scalar variables so PostgreSQL never raises:
--              `record "v_existing_tx" is not assigned yet` (SQLSTATE 55000).
-- Safety: Forward-fix replacing the exact 11-parameter function signature in
--         place (zero conflicting overloads, preserves needle_operation_receipts,
--         transaction tables, advisory locks, chronological validation, and
--         service_role-only EXECUTE permissions).
-- =============================================================================

BEGIN;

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
  v_table                    TEXT;
  v_receipt_op_id            UUID := NULL;
  v_receipt_actor_id         UUID := NULL;
  v_receipt_hash             TEXT := NULL;
  v_receipt_result           JSONB := NULL;
  v_hash                     TEXT;
  v_sheet_id                 UUID;
  v_sheet_req_no             TEXT;
  v_target_type              TEXT;
  v_existing_bnr_id          UUID := NULL;
  v_existing_bnr_qty         NUMERIC := 0;
  v_existing_bnr_updated_at  TIMESTAMPTZ := NULL;
  v_existing_tx_id           UUID := NULL;
  v_existing_tx_qty          NUMERIC := 0;
  v_existing_tx_req_no       TEXT := NULL;
  v_existing_tx_updated_at   TIMESTAMPTZ := NULL;
  v_affected                 INTEGER := 0;
  v_previous                 NUMERIC := 0;
  v_cur_received             NUMERIC := 0;
  v_cur_delivery             NUMERIC := 0;
  v_cur_transfer_in          NUMERIC := 0;
  v_cur_transfer_out         NUMERIC := 0;
  v_cur_adjustment           NUMERIC := 0;
  v_cur_bnr                  NUMERIC := 0;
  v_available                NUMERIC := 0;
  v_stock_delta              NUMERIC := 0;
  v_check_is_valid           BOOLEAN := TRUE;
  v_check_failing_date       DATE := NULL;
  v_check_min_balance        NUMERIC := 0;
  v_effective_req_no         TEXT;
  v_row_id                   UUID := NULL;
  v_result_json              JSONB;
  v_tx                       RECORD;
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
    UPPER(p_category) || ':' || p_floor_id::text || ':' || p_entry_date::text || ':' || p_needle_item_id::text || ':' || p_field || ':' || p_value::text || ':' ||
    CASE WHEN p_field = 'received' THEN COALESCE(NULLIF(TRIM(COALESCE(p_req_no, '')), ''), '') ELSE '' END
  );

  -- 1. Lock and inspect durable receipt if client operation_id supplied
  IF p_operation_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('op:' || p_operation_id::text));

    SELECT operation_id, actor_user_id, payload_hash, result_json
    INTO v_receipt_op_id, v_receipt_actor_id, v_receipt_hash, v_receipt_result
    FROM public.needle_operation_receipts
    WHERE operation_id = p_operation_id
    LIMIT 1;

    IF v_receipt_op_id IS NOT NULL THEN
      IF v_receipt_actor_id <> p_actor_id THEN
        RAISE EXCEPTION 'Unauthorized: operation receipt belongs to a different actor';
      END IF;
      IF v_receipt_hash <> v_hash THEN
        RAISE EXCEPTION 'OPERATION_ID_PAYLOAD_MISMATCH: Operation ID (%) reused with a different payload', p_operation_id;
      END IF;
      RETURN v_receipt_result || jsonb_build_object('idempotent', true);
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
    SELECT id, quantity, updated_at
    INTO v_existing_bnr_id, v_existing_bnr_qty, v_existing_bnr_updated_at
    FROM public.needle_bnr_records
    WHERE record_date = p_entry_date
      AND floor_id = p_floor_id
      AND needle_item_id = p_needle_item_id
      AND category = UPPER(p_category)
    FOR UPDATE;

    IF p_expected_updated_at IS NOT NULL AND v_existing_bnr_id IS NOT NULL AND v_existing_bnr_updated_at > p_expected_updated_at THEN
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
      IF v_existing_bnr_id IS NOT NULL THEN
        DELETE FROM public.needle_bnr_records WHERE id = v_existing_bnr_id;
        GET DIAGNOSTICS v_affected = ROW_COUNT;
        IF v_affected = 0 THEN
          RAISE EXCEPTION 'Failed to delete zero BNR record';
        END IF;
        v_row_id := v_existing_bnr_id;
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

      IF v_tx.transaction_type = v_target_type AND v_existing_tx_id IS NULL THEN
        v_existing_tx_id := v_tx.id;
        v_existing_tx_qty := COALESCE(v_tx.quantity, 0);
        v_existing_tx_req_no := v_tx.req_no;
        v_existing_tx_updated_at := v_tx.updated_at;
      END IF;
    END IF;
  END LOOP;

  IF p_expected_updated_at IS NOT NULL AND v_existing_tx_id IS NOT NULL AND v_existing_tx_updated_at > p_expected_updated_at THEN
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
    v_stock_delta := p_value - v_existing_tx_qty;
  ELSE
    v_stock_delta := v_existing_tx_qty - p_value;
  END IF;

  IF v_stock_delta < 0 THEN
    SELECT is_valid, failing_date, min_projected_balance
    INTO v_check_is_valid, v_check_failing_date, v_check_min_balance
    FROM public.validate_needle_floor_stock_after_delta(
      v_table, p_floor_id, p_needle_item_id, p_entry_date, v_stock_delta
    );
    IF NOT COALESCE(v_check_is_valid, TRUE) THEN
      RETURN jsonb_build_object(
        'success', false,
        'is_conflict', true,
        'conflict_type', 'CHRONOLOGICAL_STOCK',
        'available_stock', v_available,
        'error', format('Insufficient stock on subsequent date %s (projected balance: %s).', v_check_failing_date, v_check_min_balance)
      );
    END IF;
  END IF;

  v_effective_req_no := NULLIF(TRIM(COALESCE(p_req_no, '')), '');
  IF v_effective_req_no IS NULL THEN
    v_effective_req_no := COALESCE(v_sheet_req_no, v_existing_tx_req_no);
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

    IF v_existing_tx_id IS NOT NULL THEN
      EXECUTE format(
        'UPDATE public.%I SET quantity = $1, daily_sheet_id = $2, updated_by = $3, client_operation_id = COALESCE($4, client_operation_id), req_no = CASE WHEN $5 = ''RECEIVE'' THEN COALESCE($6, req_no) ELSE req_no END, updated_at = NOW() WHERE id = $7 RETURNING id',
        v_table
      )
      INTO v_row_id
      USING p_value, v_sheet_id, p_actor_id, p_operation_id, v_target_type, v_effective_req_no, v_existing_tx_id;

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
  ELSIF v_existing_tx_id IS NOT NULL THEN
    v_row_id := v_existing_tx_id;
    EXECUTE format('DELETE FROM public.%I WHERE id = $1', v_table)
    USING v_existing_tx_id;

    GET DIAGNOSTICS v_affected = ROW_COUNT;
    IF v_affected = 0 THEN
      RAISE EXCEPTION 'Failed to delete zero transaction row';
    END IF;
  END IF;

  IF p_field = 'received' THEN
    v_cur_received := v_cur_received - v_existing_tx_qty + p_value;
  ELSE
    v_cur_delivery := v_cur_delivery - v_existing_tx_qty + p_value;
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

-- Re-affirm service_role-only execution privileges for the 11-parameter RPC
REVOKE ALL ON FUNCTION public.upsert_daily_entry_cell_atomic(UUID, UUID, TEXT, UUID, DATE, UUID, TEXT, NUMERIC, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_daily_entry_cell_atomic(UUID, UUID, TEXT, UUID, DATE, UUID, TEXT, NUMERIC, TEXT, TEXT, TIMESTAMPTZ) FROM anon;
REVOKE ALL ON FUNCTION public.upsert_daily_entry_cell_atomic(UUID, UUID, TEXT, UUID, DATE, UUID, TEXT, NUMERIC, TEXT, TEXT, TIMESTAMPTZ) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_daily_entry_cell_atomic(UUID, UUID, TEXT, UUID, DATE, UUID, TEXT, NUMERIC, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

COMMIT;
