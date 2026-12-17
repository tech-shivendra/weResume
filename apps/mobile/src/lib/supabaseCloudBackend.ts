import {
  classifySkillGaps,
  computeCareerReadiness,
  computeJobMatchScore,
  evaluateAtsHeuristic,
  resumeContentToPlainText,
  summarizeCodingProblemMetrics,
  summarizeDashboardSnapshot,
  type ResumeContent,
  type ScoringProfileInput,
} from "@nova/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildResolvedResumeVersionContent,
  buildUpdatedAiContextSnapshot,
  createBackendRequiredError,
  createCapabilityError,
  lookupStandaloneEndpointCapability,
  mapSupabaseError,
} from "./cloudCapabilities";
import { getMobileSupabaseClient, mapSupabaseProfileRow, resolveAuthedSupabaseContext } from "./supabase";

const DEFAULT_SECTION_ORDER = ["summary", "experience", "projects", "skills", "education", "achievements"];

const PLATFORM_DESCRIPTORS: Record<string, Record<string, unknown>> = {
  github: {
    provider: "github",
    displayName: "GitHub",
    shortCode: "GH",
    badgeColor: "#24292f",
    badgeTextColor: "#ffffff",
    authMode: "oauth",
    supportsLiveSync: true,
    dataRequestedSummary: "Public profile, repositories, primary languages, stars, and project links.",
    permissionNotice: "Uses official GitHub OAuth or public username API. WeResume never writes to your repositories.",
    inputPlaceholder: "GitHub username (e.g. octocat)",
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
    permissionNotice: "LinkedIn sign-in and full profile data are separate. Additional experience requires manual confirmation.",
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
    permissionNotice: "LeetCode has no public third-party OAuth API. Enter your profile URL and confirmed stats.",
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
    permissionNotice: "No unrestricted public OAuth API exists. WeResume stores your verified link and user-entered stats.",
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
    permissionNotice: "No official third-party OAuth API is available. WeResume never scrapes GFG profiles.",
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

const PUBLIC_FEED_TECH_SKILLS = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "Kotlin",
  "Swift",
  "Go",
  "Rust",
  "React",
  "React Native",
  "Next.js",
  "Node.js",
  "PostgreSQL",
  "SQL",
  "GraphQL",
  "Docker",
  "Kubernetes",
  "AWS",
  "Git",
  "Android",
  "iOS",
  "Figma",
];

function stripJobHtml(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) =>
      ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " }[m] ?? " "),
    )
    .replace(/<\/(p|div|li|h[1-6]|br)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000);
}

function extractJobSkills(title: string, description: string, tags: string[] = []): string[] {
  const found = new Set<string>();
  for (const t of tags) {
    const clean = t.trim();
    if (clean.length >= 2 && clean.length <= 40) found.add(clean);
  }
  const text = `${title} ${description}`;
  for (const skill of PUBLIC_FEED_TECH_SKILLS) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(text)) {
      found.add(skill);
    }
  }
  return found.size > 0 ? [...found].slice(0, 12) : ["Software Engineering"];
}

const publicLiveJobsCache = {
  fetchedAt: 0,
  jobs: [] as Array<Record<string, any>>,
  providers: [] as Array<{ provider: string; ok: boolean; fetchedCount: number; error: string | null }>,
};

async function fetchPublicLiveJobsFallback(force = false) {
  if (!force && publicLiveJobsCache.jobs.length > 0 && Date.now() - publicLiveJobsCache.fetchedAt < 10 * 60 * 1000) {
    return publicLiveJobsCache;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const providers: Array<{ provider: string; ok: boolean; fetchedCount: number; error: string | null }> = [];
  const collected: Array<Record<string, any>> = [];

  try {
    const [remotiveRes, ghFigmaRes, ghVercelRes, leverPlaidRes] = await Promise.allSettled([
      fetch("https://remotive.com/api/remote-jobs?category=software-dev&limit=30", {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      }),
      fetch("https://boards-api.greenhouse.io/v1/boards/figma/jobs?content=true", {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      }),
      fetch("https://boards-api.greenhouse.io/v1/boards/vercel/jobs?content=true", {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      }),
      fetch("https://api.lever.co/v0/postings/includedhealth?mode=json", {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      }),
    ]);

    if (remotiveRes.status === "fulfilled" && remotiveRes.value.ok) {
      const payload = (await remotiveRes.value.json()) as { jobs?: Array<Record<string, any>> };
      const rows = (payload.jobs ?? []).slice(0, 25);
      for (const r of rows) {
        if (!r.id || !r.title || !r.url) continue;
        const desc = stripJobHtml(r.description) || String(r.title);
        const empRaw = String(r.job_type ?? "").toLowerCase();
        collected.push({
          id: `remotive-${String(r.id)}`,
          externalId: `remotive-${String(r.id)}`,
          userId: null,
          sourceType: "authorized_api",
          source: "remotive",
          title: String(r.title),
          company: String(r.company_name ?? "Remote Employer"),
          location: String(r.candidate_required_location ?? "Remote"),
          remoteType: "remote",
          workMode: "remote",
          employmentType: empRaw.includes("intern")
            ? "internship"
            : empRaw.includes("part")
              ? "part_time"
              : empRaw.includes("contract")
                ? "contract"
                : "full_time",
          requiredSkills: extractJobSkills(String(r.title), desc, Array.isArray(r.tags) ? r.tags : []),
          description: desc,
          salaryMin: null,
          salaryMax: null,
          currency: null,
          postedAt: String(r.publication_date ?? new Date().toISOString()),
          sourceUrl: String(r.url),
          applyUrl: String(r.url),
          isVerified: true,
          createdAt: String(r.publication_date ?? new Date().toISOString()),
        });
      }
      providers.push({ provider: "remotive", ok: true, fetchedCount: rows.length, error: null });
    } else {
      providers.push({
        provider: "remotive",
        ok: false,
        fetchedCount: 0,
        error: remotiveRes.status === "rejected" ? String(remotiveRes.reason) : `HTTP ${remotiveRes.value.status}`,
      });
    }

    let ghCount = 0;
    for (const [boardName, res] of [
      ["Figma", ghFigmaRes],
      ["Vercel", ghVercelRes],
    ] as const) {
      if (res.status === "fulfilled" && res.value.ok) {
        const data = (await res.value.json()) as { jobs?: Array<Record<string, any>> };
        const items = (data.jobs ?? [])
          .filter((j) => /\b(engineer|developer|software|frontend|backend|mobile|intern|data|ai|ml)\b/i.test(String(j.title ?? "")))
          .slice(0, 10);
        for (const item of items) {
          if (!item.id || !item.title || !item.absolute_url) continue;
          const desc = stripJobHtml(item.content) || String(item.title);
          const loc = String(item.location?.name ?? "See listing");
          const isRemote = /\bremote\b/i.test(`${loc} ${item.title}`);
          const empType = /\bintern/i.test(String(item.title)) ? "internship" : "full_time";
          collected.push({
            id: `gh-${boardName.toLowerCase()}-${String(item.id)}`,
            externalId: `gh-${boardName.toLowerCase()}-${String(item.id)}`,
            userId: null,
            sourceType: "authorized_api",
            source: "greenhouse",
            title: String(item.title),
            company: boardName,
            location: loc,
            remoteType: isRemote ? "remote" : "hybrid",
            workMode: isRemote ? "remote" : "hybrid",
            employmentType: empType,
            requiredSkills: extractJobSkills(String(item.title), desc),
            description: desc,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            postedAt: String(item.first_published ?? item.updated_at ?? new Date().toISOString()),
            sourceUrl: String(item.absolute_url),
            applyUrl: String(item.absolute_url),
            isVerified: true,
            createdAt: String(item.updated_at ?? new Date().toISOString()),
          });
          ghCount += 1;
        }
      }
    }
    providers.push({ provider: "greenhouse", ok: ghCount > 0, fetchedCount: ghCount, error: ghCount > 0 ? null : "Unavailable" });

    let leverCount = 0;
    if (leverPlaidRes.status === "fulfilled" && leverPlaidRes.value.ok) {
      const items = (await leverPlaidRes.value.json()) as Array<Record<string, any>>;
      if (Array.isArray(items)) {
        for (const item of items.slice(0, 10)) {
          const url = item.applyUrl || item.hostedUrl;
          if (!item.id || !item.text || !url) continue;
          const desc = stripJobHtml(item.descriptionPlain || item.description) || String(item.text);
          const loc = String(item.categories?.location ?? "See listing");
          const isRemote = /\bremote\b/i.test(`${loc} ${item.workplaceType ?? ""}`);
          collected.push({
            id: `lever-includedhealth-${String(item.id)}`,
            externalId: `lever-includedhealth-${String(item.id)}`,
            userId: null,
            sourceType: "authorized_api",
            source: "lever",
            title: String(item.text),
            company: "Included Health",
            location: loc,
            remoteType: isRemote ? "remote" : "hybrid",
            workMode: isRemote ? "remote" : "hybrid",
            employmentType: /\bintern/i.test(String(item.text)) ? "internship" : "full_time",
            requiredSkills: extractJobSkills(String(item.text), desc),
            description: desc,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            postedAt: item.createdAt ? new Date(Number(item.createdAt)).toISOString() : new Date().toISOString(),
            sourceUrl: String(url),
            applyUrl: String(url),
            isVerified: true,
            createdAt: new Date().toISOString(),
          });
          leverCount += 1;
        }
      }
    }
    providers.push({ provider: "lever", ok: leverCount > 0, fetchedCount: leverCount, error: leverCount > 0 ? null : "Unavailable" });
  } finally {
    clearTimeout(timeout);
  }

  publicLiveJobsCache.fetchedAt = Date.now();
  publicLiveJobsCache.jobs = collected;
  publicLiveJobsCache.providers = providers;
  return publicLiveJobsCache;
}

function mapPrefs(row: Record<string, any> | null) {
  return {
    targetRole: row?.target_role ?? "Frontend Developer",
    customRole: row?.custom_role ?? null,
    experienceLevel: row?.experience_level ?? "Student / Fresher",
    customExperience: row?.custom_experience ?? null,
    country: row?.country ?? "India",
    preferredCity: row?.preferred_city ?? null,
    workMode: row?.work_mode ?? "remote",
    employmentType: row?.employment_type ?? null,
  };
}

function mapAccount(row: Record<string, any>) {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider,
    externalUserId: row.external_user_id,
    usernameOrUrl: row.username_or_url,
    authMode: row.auth_mode,
    status: row.status,
    syncState: row.sync_state ?? (row.status === "connected" ? "connected" : "disconnected"),
    scopes: row.scopes ?? [],
    metadata: row.metadata ?? {},
    lastSyncedAt: row.last_synced_at,
    lastError: row.last_error,
  };
}

function mapProject(row: Record<string, any>) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    techStack: row.tech_stack ?? [],
    repoUrl: row.repo_url,
    liveUrl: row.live_url,
    stars: row.stars ?? 0,
    provenance: row.provenance ?? "user",
  };
}

function mapExperience(row: Record<string, any>) {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    location: row.location,
    startDate: row.start_date,
    endDate: row.end_date,
    isCurrent: row.is_current,
    description: row.description,
    provenance: row.provenance ?? "user",
  };
}

function mapEducation(row: Record<string, any>) {
  return {
    id: row.id,
    institution: row.institution,
    degree: row.degree,
    fieldOfStudy: row.field_of_study,
    startYear: row.start_year,
    endYear: row.end_year,
    grade: row.grade,
  };
}

