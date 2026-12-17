import { Stack } from "expo-router";
import { weResumeColors } from "../../src/theme/tokens";

export default function OnboardingLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: weResumeColors.background } }}>
      <Stack.Screen name="target-role" />
    </Stack>
  );
}
