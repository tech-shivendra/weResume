import { summarizeCodingProblemMetrics } from "@nova/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatCodingSnapshotDisplay,
  formatLeetCodeAnalyticsDisplay,
  formatMetricTileValue,
} from "./dashboardDisplay";

const { queryValues } = vi.hoisted(() => ({
  queryValues: {
    gh: {
      connected: false,
      account: null,
      dashboard: { totalRepositories: 0, publicRepositories: 0, privateRepositories: 0, projectsAnalyzed: 0 },
      repositories: [],
    },
    profile: { codingStats: [] as Array<Record<string, any>> },
  },
}));

vi.mock("react", () => {
  const createElement = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
    type,
    props: { ...(props ?? {}), children },
  });
  return {
    default: { createElement },
    createElement,
    Fragment: "Fragment",
    useState: (init: unknown) => [init, vi.fn()],
    useRef: (init: unknown) => ({ current: init }),
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(async () => {}) }),
  useQuery: (opts: { queryKey: string[] }) => ({
    data: opts.queryKey[0] === "github-repositories" ? queryValues.gh : queryValues.profile,
    isLoading: false,
  }),
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  Alert: { alert: vi.fn() },
  Pressable: "Pressable",
  StyleSheet: { create: <T,>(styles: T) => styles },
  Text: "Text",
  View: "View",
}));

vi.mock("../components/WeResumeButtons", () => ({ SecondaryButton: "SecondaryButton" }));
vi.mock("../components/WeResumeCard", () => ({ WeResumeCard: "WeResumeCard", WeResumeEyebrow: "WeResumeEyebrow" }));
vi.mock("../theme/tokens", () => ({
  weResumeColors: {
    accent: "#e96858",
    white: "#fff",
    surface: "#fff",
    surfaceSoftTint: "#f8f1e9",
    surfaceRaised: "#efe8de",
    border: "#ded5c9",
    borderSubtle: "#eee5db",
    textPrimary: "#251923",
    textSecondary: "#756d68",
    danger: "#b83b3b",
    success: "#547a62",
    successSoft: "#eaf1ec",
    warning: "#c98528",
    warningSoft: "#fbf2e3",
  },
  weResumeFonts: { regular: "Poppins", medium: "Poppins", semiBold: "Poppins", bold: "Poppins" },
  weResumeRadii: { card: 16, buttonSecondary: 12, actionChip: 8, pill: 999 },
}));
vi.mock("../services/apiClient", () => ({
  ApiError: class ApiError extends Error {},
  weResumeApi: {
    getGitHubRepositories: vi.fn(),
    getCareerProfile: vi.fn(),
    syncGitHubRepositories: vi.fn(),
    analyzeGitHubRepository: vi.fn(),
    updateGitHubRepositorySelection: vi.fn(),
  },
}));

import { GitHubAndLeetCodeDashboards } from "../components/GitHubAndLeetCodeDashboards";

function collectTexts(node: any): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(collectTexts);
  if (typeof node === "object" && node.props) return collectTexts(node.props.children);
  return [];
}

