import { createRequire } from "node:module";
import { evaluateAtsHeuristic, resumeContentToPlainText, type AtsAnalysisResult } from "@nova/shared";
import OpenAI from "openai";
import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import { AppError } from "../middleware/validate.js";

const require = createRequire(import.meta.url);

export async function extractPdfText(buffer: Buffer): Promise<string> {
  // pdf-parse/lib/pdf-parse.js avoids pdf-parse's index.js debug self-test
  const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (buf: Buffer) => Promise<{ text: string }>;
  const data = await pdfParse(buffer);
  const clean = (data.text || "").trim();
  if (clean.length < 20) {
    throw new AppError(400, "Could not extract readable text from this PDF. Try a text-based PDF or select an existing Nova resume.");
  }
  return clean;
}

export async function runAtsAnalysis(
  userId: string,
  input: {
    resumeVersionId?: string;
    resumeText?: string;
    jobTitle?: string;
    jobDescription: string;
  },
) {
  const store = getStore();
  let resumeText = input.resumeText?.trim() ?? "";
  let resumeVersionId: string | null = null;

  if (input.resumeVersionId) {
    const version = await store.getResumeVersion(userId, input.resumeVersionId);
    if (!version) {
      throw new AppError(404, "Selected resume version not found.");
    }
    resumeVersionId = version.id;
    resumeText = resumeContentToPlainText(version.content);
  }

  if (!resumeText) {
    // Fallback to latest active resume if user didn't pass text or version id
    const resumes = await store.listResumes(userId);
    const activeResume = resumes[0];
    if (activeResume?.activeVersionId) {
      const version = await store.getResumeVersion(userId, activeResume.activeVersionId);
      if (version) {
        resumeVersionId = version.id;
        resumeText = resumeContentToPlainText(version.content);
      }
    }
  }

  if (resumeText.length < 30) {
    throw new AppError(400, "Please select an existing resume, upload a PDF, or paste resume text.");
  }

  let result: AtsAnalysisResult = evaluateAtsHeuristic(resumeText, input.jobDescription);

  if (env.openAiApiKey) {
    try {
      const client = new OpenAI({ apiKey: env.openAiApiKey, timeout: 15000 });
      const completion = await client.chat.completions.create({
        model: env.openAiModel,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are Nova ATS Evaluator (prompt v1). Compare the resume text against the job description. Never claim to reproduce an employer's proprietary ATS. Never invent facts not in the resume. Return strict JSON matching: { recommendations: [{ title, reason, suggestedBullet, section }], weakOrUnsupportedClaims: string[] }.",
          },
          {
            role: "user",
            content: `JOB DESCRIPTION:\n${input.jobDescription.slice(0, 6000)}\n\nRESUME:\n${resumeText.slice(0, 8000)}\n\nBASELINE HEURISTIC:\n${JSON.stringify(result)}`,
          },
        ],
      });

      const raw = completion.choices[0]?.message?.content;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AtsAnalysisResult>;
        if (Array.isArray(parsed.recommendations) && parsed.recommendations.length > 0) {
          result = {
            ...result,
            recommendations: parsed.recommendations.slice(0, 5),
            weakOrUnsupportedClaims:
              Array.isArray(parsed.weakOrUnsupportedClaims) && parsed.weakOrUnsupportedClaims.length > 0
                ? parsed.weakOrUnsupportedClaims.slice(0, 5)
                : result.weakOrUnsupportedClaims,
          };
        }
      }
    } catch {
      // Keep deterministic heuristic evaluation on OpenAI timeout/error
    }
  }

  const record = await store.createAtsAnalysis(userId, {
    resumeVersionId,
    jobTitle: input.jobTitle ?? null,
    jobDescription: input.jobDescription,
    overallScore: result.overallScore,
    result,
  });

  return record;
}
