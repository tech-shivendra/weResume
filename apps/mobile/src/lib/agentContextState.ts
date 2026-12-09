export interface AiContextQueryData {
  indexedNodesCount?: number | null;
  snapshot?: Record<string, any> | null;
}

export interface AiProfileQueryData {
  preferences?: {
    targetRole?: string | null;
    experienceLevel?: string | null;
  } | null;
  careerProfile?: {
    readinessScore?: number | null;
  } | null;
  skills?: Array<unknown> | null;
  projects?: Array<unknown> | null;
  connectedAccounts?: Array<Record<string, any>> | null;
}

export type AiKnowledgeCardState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      contextLine: string;
      metricsLine: string;
      isIndexingNodes: boolean;
    };

export interface ResolveAiKnowledgeCardStateInput {
  profileLoading: boolean;
  profileError: boolean;
  aiContextLoading: boolean;
  aiContextError: boolean;
  profileData?: AiProfileQueryData | null;
  aiContextData?: AiContextQueryData | null;
  errorMessage?: string | null;
}

/**
 * Prevents rendering misleading `0 skills · 0 projects · Readiness 0/100`
 * placeholders before initial profile/context data has loaded or when failed.
 */
export function resolveAiKnowledgeCardState({
  profileLoading,
  profileError,
  aiContextLoading,
  aiContextError,
  profileData,
  aiContextData,
  errorMessage,
}: ResolveAiKnowledgeCardStateInput): AiKnowledgeCardState {
  if (!profileData && (profileLoading || aiContextLoading)) {
    return { status: "loading" };
  }

  if (!profileData && (profileError || aiContextError)) {
    return {
      status: "error",
      message: errorMessage || "Could not load your career knowledge base. Tap retry.",
    };
  }

  if (!profileData) {
    return { status: "loading" };
  }

  const targetRole = profileData.preferences?.targetRole || "Target role";
  const experienceLevel = profileData.preferences?.experienceLevel || "Profile";
  const connectedList = (profileData.connectedAccounts ?? [])
    .filter((a) => a.status === "connected" && typeof a.provider === "string")
    .map((a) => String(a.provider));

  const contextLine = `${targetRole} · ${experienceLevel} · ${
    connectedList.length > 0 ? `${connectedList.join(", ")} connected` : "No external sync yet"
  }`;

  const skillsCount = profileData.skills?.length ?? 0;
  const projectsCount = profileData.projects?.length ?? 0;

  let trailingSummary: string;
  let isIndexingNodes = false;
  if (aiContextData && typeof aiContextData.indexedNodesCount === "number") {
    trailingSummary = `${aiContextData.indexedNodesCount} indexed knowledge nodes`;
  } else if (aiContextLoading && !aiContextError) {
    trailingSummary = "Loading knowledge index…";
    isIndexingNodes = true;
  } else if (typeof profileData.careerProfile?.readinessScore === "number") {
    trailingSummary = `Readiness ${profileData.careerProfile.readinessScore}/100`;
  } else {
    trailingSummary = "Knowledge index unavailable";
  }

  return {
    status: "ready",
    contextLine,
    metricsLine: `${skillsCount} skills · ${projectsCount} projects · ${trailingSummary}`,
    isIndexingNodes,
  };
}
