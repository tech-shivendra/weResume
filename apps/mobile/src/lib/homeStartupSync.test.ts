import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetDashboard,
  mockSyncAllAccounts,
  mockInvalidateQueries,
  mockGetQueryData,
  mockGetQueryState,
  mockRefetch,
  queryState,
  capturedProps,
} = vi.hoisted(() => ({
  mockGetDashboard: vi.fn(),
  mockSyncAllAccounts: vi.fn(),
  mockInvalidateQueries: vi.fn(async () => {}),
  mockGetQueryData: vi.fn(),
  mockGetQueryState: vi.fn(() => ({ isInvalidated: false })),
  mockRefetch: vi.fn(async () => ({})),
  queryState: {
    data: undefined as Record<string, any> | undefined,
    isLoading: false,
    isError: false,
    error: null as unknown,
    isRefetching: false,
    capturedQueryFn: null as null | (() => Promise<unknown>),
  },
  capturedProps: {
    onRefresh: null as null | (() => void),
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
    useState: (init: unknown) => [init, vi.fn()],
    useRef: (init: unknown) => ({ current: init }),
    useCallback: <T extends (...args: any[]) => any>(fn: T) => fn,
    useEffect: (fn: () => void) => {
      fn();
    },
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: mockInvalidateQueries,
    getQueryData: mockGetQueryData,
    getQueryState: mockGetQueryState,
  }),
  useQuery: (opts: { queryFn: () => Promise<unknown> }) => {
    queryState.capturedQueryFn = opts.queryFn;
    return {
      data: queryState.data,
      isLoading: queryState.isLoading,
      isError: queryState.isError,
      error: queryState.error,
      refetch: mockRefetch,
      isRefetching: queryState.isRefetching,
    };
  },
}));

vi.mock("expo-router", () => ({
  useFocusEffect: (fn: () => void) => fn(),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  Image: "Image",
  Modal: "Modal",
  Pressable: "Pressable",
  StyleSheet: { create: <T,>(styles: T) => styles },
  Text: "Text",
  View: "View",
}));

vi.mock("../../src/components/ApiServerModal", () => ({ ApiServerModal: "ApiServerModal" }));
vi.mock("../../src/components/WeResumeButtons", () => ({
  PlatformMark: "PlatformMark",
  SecondaryButton: "SecondaryButton",
}));
vi.mock("../../src/components/WeResumeCard", () => ({ WeResumeCard: "WeResumeCard", WeResumeEyebrow: "WeResumeEyebrow" }));
vi.mock("../../src/components/WeResumeScreen", () => ({
  WeResumeScreen: (props: { onRefresh?: () => void }) => {
    if (props?.onRefresh) {
      capturedProps.onRefresh = props.onRefresh;
    }
    return "WeResumeScreen";
  },
}));
vi.mock("../../src/theme/tokens", () => ({
  weResumeColors: { accent: "#000", surface: "#fff", textPrimary: "#000", textSecondary: "#666" },
  weResumeFonts: { regular: "Poppins", medium: "Poppins", semiBold: "Poppins", bold: "Poppins" },
  weResumeRadii: { card: 16, buttonSecondary: 12 },
}));
vi.mock("../../src/services/apiClient", () => ({
  weResumeApi: {
    getDashboard: mockGetDashboard,
    syncAllAccounts: mockSyncAllAccounts,
  },
}));

import HomeDashboardScreen from "../../app/(tabs)/index";

const mobileRoot = path.resolve(__dirname, "../..");

function collectText(node: any): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(collectText);
  if (typeof node === "object" && node.props) {
    return collectText(node.props.children);
  }
  return [];
}

