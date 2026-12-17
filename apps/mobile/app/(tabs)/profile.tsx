import { TARGET_ROLES, WORK_MODES } from "@nova/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiServerModal } from "../../src/components/ApiServerModal";
import { LinkedInProfileImportSection } from "../../src/components/LinkedInProfileImportSection";
import { FilterPill, PlatformMark, PrimaryButton, SecondaryButton } from "../../src/components/WeResumeButtons";
import { WeResumeCard, WeResumeHeadline, WeResumeSubtitle } from "../../src/components/WeResumeCard";
import { WeResumeScreen } from "../../src/components/WeResumeScreen";
import { runGuardedUiAction } from "../../src/lib/uiError";
import { ApiError, weResumeApi } from "../../src/services/apiClient";
import { useAuthStore } from "../../src/stores/authStore";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../../src/theme/tokens";

export default function ProfileAndSettingsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { clearSession, setUser } = useAuthStore();

  const [selectedAccount, setSelectedAccount] = useState<Record<string, any> | null>(null);
  const [editPrefsOpen, setEditPrefsOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [fullNameDraft, setFullNameDraft] = useState("");
  const [headlineDraft, setHeadlineDraft] = useState("");
  const [roleDraft, setRoleDraft] = useState("Frontend Developer");
  const [cityDraft, setCityDraft] = useState("");
  const [workModeDraft, setWorkModeDraft] = useState<(typeof WORK_MODES)[number]>("remote");
  const [busy, setBusy] = useState(false);
  const actionLockRef = useRef(false);

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["career-profile"],
    queryFn: weResumeApi.getCareerProfile,
  });

  const profile = data?.profile as Record<string, any> | undefined;
  const prefs = data?.preferences as Record<string, any> | undefined;
  const accounts = (data?.connectedAccounts as Array<Record<string, any>>) ?? [];

  function openProfileEditor() {
    setFullNameDraft(profile?.fullName ?? "");
    setHeadlineDraft(profile?.headline ?? "");
    setEditProfileOpen(true);
  }

  function openPrefsEditor() {
    setRoleDraft(prefs?.targetRole ?? "Frontend Developer");
    setCityDraft(prefs?.preferredCity ?? "");
    setWorkModeDraft(prefs?.workMode ?? "remote");
    setEditPrefsOpen(true);
  }

  async function saveProfile() {
    await runGuardedUiAction({
      lockRef: actionLockRef,
      setBusy,
      showAlert: Alert.alert,
      fallbackMessage: "Could not save profile changes right now.",
      action: async () => {
        const res = await weResumeApi.updateProfile({
          fullName: fullNameDraft.trim() || undefined,
          headline: headlineDraft.trim() || undefined,
        });
        setUser(res.profile);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
          queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        ]);
      },
      onSuccess: () => {
        setEditProfileOpen(false);
      },
    });
  }

  async function savePreferences() {
    await runGuardedUiAction({
      lockRef: actionLockRef,
      setBusy,
      showAlert: Alert.alert,
      fallbackMessage: "Could not save preferences right now.",
      action: async () => {
        await weResumeApi.updatePreferences({
          targetRole: roleDraft,
          experienceLevel: prefs?.experienceLevel ?? "Student / Fresher",
          country: prefs?.country ?? "India",
          preferredCity: cityDraft.trim() || null,
          workMode: workModeDraft,
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
          queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
          queryClient.invalidateQueries({ queryKey: ["insights"] }),
        ]);
      },
      onSuccess: () => {
        setEditPrefsOpen(false);
      },
    });
  }

  async function handleSyncAccount(accountId: string) {
    setBusy(true);
    try {
      const res = await weResumeApi.syncAccount(accountId);
      setSelectedAccount(res.account ?? null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    } catch (err) {
      Alert.alert("Sync failed", err instanceof ApiError ? err.message : "Could not sync account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect(accountId: string) {
    await runGuardedUiAction({
      lockRef: actionLockRef,
      setBusy,
      showAlert: Alert.alert,
      fallbackMessage: "Could not disconnect this account. Please try again.",
      action: async () => {
        await weResumeApi.disconnectAccount(accountId);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
          queryClient.invalidateQueries({ queryKey: ["integrations"] }),
          queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        ]);
      },
      onSuccess: () => {
        setSelectedAccount(null);
      },
    });
  }

  async function handleDownloadData() {
    setBusy(true);
    try {
      const exported = await weResumeApi.exportPrivacyData();
      await Share.share({
        title: "WeResume Personal Data Export",
        message: JSON.stringify(exported, null, 2),
      });
    } catch {
      Alert.alert("Export unavailable", "Could not export your data right now.");
    } finally {
      setBusy(false);
    }
  }

  function handleDeleteAccountPrompt() {
    if (actionLockRef.current || busy) return;
    Alert.alert(
      "Delete your WeResume account?",
      "This permanently deletes your career profile, resumes, ATS analyses, AI history, and stored provider tokens, and revokes connected authorizations.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete permanently",
          style: "destructive",
          onPress: () => {
            void runGuardedUiAction({
              lockRef: actionLockRef,
              setBusy,
              showAlert: Alert.alert,
              fallbackMessage: "Account deletion requires an active backend connection and could not be completed.",
              action: async () => {
                const res = await weResumeApi.deleteAccount();
                if (!res?.deleted) {
                  throw new Error("Account deletion was not confirmed by the server.");
                }
                return res;
              },
              onSuccess: async () => {
                await clearSession();
              },
            });
          },
        },
      ],
    );
  }

  async function handleSignOut() {
    try {
      await weResumeApi.signOut();
    } catch {
      // Clear local session regardless
    }
    await clearSession();
  }

  if (isLoading) {
    return (
      <WeResumeScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={weResumeColors.accent} size="large" />
      </WeResumeScreen>
    );
  }

  const connectedCount = accounts.filter((a) => a.status === "connected").length;

  return (
    <WeResumeScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <WeResumeHeadline>Your profile</WeResumeHeadline>
      <WeResumeSubtitle>Manage your professional identity and data.</WeResumeSubtitle>

      {/* Profile identity card matching Figma 2:139 */}
      <WeResumeCard>
        <View style={styles.rowBetween}>
          <Text style={styles.identityName}>{profile?.fullName || "WeResume Member"}</Text>
          <Pressable onPress={openProfileEditor}>
            <Text style={styles.accentLink}>Edit</Text>
          </Pressable>
        </View>
        <Text style={styles.mutedText}>
          {profile?.headline || prefs?.targetRole} · {prefs?.experienceLevel}
        </Text>
        <Text style={styles.emailText}>{profile?.email ?? "No email set"}</Text>
        <SecondaryButton title="View details" onPress={() => router.push("/profile-details")} />
      </WeResumeCard>

      {/* Career preferences card matching Figma 2:145 */}
      <WeResumeCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Career preferences</Text>
          <Pressable onPress={openPrefsEditor}>
            <Text style={styles.accentLink}>Edit</Text>
          </Pressable>
        </View>
        <Text style={styles.prefRow}>
          {`Target role  ·  ${prefs?.targetRole === "Custom role" && prefs?.customRole ? prefs.customRole : prefs?.targetRole}`}
        </Text>
        <Text style={styles.prefRow}>{`Experience  ·  ${prefs?.experienceLevel}`}</Text>
        <Text style={styles.prefRow}>
          {`Location  ·  ${[prefs?.preferredCity, prefs?.country].filter(Boolean).join(", ")} (${prefs?.workMode})`}
        </Text>
      </WeResumeCard>

      {/* Connected accounts INSIDE Profile per PRD 5.3 & Figma 2:149 */}
      <WeResumeCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Connected accounts</Text>
          <Pressable onPress={() => router.push("/integrations")}>
            <Text style={styles.accentLink}>+ Add</Text>
          </Pressable>
        </View>

        <LinkedInProfileImportSection />

        {accounts.filter((acc) => acc.provider !== "linkedin").length === 0 ? (
          <Text style={styles.mutedText}>No other accounts connected yet. Tap + Add to connect GitHub or coding profiles.</Text>
        ) : (
          <View style={styles.connectedRow}>
            {accounts
              .filter((acc) => acc.provider !== "linkedin")
              .map((acc) => (
              <Pressable
                key={acc.id}
                onPress={() => setSelectedAccount(acc)}
                style={styles.connectedTile}
              >
                <PlatformMark provider={acc.provider} size={27} />
                <Text style={styles.tileName} numberOfLines={1}>
                  {acc.provider.charAt(0).toUpperCase() + acc.provider.slice(1)}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        <Text style={styles.connectedSummary}>
          {connectedCount} connected · Tap any account to sync, reconnect, or disconnect
        </Text>
      </WeResumeCard>

      {/* Privacy and security matching Figma 2:154 */}
      <WeResumeCard>
        <Text style={styles.cardTitle}>Privacy and security</Text>
        <Pressable onPress={() => router.push("/profile-details")}>
          <Text style={styles.privacyItem}>Data permissions & provenance</Text>
        </Pressable>
        <Pressable onPress={handleDownloadData}>
          <Text style={styles.privacyItem}>Download my data (JSON)</Text>
        </Pressable>
        {__DEV__ ? (
          <Pressable onPress={() => setServerModalOpen(true)}>
            <Text style={styles.mutedText}>Developer connection diagnostics</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={handleDeleteAccountPrompt} disabled={busy}>
          <Text style={styles.dangerItem}>Delete my account</Text>
        </Pressable>
        <Pressable onPress={handleSignOut}>
          <Text style={styles.signOutItem}>Sign out</Text>
        </Pressable>
      </WeResumeCard>

      {/* Connected Account Detail Modal */}
      <Modal visible={Boolean(selectedAccount)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {selectedAccount ? (
              <>
                <View style={styles.rowBetween}>
                  <View style={styles.titlePair}>
                    <PlatformMark provider={selectedAccount.provider} size={34} />
                    <Text style={styles.cardTitle}>{selectedAccount.provider.toUpperCase()}</Text>
                  </View>
                  <Pressable onPress={() => setSelectedAccount(null)}>
                    <Text style={styles.accentLink}>Close</Text>
                  </Pressable>
                </View>
                <Text style={styles.prefRow}>Status: {selectedAccount.status}</Text>
                <Text style={styles.mutedText}>
                  Account: {selectedAccount.usernameOrUrl ?? "Authorized session"}
                </Text>
                <Text style={styles.mutedText}>
                  Last synced: {selectedAccount.lastSyncedAt ? new Date(selectedAccount.lastSyncedAt).toLocaleString() : "Never"}
                </Text>
                {selectedAccount.lastError ? (
                  <Text style={styles.dangerItem}>Last error: {selectedAccount.lastError}</Text>
                ) : null}
                <PrimaryButton
                  title="Sync now"
                  onPress={() => void handleSyncAccount(selectedAccount.id)}
                  loading={busy}
                />
                <SecondaryButton
                  title="Reconnect"
                  onPress={() => {
                    setSelectedAccount(null);
                    router.push("/integrations");
                  }}
                />
                <Pressable onPress={() => void handleDisconnect(selectedAccount.id)} disabled={busy}>
                  <Text style={styles.dangerItem}>Disconnect account</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Edit Profile Modal */}
      <Modal visible={editProfileOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Edit identity</Text>
              <Pressable onPress={() => setEditProfileOpen(false)}>
                <Text style={styles.accentLink}>Cancel</Text>
              </Pressable>
            </View>
            <TextInput value={fullNameDraft} onChangeText={setFullNameDraft} placeholder="Full name" style={styles.input} />
            <TextInput value={headlineDraft} onChangeText={setHeadlineDraft} placeholder="Headline" style={styles.input} />
            <PrimaryButton title="Save profile" onPress={saveProfile} loading={busy} />
          </View>
        </View>
      </Modal>

      {/* Edit Preferences Modal */}
      <Modal visible={editPrefsOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Edit preferences</Text>
              <Pressable onPress={() => setEditPrefsOpen(false)}>
                <Text style={styles.accentLink}>Cancel</Text>
              </Pressable>
            </View>
            <View style={styles.pillWrap}>
              {TARGET_ROLES.slice(0, 6).map((r) => (
                <FilterPill key={r} label={r} active={roleDraft === r} onPress={() => setRoleDraft(r)} />
              ))}
            </View>
            <TextInput value={cityDraft} onChangeText={setCityDraft} placeholder="Preferred city" style={styles.input} />
            <View style={styles.pillWrap}>
              {WORK_MODES.map((wm) => (
                <FilterPill key={wm} label={wm} active={workModeDraft === wm} onPress={() => setWorkModeDraft(wm)} />
              ))}
            </View>
            <PrimaryButton title="Save preferences" onPress={savePreferences} loading={busy} />
          </View>
        </View>
      </Modal>

      <ApiServerModal
        visible={serverModalOpen}
        onClose={() => setServerModalOpen(false)}
        onSaved={() => {
          void queryClient.invalidateQueries();
        }}
      />
    </WeResumeScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  titlePair: { flexDirection: "row", alignItems: "center", gap: 10 },
  identityName: { fontFamily: weResumeFonts.semiBold, fontSize: 16, color: weResumeColors.textPrimary },
  cardTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 14, color: weResumeColors.textPrimary },
  accentLink: { fontFamily: weResumeFonts.semiBold, fontSize: 11.5, color: weResumeColors.accent },
  mutedText: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textSecondary },
  emailText: { fontFamily: weResumeFonts.regular, fontSize: 10.5, color: weResumeColors.textSecondary },
  prefRow: { fontFamily: weResumeFonts.regular, fontSize: 12, color: weResumeColors.textPrimary },
  connectedRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  connectedTile: {
    backgroundColor: weResumeColors.surfaceSoftTint,
    borderRadius: 11,
    padding: 8,
    width: 88,
    height: 66,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  tileName: { fontFamily: weResumeFonts.medium, fontSize: 9.5, color: weResumeColors.textPrimary },
  connectedSummary: { fontFamily: weResumeFonts.regular, fontSize: 10, color: weResumeColors.success },
  privacyItem: { fontFamily: weResumeFonts.regular, fontSize: 12.5, color: weResumeColors.textPrimary, paddingVertical: 2 },
  dangerItem: { fontFamily: weResumeFonts.medium, fontSize: 12.5, color: weResumeColors.danger, paddingVertical: 2 },
  signOutItem: { fontFamily: weResumeFonts.regular, fontSize: 12.5, color: weResumeColors.textSecondary, paddingVertical: 2 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(37, 25, 35, 0.45)", justifyContent: "flex-end" },
  modalCard: { backgroundColor: weResumeColors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 },
  input: {
    backgroundColor: weResumeColors.background,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontFamily: weResumeFonts.regular,
    fontSize: 12.5,
    color: weResumeColors.textPrimary,
  },
  pillWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
