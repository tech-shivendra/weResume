import React, { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { getApiBaseUrl, normalizeApiBaseUrl, weResumeApi, resetApiAvailabilityCache } from "../services/apiClient";
import { useAuthStore } from "../stores/authStore";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../theme/tokens";
import { PrimaryButton, SecondaryButton } from "./WeResumeButtons";

interface ApiServerModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export function ApiServerModal({ visible, onClose, onSaved }: ApiServerModalProps) {
  const { apiBaseUrlOverride, setApiBaseUrlOverride } = useAuthStore();
  const [serverUrlDraft, setServerUrlDraft] = useState(apiBaseUrlOverride ?? getApiBaseUrl());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (visible) {
      setServerUrlDraft(apiBaseUrlOverride ?? getApiBaseUrl());
      setStatusMsg(null);
    }
  }, [visible, apiBaseUrlOverride]);

  async function handleTestAndSave() {
    setTesting(true);
    setStatusMsg(null);
    try {
      const isDevRuntime = typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";
      const normalized = normalizeApiBaseUrl(serverUrlDraft);
      if (!normalized || !/^https?:\/\/.+/i.test(normalized)) {
        setStatusMsg(
          isDevRuntime
            ? "Enter a valid http:// or https:// server URL."
            : "Enter a valid https:// server URL.",
        );
        return;
      }
      if (!isDevRuntime && !normalized.startsWith("https://")) {
        setStatusMsg("Production builds require an https:// API server URL.");
        return;
      }
      const health = await weResumeApi.checkHealth(normalized);
      await setApiBaseUrlOverride(normalized);
      setStatusMsg(
        `Connected (${health.databaseMode ?? "ok"} mode). LinkedIn: ${
          health.features?.linkedinOidcConfigured ? "ready" : "off"
        }.`,
      );
      onSaved?.();
      onClose();
    } catch (err) {
      setStatusMsg(
        err instanceof Error
          ? `${err.message}. Verify the backend server is running and on the same Wi-Fi or HTTPS.`
          : "Could not reach that server URL.",
      );
    } finally {
      setTesting(false);
    }
  }

  async function handleReset() {
    resetApiAvailabilityCache();
    await setApiBaseUrlOverride(null);
    setServerUrlDraft(getApiBaseUrl());
    setStatusMsg("Reset to default server URL.");
    onSaved?.();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>WeResume API Server</Text>
          <Text style={styles.body}>
            Enter your deployed WeResume HTTPS API URL (or reset to the built-in production server).
          </Text>
          <TextInput
            value={serverUrlDraft}
            onChangeText={setServerUrlDraft}
            placeholder="https://api.example.com"
            placeholderTextColor={weResumeColors.textMuted}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}
          <PrimaryButton title="Test & Save" onPress={handleTestAndSave} loading={testing} />
          <SecondaryButton title="Reset to Default" onPress={handleReset} disabled={testing} />
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeWrap}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(37, 25, 35, 0.45)",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.card,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: weResumeColors.border,
  },
  title: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 15,
    color: weResumeColors.textPrimary,
  },
  body: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: weResumeColors.textSecondary,
  },
  input: {
    backgroundColor: weResumeColors.background,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: weResumeFonts.regular,
    fontSize: 13,
    color: weResumeColors.textPrimary,
  },
  statusText: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11.5,
    color: weResumeColors.textSecondary,
  },
  closeWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  closeText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 12,
    color: weResumeColors.textSecondary,
  },
});
