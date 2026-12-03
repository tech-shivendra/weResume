-- Nova Career Intelligence Platform
-- Migration 0001: Normalized Multi-User Schema, Constraints & Indexes

create extension if not exists pgcrypto;

-- Helper trigger for updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  avatar_url text,
  headline text,
  onboarding_step int not null default 1 check (onboarding_step between 1 and 6),
  onboarding_completed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 2. User Career Preferences (1:1 with user)
create table if not exists public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  target_role text not null default 'Frontend Developer',
  custom_role text,
  experience_level text not null default 'Student / Fresher',
  custom_experience text,
  country text not null default 'India',
  preferred_city text,
  work_mode text not null default 'remote' check (work_mode in ('remote', 'hybrid', 'onsite', 'flexible')),
  employment_type text check (employment_type in ('internship', 'full_time', 'part_time', 'contract')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- 3. Connected External Platform Accounts
create table if not exists public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in (
    'github', 'linkedin', 'leetcode', 'codeforces',
    'codechef', 'geeksforgeeks', 'hackerrank', 'unstop'
  )),
  external_user_id text,
  username_or_url text,
  auth_mode text not null default 'oauth' check (auth_mode in ('oauth', 'public_handle', 'profile_url', 'manual_verified')),
  status text not null default 'pending' check (status in ('connected', 'pending', 'needs_attention', 'disconnected')),
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_connected_accounts_user_id on public.connected_accounts(user_id);
create index if not exists idx_connected_accounts_provider_ext on public.connected_accounts(provider, external_user_id);

create trigger trg_connected_accounts_updated_at
  before update on public.connected_accounts
  for each row execute function public.set_updated_at();

