import { describe, expect, it, vi } from "vitest";
import { classifyUiError, runGuardedUiAction, type InFlightLock } from "./uiError";

describe("UI Error Classification & Guarded Action Execution", () => {
  it("classifies network, unauthorized, unavailable, validation, and unexpected errors cleanly", () => {
    expect(classifyUiError({ status: 0, code: "NETWORK_UNREACHABLE", message: "Offline" }, "Fallback")).toEqual({
      category: "network",
      title: "Connection failed",
      message: "Offline",
    });

    expect(classifyUiError({ status: 401, message: "JWT expired" }, "Fallback").category).toBe("unauthorized");
    expect(classifyUiError({ status: 503, code: "BACKEND_UNCONFIGURED", message: "No server" }, "Fallback").category).toBe(
      "unavailable",
    );
    expect(classifyUiError({ status: 400, message: "Invalid input" }, "Fallback").category).toBe("validation");
    expect(classifyUiError(new Error("Boom"), "Fallback")).toEqual({
      category: "unexpected",
      title: "Action failed",
      message: "Boom",
    });
    expect(classifyUiError(null, "Fallback message")).toEqual({
      category: "unexpected",
      title: "Action failed",
      message: "Fallback message",
    });
  });

  it("handles successful operations, invokes onSuccess, and always resets busy/lock state", async () => {
    const lockRef: InFlightLock = { current: false };
    const busyCalls: boolean[] = [];
    const errorCalls: Array<string | null> = [];
    const alerts: Array<[string, string]> = [];
    const onSuccess = vi.fn();

    const result = await runGuardedUiAction({
      lockRef,
      setBusy: (b) => busyCalls.push(b),
      setError: (m) => errorCalls.push(m),
      showAlert: (t, m) => alerts.push([t, m]),
      fallbackMessage: "Should not appear",
      action: async () => ({ deleted: true }),
      onSuccess,
    });

    expect(result).toEqual({ status: "succeeded", value: { deleted: true } });
    expect(onSuccess).toHaveBeenCalledWith({ deleted: true });
    expect(busyCalls).toEqual([true, false]);
    expect(errorCalls).toEqual([null]);
    expect(alerts).toEqual([]);
    expect(lockRef.current).toBe(false);
  });

  it("resets loading state, never calls onSuccess, and alerts user when server fails", async () => {
    const lockRef: InFlightLock = { current: false };
    const busyCalls: boolean[] = [];
    const errorCalls: Array<string | null> = [];
    const alerts: Array<[string, string]> = [];
    const clearSessionSpy = vi.fn();

    const result = await runGuardedUiAction({
      lockRef,
      setBusy: (b) => busyCalls.push(b),
      setError: (m) => errorCalls.push(m),
      showAlert: (t, m) => alerts.push([t, m]),
      fallbackMessage: "Could not delete account.",
      action: async () => {
        throw Object.assign(new Error("Server unavailable — live synchronization requires a reachable weResume backend service."), {
          status: 503,
        });
      },
      onSuccess: () => {
        clearSessionSpy();
      },
    });

    expect(result.status).toBe("failed");
    expect(clearSessionSpy).not.toHaveBeenCalled();
    expect(busyCalls).toEqual([true, false]);
    expect(lockRef.current).toBe(false);
    expect(errorCalls[1]).toContain("Server unavailable");
    expect(alerts).toEqual([
      [
        "Service unavailable",
        "Server unavailable — live synchronization requires a reachable weResume backend service.",
      ],
    ]);
  });

  it("prevents duplicate concurrent submissions via synchronous in-flight lock", async () => {
    const lockRef: InFlightLock = { current: false };
    let resolvePending!: () => void;
    const apiCall = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePending = resolve;
        }),
    );

    const first = runGuardedUiAction({
      lockRef,
      fallbackMessage: "Failed",
      action: apiCall,
    });

    // Rapid second invocation while first is still in flight
    const second = await runGuardedUiAction({
      lockRef,
      fallbackMessage: "Failed",
      action: apiCall,
    });

    expect(second).toEqual({ status: "skipped_in_flight" });
    expect(apiCall).toHaveBeenCalledTimes(1);

    resolvePending();
    const firstDone = await first;
    expect(firstDone.status).toBe("succeeded");
    expect(lockRef.current).toBe(false);
  });
});
