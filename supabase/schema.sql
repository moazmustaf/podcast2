-- ============================================================================
-- Podcastak (بودكاستك) — Supabase Database Schema & Security Policies
-- Target Engine: PostgreSQL (Supabase)
-- Migration File: supabase/schema.sql
--
-- Purpose:
--   Provides a privacy-preserving global favorites counter across all visitors
--   without user accounts or login. Each browser generates an anonymous UUID
--   stored in localStorage ("podcastak_visitor_id").
--
-- Security Model:
--   1. Row Level Security (RLS) is ENABLED on public.video_favorites.
--   2. Direct table SELECT/INSERT/UPDATE/DELETE privileges are revoked from
--      PUBLIC, anon, and authenticated roles so raw visitor records and
--      visitor_id UUIDs can never be enumerated or queried publicly.
--   3. All client interactions happen exclusively through three strict
--      SECURITY DEFINER RPC functions with pinned search_path:
--        - public.add_video_favorite(p_video_id TEXT, p_visitor_id UUID)
--        - public.remove_video_favorite(p_video_id TEXT, p_visitor_id UUID)
--        - public.get_video_favorite_counts()
--   4. Note on identity model: Browser-generated anonymous UUIDs prevent
--      accidental duplicate votes via the unique constraint (video_id, visitor_id),
--      but cannot stop deliberate tampering by someone clearing browser storage
--      or crafting manual HTTP requests.
-- ============================================================================

-- 1. Core Table: video_favorites
CREATE TABLE IF NOT EXISTS public.video_favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id TEXT NOT NULL,
  visitor_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Enforce strict 11-character YouTube video ID format
  CONSTRAINT chk_video_favorites_video_id_format
    CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),

  -- Prevent the all-zeros nil UUID
  CONSTRAINT chk_video_favorites_visitor_non_nil
    CHECK (visitor_id <> '00000000-0000-0000-0000-000000000000'::uuid),

  -- Prevent duplicate favorites by the same visitor for the same video
  CONSTRAINT uq_video_favorites_video_visitor
    UNIQUE (video_id, visitor_id)
);

-- Indexes for fast aggregation by video_id and lookup by (video_id, visitor_id)
CREATE INDEX IF NOT EXISTS idx_video_favorites_video_id
  ON public.video_favorites (video_id);

CREATE INDEX IF NOT EXISTS idx_video_favorites_created_at
  ON public.video_favorites (created_at DESC);

-- 2. Row Level Security (RLS) & Privilege Hardening
ALTER TABLE public.video_favorites ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners if needed, and revoke all direct table access
-- from client roles so no visitor can dump individual visitor_id rows.
REVOKE ALL ON TABLE public.video_favorites FROM PUBLIC;
REVOKE ALL ON TABLE public.video_favorites FROM anon;
REVOKE ALL ON TABLE public.video_favorites FROM authenticated;

-- Documented explicit deny-all baseline policies for client roles:
-- Direct REST reads/writes to public.video_favorites are blocked; clients must
-- call the aggregate/scoped RPC functions below.
DROP POLICY IF EXISTS "deny_direct_select_video_favorites" ON public.video_favorites;
CREATE POLICY "deny_direct_select_video_favorites"
  ON public.video_favorites
  FOR SELECT
  TO anon, authenticated
  USING (false);

DROP POLICY IF EXISTS "deny_direct_insert_video_favorites" ON public.video_favorites;
CREATE POLICY "deny_direct_insert_video_favorites"
  ON public.video_favorites
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_delete_video_favorites" ON public.video_favorites;
CREATE POLICY "deny_direct_delete_video_favorites"
  ON public.video_favorites
  FOR DELETE
  TO anon, authenticated
  USING (false);