async function fetchUnifiedBundle(client: SupabaseClient, userId: string, email: string | null) {
  const [
    profileRes,
    prefsRes,
    careerRes,
    expRes,
    eduRes,
    skillsRes,
    projRes,
    statsRes,
    achRes,
    evRes,
    accRes,
    resumesRes,
    versionsRes,
    githubReposRes,
  ] = await Promise.all([
    client.from("profiles").select("*").eq("id", userId).maybeSingle(),
    client.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
    client.from("career_profiles").select("*").eq("user_id", userId).maybeSingle(),
    client.from("experiences").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    client.from("education").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    client.from("user_skills").select("*, skills(name, category)").eq("user_id", userId),
    client.from("projects").select("*").eq("user_id", userId).order("stars", { ascending: false }),
    client.from("coding_stats").select("*").eq("user_id", userId),
    client.from("achievements").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    client.from("evidence_sources").select("*").eq("user_id", userId).order("collected_at", { ascending: false }),
    client.from("connected_accounts").select("*").eq("user_id", userId),
    client.from("resumes").select("*").eq("user_id", userId).order("updated_at", { ascending: false }),
    client.from("resume_versions").select("*").eq("user_id", userId).order("version_number", { ascending: false }),
    client
      .from("github_repositories")
      .select("id, visibility, user_approved, included_in_profile, stars")
      .eq("user_id", userId),
  ]);

  const queryErrors = [
    profileRes.error,
    prefsRes.error,
    careerRes.error,
    expRes.error,
    eduRes.error,
    skillsRes.error,
    projRes.error,
    statsRes.error,
    achRes.error,
    evRes.error,
    accRes.error,
    resumesRes.error,
    versionsRes.error,
    githubReposRes.error,
  ].filter(Boolean);
  if (queryErrors.length > 0) {
    throw mapSupabaseError(
      queryErrors[0],
      "Dashboard fallback is incomplete because one or more cloud sources failed to load.",
    );
  }

  const profile = profileRes.data
    ? mapSupabaseProfileRow(profileRes.data, email)
    : {
        id: userId,
        fullName: null,
        email,
        avatarUrl: null,
        headline: null,
        onboardingStep: 1,
        onboardingCompletedAt: null,
      };
  const preferences = mapPrefs(prefsRes.data);
  const experiences = (expRes.data ?? []).map(mapExperience);
  const education = (eduRes.data ?? []).map(mapEducation);
  const projects = (projRes.data ?? []).map(mapProject);
  const skills = (skillsRes.data ?? []).map((row: Record<string, any>) => ({
    id: row.id,
    skillId: row.skill_id,
    name: row.skills?.name ?? "Skill",
    level: row.level,
    evidenceCount: row.evidence_count ?? 0,
    provenance: row.provenance ?? "user",
  }));
  const codingStats = (statsRes.data ?? []).map((row: Record<string, any>) => ({
    id: row.id,
    provider: row.provider,
    handle: row.handle,
    metrics: row.metrics ?? {},
    fetchedAt: row.fetched_at,
  }));
  const accounts = (accRes.data ?? []).map(mapAccount);
  const resumes = resumesRes.data ?? [];
  const versions = versionsRes.data ?? [];
  const hasApprovedResume = versions.some((v: Record<string, any>) => v.approval_state === "approved");

  const effectiveRole =
    preferences.targetRole === "Custom role" && preferences.customRole
      ? String(preferences.customRole)
      : String(preferences.targetRole);

  const codingSolvedCount = summarizeCodingProblemMetrics(codingStats).totalSolved;

  const scoringInput: ScoringProfileInput = {
    targetRole: effectiveRole,
    headline: profile.headline ?? null,
    summary: careerRes.data?.summary ?? null,
    fullName: profile.fullName ?? null,
    country: String(preferences.country || "India"),
    skills: skills.map((s) => ({ name: s.name, level: s.level, evidenceCount: s.evidenceCount })),
    projects: projects.map((p) => ({
      title: p.title,
      description: p.description,
      techStack: p.techStack,
      repoUrl: p.repoUrl,
      liveUrl: p.liveUrl,
    })),
    experiences: experiences.map((e) => ({ title: e.title, company: e.company, description: e.description })),
    educationCount: education.length,
    connectedProvidersCount: accounts.filter((a) => a.status === "connected").length,
    codingSolvedCount,
    hasApprovedResume,
  };

  const readiness = computeCareerReadiness(scoringInput);

  await client
    .from("career_profiles")
    .upsert(
      {
        user_id: userId,
        summary: careerRes.data?.summary ?? null,
        readiness_score: readiness.totalScore,
        readiness_breakdown: readiness,
        last_computed_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

  const githubRepositories = (githubReposRes.data ?? []).map((row: Record<string, any>) => ({
    id: row.id,
    visibility: row.visibility,
    userApproved: Boolean(row.user_approved),
    includedInProfile: row.included_in_profile ?? true,
    stars: row.stars ?? 0,
  }));

  return {
    profile,
    preferences,
    careerProfile: {
      id: careerRes.data?.id ?? userId,
      summary: careerRes.data?.summary ?? null,
      readinessScore: readiness.totalScore,
      readinessBreakdown: readiness,
      lastComputedAt: new Date().toISOString(),
    },
    experiences,
    education,
    skills,
    projects,
    codingStats,
    githubRepositories,
    achievements: (achRes.data ?? []).map((a: Record<string, any>) => ({
      id: a.id,
      title: a.title,
      issuerOrEvent: a.issuer_or_event,
      type: a.type,
      awardedAt: a.awarded_at,
      credentialUrl: a.credential_url,
      provenance: a.provenance,
    })),
    evidenceSources: (evRes.data ?? []).map((ev: Record<string, any>) => ({
      id: ev.id,
      entityType: ev.entity_type,
      entityId: ev.entity_id,
      provider: ev.provider,
      sourceUrl: ev.source_url,
      confidenceStatus: ev.confidence_status,
      collectedAt: ev.collected_at,
    })),
    connectedAccounts: accounts,
    resumes,
    versions,
    scoringInput,
    readiness,
  };
}

async function upsertCanonicalSkill(
  client: SupabaseClient,
  userId: string,
  skillName: string,
  level: string,
  provenance: string,
  evidenceCount: number,
) {
  const clean = skillName.trim();
  const { data: allSkills } = await client.from("skills").select("id, name, aliases");
  const lower = clean.toLowerCase();
  const matched = (allSkills ?? []).find(
    (s: Record<string, any>) =>
      String(s.name).toLowerCase() === lower ||
      (Array.isArray(s.aliases) && s.aliases.some((a: string) => a.toLowerCase() === lower)),
  );

  if (!matched) {
    throw new Error(`Unsupported skill "${clean}" while offline from API server. Try a standard skill like TypeScript, React, Python, SQL, or Docker.`);
  }

  const { data, error } = await client
    .from("user_skills")
    .upsert(
      {
        user_id: userId,
        skill_id: matched.id,
        level,
        evidence_count: evidenceCount,
        provenance,
        user_approved: true,
      },
      { onConflict: "user_id,skill_id" },
    )
    .select("*, skills(name)")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not save skill.");
  return {
    id: data.id,
    name: data.skills?.name ?? matched.name,
    level: data.level,
    evidenceCount: data.evidence_count,
    provenance: data.provenance,
  };
}

const PROFILE_URL_TEMPLATES: Record<string, (handle: string) => string> = {
  leetcode: (h) => `https://leetcode.com/u/${h}`,
  codechef: (h) => `https://www.codechef.com/users/${h}`,
  geeksforgeeks: (h) => `https://www.geeksforgeeks.org/user/${h}`,
  hackerrank: (h) => `https://www.hackerrank.com/profile/${h}`,
  unstop: (h) => `https://unstop.com/u/${h}`,
};

function normalizeProviderUrl(provider: string, rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const tpl = PROFILE_URL_TEMPLATES[provider];
  if (tpl && /^[A-Za-z0-9_.-]{2,48}$/.test(trimmed)) {
    return tpl(trimmed);
  }
  return trimmed;
}

function mapTagToCanonicalSkill(tag: string): string | null {
  const t = tag.toLowerCase();
  if (t.includes("dp") || t.includes("dynamic")) return "Algorithms";
  if (t.includes("graph") || t.includes("tree") || t.includes("binary search") || t.includes("greedy")) {
    return "Algorithms";
  }
  if (t.includes("data structures") || t.includes("dsu") || t.includes("segment")) return "Data Structures";
  return null;
}

async function syncPublicGitHub(client: SupabaseClient, userId: string, username: string) {
  const handle = username.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\/.*$/, "").trim();
  if (!handle) throw new Error("Enter your GitHub username (e.g. octocat).");

  const [userRes, reposRes] = await Promise.all([
    fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`, {
      headers: { Accept: "application/vnd.github+json" },
    }),
    fetch(`https://api.github.com/users/${encodeURIComponent(handle)}/repos?sort=updated&per_page=30&type=owner`, {
      headers: { Accept: "application/vnd.github+json" },
    }),
  ]);
  if (!userRes.ok) throw new Error(`GitHub user "${handle}" not found (${userRes.status}).`);
  const ghUser = (await userRes.json()) as Record<string, any>;
  const rawRepos = reposRes.ok ? ((await reposRes.json()) as Array<Record<string, any>>) : [];
  const repos = rawRepos.filter((repo) => !repo.fork);
  const totalStars = repos.reduce((sum, r) => sum + Number(r.stargazers_count ?? 0), 0);
  const profileUrl = String(ghUser.html_url ?? `https://github.com/${handle}`);

  const { data: acc, error: accErr } = await client
    .from("connected_accounts")
    .upsert(
      {
        user_id: userId,
        provider: "github",
        external_user_id: String(ghUser.id ?? handle),
        username_or_url: ghUser.login ?? handle,
        auth_mode: "public_handle",
        status: "connected",
        scopes: ["public_api"],
        metadata: {
          profileUrl,
          publicRepos: ghUser.public_repos ?? repos.length,
          followers: ghUser.followers ?? 0,
          totalStars,
        },
        last_synced_at: new Date().toISOString(),
        last_error: null,
      },
      { onConflict: "user_id,provider" },
    )
    .select("*")
    .single();
  if (accErr || !acc) throw new Error(accErr?.message || "Could not store GitHub connection.");

  if (typeof ghUser.bio === "string" && ghUser.bio.trim()) {
    const { data: existingProf } = await client.from("profiles").select("headline").eq("id", userId).maybeSingle();
    if (existingProf && !existingProf.headline) {
      await client.from("profiles").update({ headline: ghUser.bio.trim().slice(0, 160) }).eq("id", userId);
    }
  }

  await client.from("coding_stats").upsert(
    {
      user_id: userId,
      provider: "github",
      handle: ghUser.login ?? handle,
      metrics: {
        publicRepos: ghUser.public_repos ?? repos.length,
        followers: ghUser.followers ?? 0,
        totalStars,
      },
      fetched_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider" },
  );

  const skillCounts = new Map<string, number>();
  for (const r of repos) {
    if (r.language) {
      const lang = String(r.language);
      skillCounts.set(lang, (skillCounts.get(lang) ?? 0) + 1);
    }
    for (const topic of (r.topics as string[] | undefined) ?? []) {
      if (topic && topic.length <= 32) {
        skillCounts.set(topic, (skillCounts.get(topic) ?? 0) + 1);
      }
    }
  }

  for (const [skillName, count] of skillCounts.entries()) {
    const saved = await upsertCanonicalSkill(
      client,
      userId,
      skillName,
      count >= 3 ? "strong" : "developing",
      "provider",
      count,
    ).catch(() => null);
    if (saved) {
      await client
        .from("evidence_sources")
        .insert({
          user_id: userId,
          entity_type: "skill",
          entity_id: saved.id,
          provider: "github",
          external_record_id: `github:${skillName.toLowerCase()}`,
          source_url: profileUrl,
          last_verified_at: new Date().toISOString(),
          confidence_status: "verified",
          user_approved: true,
        })
        .then(() => undefined, () => undefined);
    }
  }

  for (const r of repos.slice(0, 12)) {
    const stack = Array.from(
      new Set([r.language, ...((r.topics as string[] | undefined) ?? []).slice(0, 4)].filter(Boolean).map(String)),
    );
    await client.from("projects").upsert(
      {
        user_id: userId,
        title: String(r.name),
        description: String(r.description || `Public GitHub repository (${r.language || "code"}).`),
        tech_stack: stack,
        repo_url: String(r.html_url),
        live_url: r.homepage && String(r.homepage).startsWith("http") ? String(r.homepage) : null,
        stars: Number(r.stargazers_count ?? 0),
        external_id: `github:repo:${r.id}`,
        provenance: "provider",
        user_approved: true,
      },
      { onConflict: "user_id,external_id" },
    );
  }

  return mapAccount(acc);
}

