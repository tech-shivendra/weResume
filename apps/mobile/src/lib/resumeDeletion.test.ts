import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { lookupStandaloneEndpointCapability } from "./cloudCapabilities";
import { promptDeleteResume, type ConfirmAlertButton } from "./resumeActions";

describe("Issue 2 — Individual Resume Deletion", () => {
  it("requires explicit confirmation and does not delete when Cancel is selected", async () => {
    const deleteResume = vi.fn(async () => ({ deleted: true, resumeId: "res-1" }));
    const onDeleted = vi.fn();
    let capturedTitle = "";
    let capturedMessage = "";
    let capturedButtons: ConfirmAlertButton[] | undefined;

    promptDeleteResume({
      resumeId: "res-1",
      resumeTitle: "Backend Engineer Resume",
      lockRef: { current: false },
      setBusy: vi.fn(),
      deleteResume,
      onDeleted,
      alertFn: (title, message, buttons) => {
        capturedTitle = title;
        capturedMessage = message ?? "";
        capturedButtons = buttons;
      },
    });

    expect(capturedTitle).toBe("Delete Resume");
    expect(capturedMessage).toContain("Backend Engineer Resume");
    expect(deleteResume).not.toHaveBeenCalled();

    const cancelBtn = capturedButtons?.find((b) => b.style === "cancel");
    cancelBtn?.onPress?.();
    await Promise.resolve();
    expect(deleteResume).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("sends exact resume ID on confirmation, cleans up busy state, and updates UI callback", async () => {
    const lockRef = { current: false };
    const busyStates: boolean[] = [];
    const deleteResume = vi.fn(async (id: string) => ({ deleted: true, resumeId: id }));
    const onDeleted = vi.fn();
    let deleteBtn: ConfirmAlertButton | undefined;

    promptDeleteResume({
      resumeId: "res-42",
      resumeTitle: "Full Stack Resume",
      lockRef,
      setBusy: (b) => busyStates.push(b),
      deleteResume,
      onDeleted,
      alertFn: (_t, _m, buttons) => {
        deleteBtn = buttons?.find((b) => b.style === "destructive");
      },
    });

    deleteBtn?.onPress?.();
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(deleteResume).toHaveBeenCalledWith("res-42");
    expect(busyStates).toEqual([true, false]);
    expect(lockRef.current).toBe(false);
  });

  it("preserves resume state and shows error alert when deletion fails", async () => {
    const lockRef = { current: false };
    const busyStates: boolean[] = [];
    const errors: Array<string | null> = [];
    const onDeleted = vi.fn();
    const alertSpy = vi.fn();
    let confirmButtons: ConfirmAlertButton[] | undefined;

    promptDeleteResume({
      resumeId: "res-99",
      resumeTitle: "Mobile Resume",
      lockRef,
      setBusy: (b) => busyStates.push(b),
      setError: (m) => errors.push(m),
      deleteResume: async () => {
        throw { status: 404, message: "Resume not found." };
      },
      onDeleted,
      alertFn: (title, msg, buttons) => {
        alertSpy(title, msg);
        if (buttons) confirmButtons = buttons;
      },
    });

    confirmButtons?.find((b) => b.style === "destructive")?.onPress?.();
    await vi.waitFor(() => expect(busyStates).toEqual([true, false]));

    expect(onDeleted).not.toHaveBeenCalled();
    expect(errors.at(-1)).toBe("Resume not found.");
    expect(lockRef.current).toBe(false);
    expect(alertSpy).toHaveBeenCalledTimes(2);
  });

  it("prevents duplicate requests when tapped repeatedly while deletion is in flight", async () => {
    const lockRef = { current: false };
    let resolvePending!: (val: { deleted: boolean; resumeId: string }) => void;
    const deleteResume = vi.fn(
      () =>
        new Promise<{ deleted: boolean; resumeId: string }>((resolve) => {
          resolvePending = resolve;
        }),
    );
    const alertFn = vi.fn((_t: string, _m?: string, buttons?: ConfirmAlertButton[]) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    });

    promptDeleteResume({
      resumeId: "res-dup",
      resumeTitle: "Dup Test",
      lockRef,
      setBusy: vi.fn(),
      deleteResume,
      onDeleted: vi.fn(),
      alertFn,
    });

    // Second tap while in-flight is skipped immediately before opening prompt
    promptDeleteResume({
      resumeId: "res-dup",
      resumeTitle: "Dup Test",
      lockRef,
      setBusy: vi.fn(),
      deleteResume,
      onDeleted: vi.fn(),
      alertFn,
    });

    expect(deleteResume).toHaveBeenCalledTimes(1);
    expect(alertFn).toHaveBeenCalledTimes(1);
    resolvePending({ deleted: true, resumeId: "res-dup" });
  });

  it("registers DELETE /resumes/:id capability and wires delete UI in resume screens", () => {
    expect(lookupStandaloneEndpointCapability("DELETE", "/resumes/res-1")?.standaloneCapability).toBe("Supported");
    const resumeTabSrc = fs.readFileSync(path.resolve(__dirname, "../../app/(tabs)/resume.tsx"), "utf8");
    const previewSrc = fs.readFileSync(path.resolve(__dirname, "../../app/resume-preview.tsx"), "utf8");
    expect(resumeTabSrc).toContain("promptDeleteResume");
    expect(previewSrc).toContain("promptDeleteResume");
  });
});
