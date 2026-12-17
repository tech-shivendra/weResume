import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEYBOARD_FOCUS_CLEARANCE,
  resolveAndroidFallbackKeyboardPadding,
  resolveKeyboardAvoidingBehavior,
  resolveKeyboardScrollDelta,
} from "./keyboardAvoidance";

const mobileRoot = path.resolve(__dirname, "../..");

describe("Stage 7D — Android Keyboard Avoidance & Email Auth Form Accessibility", () => {
  it("enables padding keyboard avoidance on both iOS and Android without hardcoded device pixels", () => {
    expect(resolveKeyboardAvoidingBehavior("ios")).toBe("padding");
    expect(resolveKeyboardAvoidingBehavior("android")).toBe("padding");
    expect(resolveKeyboardAvoidingBehavior("web")).toBeUndefined();

    const weResumeScreenSrc = fs.readFileSync(path.join(mobileRoot, "src/components/WeResumeScreen.tsx"), "utf8");
    expect(weResumeScreenSrc).toContain("resolveKeyboardAvoidingBehavior(Platform.OS)");
    expect(weResumeScreenSrc).toContain("resolveAndroidFallbackKeyboardPadding");
    expect(weResumeScreenSrc).toContain("resolveKeyboardScrollDelta");
    expect(weResumeScreenSrc).toContain('keyboardShouldPersistTaps="handled"');
    expect(weResumeScreenSrc).toContain("resolveWeResumeSafeAreaEdges(Boolean(footer), safeAreaBottom)");
    expect(weResumeScreenSrc).not.toContain("2196");
    expect(weResumeScreenSrc).not.toContain("2340");
  });

  it("applies fallback IME padding only on Android when edge-to-edge prevents resize and screenY reports no overlap", () => {
    // Edge-to-edge Android 17 scenario where KeyboardAvoidingView already detects overlap (screenY < bottom) -> 0 fallback
    expect(
      resolveAndroidFallbackKeyboardPadding({
        platformOs: "android",
        keyboardHeight: 292,
        keyboardScreenY: 440,
        containerTopY: 34,
        containerHeight: 698,
        unobscuredHeight: 698,
      }),
    ).toBe(0);

    // Edge-to-edge OEM case where screenY was NOT reduced (screenY >= bottom) -> apply exact imeHeight fallback
    expect(
      resolveAndroidFallbackKeyboardPadding({
        platformOs: "android",
        keyboardHeight: 292,
        keyboardScreenY: 732,
        containerTopY: 34,
        containerHeight: 698,
        unobscuredHeight: 698,
      }),
    ).toBe(292);

    // Legacy Android where OS adjustResize already shrank the container -> 0 extra padding (no double padding)
    expect(
      resolveAndroidFallbackKeyboardPadding({
        platformOs: "android",
        keyboardHeight: 292,
        keyboardScreenY: 440,
        containerTopY: 34,
        containerHeight: 406,
        unobscuredHeight: 698,
      }),
    ).toBe(0);

    // iOS never triggers Android fallback padding
    expect(
      resolveAndroidFallbackKeyboardPadding({
        platformOs: "ios",
        keyboardHeight: 300,
        keyboardScreenY: 732,
        containerTopY: 44,
        containerHeight: 688,
        unobscuredHeight: 688,
      }),
    ).toBe(0);
  });

  it("scrolls focused email input and Send verification code clearance above IME without clipping input top", () => {
    // Mirrors Samsung SM-S921E dp coordinates when IME opens (visible window 34..440dp)
    const delta = resolveKeyboardScrollDelta({
      inputTopY: 415,
      inputHeight: 48,
      visibleTopY: 34,
      visibleBottomY: 440,
    });

    // 415 + 48 + 84 - 440 = 107dp -> lifts email field to 308..356dp and keeps CTA below it above 440dp
    expect(delta).toBe(415 + 48 + DEFAULT_KEYBOARD_FOCUS_CLEARANCE - 440);
    expect(415 - delta).toBeGreaterThanOrEqual(34 + 12);
    expect(415 + 48 + 56 - delta).toBeLessThanOrEqual(440);

    // Already well inside viewport -> 0 jump
    expect(
      resolveKeyboardScrollDelta({
        inputTopY: 160,
        inputHeight: 48,
        visibleTopY: 34,
        visibleBottomY: 440,
      }),
    ).toBe(0);

    // Very large input near top of ScrollView still clamps to preserve focused top edge visibility
    const clampedDelta = resolveKeyboardScrollDelta({
      inputTopY: 50,
      inputHeight: 420,
      visibleTopY: 34,
      visibleBottomY: 440,
    });
    expect(clampedDelta).toBe(4);
  });

  it("preserves Email sign-in structure, validation, and bottom safe-area usage without modifying auth logic", () => {
    const signInSrc = fs.readFileSync(path.join(mobileRoot, "app/(auth)/sign-in.tsx"), "utf8");

    expect(signInSrc).toContain("<WeResumeScreen safeAreaBottom>");
    expect(signInSrc).toContain('placeholder="you@example.com"');
    expect(signInSrc).toContain('title="Send verification code"');
    expect(signInSrc).toContain('Enter a valid email address.');
    expect(signInSrc).toContain("Back to LinkedIn sign-in");
  });
});