async function syncPublicCodeforces(client: SupabaseClient, userId: string, handleInput: string) {
  const handle = handleInput.replace(/^https?:\/\/(www\.)?codeforces\.com\/profile\//i, "").replace(/\/.*$/, "").trim();
  if (!handle) throw new Error("Enter your Codeforces handle.");

  const [infoRes, statusRes] = await Promise.all([
    fetch(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}`),
    fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=200`),
  ]);
  const infoJson = (await infoRes.json()) as { status: string; comment?: string; result?: Array<Record<string, any>> };
  if (infoJson.status !== "OK" || !infoJson.result?.[0]) {
    throw new Error(infoJson.comment || `Codeforces handle "${handle}" not found.`);
  }
  const cfUser = infoJson.result[0];
  const statusJson = statusRes.ok
    ? ((await statusRes.json()) as { status: string; result?: Array<Record<string, any>> })
    : { status: "FAILED", result: [] };

  const solvedSet = new Set<string>();
  const skillTagCounts = new Map<string, number>();
  for (const sub of statusJson.result ?? []) {
    if (sub.verdict === "OK" && sub.problem) {
      const key = `${sub.problem.contestId ?? ""}-${sub.problem.index ?? ""}`;
      if (!solvedSet.has(key)) {
        solvedSet.add(key);
        for (const tag of (sub.problem.tags as string[] | undefined) ?? []) {
          const canonical = mapTagToCanonicalSkill(tag);
          if (canonical) {
            skillTagCounts.set(canonical, (skillTagCounts.get(canonical) ?? 0) + 1);
          }
        }
      }
    }
  }
  if (solvedSet.size > 0 && !skillTagCounts.has("Algorithms")) {
    skillTagCounts.set("Algorithms", solvedSet.size);
  }
  if (solvedSet.size > 0 && !skillTagCounts.has("Data Structures")) {
    skillTagCounts.set("Data Structures", solvedSet.size);
  }

  const profileUrl = `https://codeforces.com/profile/${handle}`;
  const { data: acc, error } = await client
    .from("connected_accounts")
    .upsert(
      {
        user_id: userId,
        provider: "codeforces",
        username_or_url: handle,
        auth_mode: "public_handle",
        status: "connected",
        scopes: ["public_api"],
        metadata: { profileUrl, rating: cfUser.rating ?? 0, solvedProblems: solvedSet.size },
        last_synced_at: new Date().toISOString(),
        last_error: null,
      },
      { onConflict: "user_id,provider" },
    )
    .select("*")
    .single();
  if (error || !acc) throw new Error(error?.message || "Could not store Codeforces account.");

  await client.from("coding_stats").upsert(
    {
      user_id: userId,
      provider: "codeforces",
      handle,
      metrics: {
        rating: cfUser.rating ?? null,
        maxRating: cfUser.maxRating ?? null,
        rank: cfUser.rank ?? null,
        solvedProblems: solvedSet.size,
      },
      fetched_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider" },
  );

  for (const [skillName, count] of skillTagCounts.entries()) {
    await upsertCanonicalSkill(
      client,
      userId,
      skillName,
      count >= 15 ? "strong" : "developing",
      "provider",
      count,
    ).catch(() => {});
  }

  return mapAccount(acc);
}

async function syncAllLiveInSupabase(
  client: SupabaseClient,
  userId: string,
  onlyIfStaleMinutes?: number,
): Promise<{ syncedProviders: string[]; accounts: ReturnType<typeof mapAccount>[] }> {
  const { data } = await client.from("connected_accounts").select("*").eq("user_id", userId);
  const existing = data ?? [];
  const staleMs = (onlyIfStaleMinutes ?? 0) * 60 * 1000;
  const nowMs = Date.now();
  const syncedProviders: string[] = [];

  for (const acc of existing) {
    if (acc.status === "disconnected") continue;
    if (acc.provider !== "github" && acc.provider !== "codeforces") continue;
    if (!acc.username_or_url) continue;
    if (staleMs > 0 && acc.last_synced_at) {
      const ageMs = nowMs - new Date(acc.last_synced_at).getTime();
      if (Number.isFinite(ageMs) && ageMs < staleMs) continue;
    }

    try {
      if (acc.provider === "github") {
        await syncPublicGitHub(client, userId, String(acc.username_or_url));
        syncedProviders.push("github");
      } else if (acc.provider === "codeforces") {
        await syncPublicCodeforces(client, userId, String(acc.username_or_url));
        syncedProviders.push("codeforces");
      }
    } catch {
      // Continue syncing remaining providers if one transient request fails
    }
  }

  const { data: refreshed } = await client.from("connected_accounts").select("*").eq("user_id", userId);
  return { syncedProviders, accounts: (refreshed ?? []).map(mapAccount) };
}

export async function handleSupabaseCloudFallback<T>(
  rawPath: string,
  options: RequestInit = {},
): Promise<T> {
  const ctx = await resolveAuthedSupabaseContext();
  if (!ctx) {
    throw createCapabilityError("Unauthorized", "Sign in required to access your cloud workspace.", {
      status: 401,
      code: "UNAUTHORIZED",
    });
  }

  const { client, userId, email } = ctx;
  const method = (options.method ?? "GET").toUpperCase();
  const [pathname = "", queryStr = ""] = rawPath.split("?");
  const query = new URLSearchParams(queryStr);
  let body: Record<string, any> = {};
  if (typeof options.body === "string" && options.body) {
    try {
      body = JSON.parse(options.body) as Record<string, any>;
    } catch {
      throw createCapabilityError("ValidationError", "Invalid JSON request body.", {
        status: 400,
        code: "INVALID_JSON",
      });
    }
  }

  // Enforce explicit BackendRequired taxonomy for privileged/AI/OAuth routes up front.
  const capabilityEntry = lookupStandaloneEndpointCapability(method, pathname);
  if (capabilityEntry && capabilityEntry.standaloneCapability === "BackendRequired") {
    throw createBackendRequiredError(capabilityEntry.endpointLabel, capabilityEntry.reason);
  }

  // /me
  if (pathname === "/me" && method === "GET") {
    const bundle = await fetchUnifiedBundle(client, userId, email);
    return { profile: bundle.profile, preferences: bundle.preferences } as T;
  }

  if (pathname === "/me" && method === "PATCH") {
    const { data, error } = await client
      .from("profiles")
      .upsert(
        {
          id: userId,
          email,
          ...(body.fullName !== undefined ? { full_name: body.fullName } : {}),
          ...(body.headline !== undefined ? { headline: body.headline } : {}),
          ...(body.onboardingStep !== undefined ? { onboarding_step: body.onboardingStep } : {}),
          ...(body.onboardingCompleted ? { onboarding_completed_at: new Date().toISOString() } : {}),
        },
        { onConflict: "id" },
      )
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Could not update profile.");
    return { profile: mapSupabaseProfileRow(data, email) } as T;
  }

  if (pathname === "/me/preferences" && method === "PATCH") {
    const { data, error } = await client
      .from("user_preferences")
      .upsert(
        {
          user_id: userId,
          target_role: body.targetRole,
          custom_role: body.customRole ?? null,
          experience_level: body.experienceLevel,
          custom_experience: body.customExperience ?? null,
          country: body.country ?? "India",
          preferred_city: body.preferredCity ?? null,
          work_mode: body.workMode ?? "remote",
          employment_type: body.employmentType ?? null,
        },
        { onConflict: "user_id" },
      )
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { preferences: mapPrefs(data) } as T;
  }

  // /dashboard
  if (pathname === "/dashboard" && method === "GET") {
    const bundle = await fetchUnifiedBundle(client, userId, email);
    const githubAccount = bundle.connectedAccounts.find((a) => a.provider === "github");
    const snapshot = summarizeDashboardSnapshot({
      codingStats: bundle.codingStats,
      persistedGithubRepoCount: bundle.githubRepositories.length,
      githubAccount,
      projects: bundle.projects,
    });

    const nextBestAction =
      bundle.connectedAccounts.filter((a) => a.status === "connected").length === 0
        ? {
            title: "Connect your GitHub or coding account",
            description: "Import verified repositories and coding evidence to build your readiness score.",
            route: "/integrations",
            ctaLabel: "Connect apps",
          }
        : bundle.resumes.length === 0
          ? {
              title: "Generate your first living resume",
              description: "Turn your verified projects and skills into an ATS-ready resume.",
              route: "/(tabs)/resume",
              ctaLabel: "Build resume",
            }
          : bundle.readiness.missingEvidence.length > 0
            ? {
                title: `Strengthen your ${bundle.scoringInput.targetRole} profile`,
                description: bundle.readiness.missingEvidence[0]!,
                route: "/insights",
                ctaLabel: "View details",
              }
            : {
                title: "Check alignment with a target job",
                description: "Run an ATS resume check against a real job description.",
                route: "/ats",
                ctaLabel: "Run ATS check",
              };

    return {
      greeting: {
        firstName: bundle.profile.fullName?.split(" ")[0] || "there",
        fullName: bundle.profile.fullName ?? null,
        avatarUrl: bundle.profile.avatarUrl ?? null,
      },
      targetRole: bundle.scoringInput.targetRole,
      readiness: bundle.readiness,
      snapshot,
      connectedAccounts: bundle.connectedAccounts,
      nextBestAction,
      _dataSource: "supabase_fallback",
    } as T;
  }

  // /career-profile
  if (pathname === "/career-profile" && method === "GET") {
    const bundle = await fetchUnifiedBundle(client, userId, email);
    return bundle as T;
  }

  if (pathname === "/career-profile" && method === "PATCH") {
    const summary = body.summary === null ? null : typeof body.summary === "string" ? body.summary.trim().slice(0, 2500) : undefined;
    if (summary === undefined) {
      throw createCapabilityError("ValidationError", "Provide a valid summary string or null.", { status: 400 });
    }
    const { data, error } = await client
      .from("career_profiles")
      .upsert({ user_id: userId, summary }, { onConflict: "user_id" })
      .select("*")
      .single();
    if (error || !data) throw mapSupabaseError(error, "Could not update career summary.");
    return { careerProfile: data } as T;
  }

  if (pathname === "/career-profile/projects" && method === "POST") {
    const { data, error } = await client
      .from("projects")
      .insert({
        user_id: userId,
        title: body.title,
        description: body.description ?? "",
        tech_stack: body.techStack ?? [],
        repo_url: body.repoUrl ?? null,
        live_url: body.liveUrl ?? null,
        stars: body.stars ?? 0,
        provenance: "user",
        user_approved: true,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { project: mapProject(data) } as T;
  }

  if (pathname === "/career-profile/experiences" && method === "POST") {
    const { data, error } = await client
      .from("experiences")
      .insert({
        user_id: userId,
        title: body.title,
        company: body.company,
        location: body.location ?? null,
        start_date: body.startDate ?? "2024",
        end_date: body.endDate ?? null,
        is_current: Boolean(body.isCurrent),
        description: body.description ?? "",
        provenance: "user",
        user_approved: true,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { experience: mapExperience(data) } as T;
  }

  if (pathname === "/career-profile/education" && method === "POST") {
    const { data, error } = await client
      .from("education")
      .insert({
        user_id: userId,
        institution: body.institution,
        degree: body.degree,
        field_of_study: body.fieldOfStudy ?? null,
        start_year: body.startYear ?? null,
        end_year: body.endYear ?? null,
        grade: body.grade ?? null,
        provenance: "user",
        user_approved: true,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { education: mapEducation(data) } as T;
  }

  if (pathname === "/career-profile/skills" && method === "POST") {
    const skill = await upsertCanonicalSkill(client, userId, String(body.name), String(body.level || "developing"), "user", 1);
    return { skill } as T;
  }

  const projectPatchMatch = pathname.match(/^\/career-profile\/projects\/([^/]+)$/);
  if (projectPatchMatch && method === "PATCH") {
    const projectId = projectPatchMatch[1]!;
    const patchPayload: Record<string, unknown> = {};
    if (typeof body.title === "string") patchPayload.title = body.title.trim();
    if (typeof body.description === "string") patchPayload.description = body.description.trim();
    if (Array.isArray(body.techStack)) patchPayload.tech_stack = body.techStack;
    if (body.repoUrl !== undefined) patchPayload.repo_url = body.repoUrl ?? null;
    if (body.liveUrl !== undefined) patchPayload.live_url = body.liveUrl ?? null;
    if (typeof body.stars === "number") patchPayload.stars = body.stars;
    if (Object.keys(patchPayload).length === 0) {
      throw createCapabilityError("ValidationError", "No valid project fields provided to update.", { status: 400 });
    }
    const { data, error } = await client
      .from("projects")
      .update(patchPayload)
      .eq("id", projectId)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error || !data) throw mapSupabaseError(error, "Project not found or could not be updated.");
    return { project: mapProject(data) } as T;
  }

  if (pathname === "/career-profile/achievements" && method === "POST") {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      throw createCapabilityError("ValidationError", "Achievement title is required.", { status: 400 });
    }
    const { data, error } = await client
      .from("achievements")
      .insert({
        user_id: userId,
        title,
        issuer_or_event: typeof body.issuerOrEvent === "string" ? body.issuerOrEvent.trim() : null,
        type: typeof body.type === "string" ? body.type : "achievement",
        awarded_at: body.awardedAt ?? null,
        credential_url: body.credentialUrl ?? null,
        provenance: "user",
        user_approved: true,
      })
      .select("*")
      .single();
    if (error || !data) throw mapSupabaseError(error, "Could not add achievement.");
    return { achievement: data } as T;
  }

  const deleteEntityMatch = pathname.match(/^\/career-profile\/(projects|experiences|education|skills|achievements)\/([^/]+)$/);
  if (deleteEntityMatch && method === "DELETE") {
    const entity = deleteEntityMatch[1]!;
    const entityId = deleteEntityMatch[2]!;
    const tableMap: Record<string, string> = {
      projects: "projects",
      experiences: "experiences",
      education: "education",
      skills: "user_skills",
      achievements: "achievements",
    };
    const table = tableMap[entity]!;
    const { data: deletedRows, error } = await client
      .from(table)
      .delete()
      .eq("id", entityId)
      .eq("user_id", userId)
      .select("id");
    if (error) throw mapSupabaseError(error, `Could not delete ${entity.slice(0, -1)}.`);
    if (!deletedRows || deletedRows.length === 0) {
      throw createCapabilityError("ValidationError", "Record not found.", { status: 404, code: "NOT_FOUND" });
    }
    return { deleted: true } as T;
  }

  if (pathname === "/career-profile/records" && method === "GET") {
    const categoryFilter = query.get("category");
    let q = client.from("career_records").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
    if (categoryFilter) {
      q = q.eq("category", categoryFilter);
    }
    const { data, error } = await q;
    if (error) throw mapSupabaseError(error, "Could not load centralized career records.");
    return {
      records: (data ?? []).map((r: Record<string, any>) => ({
        id: r.id,
        category: r.category,
        title: r.title,
        description: r.description,
        sourcePlatform: r.source_platform,
        sourceUrl: r.source_url,
        verificationStatus: r.verification_status,
        userApproved: r.user_approved,
        userEdited: r.user_edited,
        confidence: r.confidence,
        updatedAt: r.updated_at,
      })),
    } as T;
  }

  const recordPatchMatch = pathname.match(/^\/career-profile\/records\/([^/]+)$/);
  if (recordPatchMatch && method === "PATCH") {
    const recordId = recordPatchMatch[1]!;
    const patchPayload: Record<string, unknown> = { user_edited: true, last_updated_at: new Date().toISOString() };
    if (typeof body.title === "string" && body.title.trim()) patchPayload.title = body.title.trim().slice(0, 200);
    if (typeof body.description === "string") patchPayload.description = body.description.trim().slice(0, 3000);
    if (typeof body.userApproved === "boolean") patchPayload.user_approved = body.userApproved;
    if (typeof body.verificationStatus === "string") patchPayload.verification_status = body.verificationStatus;
    const { data, error } = await client
      .from("career_records")
      .update(patchPayload)
      .eq("id", recordId)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error || !data) throw mapSupabaseError(error, "Career record not found.");
    return { record: data } as T;
  }

  if (pathname === "/integrations/accounts" && method === "GET") {
    const { data, error } = await client.from("connected_accounts").select("*").eq("user_id", userId);
    if (error) throw mapSupabaseError(error, "Could not load connected accounts.");
    return { accounts: (data ?? []).map(mapAccount) } as T;
  }

  if (pathname === "/integrations/sync-jobs" && method === "GET") {
    const { data, error } = await client
      .from("sync_jobs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(25);
    if (error) throw mapSupabaseError(error, "Could not load sync job history.");
    return { jobs: data ?? [] } as T;
  }

  // /integrations
  if (pathname === "/integrations" && method === "GET") {
    const { data } = await client.from("connected_accounts").select("*").eq("user_id", userId);
    const accounts = (data ?? []).map(mapAccount);
    const byProvider = new Map(accounts.map((a) => [a.provider, a]));
    const integrations = Object.values(PLATFORM_DESCRIPTORS).map((desc) => ({
      ...desc,
      account: byProvider.get(desc.provider) ?? null,
    }));
    const comingSoon = [
      { provider: "figma", displayName: "Figma", shortCode: "FG", badgeColor: "#1e1e1e", badgeTextColor: "#ffffff" },
      { provider: "google_drive", displayName: "Google Drive", shortCode: "GD", badgeColor: "#1a73e8", badgeTextColor: "#ffffff" },
      { provider: "kaggle", displayName: "Kaggle", shortCode: "KG", badgeColor: "#20beff", badgeTextColor: "#17202a" },
      { provider: "gitlab", displayName: "GitLab", shortCode: "GL", badgeColor: "#fc6d26", badgeTextColor: "#ffffff" },
      { provider: "stackoverflow", displayName: "Stack Overflow", shortCode: "SO", badgeColor: "#f48024", badgeTextColor: "#ffffff" },
    ];
    return { integrations, comingSoon } as T;
  }

  if (pathname === "/github/repositories" && method === "GET") {
    const [{ data: repos, error: reposErr }, { data: acc }] = await Promise.all([
      client.from("github_repositories").select("*").eq("user_id", userId).order("stars", { ascending: false }),
      client.from("connected_accounts").select("*").eq("user_id", userId).eq("provider", "github").maybeSingle(),
    ]);
    if (reposErr) throw mapSupabaseError(reposErr, "Could not load persisted GitHub repositories.");
    const techCounts = new Map<string, number>();
    const mapped = (repos ?? []).map((r: Record<string, any>) => {
      const report = (r.analysis_report ?? null) as Record<string, any> | null;
      const reportTechs = Array.isArray(report?.technologies) ? report.technologies : (r.topics ?? []);
      for (const t of reportTechs) {
        if (typeof t === "string" && t.trim()) {
          techCounts.set(t, (techCounts.get(t) ?? 0) + 1);
        }
      }
      return {
        id: r.id,
        externalId: r.external_id,
        fullName: r.full_name,
        name: r.name,
        description: r.description,
        htmlUrl: r.html_url,
        homepage: r.homepage,
        visibility: r.visibility,
        primaryLanguage: r.primary_language,
        topics: r.topics ?? [],
        stars: r.stars ?? 0,
        userRole: r.user_role ?? "owner",
        includedInProfile: r.included_in_profile ?? true,
        includedInResume: r.included_in_resume ?? false,
        analysisReport: report,
        fileTreeSummary: r.file_tree_summary ?? [],
        lastAnalyzedAt: r.last_analyzed_at ?? null,
        repoUpdatedAt: r.repo_updated_at ?? null,
      };
    });
    const technologiesDiscovered = Array.from(techCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);
    return {
      connected: Boolean(acc && acc.status === "connected"),
      account: acc ? mapAccount(acc) : null,
      dashboard: {
        totalRepositories: mapped.length,
        publicRepositories: mapped.filter((r: Record<string, any>) => r.visibility === "public").length,
        privateRepositories: mapped.filter((r: Record<string, any>) => r.visibility === "private").length,
        projectsAnalyzed: mapped.filter((r: Record<string, any>) => Boolean(r.analysisReport)).length,
        technologiesDiscovered,
      },
      repositories: mapped,
    } as T;
  }

  if (pathname === "/ai/context" && method === "GET") {
    const [{ data: snap }, bundle] = await Promise.all([
      client.from("career_context_snapshots").select("*").eq("user_id", userId).maybeSingle(),
      fetchUnifiedBundle(client, userId, email),
    ]);
    return {
      snapshot: snap
        ? {
            contextJson: snap.context_json,
            userNotes: snap.user_notes,
            refreshedAt: snap.refreshed_at,
          }
        : {
            contextJson: {
              careerProfile: {
                primarySkills: bundle.skills.filter((s) => s.level === "strong").map((s) => s.name),
                projects: bundle.projects.map((p) => p.title),
                learningGoals: [],
                developmentAreas: [],
              },
              updatedAt: new Date().toISOString(),
            },
            userNotes: null,
            refreshedAt: new Date().toISOString(),
          },
      indexedNodesCount: bundle.projects.length + bundle.skills.length,
      sources: bundle.connectedAccounts.filter((a) => a.status === "connected").map((a) => a.provider),
    } as T;
  }

  if (pathname === "/ai/context" && method === "PATCH") {
    const hasInterests = Array.isArray(body.careerInterests);
    const hasGoals = Array.isArray(body.learningGoals);
    const hasNotes = body.userNotes !== undefined;
    if (!hasInterests && !hasGoals && !hasNotes) {
      throw createCapabilityError("ValidationError", "Provide careerInterests, learningGoals, or userNotes.", { status: 400 });
    }
    const [{ data: snap }, bundle] = await Promise.all([
      client.from("career_context_snapshots").select("*").eq("user_id", userId).maybeSingle(),
      fetchUnifiedBundle(client, userId, email),
    ]);
    const nextDoc = buildUpdatedAiContextSnapshot(
      snap?.context_json as Record<string, any> | undefined,
      {
        ...(hasInterests ? { careerInterests: (body.careerInterests as unknown[]).map(String) } : {}),
        ...(hasGoals ? { learningGoals: (body.learningGoals as unknown[]).map(String) } : {}),
      },
      {
        primarySkills: bundle.skills.filter((s) => s.level === "strong").map((s) => s.name),
        projects: bundle.projects.map((p) => p.title),
        developmentAreas: [],
      },
    );
    const { data: updated, error } = await client
      .from("career_context_snapshots")
      .upsert(
        {
          user_id: userId,
          context_json: nextDoc,
          user_notes: hasNotes ? (body.userNotes === null ? null : String(body.userNotes)) : snap?.user_notes ?? null,
          refreshed_at: nextDoc.updatedAt,
        },
        { onConflict: "user_id" },
      )
      .select("*")
      .single();
    if (error || !updated) throw mapSupabaseError(error, "Could not update AI context.");
    return {
      snapshot: {
        contextJson: updated.context_json,
        userNotes: updated.user_notes,
        refreshedAt: updated.refreshed_at,
      },
    } as T;
  }

  if (pathname === "/ai/knowledge" && method === "GET") {
    const { data: nodes, error } = await client
      .from("career_knowledge_nodes")
      .select("id, source_record_id, source_platform, source_type, title, content, metadata, relevance_weight, user_approved, source_updated_at, created_at, updated_at")
      .eq("user_id", userId)
      .order("source_updated_at", { ascending: false });
    if (error) throw mapSupabaseError(error, "Could not load AI knowledge nodes.");
    return { nodes: nodes ?? [] } as T;
  }

  const repoPatchMatch = pathname.match(/^\/github\/repositories\/([^/]+)$/);
  if (repoPatchMatch && method === "PATCH") {
    const repoId = repoPatchMatch[1]!;
    const patchPayload: Record<string, unknown> = {};
    if (typeof body.includedInProfile === "boolean") patchPayload.included_in_profile = body.includedInProfile;
    if (typeof body.includedInResume === "boolean") patchPayload.included_in_resume = body.includedInResume;
    if (typeof body.userApproved === "boolean") patchPayload.user_approved = body.userApproved;
    if (Object.keys(patchPayload).length === 0) {
      throw createCapabilityError("ValidationError", "Provide at least one repository flag to update.", { status: 400 });
    }
    const { data: updated, error } = await client
      .from("github_repositories")
      .update(patchPayload)
      .eq("id", repoId)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error || !updated) throw mapSupabaseError(error, "GitHub repository not found.");
    const { data: allRepos } = await client
      .from("github_repositories")
      .select("*")
      .eq("user_id", userId)
      .order("stars", { ascending: false });
    const mapped = (allRepos ?? []).map((r: Record<string, any>) => ({
      id: r.id,
      externalId: r.external_id,
      fullName: r.full_name,
      name: r.name,
      description: r.description,
      htmlUrl: r.html_url,
      homepage: r.homepage,
      visibility: r.visibility,
      primaryLanguage: r.primary_language,
      topics: r.topics ?? [],
      stars: r.stars ?? 0,
      userRole: r.user_role ?? "owner",
      includedInProfile: r.included_in_profile ?? true,
      includedInResume: r.included_in_resume ?? false,
      analysisReport: r.analysis_report ?? null,
    }));
    return {
      repository: {
        id: updated.id,
        includedInProfile: updated.included_in_profile,
        includedInResume: updated.included_in_resume,
        userApproved: updated.user_approved,
      },
      dashboard: {
        totalRepositories: mapped.length,
        publicRepositories: mapped.filter((r: Record<string, any>) => r.visibility === "public").length,
        privateRepositories: mapped.filter((r: Record<string, any>) => r.visibility === "private").length,
        projectsAnalyzed: mapped.filter((r: Record<string, any>) => Boolean(r.analysisReport)).length,
        technologiesDiscovered: [],
      },
    } as T;
  }

  if (pathname === "/integrations/sync-all" && method === "POST") {
    const staleMin = typeof body.onlyIfStaleMinutes === "number" ? body.onlyIfStaleMinutes : undefined;
    const synced = await syncAllLiveInSupabase(client, userId, staleMin);
    await fetchUnifiedBundle(client, userId, email);
    return synced as T;
  }

  const connectMatch = pathname.match(/^\/integrations\/([^/]+)\/connect$/);
  if (connectMatch && method === "POST") {
    const provider = connectMatch[1]!;
    if (provider === "github") {
      if (!body.handleOrUrl) {
        throw new Error("Enter your GitHub username above to fetch repos & skills directly.");
      }
      const account = await syncPublicGitHub(client, userId, String(body.handleOrUrl));
      await fetchUnifiedBundle(client, userId, email);
      return { requiresRedirect: false, authorizationUrl: null, account, syncJob: null } as T;
    }
    if (provider === "codeforces") {
      const account = await syncPublicCodeforces(client, userId, String(body.handleOrUrl || ""));
      await fetchUnifiedBundle(client, userId, email);
      return { requiresRedirect: false, authorizationUrl: null, account, syncJob: null } as T;
    }

    const urlStr = normalizeProviderUrl(provider, String(body.handleOrUrl || ""));
    if (!urlStr || !/^https?:\/\/.+/i.test(urlStr)) {
      throw new Error(`Enter a valid ${provider} handle or profile URL (https://...).`);
    }
    const manualStats = (body.manualStats as Record<string, unknown> | undefined) ?? {};
    const hasStats = Object.keys(manualStats).length > 0;
    const status = provider === "linkedin" || hasStats ? "connected" : "pending";

    const { data: acc, error } = await client
      .from("connected_accounts")
      .upsert(
        {
          user_id: userId,
          provider,
          username_or_url: urlStr,
          auth_mode: hasStats ? "manual_verified" : "profile_url",
          status,
          scopes: ["profile_url"],
          metadata: { profileUrl: urlStr, ...manualStats },
          last_synced_at: new Date().toISOString(),
          last_error: null,
        },
        { onConflict: "user_id,provider" },
      )
      .select("*")
      .single();
    if (error || !acc) throw new Error(error?.message || "Could not save integration.");

    if (hasStats) {
      const solvedCount = typeof manualStats.solvedCount === "number" ? manualStats.solvedCount : 0;
      await client.from("coding_stats").upsert(
        {
          user_id: userId,
          provider,
          handle: urlStr,
          metrics: { ...manualStats, solvedProblems: solvedCount },
          fetched_at: new Date().toISOString(),
        },
        { onConflict: "user_id,provider" },
      );
      if (solvedCount > 0) {
        await upsertCanonicalSkill(
          client,
          userId,
          "Data Structures",
          solvedCount >= 100 ? "strong" : "developing",
          "user",
          Math.max(1, Math.floor(solvedCount / 50)),
        ).catch(() => {});
        await upsertCanonicalSkill(
          client,
          userId,
          "Algorithms",
          solvedCount >= 100 ? "strong" : "developing",
          "user",
          Math.max(1, Math.floor(solvedCount / 50)),
        ).catch(() => {});
      }
      await fetchUnifiedBundle(client, userId, email);
    }

    return { requiresRedirect: false, authorizationUrl: null, account: mapAccount(acc), syncJob: null } as T;
  }

  const syncMatch = pathname.match(/^\/integrations\/([^/]+)\/sync$/);
  if (syncMatch && method === "POST") {
    const accountId = syncMatch[1]!;
    const { data: existing } = await client
      .from("connected_accounts")
      .select("*")
      .eq("id", accountId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!existing) throw new Error("Connected account not found.");
    if (existing.provider === "github" && existing.username_or_url) {
      const account = await syncPublicGitHub(client, userId, String(existing.username_or_url));
      return { account, syncJob: { status: "succeeded" } } as T;
    }
    if (existing.provider === "codeforces" && existing.username_or_url) {
      const account = await syncPublicCodeforces(client, userId, String(existing.username_or_url));
      return { account, syncJob: { status: "succeeded" } } as T;
    }
    return { account: mapAccount(existing), syncJob: { status: "succeeded" } } as T;
  }

  const delAccMatch = pathname.match(/^\/integrations\/([^/]+)$/);
  if (delAccMatch && method === "DELETE") {
    const accountId = delAccMatch[1]!;
    const { data: existing } = await client
      .from("connected_accounts")
      .select("*")
      .eq("id", accountId)
      .eq("user_id", userId)
      .maybeSingle();
    await client.from("connected_accounts").delete().eq("id", accountId).eq("user_id", userId);
    if (existing?.provider) {
      await client.from("coding_stats").delete().eq("user_id", userId).eq("provider", existing.provider);
    }
    return { disconnected: true, provider: existing?.provider ?? "" } as T;
  }

  // /resumes
  if (pathname === "/resumes" && method === "GET") {
    const [{ data: resumes }, { data: versions }, { data: suggestions }] = await Promise.all([
      client.from("resumes").select("*").eq("user_id", userId).order("updated_at", { ascending: false }),
      client.from("resume_versions").select("*").eq("user_id", userId).order("version_number", { ascending: false }),
      client.from("resume_suggestions").select("*").eq("user_id", userId).eq("status", "pending"),
    ]);
    const mapped = (resumes ?? []).map((r: Record<string, any>) => {
      const rv = (versions ?? []).filter((v: Record<string, any>) => v.resume_id === r.id);
      const active = rv.find((v: Record<string, any>) => v.id === r.active_version_id) ?? rv[0] ?? null;
      return {
        id: r.id,
        title: r.title,
        targetRole: r.target_role,
        activeVersionId: r.active_version_id,
        sectionOrder: r.section_order ?? DEFAULT_SECTION_ORDER,
        activeVersion: active
          ? {
              id: active.id,
              versionNumber: active.version_number,
              targetRole: active.target_role,
              changeSummary: active.change_summary,
              approvalState: active.approval_state,
              content: active.content,
              createdAt: active.created_at,
            }
          : null,
        versionsCount: rv.length,
        pendingSuggestions: (suggestions ?? [])
          .filter((s: Record<string, any>) => s.resume_id === r.id)
          .map((s: Record<string, any>) => ({
            id: s.id,
            section: s.section,
            title: s.title,
            sourceLabel: s.source_label,
            proposedContent: s.proposed_content,
            status: s.status,
          })),
      };
    });
    return { resumes: mapped } as T;
  }

  if ((pathname === "/resumes/generate" || pathname === "/resumes/sync-and-build") && method === "POST") {
    let syncedProviders: string[] = [];
    if (pathname === "/resumes/sync-and-build") {
      const syncResult = await syncAllLiveInSupabase(client, userId);
      syncedProviders = syncResult.syncedProviders;
    }

    const bundle = await fetchUnifiedBundle(client, userId, email);
    const existingResume = bundle.resumes[0];
    const targetRole = String(body.targetRole || existingResume?.target_role || bundle.scoringInput.targetRole);
    const links: Array<{ label: string; url: string }> = [];
    for (const acc of bundle.connectedAccounts) {
      if (acc.status !== "connected") continue;
      const u = (acc.metadata?.profileUrl as string | undefined) ?? acc.usernameOrUrl;
      if (u && u.startsWith("http")) links.push({ label: acc.provider, url: u });
      else if (acc.provider === "github" && acc.usernameOrUrl) {
        links.push({ label: "GitHub", url: `https://github.com/${acc.usernameOrUrl}` });
      }
    }
    const topSkills = bundle.skills.slice(0, 6).map((s) => s.name);
    const generatedSummary =
      bundle.careerProfile.summary?.trim() ||
      `${targetRole} focused on building reliable software${
        topSkills.length > 0 ? ` with ${topSkills.slice(0, 4).join(", ")}` : ""
      }${bundle.projects.length > 0 ? `, backed by ${bundle.projects.length} documented project(s)` : ""}.`;

    const statAchievements = bundle.codingStats
      .map((stat) => {
        const m = stat.metrics as Record<string, unknown>;
        const parts: string[] = [];
        if (typeof m.rating === "number" && m.rating > 0) parts.push(`Rating ${m.rating}`);
        if (typeof m.solvedProblems === "number" && m.solvedProblems > 0) parts.push(`${m.solvedProblems} solved`);
        if (typeof m.publicRepos === "number" && m.publicRepos > 0) parts.push(`${m.publicRepos} public repos`);
        if (typeof m.totalStars === "number" && m.totalStars > 0) parts.push(`${m.totalStars} stars`);
        if (parts.length === 0) return null;
        return {
          id: `stat:${stat.id}`,
          title: `${stat.provider.toUpperCase()} Profile (${stat.handle})`,
          issuerOrEvent: parts.join(" · "),
          type: "achievement" as const,
          awardedAt: null,
          credentialUrl: null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    const content: ResumeContent = {
      header: {
        fullName: bundle.profile.fullName || "WeResume Candidate",
        headline: bundle.profile.headline || targetRole,
        email: bundle.profile.email ?? undefined,
        location: [bundle.preferences.preferredCity, bundle.preferences.country].filter(Boolean).join(", "),
        links,
      },
      summary: generatedSummary,
      experiences: bundle.experiences.map((e) => ({
        id: e.id,
        title: e.title,
        company: e.company,
        location: e.location,
        startDate: e.startDate,
        endDate: e.endDate,
        isCurrent: e.isCurrent,
        bullets: String(e.description || "").split("\n").map((b) => b.trim()).filter(Boolean),
        provenance: e.provenance,
      })),
      projects: bundle.projects.slice(0, 6).map((p) => ({
        id: p.id,
        title: p.title,
        techStack: p.techStack,
        bullets: [p.description],
        repoUrl: p.repoUrl,
        liveUrl: p.liveUrl,
        provenance: p.provenance,
      })),
      skills: bundle.skills.map((s) => ({ name: s.name, level: s.level, provenance: s.provenance })),
      education: bundle.education,
      achievements: [...bundle.achievements, ...statAchievements],
    };

    if (pathname === "/resumes/sync-and-build" && existingResume) {
      const nextNum =
        (bundle.versions
          .filter((v: Record<string, any>) => v.resume_id === existingResume.id)
          .reduce((max: number, v: Record<string, any>) => Math.max(max, Number(v.version_number ?? 0)), 0)) + 1;
      const { data: version, error: vErr } = await client
        .from("resume_versions")
        .insert({
          resume_id: existingResume.id,
          user_id: userId,
          version_number: nextNum,
          target_role: targetRole,
          change_summary:
            syncedProviders.length > 0
              ? `One-click sync (${syncedProviders.join(", ")}) & rebuild`
              : "One-click rebuild from latest profile",
          approval_state: "approved",
          content,
        })
        .select("*")
        .single();
      if (vErr || !version) throw new Error(vErr?.message || "Could not update resume version.");
      await client.from("resumes").update({ active_version_id: version.id }).eq("id", existingResume.id);
      return {
        resume: { id: existingResume.id, title: existingResume.title, targetRole, activeVersionId: version.id },
        version: {
          id: version.id,
          versionNumber: version.version_number,
          targetRole: version.target_role,
          changeSummary: version.change_summary,
          approvalState: version.approval_state,
          content: version.content,
        },
        syncedProviders,
      } as T;
    }

    const { data: resume, error: rErr } = await client
      .from("resumes")
      .insert({
        user_id: userId,
        title: body.title || `${targetRole} Resume`,
        target_role: targetRole,
        section_order: DEFAULT_SECTION_ORDER,
      })
      .select("*")
      .single();
    if (rErr || !resume) throw new Error(rErr?.message || "Could not create resume.");

    const { data: version, error: vErr } = await client
      .from("resume_versions")
      .insert({
        resume_id: resume.id,
        user_id: userId,
        version_number: 1,
        target_role: targetRole,
        change_summary: "Generated from verified WeResume profile",
        approval_state: "approved",
        content,
      })
      .select("*")
      .single();
    if (vErr || !version) throw new Error(vErr?.message || "Could not save resume version.");

    await client.from("resumes").update({ active_version_id: version.id }).eq("id", resume.id);
    return {
      resume: { id: resume.id, title: resume.title, targetRole: resume.target_role, activeVersionId: version.id },
      version: {
        id: version.id,
        versionNumber: version.version_number,
        targetRole: version.target_role,
        changeSummary: version.change_summary,
        approvalState: version.approval_state,
        content: version.content,
      },
      syncedProviders,
    } as T;
  }

  const resumeDetailMatch = pathname.match(/^\/resumes\/([^/]+)$/);
  if (resumeDetailMatch && method === "PATCH") {
    const id = resumeDetailMatch[1]!;
    const patchPayload: Record<string, unknown> = {};
    if (typeof body.title === "string" && body.title.trim()) patchPayload.title = body.title.trim().slice(0, 120);
    if (typeof body.targetRole === "string" && body.targetRole.trim()) patchPayload.target_role = body.targetRole.trim().slice(0, 100);
    if (typeof body.activeVersionId === "string" && body.activeVersionId.trim()) patchPayload.active_version_id = body.activeVersionId.trim();
    if (Array.isArray(body.sectionOrder)) patchPayload.section_order = body.sectionOrder;
    if (Object.keys(patchPayload).length === 0) {
      throw createCapabilityError("ValidationError", "Provide at least one resume metadata field to update.", { status: 400 });
    }
    const { data: updated, error } = await client
      .from("resumes")
      .update(patchPayload)
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error || !updated) throw mapSupabaseError(error, "Resume not found.");
    return {
      resume: {
        id: updated.id,
        title: updated.title,
        targetRole: updated.target_role,
        activeVersionId: updated.active_version_id,
        sectionOrder: updated.section_order ?? DEFAULT_SECTION_ORDER,
      },
    } as T;
  }

  if (resumeDetailMatch && method === "DELETE") {
    const id = resumeDetailMatch[1]!;
    const { data: deletedRows, error } = await client
      .from("resumes")
      .delete()
      .eq("id", id)
      .eq("user_id", userId)
      .select("id");
    if (error) throw mapSupabaseError(error, "Could not delete resume.");
    if (!deletedRows || deletedRows.length === 0) {
      throw createCapabilityError("ValidationError", "Resume not found.", { status: 404 });
    }
    return { deleted: true, resumeId: id } as T;
  }

  if (resumeDetailMatch && method === "GET") {
    const id = resumeDetailMatch[1]!;
    const [{ data: resume }, { data: versions }, { data: suggestions }] = await Promise.all([
      client.from("resumes").select("*").eq("id", id).eq("user_id", userId).maybeSingle(),
      client.from("resume_versions").select("*").eq("resume_id", id).order("version_number", { ascending: false }),
      client.from("resume_suggestions").select("*").eq("resume_id", id),
    ]);
    if (!resume) throw new Error("Resume not found.");
    return {
      resume: {
        id: resume.id,
        title: resume.title,
        targetRole: resume.target_role,
        activeVersionId: resume.active_version_id,
        sectionOrder: resume.section_order ?? DEFAULT_SECTION_ORDER,
      },
      versions: (versions ?? []).map((v: Record<string, any>) => ({
        id: v.id,
        versionNumber: v.version_number,
        targetRole: v.target_role,
        changeSummary: v.change_summary,
        approvalState: v.approval_state,
        content: v.content,
        createdAt: v.created_at,
      })),
      suggestions: suggestions ?? [],
    } as T;
  }

  const resumeVerMatch = pathname.match(/^\/resumes\/([^/]+)\/versions$/);
  if (resumeVerMatch && method === "POST") {
    const resumeId = resumeVerMatch[1]!;
    const { data: resume } = await client.from("resumes").select("*").eq("id", resumeId).eq("user_id", userId).maybeSingle();
    if (!resume) throw new Error("Resume not found.");
    const { data: existing } = await client
      .from("resume_versions")
      .select("version_number")
      .eq("resume_id", resumeId)
      .order("version_number", { ascending: false })
      .limit(1);
    const nextNum = ((existing?.[0]?.version_number as number | undefined) ?? 0) + 1;

    const { data: version, error } = await client
      .from("resume_versions")
      .insert({
        resume_id: resumeId,
        user_id: userId,
        version_number: nextNum,
        target_role: resume.target_role,
        change_summary: body.changeSummary || `Version ${nextNum}`,
        approval_state: body.approvalState || "draft",
        content: body.content,
      })
      .select("*")
      .single();
    if (error || !version) throw mapSupabaseError(error, "Could not create resume version.");
    await client.from("resumes").update({ active_version_id: version.id }).eq("id", resumeId);
    return { resume, version } as T;
  }

  const suggestionResolveMatch = pathname.match(/^\/resumes\/([^/]+)\/suggestions\/([^/]+)\/resolve$/);
  if (suggestionResolveMatch && method === "POST") {
    const resumeId = suggestionResolveMatch[1]!;
    const suggestionId = suggestionResolveMatch[2]!;
    const action = body.action as "accept" | "edit" | "reject";
    const editedText = typeof body.editedText === "string" ? body.editedText.trim() : undefined;
    if (!["accept", "edit", "reject"].includes(action)) {
      throw createCapabilityError("ValidationError", "Invalid suggestion resolution action.", { status: 400 });
    }

    const { data: suggestion, error: suggErr } = await client
      .from("resume_suggestions")
      .select("*")
      .eq("id", suggestionId)
      .eq("resume_id", resumeId)
      .eq("user_id", userId)
      .maybeSingle();
    if (suggErr) throw mapSupabaseError(suggErr, "Could not load resume suggestion.");
    if (!suggestion) throw createCapabilityError("ValidationError", "Resume suggestion not found.", { status: 404, code: "NOT_FOUND" });

    if (action === "reject") {
      const { data: updatedSugg, error: updErr } = await client
        .from("resume_suggestions")
        .update({ status: "rejected" })
        .eq("id", suggestionId)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (updErr || !updatedSugg) throw mapSupabaseError(updErr, "Could not dismiss suggestion.");
      return { suggestion: updatedSugg, newVersion: null } as T;
    }

    const [{ data: resume }, { data: versions }] = await Promise.all([
      client.from("resumes").select("*").eq("id", resumeId).eq("user_id", userId).maybeSingle(),
      client
        .from("resume_versions")
        .select("*")
        .eq("resume_id", resumeId)
        .eq("user_id", userId)
        .order("version_number", { ascending: false }),
    ]);
    if (!resume) throw createCapabilityError("ValidationError", "Resume not found.", { status: 404, code: "NOT_FOUND" });
    const baseVersion = versions?.find((v: Record<string, any>) => v.id === resume.active_version_id) ?? versions?.[0];
    if (!baseVersion) throw createCapabilityError("ValidationError", "Resume has no base version.", { status: 400 });

    const nextContent = buildResolvedResumeVersionContent(
      baseVersion.content as Record<string, any>,
      suggestion as Record<string, any>,
      editedText,
    );
    const nextNum = ((versions?.[0]?.version_number as number | undefined) ?? 0) + 1;
    const { data: newVersion, error: verErr } = await client
      .from("resume_versions")
      .insert({
        resume_id: resumeId,
        user_id: userId,
        version_number: nextNum,
        target_role: resume.target_role,
        change_summary: `Approved suggestion: ${suggestion.title}`,
        approval_state: "approved",
        content: nextContent,
      })
      .select("*")
      .single();
    if (verErr || !newVersion) throw mapSupabaseError(verErr, "Could not save approved resume version.");

    const { error: resUpdErr } = await client
      .from("resumes")
      .update({ active_version_id: newVersion.id })
      .eq("id", resumeId)
      .eq("user_id", userId);
    if (resUpdErr) throw mapSupabaseError(resUpdErr, "Could not activate new resume version.");

    // Never mark suggestion resolved until version persistence succeeds.
    const finalStatus = action === "edit" ? "edited" : "accepted";
    const { data: updatedSugg, error: markErr } = await client
      .from("resume_suggestions")
      .update({ status: finalStatus })
      .eq("id", suggestionId)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (markErr || !updatedSugg) throw mapSupabaseError(markErr, "Version saved, but suggestion status update failed.");

    return { suggestion: updatedSugg, newVersion } as T;
  }

  // /ats
  if (pathname === "/ats/analyze" && method === "POST") {
    let resumeText = String(body.resumeText || "");
    if (!resumeText && body.resumeVersionId) {
      const { data: v } = await client
        .from("resume_versions")
        .select("content")
        .eq("id", body.resumeVersionId)
        .eq("user_id", userId)
        .maybeSingle();
      if (v?.content) resumeText = resumeContentToPlainText(v.content as ResumeContent);
    }
    if (!resumeText) {
      throw new Error("Generate a resume first or paste resume text to analyze.");
    }
    const result = evaluateAtsHeuristic(resumeText, String(body.jobDescription || ""));
    const { data: created, error } = await client
      .from("ats_analyses")
      .insert({
        user_id: userId,
        resume_version_id: body.resumeVersionId ?? null,
        job_title: body.jobTitle ?? null,
        job_description: String(body.jobDescription || ""),
        overall_score: result.overallScore,
        result,
      })
      .select("*")
      .single();
    if (error || !created) throw new Error(error?.message || "Could not save ATS analysis.");
    return {
      analysis: {
        id: created.id,
        jobTitle: created.job_title,
        overallScore: created.overall_score,
        result: created.result,
        createdAt: created.created_at,
      },
    } as T;
  }

  if (pathname === "/ats/analyses" && method === "GET") {
    const { data } = await client
      .from("ats_analyses")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    return {
      analyses: (data ?? []).map((a: Record<string, any>) => ({
        id: a.id,
        jobTitle: a.job_title,
        overallScore: a.overall_score,
        result: a.result,
        createdAt: a.created_at,
      })),
    } as T;
  }

  // /insights
  if (pathname === "/insights" && method === "GET") {
    const [bundle, roadmapsRes, tasksRes] = await Promise.all([
      fetchUnifiedBundle(client, userId, email),
      client.from("career_roadmaps").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      client.from("roadmap_tasks").select("*").eq("user_id", userId).order("sort_order", { ascending: true }),
    ]);
    const skillGaps = classifySkillGaps(bundle.scoringInput);
    const strong = skillGaps.filter((s) => s.status === "strong");
    const developing = skillGaps.filter((s) => s.status === "developing");
    const needsEvidence = skillGaps.filter((s) => s.status === "needs_evidence");
    const primaryGap = needsEvidence[0] ?? developing[0];

    const roadmaps = (roadmapsRes.data ?? []).map((rm: Record<string, any>) => ({
      id: rm.id,
      title: rm.title,
      planType: rm.plan_type,
      targetRole: rm.target_role,
      tasks: (tasksRes.data ?? [])
        .filter((t: Record<string, any>) => t.roadmap_id === rm.id)
        .map((t: Record<string, any>) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          evidenceGoal: t.evidence_goal,
          completed: t.completed,
        })),
    }));

    return {
      targetRole: bundle.scoringInput.targetRole,
      skillGaps,
      summary: {
        strongCount: strong.length,
        developingCount: developing.length,
        needsEvidenceCount: needsEvidence.length,
      },
      recommendedProject: primaryGap
        ? {
            title: `Build a focused ${primaryGap.skill} deliverable`,
            description: `Create a documented project showcasing ${primaryGap.skill} for your ${bundle.scoringInput.targetRole} target role.`,
            targetSkill: primaryGap.skill,
          }
        : {
            title: `Polish flagship ${bundle.scoringInput.targetRole} case study`,
            description: "Add architecture notes, tests, and benchmarks to your top project.",
            targetSkill: bundle.scoringInput.targetRole,
          },
      roadmaps,
      portfolioBuilder: {
        status: "coming_soon",
        label: "COMING SOON",
        title: "AI Portfolio Builder",
        subtitle: "Your projects deserve a dedicated home.",
      },
    } as T;
  }

  if (pathname === "/insights/roadmap" && method === "POST") {
    const bundle = await fetchUnifiedBundle(client, userId, email);
    const planType = (body.planType as string) || "30_day";
    const targetRole = String(body.targetRole || bundle.scoringInput.targetRole);
    const missing = classifySkillGaps({ ...bundle.scoringInput, targetRole })
      .filter((g) => g.status !== "strong")
      .slice(0, 4);
    const labelMap: Record<string, string> = {
      "7_day": `7-Day Sprint · ${targetRole}`,
      "30_day": `30-Day Growth Plan · ${targetRole}`,
      project: `Project-Based Plan · ${targetRole}`,
      interview: `Interview Readiness · ${targetRole}`,
    };
    const { data: rm, error: rmErr } = await client
      .from("career_roadmaps")
      .insert({ user_id: userId, target_role: targetRole, plan_type: planType, title: labelMap[planType] ?? targetRole })
      .select("*")
      .single();
    if (rmErr || !rm) throw new Error(rmErr?.message || "Could not create roadmap.");

    const tasksInput =
      missing.length > 0
        ? missing.map((g, idx) => ({
            roadmap_id: rm.id,
            user_id: userId,
            sort_order: idx + 1,
            title: planType === "interview" ? `Practice ${g.skill} interview scenarios` : `Strengthen ${g.skill} evidence`,
            description: g.recommendedAction,
            evidence_goal: `1 verified ${g.skill} artifact`,
          }))
        : [
            {
              roadmap_id: rm.id,
              user_id: userId,
              sort_order: 1,
              title: `Tailor resume for ${targetRole} applications`,
              description: "Run ATS checks against 3 real job descriptions.",
              evidence_goal: "ATS alignment >= 80%",
            },
          ];
    const { data: tasks } = await client.from("roadmap_tasks").insert(tasksInput).select("*");
    return { roadmap: { id: rm.id, title: rm.title, tasks: tasks ?? [] } } as T;
  }

  const taskPatchMatch = pathname.match(/^\/insights\/roadmap\/tasks\/([^/]+)$/);
  if (taskPatchMatch && method === "PATCH") {
    await client.from("roadmap_tasks").update({ completed: Boolean(body.completed) }).eq("id", taskPatchMatch[1]!).eq("user_id", userId);
    return { updated: true } as T;
  }

  // /jobs
  if (pathname === "/jobs/refresh" && method === "POST") {
    const feed = await fetchPublicLiveJobsFallback(true);
    return {
      refreshed: true,
      persistedCount: 0,
      totalUniqueJobs: feed.jobs.length,
      completedAt: new Date(feed.fetchedAt).toISOString(),
      providers: feed.providers,
    } as T;
  }

  if (pathname === "/jobs" && method === "GET") {
    const [bundle, jobsRes, savedRes] = await Promise.all([
      fetchUnifiedBundle(client, userId, email),
      client
        .from("job_listings")
        .select("*")
        .neq("source_type", "dev_sample")
        .order("created_at", { ascending: false }),
      client.from("saved_jobs").select("job_listing_id").eq("user_id", userId),
    ]);
    const savedRows = savedRes.data ?? [];
    const savedSet = new Set(savedRows.map((s: Record<string, any>) => String(s.job_listing_id)));
    const qFilter = query.get("q")?.toLowerCase() ?? "";
    const workModeFilter = query.get("workMode");
    const empFilter = query.get("employmentType");
    const entryLevelOnly = query.get("entryLevel") === "true" || query.get("entryLevel") === "1";
    const savedOnly = query.get("savedOnly") === "true" || query.get("savedOnly") === "1";
    const forceRefresh = query.get("refresh") === "true" || query.get("refresh") === "1";

    let jobs: Array<Record<string, any>> = (jobsRes.data ?? [])
      .filter((j: Record<string, any>) => {
        if (!j.expires_at) return true;
        const exp = Date.parse(String(j.expires_at));
        return Number.isNaN(exp) || exp > Date.now();
      })
      .map((j: Record<string, any>) => ({
        id: String(j.id),
        externalId: j.external_id ?? null,
        userId: j.user_id ?? null,
        sourceType: j.source_type,
        source: j.source_provider ?? (j.source_type === "user_submitted" ? "user_submitted" : "remotive"),
        title: String(j.title),
        company: String(j.company),
        location: String(j.location),
        remoteType: j.remote_type ?? j.work_mode ?? "unknown",
        workMode: j.work_mode,
        employmentType: j.employment_type,
        requiredSkills: j.required_skills ?? [],
        description: String(j.description),
        salaryMin: j.salary_min ?? null,
        salaryMax: j.salary_max ?? null,
        currency: j.currency ?? null,
        postedAt: j.posted_at ?? j.created_at,
        sourceUrl: j.source_url ?? j.apply_url ?? null,
        applyUrl: j.apply_url ?? null,
        isVerified: Boolean(j.is_verified),
        createdAt: String(j.created_at),
      }));

    let providerStatuses: Array<{ provider: string; ok: boolean; fetchedCount: number; error: string | null }> = [];
    if (jobs.length === 0 || forceRefresh) {
      const liveFeed = await fetchPublicLiveJobsFallback(forceRefresh);
      providerStatuses = liveFeed.providers;
      const existingUrls = new Set(jobs.map((j) => j.applyUrl).filter(Boolean));
      for (const liveJob of liveFeed.jobs) {
        if (!liveJob.applyUrl || !existingUrls.has(liveJob.applyUrl)) {
          jobs.push(liveJob);
        }
      }
    }

    const filtered = jobs.filter((job) => {
      if (workModeFilter && workModeFilter !== "all" && job.workMode !== workModeFilter) return false;
      if (empFilter && empFilter !== "all" && job.employmentType !== empFilter) return false;
      if (entryLevelOnly) {
        const isEntry =
          job.employmentType === "internship" ||
          /\b(intern|internship|fresher|junior|jr\.?|entry[- ]level|graduate|associate|new grad|sde[- ]?1)\b/i.test(job.title);
        if (!isEntry) return false;
      }
      if (qFilter) {
        const hay = `${job.title} ${job.company} ${job.location} ${job.source} ${job.requiredSkills.join(" ")}`.toLowerCase();
        if (!hay.includes(qFilter)) return false;
      }
      return true;
    });

    const savedApplyUrls = new Set(
      jobs
        .filter((j) => savedSet.has(j.id) && j.applyUrl)
        .map((j) => String(j.applyUrl)),
    );

    let enriched: Array<Record<string, any>> = filtered.map((job) => {
      const match = computeJobMatchScore(
        bundle.scoringInput,
        job as any,
        bundle.preferences.workMode,
        bundle.preferences.preferredCity,
      );
      const isSaved = savedSet.has(job.id) || (job.applyUrl ? savedApplyUrls.has(String(job.applyUrl)) : false);
      return {
        ...job,
        isSaved,
        matchScore: match.score,
        matchedSkills: match.matchedSkills,
        missingSkills: match.missingSkills,
        matchReasons: [
          match.matchedSkills.length > 0 ? `Matches skills: ${match.matchedSkills.slice(0, 4).join(", ")}` : match.explanation,
        ],
        matchExplanation: match.explanation,
      };
    });
    if (savedOnly) {
      enriched = enriched.filter((job) => job.isSaved);
    }
    enriched.sort((a, b) => b.matchScore - a.matchScore);

    return {
      sourceStatus: "live_real_providers",
      jobs: enriched,
      meta: {
        total: enriched.length,
        sources: [...new Set(enriched.map((j) => j.source))],
        providers: providerStatuses,
        lastSyncedAt: publicLiveJobsCache.fetchedAt ? new Date(publicLiveJobsCache.fetchedAt).toISOString() : null,
        emptyReason: enriched.length === 0 ? "No active job openings matched your current filters." : null,
      },
    } as T;
  }

  if (pathname === "/jobs/submit" && method === "POST") {
    const { data: job, error } = await client
      .from("job_listings")
      .insert({
        user_id: userId,
        source_type: "user_submitted",
        title: body.title,
        company: body.company,
        location: body.location ?? "Remote",
        work_mode: body.workMode ?? "remote",
        employment_type: body.employmentType ?? "full_time",
        required_skills: body.requiredSkills ?? [],
        description: body.description ?? "",
        apply_url: body.applyUrl ?? null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { job } as T;
  }

  const jobSaveMatch = pathname.match(/^\/jobs\/([^/]+)\/save$/);
  if (jobSaveMatch) {
    const rawJobId = decodeURIComponent(jobSaveMatch[1]!);
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let targetJobId = rawJobId;

    if (!uuidRe.test(rawJobId)) {
      // Persist the live provider job under the user's saved reference if not already in job_listings.
      const cached = publicLiveJobsCache.jobs.find((j) => j.id === rawJobId);
      if (!cached) {
        throw new Error("Refresh jobs list and try saving this listing again.");
      }
      const { data: existingRow } = await client
        .from("job_listings")
        .select("id")
        .eq("user_id", userId)
        .eq("apply_url", cached.applyUrl)
        .maybeSingle();

      if (existingRow?.id) {
        targetJobId = String(existingRow.id);
      } else if (method === "POST") {
        const { data: created, error } = await client
          .from("job_listings")
          .insert({
            user_id: userId,
            source_type: "user_submitted",
            title: cached.title,
            company: cached.company,
            location: cached.location ?? "Remote",
            work_mode: cached.workMode ?? "remote",
            employment_type: cached.employmentType ?? "full_time",
            required_skills: cached.requiredSkills ?? [],
            description: cached.description ?? "",
            apply_url: cached.applyUrl ?? null,
          })
          .select("id")
          .single();
        if (error) throw new Error(error.message);
        targetJobId = String(created.id);
      } else {
        return { saved: false } as T;
      }
    }

    if (method === "POST") {
      await client.from("saved_jobs").upsert({ user_id: userId, job_listing_id: targetJobId }, { onConflict: "user_id,job_listing_id" });
    } else {
      await client.from("saved_jobs").delete().eq("user_id", userId).eq("job_listing_id", targetJobId);
    }
    return { saved: method === "POST", jobId: targetJobId } as T;
  }

  const jobDetailMatch = pathname.match(/^\/jobs\/([^/]+)$/);
  if (jobDetailMatch && method === "GET") {
    const rawId = decodeURIComponent(jobDetailMatch[1]!);
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let foundJob: Record<string, any> | null = null;

    if (uuidRe.test(rawId)) {
      const { data: row, error } = await client
        .from("job_listings")
        .select("*")
        .eq("id", rawId)
        .neq("source_type", "dev_sample")
        .or(`user_id.is.null,user_id.eq.${userId}`)
        .maybeSingle();
      if (error) throw mapSupabaseError(error, "Could not load job listing.");
      if (row) {
        foundJob = {
          id: String(row.id),
          userId: row.user_id ?? null,
          sourceType: row.source_type,
          source: row.source_provider ?? (row.source_type === "user_submitted" ? "user_submitted" : "remotive"),
          title: String(row.title),
          company: String(row.company),
          location: String(row.location),
          workMode: row.work_mode,
          employmentType: row.employment_type,
          requiredSkills: row.required_skills ?? [],
          description: String(row.description),
          applyUrl: row.apply_url ?? null,
          createdAt: String(row.created_at),
        };
      }
    } else {
      if (publicLiveJobsCache.jobs.length === 0) {
        await fetchPublicLiveJobsFallback(false);
      }
      foundJob = publicLiveJobsCache.jobs.find((j) => j.id === rawId) ?? null;
    }

    if (!foundJob) {
      throw createCapabilityError("ValidationError", "Job listing not found.", { status: 404, code: "NOT_FOUND" });
    }
    return {
      job: foundJob,
      sourceStatus: "cached_job_record",
      urlValidated: false,
      validationNotice: "Cached job details. Live employer URL check requires the deployed backend service.",
    } as T;
  }

  // /ai
  if (pathname === "/ai/conversations" && method === "GET") {
    const { data } = await client
      .from("ai_conversations")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });
    return { conversations: data ?? [] } as T;
  }

  if (pathname === "/ai/conversations" && method === "POST") {
    const { data: conversation, error } = await client
      .from("ai_conversations")
      .insert({ user_id: userId, title: body.title || "Career Copilot" })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { conversation } as T;
  }

  const convMatch = pathname.match(/^\/ai\/conversations\/([^/]+)$/);
  if (convMatch && method === "GET") {
    const id = convMatch[1]!;
    const [{ data: conversation }, { data: messages }] = await Promise.all([
      client.from("ai_conversations").select("*").eq("id", id).eq("user_id", userId).maybeSingle(),
      client.from("ai_messages").select("*").eq("conversation_id", id).order("created_at", { ascending: true }),
    ]);
    return {
      conversation,
      messages: (messages ?? []).map((m: Record<string, any>) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        evidenceRefs: m.evidence_refs ?? [],
        createdAt: m.created_at,
      })),
    } as T;
  }

  if (convMatch && method === "DELETE") {
    await client.from("ai_conversations").delete().eq("id", convMatch[1]!).eq("user_id", userId);
    return { deleted: true } as T;
  }

  const msgMatch = pathname.match(/^\/ai\/conversations\/([^/]+)\/messages$/);
  if (msgMatch && method === "POST") {
    const convId = msgMatch[1]!;
    const content = String(body.content || "").trim();
    const bundle = await fetchUnifiedBundle(client, userId, email);
    const gaps = classifySkillGaps(bundle.scoringInput);
    const strong = gaps.filter((g) => g.status === "strong").map((g) => g.skill);
    const missing = gaps.filter((g) => g.status === "needs_evidence").map((g) => g.skill);

    await client.from("ai_messages").insert({
      conversation_id: convId,
      user_id: userId,
      role: "user",
      content,
    });

    const qLower = content.toLowerCase();
    let reply: string;
    if (qLower.includes("resume")) {
      reply =
        bundle.resumes.length === 0
          ? `[Offline Profile Summary — not Gemini AI]\n\nVerified status: You haven't generated a WeResume resume yet, with ${bundle.projects.length} project(s) and ${bundle.skills.length} skill(s) recorded.\n\nSuggestion: Generate your first living resume in the Resume tab, then add measurable outcomes.`
          : `[Offline Profile Summary — not Gemini AI]\n\nVerified facts: You have ${bundle.resumes.length} resume(s) targeting ${bundle.scoringInput.targetRole}, with ${bundle.projects.length} project(s) and ${bundle.experiences.length} experience entry(s).\n\nSuggestion: Highlight impact metrics and verify ${missing.slice(0, 2).join(" and ") || "project links"} with repository evidence.`;
    } else if (qLower.includes("roadmap") || qLower.includes("30-day") || qLower.includes("plan")) {
      reply = `[Offline Profile Summary — not Gemini AI]\n\nFor ${bundle.scoringInput.targetRole}, your current readiness score is ${bundle.readiness.totalScore}/100.\n\nSuggested focus:\n1. Close evidence gaps: ${missing.slice(0, 3).join(", ") || "add deeper benchmarks"}.\n2. Ship one project with automated tests and a live URL.\n3. Run an ATS check from the Resume tab.`;
    } else {
      reply = `[Offline Profile Summary — not Gemini AI]\n\nBased on your WeResume profile for ${bundle.scoringInput.targetRole} (readiness ${bundle.readiness.totalScore}/100):\n• Verified strengths: ${strong.length > 0 ? strong.join(", ") : "no strong verified skills yet"}.\n• Evidence gaps: ${missing.length > 0 ? missing.slice(0, 4).join(", ") : "none across core benchmarks"}.\n• Connected sources: ${bundle.connectedAccounts.filter((a) => a.status === "connected").map((a) => a.provider).join(", ") || "none connected yet"}.\n\nDeploy or connect the WeResume backend API for live Gemini 2.5 Flash reasoning.`;
    }

    const evidenceRefs = [
      { label: `Target Role: ${bundle.scoringInput.targetRole}` },
      { label: `Readiness: ${bundle.readiness.totalScore}/100` },
    ];
    const { data: assistantMsg, error } = await client
      .from("ai_messages")
      .insert({
        conversation_id: convId,
        user_id: userId,
        role: "assistant",
        content: reply,
        evidence_refs: evidenceRefs,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    return {
      message: {
        id: assistantMsg.id,
        role: assistantMsg.role,
        content: assistantMsg.content,
        evidenceRefs: assistantMsg.evidence_refs ?? [],
      },
      isDeterministicFallback: true,
      disclaimer: "Offline profile-based summary (not generated by Gemini). Responses are career guidance, not a hiring guarantee.",
    } as T;
  }

  // /linkedin/* & /profile-imports/*
  if (pathname === "/linkedin/start" && method === "POST") {
    const sb = getMobileSupabaseClient();
    if (!sb) {
      throw new Error("LinkedIn sign-in configuration is incomplete on the backend.");
    }
    const redirectTo = typeof body.redirectTo === "string" && body.redirectTo ? body.redirectTo : undefined;
    const { data, error } = await sb.auth.signInWithOAuth({
      provider: "linkedin_oidc",
      options: {
        ...(redirectTo ? { redirectTo } : {}),
        skipBrowserRedirect: true,
        scopes: "openid profile email",
      },
    });
    if (error || !data?.url) {
      throw new Error(error?.message || "Could not start LinkedIn OAuth authorization.");
    }
    return {
      requiresRedirect: true,
      authorizationUrl: data.url,
      account: null,
    } as T;
  }

  if (pathname === "/linkedin/status" && method === "GET") {
    const { data: acc } = await client
      .from("connected_accounts")
      .select("*")
      .eq("user_id", userId)
      .eq("provider", "linkedin")
      .maybeSingle();
    if (!acc) {
      return {
        configured: false,
        status: "not_connected",
        connected: false,
        identityOnly: true,
        account: null,
        identity: null,
      } as T;
    }
    const md = (acc.metadata as Record<string, unknown>) ?? {};
    return {
      configured: true,
      status: acc.status === "needs_attention" ? "failed" : acc.status === "disconnected" ? "not_connected" : "connected",
      connected: acc.status === "connected",
      identityOnly: true,
      account: acc,
      identity: {
        subjectId: (md.oidcSubject as string | null) ?? acc.external_user_id ?? null,
        name: (md.name as string | null) ?? null,
        email: (md.email as string | null) ?? null,
        emailVerified: typeof md.emailVerified === "boolean" ? md.emailVerified : null,
        picture: (md.picture as string | null) ?? null,
        profileUrl: (md.profileUrl as string | null) ?? null,
        scopes: acc.scopes ?? [],
        lastSyncedAt: acc.last_synced_at ?? null,
        lastError: acc.last_error ?? null,
      },
    } as T;
  }

  if (pathname === "/linkedin/disconnect" && method === "POST") {
    await client.from("connected_accounts").delete().eq("user_id", userId).eq("provider", "linkedin");
    return { disconnected: true } as T;
  }

  if (pathname === "/profile-imports/jobs" && method === "GET") {
    const { data: jobs } = await client
      .from("profile_import_jobs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);
    return {
      jobs: (jobs ?? []).map((j: Record<string, any>) => ({
        id: j.id,
        source: j.source,
        status: j.status,
        fileName: j.file_name,
        missingCategories: j.missing_categories ?? [],
        warnings: j.warnings ?? [],
        errorMessage: j.error_message,
        completedAt: j.completed_at,
        createdAt: j.created_at,
      })),
    } as T;
  }

  const importJobDetailMatch = pathname.match(/^\/profile-imports\/jobs\/([^/]+)$/);
  if (importJobDetailMatch && method === "GET") {
    const jobId = importJobDetailMatch[1]!;
    const [{ data: job, error: jobErr }, { data: recs, error: recErr }] = await Promise.all([
      client.from("profile_import_jobs").select("*").eq("id", jobId).eq("user_id", userId).maybeSingle(),
      client
        .from("profile_import_records")
        .select("*")
        .eq("job_id", jobId)
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
    ]);
    if (jobErr) throw mapSupabaseError(jobErr, "Could not load import job.");
    if (recErr) throw mapSupabaseError(recErr, "Could not load extracted records.");
    if (!job) throw createCapabilityError("ValidationError", "Profile import job not found.", { status: 404, code: "NOT_FOUND" });
    return {
      job: {
        id: job.id,
        source: job.source,
        status: job.status,
        fileName: job.file_name,
        missingCategories: job.missing_categories ?? [],
        warnings: job.warnings ?? [],
        errorMessage: job.error_message,
        completedAt: job.completed_at,
        createdAt: job.created_at,
      },
      records: (recs ?? []).map((r: Record<string, any>) => ({
        id: r.id,
        jobId: r.job_id,
        category: r.category,
        originalValue: r.original_value,
        normalizedValue: r.normalized_value,
        source: r.source,
        confidenceScore: Number(r.confidence_score ?? 0.75),
        reviewStatus: r.review_status,
        isDuplicate: Boolean(r.is_duplicate),
        duplicateOf: r.duplicate_of,
        duplicateReason: r.duplicate_reason,
        warnings: r.warnings ?? [],
      })),
    } as T;
  }

  if (importJobDetailMatch && method === "DELETE") {
    const jobId = importJobDetailMatch[1]!;
    const { data: deleted, error } = await client
      .from("profile_import_jobs")
      .delete()
      .eq("id", jobId)
      .eq("user_id", userId)
      .select("id");
    if (error) throw mapSupabaseError(error, "Could not delete profile import job.");
    if (!deleted || deleted.length === 0) {
      throw createCapabilityError("ValidationError", "Profile import job not found.", { status: 404, code: "NOT_FOUND" });
    }
    return { deleted: true, jobId } as T;
  }

  const importRecordPatchMatch = pathname.match(/^\/profile-imports\/(?:jobs\/([^/]+)\/)?records\/([^/]+)$/);
  if (importRecordPatchMatch && method === "PATCH") {
    const jobId = importRecordPatchMatch[1];
    const recordId = importRecordPatchMatch[2]!;
    const validStatuses = new Set(["pending_review", "accepted", "edited", "rejected"]);
    const patchPayload: Record<string, unknown> = {};
    if (body.reviewStatus !== undefined) {
      if (!validStatuses.has(String(body.reviewStatus))) {
        throw createCapabilityError("ValidationError", "Invalid reviewStatus value.", { status: 400 });
      }
      patchPayload.review_status = body.reviewStatus;
    }
    if (body.normalizedValue !== undefined) {
      if (!body.normalizedValue || typeof body.normalizedValue !== "object") {
        throw createCapabilityError("ValidationError", "normalizedValue must be an object.", { status: 400 });
      }
      patchPayload.normalized_value = body.normalizedValue;
    }
    if (Object.keys(patchPayload).length === 0) {
      throw createCapabilityError("ValidationError", "Provide reviewStatus or normalizedValue to update.", { status: 400 });
    }
    let queryBuilder = client
      .from("profile_import_records")
      .update(patchPayload)
      .eq("id", recordId)
      .eq("user_id", userId);
    if (jobId) {
      queryBuilder = queryBuilder.eq("job_id", jobId);
    }
    const { data: updated, error } = await queryBuilder.select("*").single();
    if (error || !updated) throw mapSupabaseError(error, "Extracted import record not found.");
    return {
      record: {
        id: updated.id,
        jobId: updated.job_id,
        category: updated.category,
        originalValue: updated.original_value,
        normalizedValue: updated.normalized_value,
        source: updated.source,
        confidenceScore: Number(updated.confidence_score ?? 0.75),
        reviewStatus: updated.review_status,
        isDuplicate: Boolean(updated.is_duplicate),
        duplicateOf: updated.duplicate_of,
        duplicateReason: updated.duplicate_reason,
        warnings: updated.warnings ?? [],
      },
    } as T;
  }

  // /privacy/export
  if (pathname === "/privacy/export" && method === "GET") {
    const bundle = await fetchUnifiedBundle(client, userId, email);
    return { exportedAt: new Date().toISOString(), ...bundle } as T;
  }

  throw createBackendRequiredError(`${method} ${pathname}`, "requires a reachable WeResume HTTPS backend server");
}
