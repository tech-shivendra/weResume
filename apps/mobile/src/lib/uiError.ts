export type UiErrorCategory =
  | "network"
  | "unauthorized"
  | "unavailable"
  | "validation"
  | "unexpected";

export interface ClassifiedUiError {
  category: UiErrorCategory;
  title: string;
  message: string;
}

interface ApiErrorShape {
  status?: unknown;
  code?: unknown;
  message?: unknown;
}

export function classifyUiError(err: unknown, fallbackMessage: string): ClassifiedUiError {
  if (err && typeof err === "object") {
    const maybe = err as ApiErrorShape;
    const status = typeof maybe.status === "number" ? maybe.status : null;
    const code = typeof maybe.code === "string" ? maybe.code : "";
    const rawMsg = typeof maybe.message === "string" ? maybe.message.trim() : "";

    if (status === 401 || status === 403 || code.includes("AUTH")) {
      return {
        category: "unauthorized",
        title: "Authentication required",
        message: rawMsg || "Your session has expired. Please sign in again to continue.",
      };
    }

    if (
      status === 0 ||
      code === "NETWORK_UNREACHABLE" ||
      (err instanceof TypeError && /fetch|network/i.test(rawMsg))
    ) {
      return {
        category: "network",
        title: "Connection failed",
        message: rawMsg || "Unable to reach the server. Check your internet connection and try again.",
      };
    }

    if (
      status === 501 ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      code === "BACKEND_UNCONFIGURED" ||
      /requires a reachable weResume backend service/i.test(rawMsg)
    ) {
      return {
        category: "unavailable",
        title: "Service unavailable",
        message: rawMsg || "The backend service is temporarily unavailable. Please try again later.",
      };
    }

    if (status === 400 || status === 404 || status === 409 || status === 422) {
      return {
        category: "validation",
        title: "Could not complete action",
        message: rawMsg || fallbackMessage,
      };
    }

    if (err instanceof Error && rawMsg) {
      return {
        category: "unexpected",
        title: "Action failed",
        message: rawMsg,
      };
    }
  }

  if (typeof err === "string" && err.trim()) {
    return {
      category: "unexpected",
      title: "Action failed",
      message: err.trim(),
    };
  }

  return {
    category: "unexpected",
    title: "Action failed",
    message: fallbackMessage,
  };
}

export interface InFlightLock {
  current: boolean;
}

export interface GuardedUiActionOptions<T> {
  lockRef?: InFlightLock;
  setBusy?: (busy: boolean) => void;
  setError?: (message: string | null) => void;
  showAlert?: (title: string, message: string) => void;
  fallbackMessage: string;
  action: () => Promise<T>;
  onSuccess?: (result: T) => void | Promise<void>;
}

export type GuardedUiActionResult<T> =
  | { status: "skipped_in_flight" }
  | { status: "succeeded"; value: T }
  | { status: "failed"; error: ClassifiedUiError };

/**
 * Executes a UI async action with synchronous duplicate-submission locking,
 * consistent error classification/alerting, and guaranteed loading-state cleanup.
 */
export async function runGuardedUiAction<T>(
  opts: GuardedUiActionOptions<T>,
): Promise<GuardedUiActionResult<T>> {
  if (opts.lockRef?.current) {
    return { status: "skipped_in_flight" };
  }

  if (opts.lockRef) {
    opts.lockRef.current = true;
  }
  opts.setError?.(null);
  opts.setBusy?.(true);

  try {
    const value = await opts.action();
    await opts.onSuccess?.(value);
    return { status: "succeeded", value };
  } catch (err) {
    const classified = classifyUiError(err, opts.fallbackMessage);
    opts.setError?.(classified.message);
    opts.showAlert?.(classified.title, classified.message);
    return { status: "failed", error: classified };
  } finally {
    if (opts.lockRef) {
      opts.lockRef.current = false;
    }
    opts.setBusy?.(false);
  }
}
