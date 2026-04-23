import type { RunRecord } from "../types/eval";

function escapeCsvCell(value: unknown): string {
  const text =
    typeof value === "string"
      ? value
      : value == null
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);

  if (/[",\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(objectUrl);
}

export function downloadJson(payload: unknown, fileName: string): void {
  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    fileName,
  );
}

export function downloadText(text: string, fileName: string, mimeType = "text/plain;charset=utf-8"): void {
  downloadBlob(new Blob([text], { type: mimeType }), fileName);
}

export function runsToCsv(runs: RunRecord[]): string {
  if (runs.length === 0) {
    return "";
  }

  const keys = [...new Set(runs.flatMap((run) => Object.keys(run)))];
  const header = keys.map(escapeCsvCell).join(",");
  const rows = runs.map((run) =>
    keys
      .map((key) => escapeCsvCell((run as unknown as Record<string, unknown>)[key]))
      .join(","),
  );
  return [header, ...rows].join("\n");
}
