# weResume — AI-Powered Career Intelligence Platform

weResume is an end-to-end mobile career intelligence platform for Android and iOS built to the **Figma Editorial Direction** design system (`QZQdASCYgC394jmJY2tqgx`).

- **GitHub Repository**: https://github.com/tech-shivendra/weResume
- **APK Releases**: https://github.com/tech-shivendra/weResume/releases

---

## Download & Install Android APK

1. Download the latest APK from [GitHub Releases](https://github.com/tech-shivendra/weResume/releases) (`v2.0.0`: `weresume-2.0-release-unsigned-testkey.apk` once published from `release/`, or build locally using the instructions below).
2. On your Android device, enable **Install unknown apps** for your browser or file manager when prompted and install the `.apk`, **or** install over USB with ADB:
   ```bash
   adb install -r release/weresume-2.0-release-unsigned-testkey.apk
   ```
3. **Maintainer note (Publishing APK to Releases)**: Because compiled `.apk` binaries (`103 MB+`) are excluded by [.gitignore](.gitignore), upload `release/weresume-2.0-release-unsigned-testkey.apk` on [Create New Release](https://github.com/tech-shivendra/weResume/releases/new) under a tag such as `v2.0.0`.

> **Backend & Standalone Cloud Behavior**: When installed without an external HTTPS `EXPO_PUBLIC_API_URL`, production APK builds refuse insecure `localhost`/HTTP URLs and operate over HTTPS against Supabase (`EXPO_PUBLIC_SUPABASE_URL`) plus live public job feeds (**Remotive**, **Greenhouse**, **Lever**). Deploy `@nova/api` to Cloud Run or another HTTPS host to enable server-side LinkedIn PDF parsing, Adzuna job aggregation, and server-side OAuth proxies.

---

## Architecture Overview

Monorepo managed via npm workspaces:
- **`apps/mobile`** — Expo (React Native + TypeScript + Expo Router), TanStack Query, Zustand, `expo-secure-store`, `react-native-svg`, `@expo-google-fonts/poppins`, `expo-print`, `expo-sharing`, `expo-document-picker`, `expo-web-browser`.
- **`apps/api`** — Node.js + Express + TypeScript REST API (`/api/health` and `/api/v1/*`), Helmet, CORS, rate-limiting, AES-256-GCM credential encryption, Google Gemini API server-side SDK, `pdfkit` PDF generator, `pdf-parse` PDF extractor, BullMQ + Redis queue with Postgres/SQLite fallback worker, and modular real job provider adapters (`apps/api/src/jobs/`).
- **`packages/shared`** — Shared Zod schemas, TypeScript types, Career Readiness rubric, Skill Gap classifier, ATS heuristic evaluator, and Job Match scorer.
- **`supabase/migrations/`** — PostgreSQL schema migrations (`0001`–`0005`).

---

## Database Schema & Migrations

Apply in order in your Supabase SQL Editor or via `supabase db push`:
1. [0001_initial_schema.sql](supabase/migrations/0001_initial_schema.sql) — Core profiles, preferences, connected accounts, encrypted credentials, sync jobs, skills, projects, resumes, ATS analyses, job listings, roadmaps, and AI conversations.
2. [0002_rls_and_storage.sql](supabase/migrations/0002_rls_and_storage.sql) — Enables Row Level Security (`(select auth.uid()) = user_id`), restricts `encrypted_credentials`, seeds canonical `skills`, and creates private `nova-resumes` / `nova-uploads` buckets.
3. [0003_linkedin_hybrid_and_profile_imports.sql](supabase/migrations/0003_linkedin_hybrid_and_profile_imports.sql) — Hybrid LinkedIn OIDC integration tables and AI PDF/text profile import jobs & provenance records.
4. [0004_weresume_2_intelligence.sql](supabase/migrations/0004_weresume_2_intelligence.sql) — GitHub repository intelligence snapshots, knowledge graph nodes, career context snapshots, admin settings, and usage telemetry.
5. [0005_real_job_aggregator.sql](supabase/migrations/0005_real_job_aggregator.sql) — Removes any legacy `dev_sample` listings and adds real job provider metadata (`external_id`, `remote_type`, `requirements`, `salary_min`, `salary_max`, `currency`, `posted_at`, `expires_at`, `source_provider`, `source_url`, `is_verified`, `last_fetched_at`).

---

## Backend API Endpoints

- **Health**: `GET /api/health`, `GET /api/v1/health`
- **Auth & LinkedIn**: `/api/v1/auth/*`, `/api/v1/linkedin/*` (OIDC sign-in + PDF/text import)
- **Me & Preferences**: `/api/v1/me/*`
- **Integrations & GitHub**: `/api/v1/integrations/*`, `/api/v1/github/*`
- **Career Profile & Profile Import**: `/api/v1/career-profile/*`, `/api/v1/profile-imports/*`
- **Dashboard & Insights**: `/api/v1/dashboard`, `/api/v1/insights/*`
- **Resumes & ATS**: `/api/v1/resumes/*`, `/api/v1/ats/*`
- **Real Jobs Engine**: `GET /api/v1/jobs`, `POST /api/v1/jobs/refresh`, `POST /api/v1/jobs/submit`, `GET /api/v1/jobs/:id`, `GET /api/v1/jobs/:id/validate`, `POST /api/v1/jobs/:id/save`, `DELETE /api/v1/jobs/:id/save`
- **AI Career Agent, Admin & Privacy**: `/api/v1/ai/*`, `/api/v1/admin/*`, `/api/v1/privacy/*`

---

## Local Setup Instructions

### Prerequisites
- **Node.js `>= 22.5`** (tested on Node `22+` / `26.x`, required for built-in `node:sqlite` local fallback) and **npm**
- For local Android APK builds: **JDK 17** and **Android SDK** (`platforms;android-35`, `build-tools;35.0.0`, `ndk;27.1.12297006`)

### 1. Install dependencies & build shared package
```bash
git clone https://github.com/tech-shivendra/weResume.git
cd weResume
npm install
npm --workspace=@nova/shared run build
```

### 2. Configure environment variables
Copy [.env.example](.env.example) to `.env` (and configure `apps/mobile/.env` for public mobile keys only):
```bash
cp .env.example .env
```
- **Required for production backend**: `CREDENTIALS_ENCRYPTION_KEY` (64 hex chars), `NODE_ENV`, `APP_BASE_URL`.
- **Supabase (recommended)**: Apply migrations `0001`–`0005`, then set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Without `SUPABASE_URL`, `@nova/api` falls back to local SQLite (`.nova-local.sqlite`) in development.
- **Real Job Providers**: **Greenhouse** (`GREENHOUSE_BOARDS`), **Lever** (`LEVER_COMPANIES`), and **Remotive** work out of the box. Optionally set `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, and `ADZUNA_COUNTRY` for Adzuna job search results.
- **AI & OAuth (optional)**: Set `GEMINI_API_KEY`, `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, and `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET`.

### 3. Run backend API & mobile app locally
```bash
# Terminal 1 — API server (http://localhost:4000)
npm run build
npm run dev:api

# Terminal 2 — Expo mobile dev server
npm run dev:mobile
```

### 4. Verify TypeScript & Tests
```bash
npm run typecheck
npm test
```

---

## Deploying Backend to Google Cloud Run (HTTPS)

1. Push/connect https://github.com/tech-shivendra/weResume in **Google Cloud Console -> Cloud Run**.
2. Build with `@nova/shared` + `@nova/api` (`npm ci && npm run build`) and start `npm --workspace=@nova/api run start` (Cloud Run injects `PORT`, which `apps/api` automatically binds).
3. Configure Cloud Run environment variables (`NODE_ENV=production`, 64-hex `CREDENTIALS_ENCRYPTION_KEY`, Supabase keys, Gemini key, OAuth secrets, `APP_BASE_URL` set to your `https://*.run.app` URL).
4. Update `EXPO_PUBLIC_API_URL=https://<your-cloud-run-url>/api/v1` and `VITE_API_BASE_URL=https://<your-cloud-run-url>/api/v1` in `apps/mobile/.env` before rebuilding the APK.

---

## Building the Android APK Locally or via EAS

### Option A — Local Gradle Release APK
Release signing reads external environment variables cleanly without committing secrets (`WERESUME_UPLOAD_STORE_FILE`, `WERESUME_UPLOAD_STORE_PASSWORD`, `WERESUME_UPLOAD_KEY_ALIAS`, `WERESUME_UPLOAD_KEY_PASSWORD`); if unset, Gradle signs with the debug test key for local testing only:
```bash
cd apps/mobile
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
```
The compiled APK is output at `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`.

### Option B — Expo EAS Cloud Build
```bash
npm install -g eas-cli
eas login
cd apps/mobile
eas build --platform android --profile preview
# Or Play Store AAB:
eas build --platform android --profile production
```
