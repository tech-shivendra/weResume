import React, { useEffect, useRef, useState } from "react";
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { figmaImages } from "../assets/figmaAssets";
import {
  resolveAndroidFallbackKeyboardPadding,
  resolveKeyboardAvoidingBehavior,
  resolveKeyboardScrollDelta,
} from "../lib/keyboardAvoidance";
import { weResumeColors, weResumeSpacing } from "../theme/tokens";

interface WeResumeScreenProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  bottomPadding?: number;
  safeAreaBottom?: boolean;
}

export function resolveWeResumeSafeAreaEdges(
  hasFooter: boolean,
  safeAreaBottom = false,
): ("top" | "left" | "right" | "bottom")[] {
  return hasFooter || safeAreaBottom ? ["top", "left", "right", "bottom"] : ["top", "left", "right"];
}

export function WeResumeScreen({
  children,
  footer,
  scroll = true,
  refreshing = false,
  onRefresh,
  contentStyle,
  bottomPadding = 28,
  safeAreaBottom = false,
}: WeResumeScreenProps) {
  const insets = useSafeAreaInsets();
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollOffsetRef = useRef(0);
  const unobscuredHeightRef = useRef(0);
  const containerLayoutRef = useRef({ y: 0, height: 0 });
  const keyboardVisibleRef = useRef(false);
  const [androidFallbackPadding, setAndroidFallbackPadding] = useState(0);

  useEffect(() => {
    if (Platform.OS !== "android") {
      return;
    }

    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const showSub = Keyboard.addListener("keyboardDidShow", (event) => {
      keyboardVisibleRef.current = true;
      const layout = containerLayoutRef.current;
      const fallback = resolveAndroidFallbackKeyboardPadding({
        platformOs: Platform.OS,
        keyboardHeight: event.endCoordinates?.height ?? 0,
        keyboardScreenY: event.endCoordinates?.screenY,
        containerTopY: Math.max(layout.y, insets.top),
        containerHeight: layout.height,
        unobscuredHeight: unobscuredHeightRef.current,
      });
      setAndroidFallbackPadding(fallback);

      if (!scroll) {
        return;
      }

      if (scrollTimer) {
        clearTimeout(scrollTimer);
      }
      // Wait for KeyboardAvoidingView/fallback layout pass so ScrollView reflects shrunken IME bounds.
      scrollTimer = setTimeout(() => {
        const focusedInput = TextInput.State?.currentlyFocusedInput?.() as
          | { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void }
          | null
          | undefined;
        const scrollNode = scrollViewRef.current as
          | (React.ComponentRef<typeof ScrollView> & {
              measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
            })
          | null;
        if (
          typeof focusedInput?.measureInWindow !== "function" ||
          typeof scrollNode?.measureInWindow !== "function"
        ) {
          return;
        }

        scrollNode.measureInWindow((_sx, scrollTopY, _sw, scrollHeight) => {
          if (scrollHeight <= 0) {
            return;
          }
          focusedInput.measureInWindow?.((_ix, inputTopY, _iw, inputHeight) => {
            const delta = resolveKeyboardScrollDelta({
              inputTopY,
              inputHeight,
              visibleTopY: scrollTopY,
              visibleBottomY: scrollTopY + scrollHeight,
            });
            if (delta !== 0) {
              scrollViewRef.current?.scrollTo({
                y: Math.max(0, scrollOffsetRef.current + delta),
                animated: true,
              });
            }
          });
        });
      }, 60);
    });

    const hideSub = Keyboard.addListener("keyboardDidHide", () => {
      keyboardVisibleRef.current = false;
      if (scrollTimer) {
        clearTimeout(scrollTimer);
        scrollTimer = null;
      }
      setAndroidFallbackPadding(0);
    });

    return () => {
      if (scrollTimer) {
        clearTimeout(scrollTimer);
      }
      showSub.remove();
      hideSub.remove();
    };
  }, [insets.top, scroll]);

  function handleContainerLayout(event: LayoutChangeEvent) {
    const { y, height } = event.nativeEvent.layout;
    containerLayoutRef.current = { y, height };
    if (!keyboardVisibleRef.current && height > 0) {
      unobscuredHeightRef.current = height;
    }
  }

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
  }

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.ambientBg}>
        <Image
          source={figmaImages.ambientBackground}
          style={styles.ambientImage}
          resizeMode="cover"
        />
      </View>
      <SafeAreaView style={styles.safeArea} edges={resolveWeResumeSafeAreaEdges(Boolean(footer), safeAreaBottom)}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={resolveKeyboardAvoidingBehavior(Platform.OS)}
          onLayout={handleContainerLayout}
        >
          <View
            style={[
              styles.flex,
              androidFallbackPadding > 0 ? { paddingBottom: androidFallbackPadding } : null,
            ]}
          >
            {scroll ? (
              <ScrollView
                ref={scrollViewRef}
                style={styles.flex}
                contentContainerStyle={[
                  styles.scrollContent,
                  { paddingBottom: footer ? 16 : bottomPadding },
                  contentStyle,
                ]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                onScroll={handleScroll}
                scrollEventThrottle={16}
                refreshControl={
                  onRefresh ? (
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={onRefresh}
                      tintColor={weResumeColors.accent}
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
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: weResumeColors.background,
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
    paddingHorizontal: weResumeSpacing.screenHorizontal,
    paddingTop: weResumeSpacing.screenTop,
    gap: weResumeSpacing.sectionGap,
  },
  nonScrollContent: {
    paddingHorizontal: weResumeSpacing.screenHorizontal,
    paddingTop: weResumeSpacing.screenTop,
  },
  footerBar: {
    paddingHorizontal: weResumeSpacing.screenHorizontal,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 8,
    backgroundColor: weResumeColors.surface,
    borderTopWidth: 1,
    borderTopColor: weResumeColors.border,
  },
});
