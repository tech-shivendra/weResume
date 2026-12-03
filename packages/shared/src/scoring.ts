import type {
  AtsAnalysisResult,
  ReadinessDimension,
  ReadinessResult,
  ResumeContent,
  SkillGapItem,
  SkillLevel,
} from "./schemas.js";

export interface RoleSkillBenchmark {
  core: string[];
  supporting: string[];
}

export const ROLE_SKILL_BENCHMARKS: Record<string, RoleSkillBenchmark> = {
  "Frontend Developer": {
    core: ["JavaScript", "TypeScript", "React", "HTML", "CSS", "REST APIs", "Testing", "Accessibility"],
    supporting: ["Next.js", "Git", "Performance", "State Management", "CI/CD"],
  },
  "Backend Developer": {
    core: ["TypeScript", "Node.js", "Python", "SQL", "PostgreSQL", "REST APIs", "Authentication", "Testing"],
    supporting: ["Redis", "Docker", "System Design", "Caching", "CI/CD"],
  },
  "Full-stack Developer": {
    core: ["TypeScript", "React", "Node.js", "SQL", "PostgreSQL", "REST APIs", "Testing", "Git"],
    supporting: ["Docker", "Authentication", "Deployment", "Accessibility", "System Design"],
  },
  "Mobile Developer": {
    core: ["TypeScript", "React Native", "Expo", "iOS", "Android", "REST APIs", "State Management", "Testing"],
    supporting: ["Navigation", "Offline Storage", "Animations", "CI/CD", "Push Notifications"],
  },
  "Data Analyst": {
    core: ["SQL", "Python", "Excel", "Data Visualization", "Statistics", "Pandas", "Cleaning", "Reporting"],
    supporting: ["Tableau", "Power BI", "A/B Testing", "PostgreSQL", "Storytelling"],
  },
  "AI / ML Engineer": {
    core: ["Python", "PyTorch", "Machine Learning", "LLMs", "SQL", "Evaluation", "APIs", "Data Pipelines"],
    supporting: ["Vector Search", "Docker", "FastAPI", "Statistics", "MLOps"],
  },
  "Software Engineer": {
    core: ["Data Structures", "Algorithms", "Git", "SQL", "Testing", "REST APIs", "System Design", "TypeScript"],
    supporting: ["Docker", "CI/CD", "Debugging", "Cloud", "Documentation"],
  },
};

export interface ScoringProfileInput {
  targetRole: string;
  headline?: string | null;
  summary?: string | null;
  fullName?: string | null;
  country?: string | null;
  skills: Array<{ name: string; level: SkillLevel; evidenceCount: number }>;
  projects: Array<{ title: string; description: string; techStack: string[]; repoUrl?: string | null; liveUrl?: string | null }>;
  experiences: Array<{ title: string; company: string; description: string }>;
  educationCount: number;
  connectedProvidersCount: number;
  codingSolvedCount: number;
  hasApprovedResume: boolean;
}

export function getBenchmarkForRole(targetRole: string): RoleSkillBenchmark {
  return (
    ROLE_SKILL_BENCHMARKS[targetRole] ?? {
      core: ["Problem Solving", "Git", "Documentation", "Testing", "APIs", "Projects"],
      supporting: ["Communication", "Deployment", "System Design"],
    }
  );
}

/**
 * Documented, explainable Career Readiness rubric (0-100).
 * Never returns a hardcoded placeholder; all points derive from verified profile inputs.
 */
