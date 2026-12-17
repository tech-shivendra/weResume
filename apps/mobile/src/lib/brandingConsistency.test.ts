import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

describe("Phase J2-I — Canonical WeResume Branding & Technical Compatibility", () => {
  it("1. sets application display name to canonical 'WeResume' while preserving Android identity", () => {
    const appJson = JSON.parse(readRepoFile("apps/mobile/app.json")) as {
      expo: { name: string; scheme: string; android: { package: string } };
    };
    const androidStrings = readRepoFile("apps/mobile/android/app/src/main/res/values/strings.xml");

    expect(appJson.expo.name).toBe("WeResume");
    expect(appJson.expo.scheme).toBe("weresume");
    expect(appJson.expo.android.package).toBe("com.nova.careerintelligence");
    expect(androidStrings).toContain("<string name=\"app_name\">WeResume</string>");
  });

  it("2. uses exact 'WeResume' spelling across mobile user-facing screens without legacy Nova or camelCase drift", () => {
    const userFacingFiles = [
      "apps/mobile/app/_layout.tsx",
      "apps/mobile/app/index.tsx",
      "apps/mobile/app/auth/callback.tsx",
      "apps/mobile/app/resume-preview.tsx",
      "apps/mobile/app/(onboarding)/target-role.tsx",
      "apps/mobile/app/(tabs)/profile.tsx",
      "apps/mobile/app/(tabs)/resume.tsx",
      "apps/mobile/src/components/ApiServerModal.tsx",
      "apps/mobile/src/components/LinkedInProfileImportSection.tsx",
      "apps/mobile/src/lib/cloudCapabilities.ts",
      "apps/mobile/src/lib/startupLogger.ts",
      "apps/mobile/src/services/apiClient.ts",
    ];

    for (const relPath of userFacingFiles) {
      const content = readRepoFile(relPath);
      expect(content, `${relPath} must use WeResume`).toContain("WeResume");
      expect(content, `${relPath} must not expose NOVA CANDIDATE`).not.toContain("NOVA CANDIDATE");
      expect(content, `${relPath} must not use alternative spellings`).not.toMatch(/\b(Weresume|WERESUME|We Resume|we-resume)\b/);
      // Check text/copy strings (excluding identifiers/URLs/imports) do not keep lowercase weResume
      expect(content, `${relPath} must not keep lowercase weResume in copy`).not.toMatch(/\bweResume\s+(profile|resume|session|backend|API|dashboard|Member|Candidate|User|account|PDF|extracting|never|stores|will|fetched)/);
    }
  });

  it("3 & 4. uses WeResume in API integration notices, OAuth HTML completion, AI prompts, and server logs while preserving third-party provider names", () => {
    const connectors = readRepoFile("apps/api/src/connectors/types.ts");
    const integrationsRoute = readRepoFile("apps/api/src/routes/v1/integrations.ts");
    const aiService = readRepoFile("apps/api/src/services/aiService.ts");
    const atsService = readRepoFile("apps/api/src/services/atsService.ts");
    const importService = readRepoFile("apps/api/src/services/profileImportService.ts");
    const resumeService = readRepoFile("apps/api/src/services/resumeService.ts");
    const apiEntry = readRepoFile("apps/api/src/index.ts");

    expect(connectors).toContain("WeResume never writes to your repositories.");
    expect(connectors).toContain("GitHub");
    expect(connectors).toContain("LinkedIn");
    expect(connectors).toContain("LeetCode");
    expect(connectors).not.toMatch(/\bweResume\b/);

    expect(integrationsRoute).toContain("connected to WeResume");
    expect(integrationsRoute).toContain("return to the WeResume app");
    expect(integrationsRoute).not.toMatch(/\bNova\b/);

    expect(aiService).toContain("WeResume 2.0 Career Copilot");
    expect(atsService).toContain("WeResume ATS Evaluator");
    expect(importService).toContain("WeResume's strict Profile Data Extractor");
    expect(resumeService).toContain("WeResume Candidate");
    expect(apiEntry).toContain("WeResume API server listening");
    expect(apiEntry).not.toContain("Nova API");
  });

  it("5 & 6. preserves API contracts, Render production URL, OAuth callbacks, and documentation consistency", () => {
    const easJson = readRepoFile("apps/mobile/eas.json");
    const apiApp = readRepoFile("apps/api/src/app.ts");
    const authRoute = readRepoFile("apps/api/src/routes/v1/auth.ts");
    const readme = readRepoFile("README.md");
    const envTemplate = readRepoFile(".env.example");

    expect(easJson).toContain("https://weresume-api-us.onrender.com/api/v1");
    expect(apiApp).toContain('service: "nova-api"');
    expect(authRoute).toContain('uri.startsWith("weresume://")');
    expect(readme).toContain("# WeResume — AI-Powered Career Intelligence Platform");
    expect(envTemplate).toContain("# WeResume — Environment Configuration Template");
    expect(envTemplate).not.toContain("# NOVA");
  });

  it("7 & 8. resolves safely renamed internal store identifiers in apps/api without lingering legacy class names", () => {
    const dbIndex = readRepoFile("apps/api/src/db/index.ts");
    const dbTypes = readRepoFile("apps/api/src/db/types.ts");
    const sqliteStore = readRepoFile("apps/api/src/db/sqliteStore.ts");
    const supabaseStore = readRepoFile("apps/api/src/db/supabaseStore.ts");

    expect(dbTypes).toContain("export interface WeResumeStore");
    expect(sqliteStore).toContain("export class SqliteWeResumeStore implements WeResumeStore");
    expect(supabaseStore).toContain("export class SupabaseWeResumeStore implements WeResumeStore");
    expect(dbIndex).toContain("SqliteWeResumeStore");
    expect(dbIndex).toContain("SupabaseWeResumeStore");

    for (const content of [dbIndex, dbTypes, sqliteStore, supabaseStore]) {
      expect(content).not.toContain("NovaStore");
    }
  });
});
