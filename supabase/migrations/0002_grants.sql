-- ============================================================================
-- CableDesk — Supabase Migration 0002: grant server access to the tables
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
-- Fixes: "permission denied for table customers" (PostgreSQL 42501)
-- ============================================================================

grant usage on schema public to service_role;
grant select, insert, update, delete on public.customers to service_role;
grant select, insert, update, delete on public.meta to service_role;

-- RLS stays enabled with no policies for anon/authenticated, so public keys
-- still get nothing; service_role bypasses RLS with the grants above.
