import React from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { figmaImages } from "../assets/figmaAssets";
import { novaColors, novaSpacing } from "../theme/tokens";

interface NovaScreenProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  bottomPadding?: number;
  safeAreaBottom?: boolean;
}

export function resolveNovaSafeAreaEdges(
  hasFooter: boolean,
  safeAreaBottom = false,
): ("top" | "left" | "right" | "bottom")[] {
  return hasFooter || safeAreaBottom ? ["top", "left", "right", "bottom"] : ["top", "left", "right"];
}

export function NovaScreen({
  children,
  footer,
  scroll = true,
  refreshing = false,
  onRefresh,
  contentStyle,
  bottomPadding = 28,
  safeAreaBottom = false,
}: NovaScreenProps) {
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.ambientBg}>
        <Image
          source={figmaImages.ambientBackground}
          style={styles.ambientImage}
          resizeMode="cover"
        />
      </View>
      <SafeAreaView style={styles.safeArea} edges={resolveNovaSafeAreaEdges(Boolean(footer), safeAreaBottom)}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {scroll ? (
            <ScrollView
              style={styles.flex}
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: footer ? 16 : bottomPadding },
                contentStyle,
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                onRefresh ? (
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={novaColors.accent}
                  />
                ) : undefined
              }
            >
              {children}
            </ScrollView>
          ) : (
            <View style={[styles.flex, styles.nonScrollContent, contentStyle]}>{children}</View>
          )}
          {footer ? <View style={styles.footerBar}>{footer}</View> : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: novaColors.background,
  },
  ambientBg: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.24,
  },
  ambientImage: {
    width: "100%",
    height: "100%",
  },
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: novaSpacing.screenHorizontal,
    paddingTop: novaSpacing.screenTop,
    gap: novaSpacing.sectionGap,
  },
  nonScrollContent: {
    paddingHorizontal: novaSpacing.screenHorizontal,
    paddingTop: novaSpacing.screenTop,
  },
  footerBar: {
    paddingHorizontal: novaSpacing.screenHorizontal,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 8,
    backgroundColor: novaColors.surface,
    borderTopWidth: 1,
    borderTopColor: novaColors.border,
  },
});
