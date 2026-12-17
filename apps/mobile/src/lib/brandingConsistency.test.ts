import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

/**
 * Explicit compatibility allowlist for legacy `nova` identifiers that must remain
 * intact to avoid breaking installed Android APKs, SecureStore sessions, API contracts,
 * Supabase storage/RLS migrations, or npm workspace resolution.
 */
const COMPATIBILITY_ALLOWLIST: Array<{
  pattern: RegExp;
  reason: string;
}> = [
  { pattern: /\bcom\.nova\.careerintelligence\b/, reason: "Android applicationId & iOS bundleIdentifier" },
  { pattern: /\bnova-career-intelligence\b/, reason: "Expo EAS slug tied to projectId" },
  { pattern: /@nova\/(shared|api|mobile)\b|\bnova-monorepo\b/, reason: "npm workspace & Dockerfile package names" },
  { pattern: /\bnova_(access|refresh)_token\b/, reason: "Encrypted SecureStore session keys on installed APKs" },
  { pattern: /"nova-api"|'nova-api'/, reason: "Production /api/health service contract identifier" },
  { pattern: /"nova-export-v1"/, reason: "GDPR export schemaVersion compatibility" },
  { pattern: /"nova-career-agent-v2-rag"/, reason: "AI telemetry prompt version key" },
  { pattern: /"nova-sync"/, reason: "BullMQ queue identifier" },
  { pattern: /"nova:\/\/"/, reason: "Legacy deep-link redirect fallback" },
  { pattern: /\.nova-local\.sqlite|nova-dev-ephemeral-key-do-not-use-in-prod/, reason: "Dev-only local SQLite fallback & ephemeral key seed" },
  { pattern: /\bnova-resumes\b|\bnova-uploads\b|\bstorage_nova_(select|insert|update|delete)_own\b/, reason: "Immutable Supabase storage buckets & RLS policies" },
  { pattern: /^--\s*Nova Career Intelligence Platform$/, reason: "Immutable historical SQL migrations 0001-0003 header comment" },
];