-- 4. Encrypted Provider Credentials (Backend service-role access only)
create table if not exists public.encrypted_credentials (
  id uuid primary key default gen_random_uuid(),
  connected_account_id uuid not null unique references public.connected_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  token_type text default 'Bearer',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_encrypted_credentials_user_id on public.encrypted_credentials(user_id);

create trigger trg_encrypted_credentials_updated_at
  before update on public.encrypted_credentials
  for each row execute function public.set_updated_at();

-- 5. Background Synchronization Jobs
create table if not exists public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connected_account_id uuid not null references public.connected_accounts(id) on delete cascade,
  provider text not null,
  idempotency_key text not null unique,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  attempt_count int not null default 0,
  next_retry_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  records_synced int not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sync_jobs_user_id on public.sync_jobs(user_id);
create index if not exists idx_sync_jobs_account_id on public.sync_jobs(connected_account_id);
create index if not exists idx_sync_jobs_queue_poll on public.sync_jobs(status, next_retry_at) where status in ('queued', 'running');

create trigger trg_sync_jobs_updated_at
  before update on public.sync_jobs
  for each row execute function public.set_updated_at();

-- 6. Unified Career Profile
create table if not exists public.career_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  summary text,
  readiness_score int not null default 0 check (readiness_score between 0 and 100),
  readiness_breakdown jsonb not null default '{}'::jsonb,
  last_computed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_career_profiles_updated_at
  before update on public.career_profiles
  for each row execute function public.set_updated_at();

-- 7. Experiences
create table if not exists public.experiences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  company text not null,
  location text,
  start_date text not null,
  end_date text,
  is_current boolean not null default false,
  description text not null default '',
  provenance text not null default 'user' check (provenance in ('provider', 'user', 'ai_inferred')),
  user_approved boolean not null default true,
  conflict_flagged boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_experiences_user_id on public.experiences(user_id);

create trigger trg_experiences_updated_at
  before update on public.experiences
  for each row execute function public.set_updated_at();

-- 8. Education
create table if not exists public.education (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  institution text not null,
  degree text not null,
  field_of_study text,
  start_year int,
  end_year int,
  grade text,
  provenance text not null default 'user' check (provenance in ('provider', 'user', 'ai_inferred')),
  user_approved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_education_user_id on public.education(user_id);

create trigger trg_education_updated_at
  before update on public.education
  for each row execute function public.set_updated_at();

-- 9. Canonical Skills Catalogue
create table if not exists public.skills (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  category text not null default 'general',
  aliases text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- 10. User Skills with Evidence Status
create table if not exists public.user_skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  skill_id uuid not null references public.skills(id) on delete cascade,
  level text not null default 'developing' check (level in ('strong', 'developing', 'needs_evidence')),
  evidence_count int not null default 0,
  provenance text not null default 'user' check (provenance in ('provider', 'user', 'ai_inferred')),
  user_approved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, skill_id)
);

create index if not exists idx_user_skills_user_id on public.user_skills(user_id);
create index if not exists idx_user_skills_skill_id on public.user_skills(skill_id);

create trigger trg_user_skills_updated_at
  before update on public.user_skills
  for each row execute function public.set_updated_at();

-- 11. Projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  tech_stack text[] not null default '{}',
  repo_url text,
  live_url text,
  stars int not null default 0,
  external_id text,
  provenance text not null default 'user' check (provenance in ('provider', 'user', 'ai_inferred')),
  user_approved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_user_id on public.projects(user_id);
create unique index if not exists idx_projects_user_external_id on public.projects(user_id, external_id) where external_id is not null;

create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- 12. Coding Platform Statistics
create table if not exists public.coding_stats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  handle text not null,
  metrics jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_coding_stats_user_id on public.coding_stats(user_id);

create trigger trg_coding_stats_updated_at
  before update on public.coding_stats
  for each row execute function public.set_updated_at();

-- 13. Achievements, Competitions & Certifications
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  issuer_or_event text,
  type text not null default 'achievement' check (type in ('certification', 'achievement', 'competition')),
  awarded_at text,
  credential_url text,
  provenance text not null default 'user' check (provenance in ('provider', 'user', 'ai_inferred')),
  user_approved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_achievements_user_id on public.achievements(user_id);

create trigger trg_achievements_updated_at
  before update on public.achievements
  for each row execute function public.set_updated_at();

-- 14. Evidence Sources (Provenance & Verification Audit Trail)
create table if not exists public.evidence_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  provider text not null,
  external_record_id text,
  source_url text,
  collected_at timestamptz not null default now(),
  last_verified_at timestamptz,
  confidence_status text not null default 'verified' check (confidence_status in ('verified', 'self_reported', 'ai_inferred', 'needs_review')),
  user_approved boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_evidence_sources_user_id on public.evidence_sources(user_id);
create index if not exists idx_evidence_sources_entity on public.evidence_sources(entity_type, entity_id);

-- 15. Resumes & Resume Versions
create table if not exists public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Living Resume',
  target_role text not null,
  active_version_id uuid,
  section_order text[] not null default array['summary', 'experience', 'projects', 'skills', 'education', 'achievements'],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_resumes_user_id on public.resumes(user_id);

create trigger trg_resumes_updated_at
  before update on public.resumes
  for each row execute function public.set_updated_at();

create table if not exists public.resume_versions (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  version_number int not null,
  target_role text not null,
  change_summary text not null default 'Initial generated resume',
  approval_state text not null default 'draft' check (approval_state in ('draft', 'approved', 'pending_ai')),
  content jsonb not null,
  pdf_storage_path text,
  created_at timestamptz not null default now(),
  unique (resume_id, version_number)
);

create index if not exists idx_resume_versions_resume_id on public.resume_versions(resume_id);
create index if not exists idx_resume_versions_user_id on public.resume_versions(user_id);

create table if not exists public.resume_suggestions (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  evidence_source_id uuid references public.evidence_sources(id) on delete set null,
  section text not null,
  title text not null,
  source_label text not null,
  proposed_content jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'edited', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_resume_suggestions_resume_id on public.resume_suggestions(resume_id);
create index if not exists idx_resume_suggestions_user_id on public.resume_suggestions(user_id);
create index if not exists idx_resume_suggestions_evidence_source_id on public.resume_suggestions(evidence_source_id);

create trigger trg_resume_suggestions_updated_at
  before update on public.resume_suggestions
  for each row execute function public.set_updated_at();

-- 16. ATS Analyses
create table if not exists public.ats_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  resume_version_id uuid references public.resume_versions(id) on delete set null,
  job_title text,
  job_description text not null,
  overall_score int not null check (overall_score between 0 and 100),
  result jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ats_analyses_user_id on public.ats_analyses(user_id);
create index if not exists idx_ats_analyses_version_id on public.ats_analyses(resume_version_id);

-- 17. Job Listings & Saved Jobs
create table if not exists public.job_listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  source_type text not null check (source_type in ('authorized_api', 'user_submitted', 'dev_sample')),
  title text not null,
  company text not null,
  location text not null,
  work_mode text not null default 'remote' check (work_mode in ('remote', 'hybrid', 'onsite', 'flexible')),
  employment_type text not null default 'full_time' check (employment_type in ('internship', 'full_time', 'part_time', 'contract')),
  required_skills text[] not null default '{}',
  description text not null,
  apply_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_job_listings_user_id on public.job_listings(user_id);
create index if not exists idx_job_listings_work_mode on public.job_listings(work_mode, employment_type);

create table if not exists public.saved_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_listing_id uuid not null references public.job_listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, job_listing_id)
);

create index if not exists idx_saved_jobs_user_id on public.saved_jobs(user_id);
create index if not exists idx_saved_jobs_job_id on public.saved_jobs(job_listing_id);

-- 18. Career Roadmaps & Tasks
create table if not exists public.career_roadmaps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  target_role text not null,
  plan_type text not null check (plan_type in ('7_day', '30_day', 'project', 'interview')),
  title text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_career_roadmaps_user_id on public.career_roadmaps(user_id);

create table if not exists public.roadmap_tasks (
  id uuid primary key default gen_random_uuid(),
  roadmap_id uuid not null references public.career_roadmaps(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  sort_order int not null,
  title text not null,
  description text not null,
  evidence_goal text,
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_roadmap_tasks_roadmap_id on public.roadmap_tasks(roadmap_id);
create index if not exists idx_roadmap_tasks_user_id on public.roadmap_tasks(user_id);

create trigger trg_roadmap_tasks_updated_at
  before update on public.roadmap_tasks
  for each row execute function public.set_updated_at();

-- 19. AI Career Agent Conversations & Messages
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Career Copilot Chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_conversations_user_id on public.ai_conversations(user_id);

create trigger trg_ai_conversations_updated_at
  before update on public.ai_conversations
  for each row execute function public.set_updated_at();

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  context_summary jsonb not null default '{}'::jsonb,
  evidence_refs jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_messages_conversation_id on public.ai_messages(conversation_id);
create index if not exists idx_ai_messages_user_id on public.ai_messages(user_id);

-- Automatic profile provisioning on auth.users creation
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.email,
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.career_profiles (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
