import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const mobileRoot = path.resolve(__dirname, "../..");

describe("Issue 3 — Email Auth Safe-Area & Navigation-Bar Layout", () => {
  it("enables bottom safe-area edges on auth screens via SafeAreaView without hardcoded pixel offsets", () => {
    const weResumeScreenSrc = fs.readFileSync(path.join(mobileRoot, "src/components/WeResumeScreen.tsx"), "utf8");
    const signInSrc = fs.readFileSync(path.join(mobileRoot, "app/(auth)/sign-in.tsx"), "utf8");
    const welcomeSrc = fs.readFileSync(path.join(mobileRoot, "app/(auth)/welcome.tsx"), "utf8");

    expect(weResumeScreenSrc).toContain("resolveWeResumeSafeAreaEdges");
    expect(weResumeScreenSrc).toContain('["top", "left", "right", "bottom"]');
    expect(weResumeScreenSrc).toContain('keyboardShouldPersistTaps="handled"');
    expect(weResumeScreenSrc).not.toContain("2196");
    expect(weResumeScreenSrc).not.toContain("2340");

    expect(signInSrc).toContain("<WeResumeScreen safeAreaBottom>");
    expect(welcomeSrc).toContain("<WeResumeScreen safeAreaBottom>");
    expect(signInSrc).not.toContain("2196");
    expect(weResumeScreenSrc).not.toContain("ImageBackground");
    expect(weResumeScreenSrc).toContain('pointerEvents="none"');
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
