-- Nova Career Intelligence Platform
-- Migration 0002: Strict Row Level Security (RLS), Storage Policies & Canonical Seed

-- Enable RLS on every table in public
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.connected_accounts enable row level security;
alter table public.encrypted_credentials enable row level security;
alter table public.sync_jobs enable row level security;
alter table public.career_profiles enable row level security;
alter table public.experiences enable row level security;
alter table public.education enable row level security;
alter table public.skills enable row level security;
alter table public.user_skills enable row level security;
alter table public.projects enable row level security;
alter table public.coding_stats enable row level security;
alter table public.achievements enable row level security;
alter table public.evidence_sources enable row level security;
alter table public.resumes enable row level security;
alter table public.resume_versions enable row level security;
alter table public.resume_suggestions enable row level security;
alter table public.ats_analyses enable row level security;
alter table public.job_listings enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.career_roadmaps enable row level security;
alter table public.roadmap_tasks enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

-- Profiles (keyed by id = auth.uid())
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- encrypted_credentials: ZERO policies for anon/authenticated (backend service_role only)

-- Canonical skills catalogue: read-only for authenticated users
create policy "skills_read_authenticated" on public.skills
  for select to authenticated using (true);

-- Job listings: users can see authorized system feeds + their own submitted jobs; write only own
create policy "job_listings_select_visible" on public.job_listings
  for select to authenticated
  using (user_id is null or (select auth.uid()) = user_id);
create policy "job_listings_insert_own" on public.job_listings
  for insert to authenticated
  with check ((select auth.uid()) = user_id and source_type = 'user_submitted');
create policy "job_listings_delete_own" on public.job_listings
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Standard user_id-scoped policies across all user-owned tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'user_preferences',
    'connected_accounts',
    'sync_jobs',
    'career_profiles',
    'experiences',
    'education',
    'user_skills',
    'projects',
    'coding_stats',
    'achievements',
    'evidence_sources',
    'resumes',
    'resume_versions',
    'resume_suggestions',
    'ats_analyses',
    'saved_jobs',
    'career_roadmaps',
    'roadmap_tasks',
    'ai_conversations',
    'ai_messages'
  ]
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      tbl || '_select_own', tbl
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      tbl || '_insert_own', tbl
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      tbl || '_update_own', tbl
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      tbl || '_delete_own', tbl
    );
  end loop;
end
$$;

-- Storage buckets (private user-scoped artifacts)
insert into storage.buckets (id, name, public)
values
  ('nova-resumes', 'nova-resumes', false),
  ('nova-uploads', 'nova-uploads', false)
on conflict (id) do nothing;

create policy "storage_nova_select_own" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('nova-resumes', 'nova-uploads')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "storage_nova_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('nova-resumes', 'nova-uploads')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "storage_nova_update_own" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('nova-resumes', 'nova-uploads')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id in ('nova-resumes', 'nova-uploads')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "storage_nova_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('nova-resumes', 'nova-uploads')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Seed canonical technical skills
insert into public.skills (name, category) values
  ('JavaScript', 'language'),
  ('TypeScript', 'language'),
  ('Python', 'language'),
  ('Java', 'language'),
  ('C++', 'language'),
  ('React', 'frontend'),
  ('React Native', 'mobile'),
  ('Expo', 'mobile'),
  ('Next.js', 'frontend'),
  ('HTML', 'frontend'),
  ('CSS', 'frontend'),
  ('Node.js', 'backend'),
  ('Express', 'backend'),
  ('SQL', 'database'),
  ('PostgreSQL', 'database'),
  ('Redis', 'backend'),
  ('REST APIs', 'backend'),
  ('GraphQL', 'backend'),
  ('Testing', 'quality'),
  ('Accessibility', 'frontend'),
  ('Git', 'tooling'),
  ('Docker', 'devops'),
  ('CI/CD', 'devops'),
  ('System Design', 'architecture'),
  ('Data Structures', 'fundamentals'),
  ('Algorithms', 'fundamentals'),
  ('PyTorch', 'ai_ml'),
  ('Machine Learning', 'ai_ml'),
  ('LLMs', 'ai_ml'),
  ('Data Visualization', 'data')
on conflict (name) do nothing;
