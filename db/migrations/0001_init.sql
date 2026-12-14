-- NARRATIVE RADAR initial schema. NOT APPLIED: no database credentials exist.
-- Postgres / Supabase. Append-only snapshots; RLS public-read analytics.
create extension if not exists pgcrypto;

create table assets (
  id uuid primary key default gen_random_uuid(),
  coingecko_id text not null unique,
  symbol text not null, name text not null,
  contract_address text, chain_id text, category text,
  is_stablecoin boolean not null default false,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table narratives (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique, name text not null, description text,
  category text, classification_method text not null default 'curated',
  confidence numeric check (confidence between 0 and 1),
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table narrative_assets (
  id uuid primary key default gen_random_uuid(),
  narrative_id uuid not null references narratives(id),
  asset_id uuid not null references assets(id),
  weight numeric, classification_confidence numeric
    check (classification_confidence between 0 and 1),
  classification_source text not null,
  valid_from timestamptz not null default now(), valid_until timestamptz,
  unique (narrative_id, asset_id, valid_from)
);
create table market_snapshots (
  id bigint generated always as identity primary key,
  asset_id uuid not null references assets(id),
  price_usd numeric, market_cap_usd numeric, volume_24h_usd numeric,
  price_change_24h numeric, price_change_7d numeric, price_change_30d numeric,
  source text not null, observed_at timestamptz not null,
  ingested_at timestamptz not null default now(),
  unique (asset_id, source, observed_at)
);
create index market_snapshots_asset_time on market_snapshots (asset_id, observed_at desc);
create table narrative_snapshots (
  id bigint generated always as identity primary key,
  narrative_id uuid not null references narratives(id),
  methodology_version text not null,
  score numeric, performance_score numeric, volume_score numeric,
  breadth_score numeric, onchain_score numeric, consistency_score numeric,
  confidence numeric, coverage numeric, classification text,
  constituent_count int, observed_at timestamptz not null,
  unique (narrative_id, methodology_version, observed_at)
);
create index narrative_snapshots_time on narrative_snapshots (narrative_id, observed_at desc);
create table onchain_snapshots (
  id bigint generated always as identity primary key,
  asset_id uuid references assets(id), chain_id text,
  transactions bigint, active_addresses bigint, new_addresses bigint,
  liquidity_usd numeric, tvl_usd numeric,
  source text not null, observed_at timestamptz not null,
  unique (asset_id, chain_id, source, observed_at)
);
create table social_snapshots (
  id bigint generated always as identity primary key,
  narrative_id uuid not null references narratives(id),
  mentions bigint, engagement bigint, sentiment numeric, social_dominance numeric,
  source text not null, observed_at timestamptz not null,
  unique (narrative_id, source, observed_at)
);
create table data_sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null, endpoint text not null, status text not null,
  last_success_at timestamptz, last_failure_at timestamptz,
  rate_limit_status text, metadata jsonb not null default '{}',
  unique (provider, endpoint)
);
create table signal_events (
  id bigint generated always as identity primary key,
  narrative_id uuid references narratives(id),
  asset_id uuid references assets(id),
  signal_type text not null, category text not null, severity text,
  evidence jsonb not null, confidence numeric,
  methodology_version text not null, detected_at timestamptz not null
);
create index signal_events_time on signal_events (detected_at desc);
create table report_records (
  id uuid primary key default gen_random_uuid(),
  report_id text not null unique, report_hash text not null,
  report_content jsonb not null, methodology_version text not null,
  generated_at timestamptz not null,
  attestation_signature text, verification_status text not null default 'unverified'
);
-- RLS: public read of published analytics; writes via service role only.
alter table assets enable row level security;
alter table narratives enable row level security;
alter table narrative_assets enable row level security;
alter table market_snapshots enable row level security;
alter table narrative_snapshots enable row level security;
alter table onchain_snapshots enable row level security;
alter table social_snapshots enable row level security;
alter table data_sources enable row level security;
alter table signal_events enable row level security;
alter table report_records enable row level security;
do $$
declare t text;
begin
  foreach t in array array['assets','narratives','narrative_assets','market_snapshots',
    'narrative_snapshots','onchain_snapshots','social_snapshots','data_sources',
    'signal_events','report_records'] loop
    execute format('create policy public_read on %I for select using (true)', t);
  end loop;
end $$;
