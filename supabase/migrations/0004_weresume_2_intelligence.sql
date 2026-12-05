-- weResume 2.0 — AI Career Intelligence Platform
-- Migration 0004: pgvector RAG Knowledge Base, GitHub Repository Intelligence,
-- Centralized Career Records, Sync Lifecycle States, Admin Config & Usage Quotas

-- 1. Enable pgvector in extensions schema for vector similarity search
create extension if not exists vector with schema extensions;

-- 2. User role column on profiles + sync lifecycle state on connected_accounts
alter table public.profiles
  add column if not exists role text not null default 'user'
  check (role in ('user', 'admin'));

alter table public.connected_accounts
  add column if not exists sync_state text not null default 'disconnected'
  check (sync_state in ('connected', 'syncing', 'up_to_date', 'update_available', 'failed', 'permission_required', 'disconnected'));

alter table public.connected_accounts
  add column if not exists cursor_or_etag text;

alter table public.connected_accounts
  add column if not exists last_incremental_sync_at timestamptz;

-- 3. GitHub Repository Intelligence Reports (owner/maintainer/contributor + secret-free analysis)
create table if not exists public.github_repositories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_id text not null,
  full_name text not null,
  name text not null,
  description text,
  html_url text not null,
  homepage text,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  primary_language text,
  topics jsonb not null default '[]'::jsonb,
  stars int not null default 0,
  forks int not null default 0,
  user_role text not null default 'owner' check (user_role in ('owner', 'maintainer', 'collaborator', 'contributor')),
  commit_count int not null default 0,
  pr_count int not null default 0,
  repo_created_at timestamptz,
  repo_updated_at timestamptz,
  last_analyzed_at timestamptz,
  included_in_profile boolean not null default true,
  included_in_resume boolean not null default false,
  analysis_report jsonb,
  file_tree_summary jsonb not null default '[]'::jsonb,
  evidence_urls jsonb not null default '[]'::jsonb,
  user_approved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, external_id)
);

create index if not exists idx_github_repositories_user_updated
  on public.github_repositories(user_id, repo_updated_at desc);

create trigger trg_github_repositories_updated_at
  before update on public.github_repositories
  for each row execute function public.set_updated_at();

alter table public.github_repositories enable row level security;

create policy "github_repositories_select_own" on public.github_repositories
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "github_repositories_insert_own" on public.github_repositories
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "github_repositories_update_own" on public.github_repositories
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "github_repositories_delete_own" on public.github_repositories
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 4. Centralized Normalized Career Records across all sources with conflict & history tracking
create table if not exists public.career_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in (
    'personal_info', 'education', 'technical_skill', 'soft_skill',
    'work_experience', 'project', 'achievement', 'certification',
    'coding_performance', 'open_source_contribution', 'design_portfolio',
    'publication', 'professional_interest'
  )),
  title text not null,
  description text not null default '',
  source_platform text not null,
  source_url text,
  external_record_id text,
  evidence jsonb not null default '[]'::jsonb,
  confidence numeric(4, 3) not null default 0.800 check (confidence >= 0 and confidence <= 1),
  verification_status text not null default 'verified' check (verification_status in (
    'verified', 'user_confirmed', 'ai_inferred', 'needs_review', 'unavailable'
  )),
  first_observed_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  user_approved boolean not null default true,
  user_edited boolean not null default false,
  conflict_flagged boolean not null default false,
  change_history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_career_records_user_category
  on public.career_records(user_id, category);
create index if not exists idx_career_records_user_source
  on public.career_records(user_id, source_platform, external_record_id);

create trigger trg_career_records_updated_at
  before update on public.career_records
  for each row execute function public.set_updated_at();

alter table public.career_records enable row level security;

