import { describe, expect, it } from "vitest";
import { weResumeColors, platformBrandColors } from "./tokens.js";

describe("WeResume Figma Design Tokens", () => {
  it("preserves exact Figma Editorial Direction palette tokens", () => {
    expect(weResumeColors.background).toBe("#f7f2e9");
    expect(weResumeColors.surface).toBe("#fffdf8");
    expect(weResumeColors.surfaceRaised).toBe("#efe8de");
    expect(weResumeColors.textPrimary).toBe("#251923");
    expect(weResumeColors.accent).toBe("#e96858");
    expect(weResumeColors.success).toBe("#547a62");
  });

  it("defines brand marks for all 8 supported platforms", () => {
    expect(Object.keys(platformBrandColors)).toHaveLength(8);
    expect(platformBrandColors.github?.code).toBe("GH");
    expect(platformBrandColors.unstop?.code).toBe("U");
  });
});
