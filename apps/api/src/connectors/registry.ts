import type { PlatformProvider } from "@nova/shared";
import { AppError } from "../middleware/validate.js";
import { CodeforcesConnector } from "./codeforces.js";
import { VerifiedUrlPlatformConnector } from "./codingPlatforms.js";
import { GitHubConnector } from "./github.js";
import { LinkedInConnector } from "./linkedin.js";
import { PLATFORM_DESCRIPTORS, type PlatformConnector, type PlatformDescriptor } from "./types.js";

const connectors: Record<PlatformProvider, PlatformConnector> = {
  github: new GitHubConnector(),
  linkedin: new LinkedInConnector(),
  leetcode: new VerifiedUrlPlatformConnector("leetcode"),
  codeforces: new CodeforcesConnector(),
  codechef: new VerifiedUrlPlatformConnector("codechef"),
  geeksforgeeks: new VerifiedUrlPlatformConnector("geeksforgeeks"),
  hackerrank: new VerifiedUrlPlatformConnector("hackerrank"),
  unstop: new VerifiedUrlPlatformConnector("unstop"),
};

export function getConnector(provider: string): PlatformConnector {
  if (!(provider in connectors)) {
    throw new AppError(404, `Unsupported platform provider: ${provider}`);
  }
  return connectors[provider as PlatformProvider];
}

export function listPlatformDescriptors(): PlatformDescriptor[] {
  return Object.values(PLATFORM_DESCRIPTORS);
}