export function computeCareerReadiness(input: ScoringProfileInput): ReadinessResult {
  const benchmark = getBenchmarkForRole(input.targetRole);
  const normalizedSkills = new Map<string, { level: SkillLevel; evidenceCount: number }>();
  for (const s of input.skills) {
    normalizedSkills.set(s.name.toLowerCase(), { level: s.level, evidenceCount: s.evidenceCount });
  }

  const projectText = input.projects
    .map((p) => `${p.title} ${p.description} ${p.techStack.join(" ")}`.toLowerCase())
    .join(" ");

  let matchedWeight = 0;
  const missingCore: string[] = [];
  for (const skill of benchmark.core) {
    const key = skill.toLowerCase();
    const entry = normalizedSkills.get(key);
    const inProject = projectText.includes(key);
    if (entry?.level === "strong" || (entry && inProject)) {
      matchedWeight += 1;
    } else if (entry || inProject) {
      matchedWeight += 0.6;
    } else {
      missingCore.push(skill);
    }
  }
  const skillScore = Math.round((matchedWeight / Math.max(1, benchmark.core.length)) * 25);

  const projectsWithLinks = input.projects.filter((p) => Boolean(p.repoUrl || p.liveUrl)).length;
  const projectScore = Math.min(
    25,
    input.projects.length * 6 + projectsWithLinks * 2 + (input.projects.some((p) => p.liveUrl) ? 3 : 0),
  );

  const codingPoints = Math.min(10, Math.floor(input.codingSolvedCount / 25));
  const expPoints = Math.min(10, input.experiences.length * 5);
  const activityScore = Math.min(20, codingPoints + expPoints);

  let completenessChecks = 0;
  if (input.fullName) completenessChecks += 1;
  if (input.headline) completenessChecks += 1;
  if (input.summary && input.summary.trim().length >= 30) completenessChecks += 1;
  if (input.country) completenessChecks += 1;
  if (input.educationCount > 0) completenessChecks += 1;
  if (input.connectedProvidersCount > 0) completenessChecks += 1;
  const completenessScore = Math.round((completenessChecks / 6) * 15);

  const resumeScore = input.hasApprovedResume
    ? 15
    : input.projects.length > 0 || input.experiences.length > 0
      ? 6
      : 0;

  const dimensions: ReadinessDimension[] = [
    {
      key: "skill_alignment",
      label: "Skill alignment",
      score: skillScore,
      maxScore: 25,
      explanation:
        missingCore.length === 0
          ? `Strong alignment with core ${input.targetRole} skills.`
          : `Missing verified evidence for: ${missingCore.slice(0, 4).join(", ")}.`,
    },
    {
      key: "project_evidence",
      label: "Project evidence",
      score: projectScore,
      maxScore: 25,
      explanation:
        input.projects.length === 0
          ? "No projects added or synced yet."
          : `${input.projects.length} project(s) recorded (${projectsWithLinks} with repository or live links).`,
    },
    {
      key: "experience_activity",
      label: "Experience & coding activity",
      score: activityScore,
      maxScore: 20,
      explanation: `${input.experiences.length} experience entry(s) and ${input.codingSolvedCount} verified coding problem(s).`,
    },
    {
      key: "profile_completeness",
      label: "Profile completeness",
      score: completenessScore,
      maxScore: 15,
      explanation: `${completenessChecks} of 6 foundational profile fields completed.`,
    },
    {
      key: "resume_quality",
      label: "Resume readiness",
      score: resumeScore,
      maxScore: 15,
      explanation: input.hasApprovedResume
        ? "Approved living resume is active."
        : "Generate and approve a resume version to unlock full resume readiness points.",
    },
  ];

  const totalScore = dimensions.reduce((sum, d) => sum + d.score, 0);

  const missingEvidence: string[] = [];
  if (missingCore.length > 0) {
    missingEvidence.push(`Core ${input.targetRole} skills lacking evidence: ${missingCore.slice(0, 3).join(", ")}`);
  }
  if (input.projects.length < 2) {
    missingEvidence.push("Add or sync at least 2 projects with repository or deployment links.");
  }
  if (!input.hasApprovedResume) {
    missingEvidence.push("Generate and approve your first living resume.");
  }
  if (input.connectedProvidersCount === 0) {
    missingEvidence.push("Connect GitHub or a coding platform to verify activity automatically.");
  }

  let summary = "Early foundation. Connect platforms or add projects to build verified signal.";
  if (totalScore >= 80) {
    summary = "Strong readiness backed by verified projects and core skills.";
  } else if (totalScore >= 55) {
    summary = "Good momentum. A few targeted evidence gaps remain.";
  } else if (totalScore >= 30) {
    summary = "Building momentum. Add verified projects and resume proof.";
  }

  return {
    totalScore,
    summary,
    dimensions,
    missingEvidence,
    disclaimer:
      "Readiness score reflects documented profile evidence against role benchmarks. It is not a hiring guarantee.",
  };
}

export function classifySkillGaps(input: ScoringProfileInput): SkillGapItem[] {
  const benchmark = getBenchmarkForRole(input.targetRole);
  const allBenchmarkSkills = [...benchmark.core, ...benchmark.supporting.slice(0, 2)];
  const skillMap = new Map(input.skills.map((s) => [s.name.toLowerCase(), s]));
  const projectText = input.projects
    .map((p) => `${p.title} ${p.description} ${p.techStack.join(" ")}`.toLowerCase())
    .join(" ");

  return allBenchmarkSkills.map((skill) => {
    const key = skill.toLowerCase();
    const record = skillMap.get(key);
    const inProjects = projectText.includes(key);

    if (record?.level === "strong" || (record && record.evidenceCount >= 2 && inProjects)) {
      return {
        skill,
        status: "strong",
        evidenceSummary: `Strong · ${Math.max(1, record?.evidenceCount ?? 1)} verified project/profile signal(s)`,
        recommendedAction: `Keep showcasing ${skill} outcomes with measurable metrics on your resume.`,
      };
    }

    if (record || inProjects) {
      return {
        skill,
        status: "developing",
        evidenceSummary: inProjects
          ? "Developing · repository/project mention found"
          : "Developing · listed in profile, needs deployed proof",
        recommendedAction: `Ship or document a concrete ${skill} deliverable with tests or live URL.`,
      };
    }

    return {
      skill,
      status: "needs_evidence",
      evidenceSummary: "Needs evidence · no confirmed projects or verified activity",
      recommendedAction: `Build a small focused project demonstrating ${skill} for ${input.targetRole}.`,
    };
  });
}

