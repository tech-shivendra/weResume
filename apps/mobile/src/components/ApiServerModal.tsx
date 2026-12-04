import React, { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { getApiBaseUrl, normalizeApiBaseUrl, novaApi, resetApiAvailabilityCache } from "../services/apiClient";
import { useAuthStore } from "../stores/authStore";
import { novaColors, novaFonts, novaRadii } from "../theme/tokens";
import { PrimaryButton, SecondaryButton } from "./NovaButtons";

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
      const normalized = normalizeApiBaseUrl(serverUrlDraft);
      if (!normalized || !/^https?:\/\/.+/i.test(normalized)) {
        setStatusMsg("Enter a valid http:// or https:// server URL.");
        return;
      }
      const health = await novaApi.checkHealth(normalized);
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
          <Text style={styles.title}>weResume API Server</Text>
          <Text style={styles.body}>
            Enter your running weResume API URL (for example http://172.17.0.247:4000 on local Wi-Fi or your https://
            deployed server).
          </Text>
          <TextInput
            value={serverUrlDraft}
            onChangeText={setServerUrlDraft}
            placeholder="http://172.17.0.247:4000"
            placeholderTextColor={novaColors.textMuted}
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
    backgroundColor: novaColors.surface,
    borderRadius: novaRadii.card,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: novaColors.border,
  },
  title: {
    fontFamily: novaFonts.semiBold,
    fontSize: 15,
    color: novaColors.textPrimary,
  },
  body: {
    fontFamily: novaFonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: novaColors.textSecondary,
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
  statusText: {
    fontFamily: novaFonts.regular,
    fontSize: 11.5,
    color: novaColors.textSecondary,
  },
  closeWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  closeText: {
    fontFamily: novaFonts.medium,
    fontSize: 12,
    color: novaColors.textSecondary,
  },
});
