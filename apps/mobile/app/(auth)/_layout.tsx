import { Stack } from "expo-router";
import { weResumeColors } from "../../src/theme/tokens";

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: weResumeColors.background } }}>
      <Stack.Screen name="welcome" />
      <Stack.Screen name="sign-in" />
    </Stack>
  );
}
