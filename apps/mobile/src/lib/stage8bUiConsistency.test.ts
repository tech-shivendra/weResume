import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveAiKnowledgeCardState } from "./agentContextState";
import {
  formatCodingSnapshotDisplay,
  formatConnectedAccountStatusLabel,
  formatGitHubSnapshotDisplay,
  formatMetricTileValue,
  formatTimeAwareGreeting,
} from "./dashboardDisplay";

const mobileRoot = path.resolve(__dirname, "../..");

describe("Stage 8B — Dashboard Accuracy, Layouts, Greeting & AI Agent Loading", () => {
  it("formats time-aware greetings across morning, afternoon, evening, and midnight cleanly", () => {
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 5, 0))).toBe("Good morning, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 11, 59))).toBe("Good morning, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 12, 0))).toBe("Good afternoon, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 16, 59))).toBe("Good afternoon, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 17, 0))).toBe("Good evening, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 23, 59))).toBe("Good evening, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 0, 0))).toBe("Good evening, Alex.");
    expect(formatTimeAwareGreeting("Alex", new Date(2026, 11, 9, 4, 59))).toBe("Good evening, Alex.");
    expect(formatTimeAwareGreeting("", new Date(2026, 11, 9, 14, 0))).toBe("Good afternoon, there.");
  });

  it("distinguishes verified zero coding count from missing/unavailable coding metrics", () => {
    expect(
      formatCodingSnapshotDisplay({ codingProblemsSolved: null, codingProblemsAvailable: false }),
    ).toEqual({
      displayValue: "Unavailable",
      subtitle: "No verified count yet",
      isAvailable: false,
    });

    expect(
      formatCodingSnapshotDisplay({ codingProblemsSolved: 0, codingProblemsAvailable: true }),
    ).toEqual({
      displayValue: "0",
      subtitle: "Problems solved",
      isAvailable: true,
    });

    expect(
      formatCodingSnapshotDisplay({ codingProblemsSolved: 145, codingProblemsAvailable: true }),
    ).toEqual({
      displayValue: "145",
      subtitle: "Problems solved",
      isAvailable: true,
    });

    expect(formatMetricTileValue(null)).toEqual({ text: "Unavailable", isUnavailable: true });
    expect(formatMetricTileValue("Unavailable")).toEqual({ text: "Unavailable", isUnavailable: true });
    expect(formatMetricTileValue(42)).toEqual({ text: "42", isUnavailable: false });

    expect(
      formatGitHubSnapshotDisplay({ githubRepositories: 18, githubRepositoriesFreshness: "stale" }),
    ).toEqual({
      displayValue: "18",
      subtitle: "Cached repos · sync needed",
      isStale: true,
    });
    expect(
      formatGitHubSnapshotDisplay({ githubRepositories: 18, githubRepositoriesFreshness: "fresh" }),
    ).toEqual({
      displayValue: "18",
      subtitle: "Repositories",
      isStale: false,
    });
    expect(formatConnectedAccountStatusLabel({ status: "connected", syncState: "failed" })).toEqual({
      label: "Sync failed",
      needsAttention: true,
    });
    expect(
      formatConnectedAccountStatusLabel({ status: "needs_attention", syncState: "permission_required" }),
    ).toEqual({
      label: "Re-auth needed",
      needsAttention: true,
    });
    expect(formatConnectedAccountStatusLabel({ status: "connected", syncState: "up_to_date" })).toEqual({
      label: "Connected",
      needsAttention: false,
    });
  });

  it("prevents AI Agent zero-data loading flash and distinguishes loading, error, cached, genuine zero, and populated states", () => {
    // 1. Initial loading -> loading state (never renders 0 skills / 0 projects / Readiness 0/100)
    expect(
      resolveAiKnowledgeCardState({
        profileLoading: true,
        profileError: false,
        aiContextLoading: true,
        aiContextError: false,
        profileData: undefined,
        aiContextData: undefined,
      }),
    ).toEqual({ status: "loading" });

    // 2. Error -> error state (no infinite skeleton, no fake zeros)
    expect(
      resolveAiKnowledgeCardState({
        profileLoading: false,
        profileError: true,
        aiContextLoading: false,
        aiContextError: true,
        profileData: undefined,
        aiContextData: undefined,
        errorMessage: "Server unavailable",
      }),
    ).toEqual({ status: "error", message: "Server unavailable" });

    // 3. Genuine zero response after load succeeds -> renders actual 0 counts
    expect(
      resolveAiKnowledgeCardState({
        profileLoading: false,
        profileError: false,
        aiContextLoading: false,
        aiContextError: false,
        profileData: {
          preferences: { targetRole: "Backend Developer", experienceLevel: "0–2 years" },
          careerProfile: { readinessScore: 10 },
          skills: [],
          projects: [],
          connectedAccounts: [],
        },
        aiContextData: { indexedNodesCount: 0 },
      }),
    ).toEqual({
      status: "ready",
      contextLine: "Backend Developer · 0–2 years · No external sync yet",
      metricsLine: "0 skills · 0 projects · 0 indexed knowledge nodes",
      isIndexingNodes: false,
    });

    // 4. Cached profile hydration while ai-context is still loading
    expect(
      resolveAiKnowledgeCardState({
        profileLoading: true,
        profileError: false,
        aiContextLoading: true,
        aiContextError: false,
        profileData: {
          preferences: { targetRole: "Frontend Developer", experienceLevel: "Student / Fresher" },
          careerProfile: { readinessScore: 39 },
          skills: [{ name: "TypeScript" }, { name: "React" }],
          projects: [{ title: "App" }],
          connectedAccounts: [{ provider: "github", status: "connected" }],
        },
        aiContextData: undefined,
      }),
    ).toEqual({
      status: "ready",
      contextLine: "Frontend Developer · Student / Fresher · github connected",
      metricsLine: "2 skills · 1 projects · Loading knowledge index…",
      isIndexingNodes: true,
    });
  });

  it("ensures Resume Preview header wraps cleanly and Integration / Coding cards avoid mid-word wraps and single-line truncation", () => {
    const previewSrc = fs.readFileSync(path.join(mobileRoot, "app/resume-preview.tsx"), "utf8");
    const integrationsSrc = fs.readFileSync(path.join(mobileRoot, "app/integrations.tsx"), "utf8");
    const ghLcSrc = fs.readFileSync(
      path.join(mobileRoot, "src/components/GitHubAndLeetCodeDashboards.tsx"),
      "utf8",
    );

    // Resume preview wraps gracefully while keeping full PDF (Device) label and accessible hit targets
    expect(previewSrc).toContain("PDF (Device) ↗");
    expect(previewSrc).toContain('flexWrap: "wrap"');
    expect(previewSrc).toContain("flexShrink: 1");
    expect(previewSrc).toContain("hitSlop={8}");

    // Integration cards allow multi-line titles for long names like GeeksforGeeks & Stack Overflow
    expect(integrationsSrc).toContain("<Text style={styles.appName} numberOfLines={2}>");
    expect(integrationsSrc).not.toContain("<Text style={styles.appName} numberOfLines={1}>");
    expect(integrationsSrc).toContain('flexBasis: "47%"');

    // Coding platform metric grid uses responsive 2-column wrapping instead of 4 cramped tiles
    expect(ghLcSrc).toContain('flexWrap: "wrap"');
    expect(ghLcSrc).toContain('flexBasis: "47%"');
    expect(ghLcSrc).toContain("formatMetricTileValue");
  });
});