describe("Phase J2-I2 — Complete WeResume Identity & Zero Stray Internal Nova Identifiers", () => {
  it("1. sets application display name to canonical 'WeResume' while preserving Android identity", () => {
    const appJson = JSON.parse(readRepoFile("apps/mobile/app.json")) as {
      expo: { name: string; scheme: string; android: { package: string } };
    };
    const androidStrings = readRepoFile("apps/mobile/android/app/src/main/res/values/strings.xml");

    expect(appJson.expo.name).toBe("WeResume");
    expect(appJson.expo.scheme).toBe("weresume");
    expect(appJson.expo.android.package).toBe("com.nova.careerintelligence");
    expect(androidStrings).toContain('<string name="app_name">WeResume</string>');
  });

  it("2. ensures zero Nova-named files or directories exist in tracked application source trees", () => {
    const tracked = execSync("git ls-files apps packages supabase", {
      cwd: repoRoot,
      encoding: "utf8",
    })
      .split(/\r?\n/)
      .filter(Boolean)
      .filter((f) => !f.startsWith("apps/mobile/android/app/src/main/assets/"));

    const novaNamedPaths = tracked.filter((f) => /nova/i.test(f));
    expect(novaNamedPaths, `Unexpected Nova-named files: ${novaNamedPaths.join(", ")}`).toEqual([]);

    for (const renamedFile of [
      "apps/mobile/src/components/WeResumeButtons.tsx",
      "apps/mobile/src/components/WeResumeCard.tsx",
      "apps/mobile/src/components/WeResumeScreen.tsx",
    ]) {
      expect(fs.existsSync(path.join(repoRoot, renamedFile)), `${renamedFile} must exist`).toBe(true);
    }
  });

  it("3. rejects any non-allowlisted 'nova' identifier across all tracked source, test, config, and doc files", () => {
    const grepRaw = execSync(
      'git grep -n -i "nova" -- ":!apps/mobile/android/app/src/main/assets" ":!package-lock.json" ":!packages/shared/dist"',
      { cwd: repoRoot, encoding: "utf8" },
    );

    const violations: string[] = [];
    for (const rawLine of grepRaw.split(/\r?\n/)) {
      if (!rawLine) continue;
      const firstColon = rawLine.indexOf(":");
      const secondColon = rawLine.indexOf(":", firstColon + 1);
      if (firstColon === -1 || secondColon === -1) continue;
      const filePath = rawLine.slice(0, firstColon);
      const lineText = rawLine.slice(secondColon + 1).trim();

      // Allow negative/regression assertion files that intentionally inspect retained/rejected strings
      if (
        filePath === "apps/mobile/src/lib/brandingConsistency.test.ts" ||
        filePath === "apps/mobile/src/lib/releaseBuildConfig.test.ts"
      ) {
        continue;
      }

      // Remove explicitly allowlisted compatibility substrings from the line, then fail if `nova` still appears
      let remainder = lineText;
      for (const entry of COMPATIBILITY_ALLOWLIST) {
        remainder = remainder.replace(new RegExp(entry.pattern.source, "gi"), "");
      }
      if (/nova/i.test(remainder)) {
        violations.push(`${rawLine}  [unallowlisted fragment: ${remainder}]`);
      }
    }

    expect(
      violations,
      `Found non-compatibility Nova identifiers:\n${violations.join("\n")}`,
    ).toEqual([]);
  });

  it("4. uses exact 'WeResume' spelling across mobile user-facing screens without legacy Nova or camelCase drift", () => {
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
      expect(content, `${relPath} must not use alternative spellings`).not.toMatch(
        /\b(Weresume|WERESUME|We Resume|we-resume)\b/,
      );
      expect(content, `${relPath} must not keep lowercase weResume in copy`).not.toMatch(
        /\bweResume\s+(profile|resume|session|backend|API|dashboard|Member|Candidate|User|account|PDF|extracting|never|stores|will|fetched)/,
      );
    }
  });

  it("5. uses WeResume in API integration notices, OAuth completion HTML, AI prompts, and renamed internal symbols", () => {
    const connectors = readRepoFile("apps/api/src/connectors/types.ts");
    const integrationsRoute = readRepoFile("apps/api/src/routes/v1/integrations.ts");
    const aiService = readRepoFile("apps/api/src/services/aiService.ts");
    const atsService = readRepoFile("apps/api/src/services/atsService.ts");
    const importService = readRepoFile("apps/api/src/services/profileImportService.ts");
    const resumeService = readRepoFile("apps/api/src/services/resumeService.ts");
    const apiEntry = readRepoFile("apps/api/src/index.ts");
    const tokens = readRepoFile("apps/mobile/src/theme/tokens.ts");
    const apiClient = readRepoFile("apps/mobile/src/services/apiClient.ts");
    const dbIndex = readRepoFile("apps/api/src/db/index.ts");

    expect(connectors).toContain("WeResume never writes to your repositories.");
    expect(connectors).toContain("GitHub");
    expect(connectors).toContain("LinkedIn");
    expect(connectors).toContain("LeetCode");
    expect(integrationsRoute).toContain("connected to WeResume");
    expect(integrationsRoute).toContain("return to the WeResume app");
    expect(aiService).toContain("WeResume 2.0 Career Copilot");
    expect(atsService).toContain("WeResume ATS Evaluator");
    expect(importService).toContain("WeResume's strict Profile Data Extractor");
    expect(resumeService).toContain("WeResume Candidate");
    expect(apiEntry).toContain("WeResume API server listening");

    expect(tokens).toContain("export const weResumeColors");
    expect(tokens).toContain("export const weResumeFonts");
    expect(tokens).toContain("export const weResumeRadii");
    expect(tokens).toContain("export const weResumeSpacing");
    expect(apiClient).toContain("export const weResumeApi");
    expect(dbIndex).toContain("SqliteWeResumeStore");
    expect(dbIndex).toContain("SupabaseWeResumeStore");
  });
});
