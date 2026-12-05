import PDFDocument from "pdfkit";
import type { ResumeContent } from "@nova/shared";
import { getStore } from "../db/index.js";
import type { ResumeRecord, ResumeVersionRecord } from "../db/types.js";
import { AppError } from "../middleware/validate.js";
import { recomputeReadiness } from "./profileService.js";
import { syncAllConnectedAccounts } from "./syncService.js";

const DEFAULT_SECTION_ORDER = ["summary", "experience", "projects", "skills", "education", "achievements"];

export async function buildResumeContentFromProfile(
  userId: string,
  options?: { targetRole?: string },
): Promise<{ targetRole: string; content: ResumeContent }> {
  const store = getStore();
  const [profile, prefs, career, experiences, projects, skills, education, achievements, accounts, codingStats, githubRepos] =
    await Promise.all([
      store.getProfile(userId),
      store.getPreferences(userId),
      store.getCareerProfile(userId),
      store.listExperiences(userId),
      store.listProjects(userId),
      store.listUserSkills(userId),
      store.listEducation(userId),
      store.listAchievements(userId),
      store.listConnectedAccounts(userId),
      store.listCodingStats(userId),
      store.listGitHubRepositories(userId),
    ]);

  const targetRole =
    options?.targetRole ||
    (prefs.targetRole === "Custom role" && prefs.customRole ? prefs.customRole : prefs.targetRole);

  const links: Array<{ label: string; url: string }> = [];
  for (const acc of accounts) {
    if (acc.status !== "connected") continue;
    const url = (acc.metadata?.profileUrl as string | undefined) ?? acc.usernameOrUrl;
    if (url && url.startsWith("http")) {
      links.push({ label: acc.provider, url });
    } else if (acc.provider === "github" && acc.usernameOrUrl) {
      links.push({ label: "GitHub", url: `https://github.com/${acc.usernameOrUrl}` });
    }
  }

  const topSkills = skills.slice(0, 6).map((s) => s.name);
  const generatedSummary =
    career.summary?.trim() ||
    `${targetRole} focused on building reliable, well-structured software${
      topSkills.length > 0 ? ` with ${topSkills.slice(0, 4).join(", ")}` : ""
    }${projects.length > 0 ? `, backed by ${projects.length} documented project(s)` : ""}.`;

  const statAchievements = codingStats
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

  // Prioritize analyzed & user-selected GitHub repositories with verified role-accurate highlights
  const resumeGithubProjects = githubRepos
    .filter((r) => r.includedInProfile && r.includedInResume && r.userApproved)
    .map((r) => ({
      id: r.id,
      title: r.name,
      techStack:
        r.analysisReport?.technologies.slice(0, 6) ??
        [r.primaryLanguage, ...r.topics.slice(0, 4)].filter((x): x is string => Boolean(x)),
      bullets:
        r.analysisReport?.resumeHighlights && r.analysisReport.resumeHighlights.length > 0
          ? r.analysisReport.resumeHighlights
          : [
              `${r.userRole === "owner" ? "Built" : `Contributed (${r.userRole}) to`} ${r.fullName}: ${r.description ?? "Source-verified repository"}`,
            ],
      repoUrl: r.htmlUrl,
      liveUrl: r.homepage,
      provenance: "provider" as const,
    }));

  const otherApprovedProjects = projects
    .filter(
      (p) =>
        p.userApproved &&
        !resumeGithubProjects.some((gp) => gp.repoUrl && p.repoUrl && gp.repoUrl === p.repoUrl),
    )
    .map((p) => ({
      id: p.id,
      title: p.title,
      techStack: p.techStack,
      bullets: [p.description],
      repoUrl: p.repoUrl,
      liveUrl: p.liveUrl,
      provenance: p.provenance,
    }));

  const mergedProjects = [...resumeGithubProjects, ...otherApprovedProjects].slice(0, 6);

  const content: ResumeContent = {
    header: {
      fullName: profile?.fullName || "weResume Candidate",
      headline: profile?.headline || targetRole,
      email: profile?.email ?? undefined,
      location: [prefs.preferredCity, prefs.country].filter(Boolean).join(", "),
      links,
    },
    summary: generatedSummary,
    experiences: experiences.map((e) => ({
      id: e.id,
      title: e.title,
      company: e.company,
      location: e.location,
      startDate: e.startDate,
      endDate: e.endDate,
      isCurrent: e.isCurrent,
      bullets: e.description
        .split("\n")
        .map((b) => b.trim())
        .filter(Boolean),
      provenance: e.provenance,
    })),
    projects: mergedProjects,
    skills: skills.map((s) => ({
      name: s.name,
      level: s.level,
      provenance: s.provenance,
    })),
    education: education.map((ed) => ({
      id: ed.id,
      institution: ed.institution,
      degree: ed.degree,
      fieldOfStudy: ed.fieldOfStudy,
      startYear: ed.startYear,
      endYear: ed.endYear,
      grade: ed.grade,
    })),
    achievements: [
      ...achievements.map((a) => ({
        id: a.id,
        title: a.title,
        issuerOrEvent: a.issuerOrEvent,
        type: a.type,
        awardedAt: a.awardedAt,
        credentialUrl: a.credentialUrl,
      })),
      ...statAchievements,
    ],
  };

  return { targetRole, content };
}