function tokenizeKeywords(text: string): string[] {
  const stopWords = new Set([
    "the", "and", "for", "with", "that", "this", "from", "your", "will", "have", "are", "you",
    "our", "work", "team", "role", "experience", "skills", "using", "build", "strong", "good",
    "ability", "years", "required", "preferred", "looking", "about", "into", "more", "than",
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+.#/\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  return Array.from(new Set(tokens));
}

const KNOWN_TECH_KEYWORDS = [
  "javascript", "typescript", "react", "react native", "expo", "next.js", "node.js", "express",
  "python", "java", "c++", "sql", "postgresql", "mongodb", "redis", "docker", "kubernetes",
  "git", "rest", "graphql", "html", "css", "tailwind", "testing", "jest", "vitest", "cypress",
  "accessibility", "wcag", "ci/cd", "aws", "gcp", "pytorch", "tensorflow", "pandas", "fastapi",
  "authentication", "oauth", "system design", "linux",
];

export function evaluateAtsHeuristic(resumeText: string, jobDescription: string): AtsAnalysisResult {
  const lowerResume = resumeText.toLowerCase();
  const lowerJd = jobDescription.toLowerCase();

  const jdTechSkills = KNOWN_TECH_KEYWORDS.filter((kw) => lowerJd.includes(kw));
  const fallbackKeywords = tokenizeKeywords(jobDescription).slice(0, 20);
  const targetKeywords = jdTechSkills.length >= 4 ? jdTechSkills : Array.from(new Set([...jdTechSkills, ...fallbackKeywords]));

  const matchedKeywords = targetKeywords.filter((kw) => lowerResume.includes(kw));
  const missingSkills = targetKeywords.filter((kw) => !lowerResume.includes(kw));

  const keywordScore = Math.min(
    100,
    Math.round((matchedKeywords.length / Math.max(1, targetKeywords.length)) * 100),
  );

  const requiredTechMatches = jdTechSkills.filter((kw) => lowerResume.includes(kw));
  const requiredSkillsScore =
    jdTechSkills.length === 0
      ? keywordScore
      : Math.round((requiredTechMatches.length / jdTechSkills.length) * 100);

  const hasMetrics = /\d+%|\d+x|\d+\s*(users|requests|ms|repos|problems|projects)/i.test(resumeText);
  const hasExperienceOrProjectHeading = /(experience|projects|internship|built|developed|implemented)/i.test(resumeText);
  const experienceScore = Math.min(
    100,
    (hasExperienceOrProjectHeading ? 60 : 25) + (hasMetrics ? 25 : 5) + Math.min(15, matchedKeywords.length * 2),
  );

  const sectionCount = ["summary", "experience", "project", "skill", "education"].filter((sec) =>
    lowerResume.includes(sec),
  ).length;
  const wordCount = resumeText.trim().split(/\s+/).length;
  const lengthBonus = wordCount >= 120 && wordCount <= 900 ? 25 : 10;
  const formattingScore = Math.min(100, sectionCount * 15 + lengthBonus);

  const overallScore = Math.round(
    keywordScore * 0.35 + requiredSkillsScore * 0.3 + experienceScore * 0.2 + formattingScore * 0.15,
  );

  const weakClaims: string[] = [];
  if (!hasMetrics) {
    weakClaims.push("Resume lacks measurable outcomes (e.g., latency reduction, test coverage, or user count).");
  }
  if (!lowerResume.includes("http") && !lowerResume.includes("github")) {
    weakClaims.push("No repository or live project URLs detected to substantiate project claims.");
  }

  const recommendations: AtsAnalysisResult["recommendations"] = missingSkills.slice(0, 4).map((skill) => ({
    title: `Add evidence for ${skill}`,
    reason: `"${skill}" appears in the job description but was not found in the selected resume.`,
    suggestedBullet: `Built and documented a feature using ${skill} with verifiable code or test evidence.`,
    section: "projects",
  }));

  if (!hasMetrics) {
    recommendations.push({
      title: "Quantify project & experience impact",
      reason: "Resumes with concrete metrics communicate scope clearly during screening.",
      section: "experience",
    });
  }

  const labelFor = (s: number) => (s >= 80 ? "Strong" : s >= 60 ? "Improve" : "Add proof");

  return {
    overallScore,
    disclaimer:
      "Evidence-based heuristic estimate comparing resume text to the provided job description. Not an employer ATS guarantee.",
    categories: {
      keywordAlignment: {
        score: keywordScore,
        label: labelFor(keywordScore),
        reason: `${matchedKeywords.length} of ${targetKeywords.length} extracted JD keywords matched.`,
      },
      requiredSkills: {
        score: requiredSkillsScore,
        label: labelFor(requiredSkillsScore),
        reason:
          jdTechSkills.length > 0
            ? `${requiredTechMatches.length} of ${jdTechSkills.length} technical skills identified in JD are present.`
            : "Evaluated against general JD terminology.",
      },
      experienceRelevance: {
        score: experienceScore,
        label: labelFor(experienceScore),
        reason: hasMetrics
          ? "Includes action-oriented work and measurable outcomes."
          : "Add concrete metrics and links to strengthen experience proof.",
      },
      formattingAndStructure: {
        score: formattingScore,
        label: labelFor(formattingScore),
        reason: `Detected ${sectionCount} of 5 standard ATS resume sections.`,
      },
    },
    matchedKeywords: matchedKeywords.slice(0, 15),
    missingSkills: missingSkills.slice(0, 10),
    weakOrUnsupportedClaims: weakClaims,
    recommendations,
  };
}

export function resumeContentToPlainText(content: ResumeContent): string {
  const parts: string[] = [
    content.header.fullName,
    content.header.headline,
    [content.header.email, content.header.location].filter(Boolean).join(" · "),
    "SUMMARY",
    content.summary,
    "EXPERIENCE",
    ...content.experiences.map(
      (e) => `${e.title} at ${e.company} (${e.startDate} - ${e.isCurrent ? "Present" : e.endDate ?? ""})\n${e.bullets.join("\n")}`,
    ),
    "PROJECTS",
    ...content.projects.map(
      (p) => `${p.title} (${p.techStack.join(", ")}) ${p.repoUrl ?? ""} ${p.liveUrl ?? ""}\n${p.bullets.join("\n")}`,
    ),
    "TECHNICAL SKILLS",
    content.skills.map((s) => s.name).join(", "),
    "EDUCATION",
    ...content.education.map((ed) => `${ed.degree} - ${ed.institution}`),
  ];
  return parts.filter(Boolean).join("\n\n");
}

export function computeJobMatchScore(
  profile: ScoringProfileInput,
  job: { title: string; requiredSkills: string[]; workMode: string; location: string },
  preferredWorkMode?: string | null,
  preferredCity?: string | null,
): { score: number; matchedSkills: string[]; missingSkills: string[]; explanation: string } {
  const userSkillSet = new Set(profile.skills.map((s) => s.name.toLowerCase()));
  const projectText = profile.projects
    .map((p) => `${p.title} ${p.description} ${p.techStack.join(" ")}`.toLowerCase())
    .join(" ");

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  for (const req of job.requiredSkills) {
    const low = req.toLowerCase();
    if (userSkillSet.has(low) || projectText.includes(low)) {
      matchedSkills.push(req);
    } else {
      missingSkills.push(req);
    }
  }

  const skillRatio =
    job.requiredSkills.length > 0 ? matchedSkills.length / job.requiredSkills.length : 0.5;
  const roleWords = profile.targetRole.toLowerCase().split(/\s+/);
  const titleLower = job.title.toLowerCase();
  const roleOverlap = roleWords.some((w) => w.length > 3 && titleLower.includes(w)) ? 18 : 6;
  const locationBonus =
    preferredWorkMode && job.workMode === preferredWorkMode
      ? 12
      : preferredCity && job.location.toLowerCase().includes(preferredCity.toLowerCase())
        ? 12
        : 5;
  const projectBonus = Math.min(15, profile.projects.length * 5);

  const score = Math.min(99, Math.round(skillRatio * 55 + roleOverlap + locationBonus + projectBonus));
  const explanation =
    missingSkills.length === 0
      ? "Strong skill & preference alignment based on your verified profile (illustrative match estimate)."
      : `Matches ${matchedSkills.length}/${Math.max(1, job.requiredSkills.length)} listed skills; gap in ${missingSkills.slice(0, 2).join(", ")}.`;

  return { score, matchedSkills, missingSkills, explanation };
}