-- ============================================================================
-- 3. Secure RPC Function: add_video_favorite
--    Inserts (video_id, visitor_id) safely with duplicate protection and returns
--    the updated global favorite count for that video.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.add_video_favorite(
  p_video_id TEXT,
  p_visitor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_id TEXT;
  v_inserted_rows INTEGER := 0;
  v_total_count BIGINT := 0;
BEGIN
  -- Input validation
  IF p_video_id IS NULL THEN
    RAISE EXCEPTION 'video_id is required' USING ERRCODE = '22023';
  END IF;

  v_clean_id := btrim(p_video_id);
  IF v_clean_id !~ '^[A-Za-z0-9_-]{11}$' THEN
    RAISE EXCEPTION 'Invalid YouTube video_id format' USING ERRCODE = '22023';
  END IF;

  IF p_visitor_id IS NULL OR p_visitor_id = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Valid anonymous visitor_id UUID is required' USING ERRCODE = '22023';
  END IF;

  -- Idempotent insert protected by unique constraint
  INSERT INTO public.video_favorites (video_id, visitor_id)
  VALUES (v_clean_id, p_visitor_id)
  ON CONFLICT ON CONSTRAINT uq_video_favorites_video_visitor DO NOTHING;

  GET DIAGNOSTICS v_inserted_rows = ROW_COUNT;

  -- Authoritative global count for this video
  SELECT COUNT(*)::BIGINT
  INTO v_total_count
  FROM public.video_favorites
  WHERE video_id = v_clean_id;

  RETURN jsonb_build_object(
    'success', TRUE,
    'video_id', v_clean_id,
    'favorited', TRUE,
    'already_favorited', (v_inserted_rows = 0),
    'favorite_count', v_total_count
  );
END;
$$;

-- ============================================================================
-- 4. Secure RPC Function: remove_video_favorite
--    Deletes ONLY the matching (video_id, visitor_id) row so normal app calls
--    can only remove that visitor's own favorite, returning updated count.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.remove_video_favorite(
  p_video_id TEXT,
  p_visitor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_id TEXT;
  v_deleted_rows INTEGER := 0;
  v_total_count BIGINT := 0;
BEGIN
  IF p_video_id IS NULL THEN
    RAISE EXCEPTION 'video_id is required' USING ERRCODE = '22023';
  END IF;

  v_clean_id := btrim(p_video_id);
  IF v_clean_id !~ '^[A-Za-z0-9_-]{11}$' THEN
    RAISE EXCEPTION 'Invalid YouTube video_id format' USING ERRCODE = '22023';
  END IF;

  IF p_visitor_id IS NULL OR p_visitor_id = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Valid anonymous visitor_id UUID is required' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.video_favorites
  WHERE video_id = v_clean_id
    AND visitor_id = p_visitor_id;

  GET DIAGNOSTICS v_deleted_rows = ROW_COUNT;

  SELECT COUNT(*)::BIGINT
  INTO v_total_count
  FROM public.video_favorites
  WHERE video_id = v_clean_id;

  RETURN jsonb_build_object(
    'success', TRUE,
    'video_id', v_clean_id,
    'favorited', FALSE,
    'removed', (v_deleted_rows > 0),
    'favorite_count', v_total_count
  );
END;
$$;

-- ============================================================================
-- 5. Secure RPC Function: get_video_favorite_counts
--    Public aggregate endpoint exposing ONLY (video_id, favorite_count).
--    Never exposes visitor_id, row id, or timestamps.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_video_favorite_counts()
RETURNS TABLE (
  video_id TEXT,
  favorite_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    vf.video_id,
    COUNT(*)::BIGINT AS favorite_count
  FROM public.video_favorites AS vf
  GROUP BY vf.video_id
  ORDER BY favorite_count DESC, vf.video_id ASC;
$$;

-- ============================================================================
-- 6. Minimum Required Function Permissions
-- ============================================================================
REVOKE ALL ON FUNCTION public.add_video_favorite(TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.remove_video_favorite(TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_video_favorite_counts() FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_video_favorite(TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_video_favorite(TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_video_favorite_counts() TO anon, authenticated;
