import type { ComparisonResult } from "./types";

const FALLBACK_FILENAME = "企业关联比对";
const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);
const CONTROL_CHAR_PATTERN = new RegExp("[\\u0000-\\u001F\\u007F]", "g");
const ILLEGAL_FILENAME_PATTERN = /[\\/:*?"<>|]/g;

function sanitizeFilename(value: string): string {
  const stripped = value
    .replace(CONTROL_CHAR_PATTERN, "")
    .replace(ILLEGAL_FILENAME_PATTERN, "_")
    .replace(/\.xlsx$/i, "")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 80);
  const safe = WINDOWS_RESERVED_NAMES.has(stripped.toUpperCase()) ? `_${stripped}` : stripped;
  return safe || FALLBACK_FILENAME;
}

export async function buildExcelDownload(
  result: ComparisonResult,
  title: string,
  createdAt: number,
): Promise<{ filename: string; dataUrl: string }> {
  const [{ buildComparisonWorkbook }, XLSX] = await Promise.all([
    import("./excel"),
    import("xlsx"),
  ]);
  const workbook = buildComparisonWorkbook(result);
  const base64 = XLSX.write(workbook, { bookType: "xlsx", type: "base64" }) as string;
  return {
    filename: `${sanitizeFilename(title)}-${createdAt}.xlsx`,
    dataUrl: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`,
  };
}
