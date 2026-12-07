export type KeyboardAvoidingBehavior = "padding" | undefined;

export const DEFAULT_KEYBOARD_FOCUS_CLEARANCE = 84;

export function resolveKeyboardAvoidingBehavior(platformOs: string): KeyboardAvoidingBehavior {
  if (platformOs === "ios" || platformOs === "android") {
    return "padding";
  }
  return undefined;
}

export interface AndroidFallbackKeyboardPaddingInput {
  platformOs: string;
  keyboardHeight: number;
  keyboardScreenY?: number | null;
  containerTopY: number;
  containerHeight: number;
  unobscuredHeight: number;
}

/**
 * Returns fallback bottom padding on Android only when native adjustResize
 * did not shrink the container and KeyboardAvoidingView would compute zero
 * overlap despite a visible IME height (common under edge-to-edge insets).
 */
export function resolveAndroidFallbackKeyboardPadding({
  platformOs,
  keyboardHeight,
  keyboardScreenY,
  containerTopY,
  containerHeight,
  unobscuredHeight,
}: AndroidFallbackKeyboardPaddingInput): number {
  if (platformOs !== "android" || !Number.isFinite(keyboardHeight) || keyboardHeight <= 0) {
    return 0;
  }

  // Legacy non-edge-to-edge Android windows resize natively via adjustResize.
  if (
    Number.isFinite(unobscuredHeight) &&
    unobscuredHeight > 0 &&
    unobscuredHeight - containerHeight >= keyboardHeight * 0.5
  ) {
    return 0;
  }

  const containerBottomY = containerTopY + containerHeight;
  // KeyboardAvoidingView(behavior="padding") already adds containerBottomY - keyboardScreenY.
  if (
    typeof keyboardScreenY === "number" &&
    Number.isFinite(keyboardScreenY) &&
    keyboardScreenY > 0 &&
    keyboardScreenY < containerBottomY - 2
  ) {
    return 0;
  }

  return Math.max(0, Math.round(keyboardHeight));
}

export interface KeyboardScrollDeltaInput {
  inputTopY: number;
  inputHeight: number;
  visibleTopY: number;
  visibleBottomY: number;
  clearance?: number;
}

/**
 * Computes the minimal vertical ScrollView offset change needed to bring a
 * focused input (plus action-button clearance below it) above the IME while
 * keeping the input's top edge visible inside the viewport.
 */
export function resolveKeyboardScrollDelta({
  inputTopY,
  inputHeight,
  visibleTopY,
  visibleBottomY,
  clearance = DEFAULT_KEYBOARD_FOCUS_CLEARANCE,
}: KeyboardScrollDeltaInput): number {
  if (visibleBottomY <= visibleTopY) {
    return 0;
  }

  const topMargin = 12;
  const desiredBottomY = inputTopY + inputHeight + Math.max(0, clearance);
  if (desiredBottomY > visibleBottomY) {
    const neededShift = desiredBottomY - visibleBottomY;
    const maxShiftKeepingInputTopVisible = Math.max(0, inputTopY - (visibleTopY + topMargin));
    return Math.round(Math.min(neededShift, maxShiftKeepingInputTopVisible));
  }

  if (inputTopY < visibleTopY + topMargin) {
    return -Math.round(visibleTopY + topMargin - inputTopY);
  }

  return 0;
}
