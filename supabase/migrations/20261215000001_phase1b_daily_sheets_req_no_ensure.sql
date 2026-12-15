-- ============================================================================
-- Migration: 20261215000001_phase1b_daily_sheets_req_no_ensure.sql
-- Phase 1B (SCHEMA-001): Ensure nullable TEXT column req_no exists on
-- public.needle_daily_sheets without disturbing existing rows or transaction
-- requisition numbers (no historical backfill performed).
-- ============================================================================

ALTER TABLE public.needle_daily_sheets
  ADD COLUMN IF NOT EXISTS req_no TEXT;

COMMENT ON COLUMN public.needle_daily_sheets.req_no IS
  'Sheet-level requisition number (nullable TEXT), ensured by Phase 1B SCHEMA-001 remediation.';
