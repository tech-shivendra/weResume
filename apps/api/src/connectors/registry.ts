import type { PlatformProvider } from "@nova/shared";
import { CodeforcesConnector } from "./codeforces.js";
import { VerifiedUrlPlatformConnector } from "./codingPlatforms.js";
import {
  IntegrationManager,
  IntegrationRegistry,
  tokenManager,
  type RoadmapPlatformDescriptor,
} from "./core.js";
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

export const integrationRegistry = new IntegrationRegistry(connectors);
export const integrationManager = new IntegrationManager(integrationRegistry, tokenManager);

export function getConnector(provider: string): PlatformConnector {
  return integrationRegistry.get(provider);
}

export function listPlatformDescriptors(): PlatformDescriptor[] {
  return Object.values(PLATFORM_DESCRIPTORS);
}

export function listComingSoonDescriptors(): RoadmapPlatformDescriptor[] {
  return integrationRegistry.listComingSoon();
}