export async function generateInitialResume(
  userId: string,
  options?: { title?: string; targetRole?: string },
): Promise<{ resume: ResumeRecord; version: ResumeVersionRecord }> {
  const store = getStore();
  const { targetRole, content } = await buildResumeContentFromProfile(userId, options);

  const resume = await store.createResume(userId, {
    title: options?.title || `${targetRole} Resume`,
    targetRole,
    sectionOrder: DEFAULT_SECTION_ORDER,
  });

  const version = await store.createResumeVersion(userId, {
    resumeId: resume.id,
    versionNumber: 1,
    targetRole,
    changeSummary: "Generated from verified weResume profile",
    approvalState: "approved",
    content,
    pdfStoragePath: null,
  });

  const updatedResume = (await store.updateResume(userId, resume.id, { activeVersionId: version.id }))!;
  await recomputeReadiness(userId);
  return { resume: updatedResume, version };
}

export async function syncAndBuildLatestResume(
  userId: string,
  options?: { title?: string; targetRole?: string },
): Promise<{ resume: ResumeRecord; version: ResumeVersionRecord; syncedProviders: string[] }> {
  const { syncedProviders } = await syncAllConnectedAccounts(userId);
  const store = getStore();
  const existingResumes = await store.listResumes(userId);
  const requestedRole = options?.targetRole?.trim();
  const targetResume = requestedRole
    ? existingResumes.find((r) => r.targetRole.toLowerCase() === requestedRole.toLowerCase())
    : existingResumes[0];

  if (!targetResume) {
    const initial = await generateInitialResume(userId, options);
    return { ...initial, syncedProviders };
  }

  const { targetRole, content } = await buildResumeContentFromProfile(userId, {
    targetRole: options?.targetRole ?? targetResume.targetRole,
  });
  const updated = await createNewResumeVersion(userId, targetResume.id, {
    targetRole,
    changeSummary:
      syncedProviders.length > 0
        ? `One-click sync (${syncedProviders.join(", ")}) & rebuild`
        : "One-click rebuild from latest profile",
    content,
    approvalState: "approved",
  });

  await store.recordUsageLog(userId, {
    actionType: "resume_gen",
    units: 1,
    metadata: { targetRole, versionId: updated.version.id },
  });

  return { ...updated, syncedProviders };
}

export async function createNewResumeVersion(
  userId: string,
  resumeId: string,
  input: {
    targetRole?: string;
    changeSummary: string;
    content: ResumeContent;
    sectionOrder?: string[];
    approvalState: "draft" | "approved";
  },
): Promise<{ resume: ResumeRecord; version: ResumeVersionRecord }> {
  const store = getStore();
  const resume = await store.getResume(userId, resumeId);
  if (!resume) throw new AppError(404, "Resume not found.");

  const versions = await store.listResumeVersions(userId, resumeId);
  const nextNumber = (versions[0]?.versionNumber ?? 0) + 1;

  const version = await store.createResumeVersion(userId, {
    resumeId,
    versionNumber: nextNumber,
    targetRole: input.targetRole ?? resume.targetRole,
    changeSummary: input.changeSummary,
    approvalState: input.approvalState,
    content: input.content,
    pdfStoragePath: null,
  });

  const updatedResume = (await store.updateResume(userId, resumeId, {
    activeVersionId: input.approvalState === "approved" ? version.id : resume.activeVersionId,
    sectionOrder: input.sectionOrder ?? resume.sectionOrder,
    targetRole: input.targetRole ?? resume.targetRole,
  }))!;

  await recomputeReadiness(userId);
  return { resume: updatedResume, version };
}

export async function resolveResumeSuggestion(
  userId: string,
  resumeId: string,
  suggestionId: string,
  action: "accept" | "edit" | "reject",
  editedText?: string,
) {
  const store = getStore();
  const suggestion = await store.getResumeSuggestion(userId, suggestionId);
  if (!suggestion || suggestion.resumeId !== resumeId) {
    throw new AppError(404, "Resume suggestion not found.");
  }

  if (action === "reject") {
    const updated = await store.updateResumeSuggestionStatus(userId, suggestionId, "rejected");
    return { suggestion: updated, newVersion: null };
  }

  const resume = await store.getResume(userId, resumeId);
  if (!resume) throw new AppError(404, "Resume not found.");
  const versions = await store.listResumeVersions(userId, resumeId);
  const baseVersion =
    versions.find((v) => v.id === resume.activeVersionId) ?? versions[0];
  if (!baseVersion) throw new AppError(400, "Resume has no base version.");

  // Clone content into a brand-new version (never mutate approved version in place)
  const nextContent: ResumeContent = structuredClone(baseVersion.content);
  const proposedProj = suggestion.proposedContent.project as
    | ResumeContent["projects"][number]
    | undefined;

  if (suggestion.section === "projects" && proposedProj) {
    const projectToAdd = {
      ...proposedProj,
      bullets: editedText ? [editedText] : proposedProj.bullets,
    };
    const exists = nextContent.projects.some((p) => p.id === projectToAdd.id || p.title === projectToAdd.title);
    if (!exists) {
      nextContent.projects.unshift(projectToAdd);
    }
  } else if (editedText) {
    nextContent.summary = editedText;
  }

  const { version } = await createNewResumeVersion(userId, resumeId, {
    changeSummary: `Approved suggestion: ${suggestion.title}`,
    content: nextContent,
    approvalState: "approved",
  });

  const updatedSuggestion = await store.updateResumeSuggestionStatus(
    userId,
    suggestionId,
    action === "edit" ? "edited" : "accepted",
  );

  return { suggestion: updatedSuggestion, newVersion: version };
}

