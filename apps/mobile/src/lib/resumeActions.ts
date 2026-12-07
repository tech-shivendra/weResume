import { runGuardedUiAction, type InFlightLock } from "./uiError";

export interface ConfirmAlertButton {
  text: string;
  style?: "default" | "cancel" | "destructive";
  onPress?: () => void;
}

export type ConfirmAlertFn = (
  title: string,
  message?: string,
  buttons?: ConfirmAlertButton[],
) => void;

export interface PromptDeleteResumeOptions {
  resumeId: string;
  resumeTitle: string;
  lockRef: InFlightLock;
  setBusy: (busy: boolean) => void;
  setError?: (message: string | null) => void;
  deleteResume: (id: string) => Promise<{ deleted: boolean; resumeId?: string }>;
  onDeleted: () => void | Promise<void>;
  alertFn: ConfirmAlertFn;
}

/**
 * Prompts for explicit confirmation naming the target resume before deleting,
 * prevents duplicate deletion requests via `lockRef`, and preserves local UI
 * state if deletion fails or is cancelled.
 */
export function promptDeleteResume(opts: PromptDeleteResumeOptions): void {
  if (opts.lockRef.current) {
    return;
  }

  const label = opts.resumeTitle.trim() || "this resume";
  opts.alertFn(
    "Delete Resume",
    `Delete "${label}" and all of its saved versions? Your profile and synced evidence stay intact.`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void runGuardedUiAction({
            lockRef: opts.lockRef,
            setBusy: opts.setBusy,
            setError: opts.setError,
            showAlert: (title, msg) => opts.alertFn(title, msg),
            fallbackMessage: "Could not delete this resume right now. Please try again.",
            action: () => opts.deleteResume(opts.resumeId),
            onSuccess: opts.onDeleted,
          });
        },
      },
    ],
  );
}
