import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const mobileRoot = path.resolve(__dirname, "../..");

describe("Issue 3 — Email Auth Safe-Area & Navigation-Bar Layout", () => {
  it("enables bottom safe-area edges on auth screens via SafeAreaView without hardcoded pixel offsets", () => {
    const novaScreenSrc = fs.readFileSync(path.join(mobileRoot, "src/components/NovaScreen.tsx"), "utf8");
    const signInSrc = fs.readFileSync(path.join(mobileRoot, "app/(auth)/sign-in.tsx"), "utf8");
    const welcomeSrc = fs.readFileSync(path.join(mobileRoot, "app/(auth)/welcome.tsx"), "utf8");

    expect(novaScreenSrc).toContain("resolveNovaSafeAreaEdges");
    expect(novaScreenSrc).toContain('["top", "left", "right", "bottom"]');
    expect(novaScreenSrc).toContain('keyboardShouldPersistTaps="handled"');
    expect(novaScreenSrc).not.toContain("2196");
    expect(novaScreenSrc).not.toContain("2340");

    expect(signInSrc).toContain("<NovaScreen safeAreaBottom>");
    expect(welcomeSrc).toContain("<NovaScreen safeAreaBottom>");
    expect(signInSrc).not.toContain("2196");
    expect(novaScreenSrc).not.toContain("ImageBackground");
    expect(novaScreenSrc).toContain('pointerEvents="none"');
  });

  it("keeps Email auth form compact above bottom controls and preserves API Server, Back, ScrollView, and keyboard support", () => {
    const signInSrc = fs.readFileSync(path.join(mobileRoot, "app/(auth)/sign-in.tsx"), "utf8");

    // Decorative hero illustration only displays in LinkedIn mode so email form + error + bottom controls stay clear of navbar
    expect(signInSrc).toMatch(/mode === "linkedin" \? \(\s*<View style=\{styles\.illustration\}>/);
    expect(signInSrc).toContain("Back to LinkedIn sign-in");
    expect(signInSrc).toContain("API Server:");
    expect(signInSrc).toContain("Send verification code");
    expect(signInSrc).toContain('keyboardType="email-address"');
  });
});
