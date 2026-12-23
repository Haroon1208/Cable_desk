-- ============================================================================
-- CableDesk — Supabase Migration 0001: customer data
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
-- Safe to run more than once (idempotent).
-- Auth/login data stays local in private/auth.sqlite (as requested).
-- ============================================================================

-- One row per customer. `data` holds the exact record from the Excel import
-- (name, mobile, box, dates, payment, connection, history, ...).
create table if not exists public.customers (
  id          text primary key,
  sort_order  integer not null default 0,
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists customers_sort_order_idx
  on public.customers (sort_order, id);

-- Small key/value notes about the list: Excel source hash, last import, updatedAt.
create table if not exists public.meta (
  key         text primary key,
  value       text not null,
  updated_at  timestamptz not null default now()
);

-- Row Level Security ON with no policies: anon/authenticated keys cannot read
-- or write anything. Only the service_role key (server-side .env) accesses these
-- tables; service_role bypasses RLS by design.
alter table public.customers enable row level security;
alter table public.meta enable row level security;

-- Explicit privileges for the server's service_role (some projects lack the
-- default grants on tables created by the SQL Editor role).
grant usage on schema public to service_role;
grant select, insert, update, delete on public.customers to service_role;
grant select, insert, update, delete on public.meta to service_role;

-- Automatically keep updated_at current on edits.
create or replace function public.bump_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists customers_bump_updated_at on public.customers;
create trigger customers_bump_updated_at
  before update on public.customers
  for each row execute function public.bump_updated_at();

drop trigger if exists meta_bump_updated_at on public.meta;
create trigger meta_bump_updated_at
  before update on public.meta
  for each row execute function public.bump_updated_at();
