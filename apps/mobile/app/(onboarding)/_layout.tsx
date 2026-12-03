import { Stack } from "expo-router";
import { novaColors } from "../../src/theme/tokens";

export default function OnboardingLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: novaColors.background } }}>
      <Stack.Screen name="target-role" />
    </Stack>
  );
}
