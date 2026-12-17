/**
 * Exact design tokens extracted from Figma (`01 · Editorial Direction`, QZQdASCYgC394jmJY2tqgx).
 */
export const weResumeColors = {
  background: "#f7f2e9",
  surface: "#fffdf8",
  surfaceCardAlt: "#fffcf8",
  surfaceRaised: "#efe8de",
  surfaceSoftTint: "#f8f1e9",
  border: "#ded5c9",
  borderSubtle: "#eee5db",
  textPrimary: "#251923",
  textSecondary: "#756d68",
  textMuted: "#8b817b",
  accent: "#e96858",
  accentSoft: "#f9e8e2",
  success: "#547a62",
  successSoft: "#eaf1ec",
  warning: "#c98528",
  warningSoft: "#fbf2e3",
  danger: "#b83b3b",
  dangerSoft: "#faeaea",
  white: "#ffffff",
} as const;

export const weResumeRadii = {
  device: 28,
  heroPanel: 22,
  photo: 18,
  card: 16,
  buttonPrimary: 14,
  buttonSecondary: 12,
  tileIcon: 12,
  actionChip: 8,
  pill: 999,
} as const;

export const weResumeSpacing = {
  screenHorizontal: 22,
  screenTop: 18,
  screenBottom: 24,
  sectionGap: 15,
  cardPadding: 16,
  compactCardPadding: 14,
  elementGap: 9,
  chipGap: 8,
} as const;

export const weResumeFonts = {
  regular: "Poppins_400Regular",
  medium: "Poppins_500Medium",
  semiBold: "Poppins_600SemiBold",
  bold: "Poppins_700Bold",
} as const;

export const platformBrandColors: Record<string, { bg: string; fg: string; code: string; name: string }> = {
  github: { bg: "#24292f", fg: "#ffffff", code: "GH", name: "GitHub" },
  linkedin: { bg: "#0a66c2", fg: "#ffffff", code: "in", name: "LinkedIn" },
  leetcode: { bg: "#f5a623", fg: "#2a2630", code: "LC", name: "LeetCode" },
  codeforces: { bg: "#1f3b73", fg: "#ffffff", code: "CF", name: "Codeforces" },
  codechef: { bg: "#6b4636", fg: "#ffffff", code: "CC", name: "CodeChef" },
  geeksforgeeks: { bg: "#2f8d46", fg: "#ffffff", code: "GFG", name: "GeeksforGeeks" },
  hackerrank: { bg: "#1ba94c", fg: "#ffffff", code: "HR", name: "HackerRank" },
  unstop: { bg: "#5b55d6", fg: "#ffffff", code: "U", name: "Unstop" },
};