describe("Stage 8C-1 Phase J2-D — LeetCode Metrics Consistency & Verified Presentation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryValues.profile = { codingStats: [] };
  });

  it("displays verified solvedCount: 41 and rating: 1480 while keeping missing breakdowns Unavailable", () => {
    const prodStat = {
      provider: "leetcode",
      handle: "https://leetcode.com/u/tech-shivendraa/",
      metrics: { solvedCount: 41, rating: 1480 },
    };

    // Home Dashboard shared coding summary
    const homeSummary = summarizeCodingProblemMetrics([prodStat]);
    const homeDisplay = formatCodingSnapshotDisplay({
      codingProblemsSolved: homeSummary.hasVerifiedSolvedCount ? homeSummary.totalSolved : null,
      codingProblemsAvailable: homeSummary.hasVerifiedSolvedCount,
    });
    expect(homeDisplay).toEqual({
      displayValue: "41",
      subtitle: "Problems solved",
      isAvailable: true,
    });

    // Integrations LeetCode analytics summary agrees with Home (41) without fabricating breakdowns
    const lcDisplay = formatLeetCodeAnalyticsDisplay(prodStat);
    expect(lcDisplay).toEqual({
      totalSolved: 41,
      easySolved: null,
      mediumSolved: null,
      hardSolved: null,
      ratingText: "1480",
      rankingText: "Unavailable",
    });

    expect(formatMetricTileValue(lcDisplay.totalSolved)).toEqual({ text: "41", isUnavailable: false });
    expect(formatMetricTileValue(lcDisplay.easySolved)).toEqual({ text: "Unavailable", isUnavailable: true });
    expect(formatMetricTileValue(lcDisplay.mediumSolved)).toEqual({ text: "Unavailable", isUnavailable: true });
    expect(formatMetricTileValue(lcDisplay.hardSolved)).toEqual({ text: "Unavailable", isUnavailable: true });

    // Rendered UI card verification
    queryValues.profile = { codingStats: [prodStat] };
    const tree = GitHubAndLeetCodeDashboards();
    const renderedText = collectTexts(tree).join(" ");
    expect(renderedText).toContain("LEETCODE PERFORMANCE ANALYTICS");
    expect(renderedText).toContain("41 Total Solved");
    expect(renderedText).toContain("Unavailable Easy");
    expect(renderedText).toContain("Unavailable Medium");
    expect(renderedText).toContain("Unavailable Hard");
    expect(renderedText).toContain("Contest rating:  1480  · Ranking:  Unavailable");
  });

  it("retains support for solvedProblems: 41 and full difficulty breakdowns when explicitly verified", () => {
    const fullDisplay = formatLeetCodeAnalyticsDisplay({
      provider: "leetcode",
      metrics: {
        solvedProblems: 41,
        easySolved: 20,
        mediumSolved: 16,
        hardSolved: 5,
        rating: 1480,
        ranking: 95210,
      },
    });
    expect(fullDisplay).toEqual({
      totalSolved: 41,
      easySolved: 20,
      mediumSolved: 16,
      hardSolved: 5,
      ratingText: "1480",
      rankingText: "#95210",
    });
  });

  it("distinguishes genuine verified zero from missing, malformed, negative, or unverified metrics", () => {
    // Genuine verified zero displays 0
    expect(
      formatLeetCodeAnalyticsDisplay({
        provider: "leetcode",
        metrics: { solvedCount: 0, verified: true },
      }).totalSolved,
    ).toBe(0);
    expect(formatMetricTileValue(0)).toEqual({ text: "0", isUnavailable: false });

    // Null & undefined metrics -> Unavailable
    expect(formatLeetCodeAnalyticsDisplay({ provider: "leetcode", metrics: { solvedCount: null, rating: undefined } })).toEqual({
      totalSolved: null,
      easySolved: null,
      mediumSolved: null,
      hardSolved: null,
      ratingText: "Unavailable",
      rankingText: "Unavailable",
    });

    // Malformed numeric strings -> rejected as Unavailable
    expect(
      formatLeetCodeAnalyticsDisplay({
        provider: "leetcode",
        metrics: { solvedCount: "41abc", easySolved: "10px", rating: "1480?" },
      }),
    ).toEqual({
      totalSolved: null,
      easySolved: null,
      mediumSolved: null,
      hardSolved: null,
      ratingText: "Unavailable",
      rankingText: "Unavailable",
    });

    // Negative counts -> rejected as Unavailable
    expect(
      formatLeetCodeAnalyticsDisplay({
        provider: "leetcode",
        metrics: { solvedProblems: -5, easySolved: -1, rating: -100, ranking: 0 },
      }),
    ).toEqual({
      totalSolved: null,
      easySolved: null,
      mediumSolved: null,
      hardSolved: null,
      ratingText: "Unavailable",
      rankingText: "Unavailable",
    });

    // Unverified records -> never presented as confirmed
    expect(
      formatLeetCodeAnalyticsDisplay({
        provider: "leetcode",
        verificationStatus: "unavailable",
        metrics: { solvedCount: 41, rating: 1480 },
      }),
    ).toEqual({
      totalSolved: null,
      easySolved: null,
      mediumSolved: null,
      hardSolved: null,
      ratingText: "Unavailable",
      rankingText: "Unavailable",
    });

    expect(
      formatLeetCodeAnalyticsDisplay({
        provider: "leetcode",
        metrics: { solvedCount: 41, rating: 1480, verified: false },
      }),
    ).toEqual({
      totalSolved: null,
      easySolved: null,
      mediumSolved: null,
      hardSolved: null,
      ratingText: "Unavailable",
      rankingText: "Unavailable",
    });
  });
});
