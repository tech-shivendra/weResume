import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveGitHubIntelligenceAccessState } from "./githubIntelligenceState";

const {
  mockGetGitHubRepositories,
  mockGetCareerProfile,
  mockSyncGitHubRepositories,
  mockAnalyzeGitHubRepository,
  mockUpdateSelection,
  mockInvalidateQueries,
  mockRouterPush,
  stateHooks,
  queryValues,
} = vi.hoisted(() => ({
  mockGetGitHubRepositories: vi.fn(),
  mockGetCareerProfile: vi.fn(),
  mockSyncGitHubRepositories: vi.fn(),
  mockAnalyzeGitHubRepository: vi.fn(),
  mockUpdateSelection: vi.fn(),
  mockInvalidateQueries: vi.fn(async () => {}),
  mockRouterPush: vi.fn(),
  stateHooks: {
    expandedRepoId: null as string | null,
    setExpandedRepoId: vi.fn((val: string | null) => {
      stateHooks.expandedRepoId = val;
    }),
    showAllRepos: false,
  },
  queryValues: {
    gh: undefined as Record<string, any> | undefined,
    profile: { codingStats: [] } as Record<string, any>,
  },
}));

vi.mock("react", () => {
  const createElement = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
    type,
    props: { ...(props ?? {}), children },
  });
  let stateIndex = 0;
  return {
    default: { createElement },
    createElement,
    Fragment: "Fragment",
    useState: (init: unknown) => {
      const idx = stateIndex++;
      // Order in GitHubAndLeetCodeDashboards: syncingRepos, analyzingId, togglingRepo, showAllRepos, errorMsg, expandedRepoId
      if (idx === 3) {
        return [stateHooks.showAllRepos, vi.fn()];
      }
      if (idx === 5) {
        stateIndex = 0;
        return [stateHooks.expandedRepoId, stateHooks.setExpandedRepoId];
      }
      return [init, vi.fn()];
    },
    useRef: (init: unknown) => ({ current: init }),
    __resetStateHookIdx: () => {
      stateIndex = 0;
    },
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  useQuery: (opts: { queryKey: string[] }) => ({
    data: opts.queryKey[0] === "github-repositories" ? queryValues.gh : queryValues.profile,
    isLoading: false,
  }),
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ push: mockRouterPush }),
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
    getGitHubRepositories: mockGetGitHubRepositories,
    getCareerProfile: mockGetCareerProfile,
    syncGitHubRepositories: mockSyncGitHubRepositories,
    analyzeGitHubRepository: mockAnalyzeGitHubRepository,
    updateGitHubRepositorySelection: mockUpdateSelection,
  },
}));

import * as ReactMock from "react";
import { GitHubAndLeetCodeDashboards } from "../components/GitHubAndLeetCodeDashboards";

function walkElements(node: any, visitor: (el: any) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkElements(item, visitor);
    return;
  }
  visitor(node);
  if (node.props?.children) {
    walkElements(node.props.children, visitor);
  }
}

function collectTexts(node: any): string[] {
  const out: string[] = [];
  if (node === null || node === undefined || typeof node === "boolean") return out;
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(collectTexts);
  if (typeof node === "object" && node.props) return collectTexts(node.props.children);
  return out;
}

