export function formatTimeAwareGreeting(firstName?: string | null, now = new Date()): string {
  const hour = now.getHours();
  let salutation = "Good evening";
  if (hour >= 5 && hour < 12) {
    salutation = "Good morning";
  } else if (hour >= 12 && hour < 17) {
    salutation = "Good afternoon";
  }

  const cleanName = (firstName ?? "").trim() || "there";
  return `${salutation}, ${cleanName}.`;
}

export interface CodingSnapshotDisplay {
  displayValue: string;
  subtitle: string;
  isAvailable: boolean;
}

export function formatCodingSnapshotDisplay(snapshot?: {
  codingProblemsSolved?: number | null;
  codingProblemsAvailable?: boolean;
} | null): CodingSnapshotDisplay {
  if (
    !snapshot ||
    snapshot.codingProblemsAvailable === false ||
    snapshot.codingProblemsSolved === null ||
    snapshot.codingProblemsSolved === undefined
  ) {
    return {
      displayValue: "Unavailable",
      subtitle: "No verified count yet",
      isAvailable: false,
    };
  }

  return {
    displayValue: String(snapshot.codingProblemsSolved),
    subtitle: "Problems solved",
    isAvailable: true,
  };
}

export function formatMetricTileValue(value: unknown): { text: string; isUnavailable: boolean } {
  if (typeof value === "number" && Number.isFinite(value)) {
    return { text: String(value), isUnavailable: false };
  }
  if (typeof value === "string" && value.trim().length > 0 && value.trim().toLowerCase() !== "unavailable") {
    return { text: value.trim(), isUnavailable: false };
  }
  return { text: "Unavailable", isUnavailable: true };
}
