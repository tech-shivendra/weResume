import { describe, expect, it } from "vitest";
import { novaColors, platformBrandColors } from "./tokens.js";

describe("WeResume Figma Design Tokens", () => {
  it("preserves exact Figma Editorial Direction palette tokens", () => {
    expect(novaColors.background).toBe("#f7f2e9");
    expect(novaColors.surface).toBe("#fffdf8");
    expect(novaColors.surfaceRaised).toBe("#efe8de");
    expect(novaColors.textPrimary).toBe("#251923");
    expect(novaColors.accent).toBe("#e96858");
    expect(novaColors.success).toBe("#547a62");
  });

  it("defines brand marks for all 8 supported platforms", () => {
    expect(Object.keys(platformBrandColors)).toHaveLength(8);
    expect(platformBrandColors.github?.code).toBe("GH");
    expect(platformBrandColors.unstop?.code).toBe("U");
  });
});