describe("Stage 8C-1 Phase J2-C — GitHub Intelligence Cached Read-only Access", () => {
  const persistedRepos = [
    {
      id: "repo-1",
      fullName: "tech-shivendra/weResume",
      name: "weResume",
      description: "Career intelligence platform",
      visibility: "private",
      primaryLanguage: "TypeScript",
      stars: 12,
      userRole: "owner",
      includedInProfile: true,
      includedInResume: true,
      fileTreeSummary: ["apps/mobile/app/(tabs)/index.tsx", "apps/api/src/index.ts"],
      analysisReport: {
        technologies: ["TypeScript", "React Native"],
        userContribution: ["Architected mobile & API sync"],
        complexityAssessment: "Production multi-package architecture",
        resumeHighlights: ["Built production Android career app with offline fallback"],
      },
    },
    ...Array.from({ length: 44 }, (_, idx) => ({
      id: `repo-${idx + 2}`,
      fullName: `tech-shivendra/repo-${idx + 2}`,
      name: `repo-${idx + 2}`,
      description: `Repo ${idx + 2}`,
      visibility: idx < 5 ? "private" : "public",
      primaryLanguage: "JavaScript",
      stars: 1,
      userRole: "owner",
      includedInProfile: true,
      includedInResume: false,
      fileTreeSummary: [],
      analysisReport: null,
    })),
  ];

  const baseDashboard = {
    totalRepositories: 45,
    publicRepositories: 39,
    privateRepositories: 6,
    projectsAnalyzed: 1,
    technologiesDiscovered: [{ name: "TypeScript", count: 10 }],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    stateHooks.expandedRepoId = null;
    (ReactMock as unknown as { __resetStateHookIdx: () => void }).__resetStateHookIdx();
  });

  it("covers all 6 GitHub visibility and OAuth/cache combinations", () => {
    // 1. Connected GitHub with cached repos -> live mode
    expect(
      resolveGitHubIntelligenceAccessState({
        connected: true,
        account: { status: "connected", syncState: "up_to_date" },
        dashboard: baseDashboard,
        repositories: persistedRepos,
      }),
    ).toMatchObject({
      showCard: true,
      isLiveSyncAvailable: true,
      isReadOnlyCachedMode: false,
      requiresReauth: false,
      statusBanner: null,
    });

    // 2. OAuth needs_attention with 45 cached repos -> read-only cached mode
    expect(
      resolveGitHubIntelligenceAccessState({
        connected: false,
        account: { status: "needs_attention", syncState: "failed" },
        dashboard: baseDashboard,
        repositories: persistedRepos,
      }),
    ).toMatchObject({
      showCard: true,
      isLiveSyncAvailable: false,
      isReadOnlyCachedMode: true,
      requiresReauth: true,
      statusBanner: "Cached data — Re-authentication required for live updates",
    });

    // 3. permission_required with cached repos -> read-only cached mode
    expect(
      resolveGitHubIntelligenceAccessState({
        connected: false,
        account: { status: "needs_attention", syncState: "permission_required" },
        dashboard: baseDashboard,
        repositories: persistedRepos,
      }),
    ).toMatchObject({
      showCard: true,
      isLiveSyncAvailable: false,
      isReadOnlyCachedMode: true,
      requiresReauth: true,
    });

    // 4. Disconnected GitHub with cached repos -> read-only cached mode
    expect(
      resolveGitHubIntelligenceAccessState({
        connected: false,
        account: { status: "disconnected", syncState: "disconnected" },
        dashboard: baseDashboard,
        repositories: persistedRepos,
      }),
    ).toMatchObject({
      showCard: true,
      isLiveSyncAvailable: false,
      isReadOnlyCachedMode: true,
      requiresReauth: true,
    });

    // 5. No connected account (null) with persisted repos -> read-only cached mode
    expect(
      resolveGitHubIntelligenceAccessState({
        connected: false,
        account: null,
        dashboard: baseDashboard,
        repositories: persistedRepos,
      }),
    ).toMatchObject({
      showCard: true,
      isLiveSyncAvailable: false,
      isReadOnlyCachedMode: true,
      requiresReauth: true,
    });

    // 6. No cached data and no connected account -> hidden cleanly
    expect(
      resolveGitHubIntelligenceAccessState({
        connected: false,
        account: null,
        dashboard: { totalRepositories: 0, publicRepositories: 0, privateRepositories: 0, projectsAnalyzed: 0 },
        repositories: [],
      }),
    ).toMatchObject({
      showCard: false,
      isLiveSyncAvailable: false,
      isReadOnlyCachedMode: false,
    });
  });

  it("renders cached 45/39/6 metrics, reports & file trees read-only when OAuth expires and disables live actions cleanly", () => {
    const onReconnect = vi.fn();
    queryValues.gh = {
      connected: false,
      account: {
        status: "needs_attention",
        syncState: "permission_required",
        lastError: "GitHub authentication expired or revoked.",
      },
      dashboard: baseDashboard,
      repositories: persistedRepos,
    };

    const tree = GitHubAndLeetCodeDashboards({ onReconnectGitHub: onReconnect });
    const allTexts = collectTexts(tree);

    expect(allTexts).toContain("GITHUB INTELLIGENCE ENGINE");
    expect(allTexts).toContain("Cached data — Re-authentication required for live updates");
    expect(allTexts).toContain("45");
    expect(allTexts).toContain("39");
    expect(allTexts).toContain("6");
    expect(allTexts).toContain("1");
    expect(allTexts).toContain("tech-shivendra/weResume");
    expect(allTexts).toContain("Reconnect to analyze");
    expect(allTexts).not.toContain("Refresh repos");

    // Find disabled analyze Pressable and Reconnect button and View report Pressable
    let analyzeBtn: any;
    let reconnectBtn: any;
    let viewReportBtn: any;
    walkElements(tree, (el) => {
      const txt = collectTexts(el).join(" ");
      if (el.type === "Pressable" && txt.trim() === "Reconnect to analyze") analyzeBtn = el;
      if (el.type === "Pressable" && txt.trim() === "Reconnect GitHub") reconnectBtn = el;
      if (el.type === "Pressable" && txt.trim() === "View report") viewReportBtn = el;
    });

    expect(analyzeBtn).toBeDefined();
    expect(analyzeBtn.props.disabled).toBe(true);
    analyzeBtn.props.onPress?.();
    expect(mockAnalyzeGitHubRepository).not.toHaveBeenCalled();

    // Reconnect triggers callback only without auto-syncing
    expect(reconnectBtn).toBeDefined();
    reconnectBtn.props.onPress?.();
    expect(onReconnect).toHaveBeenCalledTimes(1);
    expect(mockSyncGitHubRepositories).not.toHaveBeenCalled();

    // Existing AI report toggles open cleanly in read-only mode
    expect(viewReportBtn).toBeDefined();
    viewReportBtn.props.onPress?.();
    expect(stateHooks.setExpandedRepoId).toHaveBeenCalledWith("repo-1");

    (ReactMock as unknown as { __resetStateHookIdx: () => void }).__resetStateHookIdx();
    const expandedTree = GitHubAndLeetCodeDashboards({ onReconnectGitHub: onReconnect });
    const expandedText = collectTexts(expandedTree).join(" ");
    expect(expandedText).toContain("Production multi-package architecture");
    expect(expandedText).toContain("apps/mobile/app/(tabs)/index.tsx, apps/api/src/index.ts");
    expect(expandedText).toContain("Show all 45 cached repositories");
  });

  it("re-enables live refresh and code analysis actions when GitHub account is validly connected", () => {
    queryValues.gh = {
      connected: true,
      account: { status: "connected", syncState: "up_to_date" },
      dashboard: baseDashboard,
      repositories: persistedRepos,
    };

    const tree = GitHubAndLeetCodeDashboards({ onReconnectGitHub: vi.fn() });
    const allTexts = collectTexts(tree);
    expect(allTexts).toContain("Refresh repos");
    expect(allTexts).toContain("Re-analyze");
    expect(allTexts).not.toContain("Cached data — Re-authentication required for live updates");

    let analyzeBtn: any;
    let refreshBtn: any;
    walkElements(tree, (el) => {
      const txt = collectTexts(el).join(" ");
      if (el.type === "Pressable" && txt.trim() === "Re-analyze") analyzeBtn = el;
      if (el.type === "Pressable" && txt.trim() === "Refresh repos") refreshBtn = el;
    });
    expect(analyzeBtn?.props?.disabled).toBe(false);
    expect(refreshBtn?.props?.disabled).toBe(false);
  });
});
