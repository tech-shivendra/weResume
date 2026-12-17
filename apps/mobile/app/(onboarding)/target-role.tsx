import { EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, TARGET_ROLES, WORK_MODES } from "@nova/shared";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiServerModal } from "../../src/components/ApiServerModal";
import { FilterPill, PlatformMark, PrimaryButton, SecondaryButton } from "../../src/components/NovaButtons";
import { NovaCard, NovaEyebrow, NovaHeadline, NovaSubtitle } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
import {
  isSupabaseConfigured,
  loadOnboardingViaSupabase,
  saveOnboardingViaSupabase,
} from "../../src/lib/supabase";
import { ApiError, isNetworkError, novaApi } from "../../src/services/apiClient";
import { useAuthStore } from "../../src/stores/authStore";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

export default function TargetRoleOnboardingScreen() {
  const router = useRouter();
  const { user, setUser, setVerifiedProfile } = useAuthStore();

  const [step, setStep] = useState<number>(Math.max(2, Math.min(6, user?.onboardingStep ?? 2)));
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [targetRole, setTargetRole] = useState<string>("Frontend Developer");
  const [customRole, setCustomRole] = useState("");
  const [experienceLevel, setExperienceLevel] = useState<string>("Student / Fresher");
  const [customExperience, setCustomExperience] = useState("");
  const [country, setCountry] = useState("India");
  const [preferredCity, setPreferredCity] = useState("");
  const [workMode, setWorkMode] = useState<(typeof WORK_MODES)[number]>("remote");
  const [employmentType, setEmploymentType] = useState<(typeof EMPLOYMENT_TYPES)[number] | null>("internship");
  const [connectedCount, setConnectedCount] = useState(0);
  const [fetchedSkillsCount, setFetchedSkillsCount] = useState(0);
  const [fetchedProjectsCount, setFetchedProjectsCount] = useState(0);
  const [integrations, setIntegrations] = useState<Array<Record<string, any>>>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showServerLink, setShowServerLink] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);

  function applyPreferences(p: Record<string, any>) {
    if (p.targetRole) setTargetRole(String(p.targetRole));
    if (p.customRole) setCustomRole(String(p.customRole));
    if (p.experienceLevel) setExperienceLevel(String(p.experienceLevel));
    if (p.customExperience) setCustomExperience(String(p.customExperience));
    if (p.country) setCountry(String(p.country));
    if (p.preferredCity) setPreferredCity(String(p.preferredCity));
    if (p.workMode) setWorkMode(p.workMode);
    if (p.employmentType) setEmploymentType(p.employmentType);
  }

  const loadInitialOnboarding = useCallback(async () => {
    try {
      const [me, intRes, cpRes] = await Promise.all([
        novaApi.getMe(),
        novaApi.getIntegrations(),
        novaApi.getCareerProfile().catch(() => null),
      ]);
      setFullName(me.profile.fullName ?? "");
      setStep((prev) => Math.max(prev, Math.min(6, me.profile.onboardingStep || 2)));
      applyPreferences(me.preferences as Record<string, any>);
      setIntegrations(intRes.integrations);
      setConnectedCount(intRes.integrations.filter((i) => i.account?.status === "connected").length);
      if (cpRes) {
        setFetchedSkillsCount(Array.isArray(cpRes.skills) ? cpRes.skills.length : 0);
        setFetchedProjectsCount(Array.isArray(cpRes.projects) ? cpRes.projects.length : 0);
      }
      setShowServerLink(false);
    } catch {
      const fallback = await loadOnboardingViaSupabase().catch(() => null);
      if (fallback) {
        setFullName(fallback.profile.fullName ?? "");
        setStep((prev) => Math.max(prev, Math.min(6, fallback.profile.onboardingStep || 2)));
        applyPreferences(fallback.preferences as Record<string, any>);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadInitialOnboarding();
    }, [loadInitialOnboarding]),
  );

  async function savePreferencesAndAdvance(nextStep: number) {
    setErrorMsg(null);
    setShowServerLink(false);
    if (targetRole === "Custom role" && !customRole.trim()) {
      setErrorMsg("Enter your custom target role.");
      return;
    }
    const prefPayload = {
      targetRole,
      customRole: targetRole === "Custom role" ? customRole.trim() : null,
      experienceLevel,
      customExperience: experienceLevel === "Custom" ? customExperience.trim() : null,
      country: country.trim() || "India",
      preferredCity: preferredCity.trim() || null,
      workMode,
      employmentType,
    };
    const cleanName = fullName.trim() || undefined;

    setSaving(true);
    try {
      await novaApi.updatePreferences(prefPayload);
      const res = await novaApi.updateProfile({
        fullName: cleanName,
        onboardingStep: nextStep,
      });
      setUser(res.profile);
      setStep(nextStep);
    } catch (err) {
      if (isNetworkError(err) && isSupabaseConfigured()) {
        try {
          const savedProfile = await saveOnboardingViaSupabase({
            fullName: cleanName,
            onboardingStep: nextStep,
            preferences: prefPayload,
          });
          setUser(savedProfile);
          setStep(nextStep);
          return;
        } catch (sbErr) {
          setErrorMsg(sbErr instanceof Error ? sbErr.message : "Could not save onboarding progress.");
          setShowServerLink(true);
          return;
        }
      }
      if (isNetworkError(err)) {
        setShowServerLink(true);
      }
      setErrorMsg(err instanceof Error ? err.message : "Could not save onboarding progress.");
    } finally {
      setSaving(false);
    }
  }

  async function finishOnboarding() {
    setSaving(true);
    setErrorMsg(null);
    setShowServerLink(false);
    const cleanName = fullName.trim() || undefined;
    const headline = targetRole === "Custom role" && customRole ? customRole : targetRole;

    try {
      const res = await novaApi.updateProfile({
        fullName: cleanName,
        headline,
        onboardingStep: 6,
        onboardingCompleted: true,
      });
      if (connectedCount > 0) {
        await novaApi.syncAndBuildResume({ targetRole: headline }).catch(() => {});
      }
      await setVerifiedProfile(res.profile);
      router.replace("/(tabs)");
    } catch (err) {
      if (isNetworkError(err) && isSupabaseConfigured()) {
        try {
          const savedProfile = await saveOnboardingViaSupabase({
            fullName: cleanName,
            headline,
            onboardingStep: 6,
            onboardingCompleted: true,
          });
          await setVerifiedProfile(savedProfile);
          router.replace("/(tabs)");
          return;
        } catch (sbErr) {
          setErrorMsg(sbErr instanceof Error ? sbErr.message : "Failed to complete onboarding.");
          setShowServerLink(true);
          return;
        }
      }
      if (isNetworkError(err)) {
        setShowServerLink(true);
      }
      setErrorMsg(err instanceof Error ? err.message : "Failed to complete onboarding.");
    } finally {
      setSaving(false);
    }
  }

  const displayStep = Math.min(4, Math.max(1, step - 1));

  const footerContent = (
    <>
      {errorMsg ? (
        <View style={styles.footerErrorWrap}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          {showServerLink ? (
            <Pressable onPress={() => setServerModalOpen(true)}>
              <Text style={styles.serverFixLink}>Configure API Server URL</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {step <= 3 ? (
        <PrimaryButton
          title="Continue to connections"
          onPress={() => void savePreferencesAndAdvance(4)}
          loading={saving}
        />
      ) : null}

      {step === 4 ? (
        <>
          <PrimaryButton title="Review initial profile" onPress={() => setStep(5)} />
          <SecondaryButton title="Skip for now" onPress={() => setStep(5)} />
        </>
      ) : null}

      {step >= 5 ? (
        <>
          <PrimaryButton title="Open WeResume dashboard" onPress={finishOnboarding} loading={saving} />
          <SecondaryButton title="Edit preferences" onPress={() => setStep(2)} />
        </>
      ) : null}
    </>
  );

  return (
    <NovaScreen footer={footerContent}>
      <NovaEyebrow>{`ONBOARDING  ·  STEP 0${displayStep} OF 04`}</NovaEyebrow>

      {step <= 3 ? (
        <>
          <NovaHeadline>Where do you want to go?</NovaHeadline>
          <NovaSubtitle>
            Choose a target role and experience level. WeResume will use this to make your resume and insights relevant.
          </NovaSubtitle>

          <NovaCard>
            <Text style={styles.sectionLabel}>Your name</Text>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Alex Morgan"
              placeholderTextColor={novaColors.textMuted}
              style={styles.input}
            />
          </NovaCard>

          <NovaCard>
            <Text style={styles.sectionLabel}>Choose your direction</Text>
            <View style={styles.pillWrap}>
              {TARGET_ROLES.map((role) => (
                <FilterPill
                  key={role}
                  label={role}
                  active={targetRole === role}
                  onPress={() => setTargetRole(role)}
                />
              ))}
            </View>
            {targetRole === "Custom role" ? (
              <TextInput
                value={customRole}
                onChangeText={setCustomRole}
                placeholder="e.g. DevOps Engineer"
                placeholderTextColor={novaColors.textMuted}
                style={styles.input}
              />
            ) : null}
          </NovaCard>

          <NovaCard>
            <Text style={styles.sectionLabel}>Experience level</Text>
            <View style={styles.pillWrap}>
              {EXPERIENCE_LEVELS.map((lvl) => (
                <FilterPill
                  key={lvl}
                  label={lvl}
                  active={experienceLevel === lvl}
                  onPress={() => setExperienceLevel(lvl)}
                />
              ))}
            </View>
            {experienceLevel === "Custom" ? (
              <TextInput
                value={customExperience}
                onChangeText={setCustomExperience}
                placeholder="Describe your experience"
                placeholderTextColor={novaColors.textMuted}
                style={styles.input}
              />
            ) : null}
          </NovaCard>

          <NovaCard>
            <Text style={styles.sectionLabel}>Location & work preferences</Text>
            <TextInput
              value={country}
              onChangeText={setCountry}
              placeholder="Country (e.g. India)"
              placeholderTextColor={novaColors.textMuted}
              style={styles.input}
            />
            <TextInput
              value={preferredCity}
              onChangeText={setPreferredCity}
              placeholder="Preferred city (optional, e.g. Bengaluru)"
              placeholderTextColor={novaColors.textMuted}
              style={styles.input}
            />
            <View style={styles.pillWrap}>
              {WORK_MODES.map((wm) => (
                <FilterPill
                  key={wm}
                  label={wm.charAt(0).toUpperCase() + wm.slice(1)}
                  active={workMode === wm}
                  onPress={() => setWorkMode(wm)}
                />
              ))}
            </View>
            <View style={styles.pillWrap}>
              {EMPLOYMENT_TYPES.map((et) => (
                <FilterPill
                  key={et}
                  label={et.replace("_", " ")}
                  active={employmentType === et}
                  onPress={() => setEmploymentType(employmentType === et ? null : et)}
                />
              ))}
            </View>
            <Text style={styles.helperNote}>You can change this any time.</Text>
          </NovaCard>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <NovaHeadline>Connect your platforms</NovaHeadline>
          <NovaSubtitle>
            Fetch verified skills, repositories, and coding stats right at setup. Manual editing stays optional later.
          </NovaSubtitle>

          <NovaCard>
            <Text style={styles.sectionLabel}>
              Connected profiles ({connectedCount}) · {fetchedSkillsCount} skills · {fetchedProjectsCount} projects fetched
            </Text>
            <View style={styles.intList}>
              {integrations.map((item) => (
                <Pressable
                  key={item.provider}
                  onPress={() => router.push("/integrations")}
                  style={styles.intRow}
                >
                  <PlatformMark provider={item.provider} size={34} />
                  <View style={styles.intInfo}>
                    <Text style={styles.intName}>{item.displayName}</Text>
                    <Text style={styles.intDesc} numberOfLines={1}>
                      {item.account?.status === "connected"
                        ? `Connected · ${item.account.usernameOrUrl ?? ""}`
                        : item.dataRequestedSummary}
                    </Text>
                  </View>
                  <Text style={styles.intAction}>
                    {item.account?.status === "connected" ? "Done" : "Connect"}
                  </Text>
                </Pressable>
              ))}
            </View>
            <SecondaryButton title="Connect or manage platforms" onPress={() => router.push("/integrations")} />
          </NovaCard>
        </>
      ) : null}

      {step >= 5 ? (
        <>
          <NovaHeadline>Review your initial profile</NovaHeadline>
          <NovaSubtitle>
            Here is what WeResume fetched and set up for you. All synced platforms stay up to date automatically.
          </NovaSubtitle>

          <NovaCard>
            <Text style={styles.sectionLabel}>Imported & entered details</Text>
            <Text style={styles.reviewRow}>Name · {fullName.trim() || "Not added yet"}</Text>
            <Text style={styles.reviewRow}>
              Target role · {targetRole === "Custom role" && customRole ? customRole : targetRole}
            </Text>
            <Text style={styles.reviewRow}>Experience · {experienceLevel}</Text>
            <Text style={styles.reviewRow}>
              Location · {[preferredCity, country].filter(Boolean).join(", ")} ({workMode})
            </Text>
            <Text style={styles.reviewRow}>
              Connected accounts · {connectedCount} ({fetchedSkillsCount} skills · {fetchedProjectsCount} projects fetched)
            </Text>
          </NovaCard>

          <NovaCard>
            <Text style={styles.sectionLabel}>Still missing (optional)</Text>
            {connectedCount === 0 ? (
              <Text style={styles.missingItem}>• No external coding or GitHub accounts connected yet</Text>
            ) : null}
            <Text style={styles.missingItem}>• Add projects, education, and experience to raise readiness</Text>
            <Text style={styles.missingItem}>• Generate your first living resume from the Resume tab</Text>
          </NovaCard>
        </>
      ) : null}

      <ApiServerModal
        visible={serverModalOpen}
        onClose={() => setServerModalOpen(false)}
        onSaved={() => {
          setErrorMsg(null);
          setShowServerLink(false);
          void loadInitialOnboarding();
        }}
      />
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  sectionLabel: {
    fontFamily: novaFonts.semiBold,
    fontSize: 13,
    color: novaColors.textPrimary,
  },
  pillWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  input: {
    backgroundColor: novaColors.background,
    borderColor: novaColors.border,
    borderWidth: 1,
    borderRadius: novaRadii.buttonSecondary,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: novaFonts.regular,
    fontSize: 13,
    color: novaColors.textPrimary,
  },
  helperNote: {
    fontFamily: novaFonts.regular,
    fontSize: 10.5,
    color: novaColors.textSecondary,
  },
  intList: {
    gap: 10,
  },
  intRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 4,
  },
  intInfo: {
    flex: 1,
  },
  intName: {
    fontFamily: novaFonts.semiBold,
    fontSize: 13,
    color: novaColors.textPrimary,
  },
  intDesc: {
    fontFamily: novaFonts.regular,
    fontSize: 10.5,
    color: novaColors.textSecondary,
  },
  intAction: {
    fontFamily: novaFonts.semiBold,
    fontSize: 11.5,
    color: novaColors.accent,
  },
  reviewRow: {
    fontFamily: novaFonts.regular,
    fontSize: 12.5,
    color: novaColors.textPrimary,
  },
  missingItem: {
    fontFamily: novaFonts.regular,
    fontSize: 11.5,
    color: novaColors.textSecondary,
  },
  errorText: {
    fontFamily: novaFonts.medium,
    fontSize: 12,
    color: novaColors.danger,
  },
  footerErrorWrap: {
    gap: 4,
  },
  serverFixLink: {
    fontFamily: novaFonts.semiBold,
    fontSize: 12,
    color: novaColors.accent,
    textDecorationLine: "underline",
  },
});
