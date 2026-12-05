-- Nova Career Intelligence Platform
-- Migration 0003: LinkedIn OIDC State Persistence & AI Profile Import Engine

-- 1. Persistent OAuth state storage (service_role only, ZERO public policies)
create table if not exists public.oauth_states (
  state text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  provider text not null,
  code_verifier text not null,
  nonce text,
  redirect_to text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_oauth_states_expires_at on public.oauth_states(expires_at);

alter table public.oauth_states enable row level security;

-- 2. Languages column on career_profiles for imported spoken languages
alter table public.career_profiles
  add column if not exists languages jsonb not null default '[]'::jsonb;

-- 3. Allow 'document_import' provenance on imported user profile tables
do $$
declare
  tbl text;
  cname text;
begin
  foreach tbl in array array['experiences', 'education', 'user_skills', 'projects', 'achievements']
  loop
    for cname in
      select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
      where nsp.nspname = 'public'
        and rel.relname = tbl
        and con.contype = 'c'
        and pg_get_constraintdef(con.oid) like '%provenance%'
    loop
      execute format('alter table public.%I drop constraint if exists %I', tbl, cname);
    end loop;

    execute format(
      'alter table public.%I add constraint %I check (provenance in (''provider'', ''user'', ''ai_inferred'', ''document_import''))',
      tbl,
      tbl || '_provenance_check'
    );
  end loop;
end $$;

-- 4. Independent AI Profile Import Jobs (separate provenance from LinkedIn OAuth identity)
create table if not exists public.profile_import_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('linkedin_pdf', 'linkedin_text', 'resume_pdf', 'external_text')),
  status text not null default 'pending' check (status in ('pending', 'importing', 'review_required', 'completed', 'failed')),
  consent_accepted boolean not null default false,
  consent_accepted_at timestamptz,
  file_name text,
  file_mime_type text,
  file_size_bytes int,
  raw_char_count int not null default 0,
  transient_input_text text,
  structured_payload jsonb not null default '{}'::jsonb,
  missing_categories jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  error_message text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profile_import_jobs_user_created
  on public.profile_import_jobs(user_id, created_at desc);

create trigger trg_profile_import_jobs_updated_at
  before update on public.profile_import_jobs
  for each row execute function public.set_updated_at();

alter table public.profile_import_jobs enable row level security;

create policy "profile_import_jobs_select_own" on public.profile_import_jobs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "profile_import_jobs_insert_own" on public.profile_import_jobs
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "profile_import_jobs_update_own" on public.profile_import_jobs
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "profile_import_jobs_delete_own" on public.profile_import_jobs
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 5. Extracted Profile Import Records (granular per-item approval, edit, duplicate status)
create table if not exists public.profile_import_records (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.profile_import_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in (
    'personal_info',
    'professional_summary',
    'technical_skill',
    'soft_skill',
    'education',
    'experience',
    'project',
    'achievement',
    'certification',
    'language'
  )),
  original_value text not null,
  normalized_value jsonb not null,
  source text not null check (source in ('linkedin_pdf', 'linkedin_text', 'resume_pdf', 'external_text')),
  confidence_score numeric(4, 3) not null default 0.750 check (confidence_score >= 0 and confidence_score <= 1),
  review_status text not null default 'pending_review' check (review_status in ('pending_review', 'accepted', 'edited', 'rejected')),
  is_duplicate boolean not null default false,
  duplicate_of text,
  duplicate_reason text,
  warnings jsonb not null default '[]'::jsonb,
  applied_entity_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profile_import_records_job_id
  on public.profile_import_records(job_id);
create index if not exists idx_profile_import_records_user_id
  on public.profile_import_records(user_id);

create trigger trg_profile_import_records_updated_at
  before update on public.profile_import_records
  for each row execute function public.set_updated_at();

alter table public.profile_import_records enable row level security;

create policy "profile_import_records_select_own" on public.profile_import_records
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "profile_import_records_insert_own" on public.profile_import_records
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "profile_import_records_update_own" on public.profile_import_records
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "profile_import_records_delete_own" on public.profile_import_records
  for delete to authenticated using ((select auth.uid()) = user_id);