describe("Stage 8C-1 Phase J2-B — Home Startup & Pull-to-Refresh Sync Isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryState.isLoading = false;
    queryState.isError = false;
    queryState.error = null;
    queryState.isRefetching = false;
    queryState.capturedQueryFn = null;
    capturedProps.onRefresh = null;
    queryState.data = {
      greeting: { firstName: "Shivendra", fullName: "Shivendra Singh", avatarUrl: null },
      targetRole: "Frontend Developer",
      readiness: {
        totalScore: 64,
        summary: "Good momentum",
        dimensions: [],
        missingEvidence: [],
        disclaimer: "Based on verified evidence",
      },
      snapshot: {
        githubRepositories: 45,
        githubRepositoriesAvailable: true,
        githubRepositoriesSource: "synced_repositories",
        githubRepositoriesFreshness: "stale",
        codingProblemsLabel: "LEETCODE",
        codingProblemsSolved: 41,
        codingProblemsAvailable: true,
        projectsCount: 12,
      },
      connectedAccounts: [
        {
          id: "li-1",
          provider: "linkedin",
          status: "connected",
          syncState: "disconnected",
          lastSyncedAt: "2026-12-07T20:21:24.626Z",
        },
        {
          id: "gh-1",
          provider: "github",
          status: "connected",
          syncState: "up_to_date",
          lastSyncedAt: "2026-12-14T16:45:08.391Z",
        },
        {
          id: "lc-1",
          provider: "leetcode",
          status: "connected",
          syncState: "disconnected",
          lastSyncedAt: "2026-12-04T08:10:50.836Z",
        },
      ],
      nextBestAction: {
        title: "Review roadmap",
        description: "Check gaps",
        route: "/insights",
        ctaLabel: "View",
      },
    };
  });

  it("never calls syncAllAccounts on cold startup, stale LinkedIn/GitHub timestamps, or repeated renders", async () => {
    HomeDashboardScreen();
    HomeDashboardScreen();
    HomeDashboardScreen();

    expect(mockSyncAllAccounts).not.toHaveBeenCalled();

    // Even when GitHub is in needs_attention / permission_required, no sync is invoked
    queryState.data!.connectedAccounts[1] = {
      id: "gh-1",
      provider: "github",
      status: "needs_attention",
      syncState: "permission_required",
      lastSyncedAt: "2026-12-14T16:45:08.391Z",
    };
    HomeDashboardScreen();
    expect(mockSyncAllAccounts).not.toHaveBeenCalled();
  });

  it("executes dashboard-only refresh on pull-to-refresh and keeps cached metrics visible on API failure", async () => {
    const rendered: any = HomeDashboardScreen();
    expect(rendered.props.onRefresh).toBeTypeOf("function");

    // Trigger rapid duplicate pull-to-refresh calls -> only 1 refetch and 0 syncAllAccounts
    let releaseRefetch!: () => void;
    mockRefetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseRefetch = () => resolve({});
        }),
    );
    rendered.props.onRefresh();
    rendered.props.onRefresh();
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(mockSyncAllAccounts).not.toHaveBeenCalled();
    releaseRefetch();

    // Dashboard queryFn guards cached primary metrics against degraded fallback
    mockGetQueryData.mockReturnValue(queryState.data);
    mockGetDashboard.mockResolvedValueOnce({
      ...queryState.data,
      _dataSource: "supabase_fallback",
      snapshot: {
        githubRepositories: 34,
        githubRepositoriesAvailable: true,
        githubRepositoriesSource: "cached_coding_stats",
        githubRepositoriesFreshness: "stale",
        codingProblemsLabel: "CODING",
        codingProblemsSolved: null,
        codingProblemsAvailable: false,
        projectsCount: 0,
      },
    });
    const resolved = (await queryState.capturedQueryFn!()) as Record<string, any>;
    expect(resolved.snapshot.githubRepositories).toBe(45);
    expect(resolved.snapshot.codingProblemsSolved).toBe(41);

    // When a subsequent API refresh errors while cached data exists, cached view stays rendered
    queryState.isError = true;
    queryState.error = new Error("Request timed out");
    const renderedWhileError: any = HomeDashboardScreen();
    const texts = collectText(renderedWhileError);
    expect(texts.join(" ")).toContain("Showing your last verified dashboard snapshot");
    expect(texts.join(" ")).not.toContain("Unable to load dashboard");
    expect(mockSyncAllAccounts).not.toHaveBeenCalled();
  });

  it("preserves explicit user-initiated sync action inside Integrations", () => {
    const integrationsSrc = fs.readFileSync(path.join(mobileRoot, "app/integrations.tsx"), "utf8");
    expect(integrationsSrc).toContain("async function handleSyncAll()");
    expect(integrationsSrc).toContain("await weResumeApi.syncAllAccounts()");
    expect(integrationsSrc).toContain("Sync all connected live profiles");
  });
});
