-- Real Job Aggregator Schema Upgrade & Mock Job Removal (0005)
-- Removes all legacy dev_sample rows and constraint options, and adds unified
-- normalized real-provider metadata columns for Adzuna, Greenhouse, Lever, and Remotive.

begin;

delete from public.job_listings
where source_type = 'dev_sample';

alter table public.job_listings
  drop constraint if exists job_listings_source_type_check;

alter table public.job_listings
  add constraint job_listings_source_type_check
  check (source_type in ('authorized_api', 'user_submitted'));

alter table public.job_listings
  add column if not exists external_id text,
  add column if not exists remote_type text not null default 'unknown',
  add column if not exists requirements text[] not null default '{}',
  add column if not exists salary_min numeric,
  add column if not exists salary_max numeric,
  add column if not exists currency text,
  add column if not exists posted_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists source_provider text not null default 'user_submitted',
  add column if not exists source_url text,
  add column if not exists is_verified boolean not null default false,
  add column if not exists last_fetched_at timestamptz not null default now();

alter table public.job_listings
  drop constraint if exists job_listings_remote_type_check;

alter table public.job_listings
  add constraint job_listings_remote_type_check
  check (remote_type in ('remote', 'hybrid', 'onsite', 'flexible', 'unknown'));

-- Non-partial unique index so PostgREST upsert (onConflict: "source_provider,external_id")
-- resolves cleanly while Postgres NULLS DISTINCT still permits user_submitted rows with NULL external_id.
drop index if exists public.idx_job_listings_provider_ext_uidx;
create unique index if not exists idx_job_listings_provider_ext_uidx
  on public.job_listings (source_provider, external_id);

create index if not exists idx_job_listings_posted_at
  on public.job_listings (posted_at desc nulls last, created_at desc);

create index if not exists idx_job_listings_expires_at
  on public.job_listings (expires_at)
  where expires_at is not null;

create index if not exists idx_job_listings_source_provider
  on public.job_listings (source_provider);

notify pgrst, 'reload schema';

commit;
