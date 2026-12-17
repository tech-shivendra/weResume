import { describe, expect, it } from "vitest";
import { classifySkillGaps, computeCareerReadiness, computeJobMatchScore, evaluateAtsHeuristic, } from "./scoring.js";
describe("computeCareerReadiness", () => {
    it("computes low readiness for an empty profile instead of returning a hardcoded 78", () => {
        const result = computeCareerReadiness({
            targetRole: "Frontend Developer",
            fullName: "Alex Morgan",
            headline: null,
            summary: null,
            country: null,
            skills: [],
            projects: [],
            experiences: [],
            educationCount: 0,
            connectedProvidersCount: 0,
            codingSolvedCount: 0,
            hasApprovedResume: false,
        });
        expect(result.totalScore).toBeLessThan(20);
        expect(result.totalScore).not.toBe(78);
        expect(result.missingEvidence.length).toBeGreaterThan(0);
        expect(result.disclaimer).toContain("not a hiring guarantee");
    });
    it("rewards verified skills, projects with links, coding activity, and approved resume", () => {
        const result = computeCareerReadiness({
            targetRole: "Frontend Developer",
            fullName: "Alex Morgan",
            headline: "Frontend Developer",
            summary: "Building accessible React and TypeScript interfaces backed by automated tests.",
            country: "India",
            skills: [
                { name: "React", level: "strong", evidenceCount: 3 },
                { name: "TypeScript", level: "strong", evidenceCount: 2 },
                { name: "JavaScript", level: "strong", evidenceCount: 3 },
                { name: "Testing", level: "developing", evidenceCount: 1 },
                { name: "Accessibility", level: "strong", evidenceCount: 1 },
            ],
            projects: [
                {
                    title: "WeResume UI",
                    description: "React TypeScript accessibility REST APIs testing with Vitest and HTML CSS",
                    techStack: ["React", "TypeScript", "HTML", "CSS"],
                    repoUrl: "https://github.com/alex/weresume",
                    liveUrl: "https://weresume.example.com",
                },
                {
                    title: "ShopFlow",
                    description: "Accessible storefront with JavaScript and REST APIs",
                    techStack: ["JavaScript", "React"],
                    repoUrl: "https://github.com/alex/shopflow",
                },
            ],
            experiences: [{ title: "Frontend Intern", company: "Acme", description: "Built UI" }],
            educationCount: 1,
            connectedProvidersCount: 2,
            codingSolvedCount: 150,
            hasApprovedResume: true,
        });
        expect(result.totalScore).toBeGreaterThanOrEqual(80);
        expect(result.dimensions).toHaveLength(5);
    });
});
describe("classifySkillGaps", () => {
    it("distinguishes strong, developing, and needs_evidence skills", () => {
        const gaps = classifySkillGaps({
            targetRole: "Frontend Developer",
            skills: [
                { name: "React", level: "strong", evidenceCount: 3 },
                { name: "TypeScript", level: "developing", evidenceCount: 1 },
            ],
            projects: [{ title: "App", description: "Built with React", techStack: ["React"] }],
            experiences: [],
            educationCount: 0,
            connectedProvidersCount: 1,
            codingSolvedCount: 0,
            hasApprovedResume: false,
        });
        expect(gaps.find((g) => g.skill === "React")?.status).toBe("strong");
        expect(gaps.find((g) => g.skill === "TypeScript")?.status).toBe("developing");
        expect(gaps.find((g) => g.skill === "Accessibility")?.status).toBe("needs_evidence");
    });
});
describe("evaluateAtsHeuristic & computeJobMatchScore", () => {
    it("identifies matched and missing JD keywords cleanly", () => {
        const resume = `
      Alex Morgan - Frontend Developer
      Summary: Built React and TypeScript applications with REST APIs and reduced load time by 35%.
      Experience: Frontend Intern at Acme
      Projects: Portfolio app https://github.com/alex/app
      Skills: React, TypeScript, JavaScript, HTML, CSS
      Education: B.Tech CS
    `;
        const jd = "Looking for a Frontend Developer skilled in React, TypeScript, Jest, Accessibility, and REST APIs.";
        const analysis = evaluateAtsHeuristic(resume, jd);
        expect(analysis.matchedKeywords).toContain("react");
        expect(analysis.matchedKeywords).toContain("typescript");
        expect(analysis.missingSkills).toContain("jest");
        expect(analysis.missingSkills).toContain("accessibility");
        expect(analysis.overallScore).toBeGreaterThan(40);
        expect(analysis.disclaimer).toContain("Not an employer ATS guarantee");
    });
    it("scores job match transparently", () => {
        const match = computeJobMatchScore({
            targetRole: "Frontend Developer",
            skills: [
                { name: "React", level: "strong", evidenceCount: 2 },
                { name: "TypeScript", level: "strong", evidenceCount: 2 },
            ],
            projects: [{ title: "App", description: "React", techStack: ["React", "TypeScript"] }],
            experiences: [],
            educationCount: 1,
            connectedProvidersCount: 1,
            codingSolvedCount: 50,
            hasApprovedResume: true,
        }, {
            title: "Frontend Developer Intern",
            requiredSkills: ["React", "TypeScript", "Testing"],
            workMode: "remote",
            location: "Bengaluru",
        }, "remote", "Bengaluru");
        expect(match.matchedSkills).toEqual(["React", "TypeScript"]);
        expect(match.missingSkills).toEqual(["Testing"]);
        expect(match.score).toBeGreaterThan(50);
    });
});