create policy "career_records_select_own" on public.career_records
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "career_records_insert_own" on public.career_records
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "career_records_update_own" on public.career_records
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "career_records_delete_own" on public.career_records
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 5. Persistent AI Career Knowledge Base & Vector Embeddings (RAG)
create table if not exists public.career_knowledge_nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_record_id text,
  source_platform text not null,
  source_type text not null,
  title text not null,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  embedding extensions.vector(768),
  relevance_weight numeric(4, 3) not null default 0.850 check (relevance_weight >= 0 and relevance_weight <= 1),
  user_approved boolean not null default true,
  source_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_career_knowledge_user_type
  on public.career_knowledge_nodes(user_id, source_type);

create trigger trg_career_knowledge_updated_at
  before update on public.career_knowledge_nodes
  for each row execute function public.set_updated_at();

alter table public.career_knowledge_nodes enable row level security;

create policy "career_knowledge_select_own" on public.career_knowledge_nodes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "career_knowledge_insert_own" on public.career_knowledge_nodes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "career_knowledge_update_own" on public.career_knowledge_nodes
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "career_knowledge_delete_own" on public.career_knowledge_nodes
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.match_career_knowledge(
  p_user_id uuid,
  p_query_embedding extensions.vector(768),
  p_match_count int default 8
)
returns table (
  id uuid,
  source_platform text,
  source_type text,
  title text,
  content text,
  metadata jsonb,
  relevance_weight numeric,
  source_updated_at timestamptz,
  similarity float
)
language sql
stable
set search_path = ''
as $$
  select
    n.id,
    n.source_platform,
    n.source_type,
    n.title,
    n.content,
    n.metadata,
    n.relevance_weight,
    n.source_updated_at,
    (1 - (n.embedding operator(extensions.<=>) p_query_embedding))::float as similarity
  from public.career_knowledge_nodes n
  where n.user_id = p_user_id
    and n.user_approved = true
    and n.embedding is not null
  order by (1 - (n.embedding operator(extensions.<=>) p_query_embedding)) * n.relevance_weight desc
  limit p_match_count;
$$;

-- 6. Persistent Structured Career Context Summary (inspectable & editable by user)
create table if not exists public.career_context_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  context_json jsonb not null default '{}'::jsonb,
  user_notes text,
  refreshed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_career_context_updated_at
  before update on public.career_context_snapshots
  for each row execute function public.set_updated_at();

alter table public.career_context_snapshots enable row level security;

create policy "career_context_select_own" on public.career_context_snapshots
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "career_context_insert_own" on public.career_context_snapshots
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "career_context_update_own" on public.career_context_snapshots
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "career_context_delete_own" on public.career_context_snapshots
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 7. Centralized Admin Configuration (service_role only, ZERO policies for ordinary users)
create table if not exists public.admin_settings (
  id text primary key default 'default',
  enabled_providers jsonb not null default '{"github":true,"linkedin":true,"leetcode":true,"codeforces":true,"codechef":true,"geeksforgeeks":true,"hackerrank":true,"unstop":true,"figma":false,"google_drive":false,"kaggle":false,"gitlab":false,"stackoverflow":false}'::jsonb,
  gemini_model text not null default 'gemini-2.5-flash',
  daily_ai_request_limit int not null default 60,
  daily_repo_analysis_limit int not null default 20,
  daily_sync_limit int not null default 30,
  sync_interval_minutes int not null default 360,
  feature_flags jsonb not null default '{"githubPrivateRepos":true,"ragKnowledgeBase":true,"backgroundAutoSync":true}'::jsonb,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.admin_settings enable row level security;

-- 8. Usage Tracking & Per-User Cost Quotas
create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null check (action_type in ('ai_chat', 'ai_import', 'repo_analysis', 'resume_gen', 'ats_check', 'platform_sync', 'embedding')),
  provider text,
  units int not null default 1,
  tokens_used int not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_logs_user_action_created
  on public.usage_logs(user_id, action_type, created_at desc);

alter table public.usage_logs enable row level security;

create policy "usage_logs_select_own" on public.usage_logs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "usage_logs_insert_own" on public.usage_logs
  for insert to authenticated with check ((select auth.uid()) = user_id);
