# Database Design (NOT APPLIED — no Supabase credentials exist)
Postgres/Supabase-ready schema in `db/migrations/0001_init.sql`.
Current production data path remains static snapshot + history.jsonl.
## Entities
assets, narratives, narrative_assets (weight, confidence, source,
valid_from/until for auditable classification history), market_snapshots,
narrative_snapshots (score/confidence/coverage separate), onchain_snapshots,
social_snapshots, data_sources (provider status), signal_events,
report_records (hash + verification status).
## Rules
Append-only snapshots (unique asset+narrative+observed_at+source);
time indexes; FK integrity; RLS enabled: public SELECT on published
analytics tables, writes service-role only; user_preferences owner-only
if auth added later. Retention: raw snapshots 13 months, then daily
rollups (policy decision at apply time). No secrets in repo; service-role
key server-only.
## Apply (when owner creates Supabase project)
`supabase db push` or psql -f db/migrations/0001_init.sql, then ingestion
job writes snapshots; frontend reads via PostgREST anon key + RLS.