export async function renderResumePdfBuffer(
  content: ResumeContent,
  sectionOrder: string[] = DEFAULT_SECTION_ORDER,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.font("Helvetica-Bold").fontSize(20).fillColor("#251923").text(content.header.fullName.toUpperCase());
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#e96858").text(content.header.headline);
    const metaParts = [
      content.header.email,
      content.header.location,
      ...content.header.links.map((l) => `${l.label}: ${l.url}`),
    ].filter(Boolean);
    if (metaParts.length > 0) {
      doc.moveDown(0.2).font("Helvetica").fontSize(9).fillColor("#555555").text(metaParts.join("  ·  "));
    }

    doc.moveDown(0.5);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#ded5c9").lineWidth(1).stroke();
    doc.moveDown(0.6);

    const drawHeading = (label: string) => {
      doc.moveDown(0.4).font("Helvetica-Bold").fontSize(10).fillColor("#251923").text(label);
      doc.moveDown(0.2);
    };

    for (const sec of sectionOrder) {
      if (sec === "summary" && content.summary) {
        drawHeading("PROFESSIONAL SUMMARY");
        doc.font("Helvetica").fontSize(10).fillColor("#333333").text(content.summary);
      } else if (sec === "experience" && content.experiences.length > 0) {
        drawHeading("EXPERIENCE");
        for (const exp of content.experiences) {
          doc
            .font("Helvetica-Bold")
            .fontSize(10)
            .fillColor("#251923")
            .text(`${exp.title}  ·  ${exp.company} (${exp.startDate} – ${exp.isCurrent ? "Present" : exp.endDate ?? ""})`);
          for (const b of exp.bullets) {
            doc.font("Helvetica").fontSize(9.5).fillColor("#444444").text(`• ${b}`, { indent: 10 });
          }
          doc.moveDown(0.25);
        }
      } else if (sec === "projects" && content.projects.length > 0) {
        drawHeading("PROJECTS");
        for (const proj of content.projects) {
          const stack = proj.techStack.length > 0 ? `  ·  ${proj.techStack.join(", ")}` : "";
          doc.font("Helvetica-Bold").fontSize(10).fillColor("#251923").text(`${proj.title}${stack}`);
          for (const b of proj.bullets) {
            doc.font("Helvetica").fontSize(9.5).fillColor("#444444").text(`• ${b}`, { indent: 10 });
          }
          if (proj.repoUrl || proj.liveUrl) {
            doc
              .font("Helvetica")
              .fontSize(8.5)
              .fillColor("#666666")
              .text([proj.repoUrl, proj.liveUrl].filter(Boolean).join("  |  "), { indent: 10 });
          }
          doc.moveDown(0.25);
        }
      } else if (sec === "skills" && content.skills.length > 0) {
        drawHeading("TECHNICAL SKILLS");
        doc
          .font("Helvetica")
          .fontSize(9.5)
          .fillColor("#333333")
          .text(content.skills.map((s) => s.name).join(" · "));
      } else if (sec === "education" && content.education.length > 0) {
        drawHeading("EDUCATION");
        for (const ed of content.education) {
          doc
            .font("Helvetica-Bold")
            .fontSize(10)
            .fillColor("#251923")
            .text(`${ed.degree}${ed.fieldOfStudy ? ` · ${ed.fieldOfStudy}` : ""}`);
          doc
            .font("Helvetica")
            .fontSize(9.5)
            .fillColor("#555555")
            .text(`${ed.institution}${ed.endYear ? ` · ${ed.endYear}` : ""}${ed.grade ? ` · ${ed.grade}` : ""}`);
        }
      } else if ((sec === "achievements" || sec === "certifications") && content.achievements.length > 0) {
        const filtered =
          sec === "certifications"
            ? content.achievements.filter((a) => a.type === "certification")
            : content.achievements.filter((a) => a.type !== "certification");
        if (filtered.length > 0) {
          drawHeading(sec === "certifications" ? "CERTIFICATIONS" : "ACHIEVEMENTS & COMPETITIONS");
          for (const a of filtered) {
            doc
              .font("Helvetica")
              .fontSize(9.5)
              .fillColor("#333333")
              .text(`• ${a.title}${a.issuerOrEvent ? ` (${a.issuerOrEvent})` : ""}`);
          }
        }
      }
    }

    doc.end();
  });
}
