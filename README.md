# weResume — AI-Powered Career Intelligence Platform

weResume is an end-to-end mobile career intelligence platform for Android and iOS built faithfully to the approved **Figma Editorial Direction** design (`QZQdASCYgC394jmJY2tqgx`).

---

## Architecture Overview

Monorepo managed via npm workspaces:
- **`apps/mobile`** — Expo (React Native + TypeScript + Expo Router), TanStack Query, Zustand, `expo-secure-store`, `react-native-svg`, `@expo-google-fonts/poppins`, `expo-print`, `expo-sharing`, `expo-document-picker`, `expo-web-browser`.
- **`apps/api`** — Node.js + Express + TypeScript REST API (`/api/v1`), Helmet, CORS, rate-limiting, AES-256-GCM credential encryption, Google Gemini API server-side SDK, `pdfkit` PDF generator, `pdf-parse` PDF extractor, BullMQ + Redis queue with Postgres/SQLite fallback worker.
- **`packages/shared`** — Shared Zod request/response schemas, TypeScript types, explainable Career Readiness rubric, Skill Gap classifier, ATS heuristic evaluator, and Job Match scorer.
- **`supabase/migrations/`** — Normalized PostgreSQL schema (`0001_initial_schema.sql`) and strict Row Level Security + private Storage buckets (`0002_rls_and_storage.sql`).

---

## Database Schema & Migrations

Applied in order:
1. [0001_initial_schema.sql](supabase/migrations/0001_initial_schema.sql) — `profiles`, `user_preferences`, `connected_accounts`, `encrypted_credentials`, `sync_jobs`, `career_profiles`, `experiences`, `education`, `skills`, `user_skills`, `projects`, `coding_stats`, `achievements`, `evidence_sources`, `resumes`, `resume_versions`, `resume_suggestions`, `ats_analyses`, `job_listings`, `saved_jobs`, `career_roadmaps`, `roadmap_tasks`, `ai_conversations`, `ai_messages`, plus `handle_new_user()` and `set_updated_at()` triggers.
2. [0002_rls_and_storage.sql](supabase/migrations/0002_rls_and_storage.sql) — Enables RLS on every `public` table using `(select auth.uid()) = user_id` + `WITH CHECK`, blocks client access to `encrypted_credentials`, seeds canonical `skills`, and creates private `nova-resumes` and `nova-uploads` storage buckets.

---

## Backend API Contracts (`/api/v1`)

- **Health**: `GET /api/v1/health`
- **Auth**: `POST /api/v1/auth/email/request-otp`, `POST /api/v1/auth/email/verify-otp`, `GET /api/v1/auth/linkedin/start`, `GET /api/v1/auth/linkedin/callback`, `POST /api/v1/auth/signout`
- **Me & Preferences**: `GET /api/v1/me`, `PATCH /api/v1/me`, `DELETE /api/v1/me`, `GET /api/v1/me/preferences`, `PATCH /api/v1/me/preferences`, `GET /api/v1/me/profile`
- **Integrations**: `GET /api/v1/integrations`, `POST /api/v1/integrations/:provider/connect`, `GET /api/v1/integrations/:provider/callback`, `GET /api/v1/integrations/accounts`, `POST /api/v1/integrations/:accountId/sync`, `DELETE /api/v1/integrations/:accountId`, `GET /api/v1/integrations/sync-jobs`
- **Career Profile**: `GET /api/v1/career-profile`, `PATCH /api/v1/career-profile`, `GET /api/v1/career-profile/evidence`, CRUD on `/projects`, `/experiences`, `/education`, `/skills`, `/achievements`
- **Dashboard & Insights**: `GET /api/v1/dashboard`, `GET /api/v1/insights`, `GET /api/v1/insights/skill-gaps`, `POST /api/v1/insights/roadmap`, `PATCH /api/v1/insights/roadmap/tasks/:taskId`
- **Resumes & PDF**: `GET /api/v1/resumes`, `POST /api/v1/resumes/generate`, `GET /api/v1/resumes/:id`, `PATCH /api/v1/resumes/:id`, `GET /api/v1/resumes/:id/versions`, `POST /api/v1/resumes/:id/versions`, `POST /api/v1/resumes/:id/suggestions/:suggestionId/resolve`, `POST /api/v1/resumes/:id/export`
- **ATS Analyzer**: `POST /api/v1/ats/analyze` (JSON or `multipart/form-data` `resumePdf`), `GET /api/v1/ats/analyses`, `GET /api/v1/ats/analyses/:id`
- **Jobs**: `GET /api/v1/jobs`, `POST /api/v1/jobs/submit`, `GET /api/v1/jobs/:id`, `POST /api/v1/jobs/:id/save`, `DELETE /api/v1/jobs/:id/save`
- **AI Career Agent**: `GET /api/v1/ai/conversations`, `POST /api/v1/ai/conversations`, `GET /api/v1/ai/conversations/:id`, `DELETE /api/v1/ai/conversations/:id`, `POST /api/v1/ai/conversations/:id/messages`
- **Privacy**: `GET /api/v1/privacy/export`, `POST /api/v1/privacy/delete-account`

---

## Setup Instructions

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment**:
   ```bash
   cp .env.example .env
   ```
   - Set `CREDENTIALS_ENCRYPTION_KEY` (64 hex chars).
   - For Supabase mode: apply `supabase/migrations/0001_initial_schema.sql` and `0002_rls_and_storage.sql`, then set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
   - Without `SUPABASE_URL`, the backend defaults in development to local persisted SQLite (`.nova-local.sqlite`) so you can run and test immediately.
   - Add `GEMINI_API_KEY`, `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET`, and `REDIS_URL` as available.
3. **Run backend API**:
   ```bash
   npm run build
   npm run dev:api
   ```
4. **Run mobile app**:
   ```bash
   npm run dev:mobile
   ```
5. **Run all tests & typechecks**:
   ```bash
   npm run typecheck
   npm test
   ```

---

## Android & iOS Build Instructions (EAS)

1. Install EAS CLI & authenticate:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. **Android preview APK**:
   ```bash
   cd apps/mobile
   eas build --platform android --profile preview
   ```
3. **Android production AAB**:
   ```bash
   cd apps/mobile
   eas build --platform android --profile production
   ```
4. **iOS build** (requires Apple Developer account):
   ```bash
   cd apps/mobile
   eas build --platform ios --profile preview
   ```

---

## Known Limitations & Provider Notes
- **Supabase Cloud Provisioning**: Creating a new project in the `RoadRider` Supabase organization via MCP hit the organization's 2-project free-tier limit (`TECH_BACK` and `techroadrider@gmail.com's Project`). Provision a dedicated Supabase project (or pause/upgrade one) and supply its URL & keys in `.env` to run against hosted Supabase Postgres.
- **Platform API Scopes**: GitHub (OAuth + REST) and Codeforces (public REST) support automated sync. LinkedIn OIDC (`openid`, `profile`, `email`) is intentionally separated from full-profile sync. LeetCode, CodeChef, GeeksforGeeks, HackerRank, and Unstop do not offer unrestricted third-party OAuth APIs and operate via compliant profile URL linking + user-confirmed stats/certifications without scraping.
- **AI Portfolio Builder**: Visibly marked `COMING SOON` on Career Insights per specification.
