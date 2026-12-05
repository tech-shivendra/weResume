import type { PlatformProvider, ProvenanceType, SkillLevel } from "@nova/shared";
import type { ConnectedAccountRecord } from "../db/types.js";

export interface PlatformDescriptor {
  provider: PlatformProvider;
  displayName: string;
  shortCode: string;
  badgeColor: string;
  badgeTextColor: string;
  authMode: "oauth" | "public_handle" | "profile_url" | "manual_verified";
  supportsLiveSync: boolean;
  dataRequestedSummary: string;
  permissionNotice: string;
  inputPlaceholder: string;
}

export interface NormalizedSyncBundle {
  headline?: string;
  summary?: string;
  projects: Array<{
    externalId: string;
    fullName?: string;
    title: string;
    description: string;
    techStack: string[];
    repoUrl: string | null;
    liveUrl: string | null;
    stars: number;
    visibility?: "public" | "private";
    provenance: ProvenanceType;
    sourceUrl: string;
  }>;
  skills: Array<{
    name: string;
    level: SkillLevel;
    evidenceCount: number;
    provenance: ProvenanceType;
    sourceUrl: string;
  }>;
  codingStats?: {
    handle: string;
    metrics: Record<string, unknown>;
    sourceUrl: string;
  };
  achievements: Array<{
    title: string;
    issuerOrEvent: string | null;
    type: "certification" | "achievement" | "competition";
    awardedAt: string | null;
    credentialUrl: string | null;
    provenance: ProvenanceType;
    sourceUrl: string;
  }>;
}

export interface ConnectInitInput {
  userId: string;
  handleOrUrl?: string;
  authMode?: "oauth" | "public_handle" | "profile_url" | "manual_verified";
  includePrivateRepos?: boolean;
  manualStats?: Record<string, unknown>;
  redirectTo?: string;
}

export interface ConnectInitResult {
  requiresRedirect: boolean;
  authorizationUrl?: string;
  account: ConnectedAccountRecord;
  triggerImmediateSync: boolean;
}

export interface PlatformConnector {
  readonly descriptor: PlatformDescriptor;
  connect(input: ConnectInitInput): Promise<ConnectInitResult>;
  authorize(params: {
    code: string;
    state: string;
    codeVerifier: string;
    nonce?: string | null;
    userId: string;
  }): Promise<ConnectedAccountRecord>;
  fetchProfile(account: ConnectedAccountRecord, accessToken?: string): Promise<Record<string, unknown>>;
  fetchActivities(account: ConnectedAccountRecord, accessToken?: string): Promise<Record<string, unknown>>;
  normalizeData(
    account: ConnectedAccountRecord,
    rawProfile: Record<string, unknown>,
    rawActivities: Record<string, unknown>,
  ): Promise<NormalizedSyncBundle>;
  sync(account: ConnectedAccountRecord): Promise<{ bundle: NormalizedSyncBundle; recordsCount: number }>;
  disconnect(account: ConnectedAccountRecord): Promise<void>;
  getConnectionStatus(account: ConnectedAccountRecord | null): string;
}

export const PLATFORM_DESCRIPTORS: Record<PlatformProvider, PlatformDescriptor> = {
  github: {
    provider: "github",
    displayName: "GitHub",
    shortCode: "GH",
    badgeColor: "#24292f",
    badgeTextColor: "#ffffff",
    authMode: "oauth",
    supportsLiveSync: true,
    dataRequestedSummary: "Public profile, repositories, primary languages, stars, and project links.",
    permissionNotice: "Uses official GitHub OAuth (read:user). weResume never writes to your repositories.",
    inputPlaceholder: "OAuth authorization",
  },
  linkedin: {
    provider: "linkedin",
    displayName: "LinkedIn",
    shortCode: "in",
    badgeColor: "#0a66c2",
    badgeTextColor: "#ffffff",
    authMode: "oauth",
    supportsLiveSync: true,
    dataRequestedSummary: "Authorized OpenID identity (name, email, avatar) plus optional profile URL.",
    permissionNotice:
      "LinkedIn sign-in and full profile data are separate. Additional experience requires manual confirmation or export.",
    inputPlaceholder: "https://linkedin.com/in/your-handle",
  },
  leetcode: {
    provider: "leetcode",
    displayName: "LeetCode",
    shortCode: "LC",
    badgeColor: "#f5a623",
    badgeTextColor: "#2a2630",
    authMode: "profile_url",
    supportsLiveSync: false,
    dataRequestedSummary: "Profile URL and user-confirmed solved counts / contest rating (no scraping).",
    permissionNotice:
      "LeetCode has no public third-party OAuth API. Enter your profile URL and confirmed stats without scraping.",
    inputPlaceholder: "https://leetcode.com/u/your-username",
  },
  codeforces: {
    provider: "codeforces",
    displayName: "Codeforces",
    shortCode: "CF",
    badgeColor: "#1f3b73",
    badgeTextColor: "#ffffff",
    authMode: "public_handle",
    supportsLiveSync: true,
    dataRequestedSummary: "Handle, rating, max rank, contest participation, and accepted problem statistics.",
    permissionNotice: "Uses the official public Codeforces REST API. Only public handle metrics are imported.",
    inputPlaceholder: "Your Codeforces handle (e.g. tourist)",
  },
  codechef: {
    provider: "codechef",
    displayName: "CodeChef",
    shortCode: "CC",
    badgeColor: "#6b4636",
    badgeTextColor: "#ffffff",
    authMode: "profile_url",
    supportsLiveSync: false,
    dataRequestedSummary: "Profile URL and user-confirmed rating, stars, and contest participation.",
    permissionNotice: "No unrestricted public OAuth API exists. weResume stores your verified link and user-entered stats.",
    inputPlaceholder: "https://www.codechef.com/users/your-handle",
  },
  geeksforgeeks: {
    provider: "geeksforgeeks",
    displayName: "GeeksforGeeks",
    shortCode: "GFG",
    badgeColor: "#2f8d46",
    badgeTextColor: "#ffffff",
    authMode: "profile_url",
    supportsLiveSync: false,
    dataRequestedSummary: "Profile URL and user-confirmed coding score / solved problem counts.",
    permissionNotice: "No official third-party OAuth API is available. weResume never scrapes GFG profiles.",
    inputPlaceholder: "https://www.geeksforgeeks.org/user/your-handle",
  },
  hackerrank: {
    provider: "hackerrank",
    displayName: "HackerRank",
    shortCode: "HR",
    badgeColor: "#1ba94c",
    badgeTextColor: "#ffffff",
    authMode: "profile_url",
    supportsLiveSync: false,
    dataRequestedSummary: "Profile URL, earned badges, skills, and certificate verification links.",
    permissionNotice: "No unrestricted public OAuth API is available. Add your profile URL and certificate links.",
    inputPlaceholder: "https://www.hackerrank.com/profile/your-handle",
  },
  unstop: {
    provider: "unstop",
    displayName: "Unstop",
    shortCode: "U",
    badgeColor: "#5b55d6",
    badgeTextColor: "#ffffff",
    authMode: "profile_url",
    supportsLiveSync: false,
    dataRequestedSummary: "Profile URL, competition participation, and verified achievement entries.",
    permissionNotice: "No official third-party OAuth API is available. Add your Unstop profile URL and achievements.",
    inputPlaceholder: "https://unstop.com/u/your-handle",
  },
};
