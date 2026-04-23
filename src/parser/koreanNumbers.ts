import type { ValueAliasSpec } from "../types/eval";

const digitChars = new Map<string, number>([
  ["0", 0],
  ["1", 1],
  ["2", 2],
  ["3", 3],
  ["4", 4],
  ["5", 5],
  ["6", 6],
  ["7", 7],
  ["8", 8],
  ["9", 9],
  ["공", 0],
  ["영", 0],
  ["일", 1],
  ["이", 2],
  ["삼", 3],
  ["사", 4],
  ["오", 5],
  ["육", 6],
  ["유", 6],
  ["칠", 7],
  ["팔", 8],
  ["구", 9],
]);

const unitChars = new Map<string, number>([
  ["십", 10],
  ["백", 100],
  ["천", 1000],
]);

function replaceAliases(input: string, spec: ValueAliasSpec): string {
  let output = input;

  const aliasMap = new Map<string, string>();
  Object.entries(spec.digitWords).forEach(([digit, aliases]) => {
    aliases.forEach((alias) => aliasMap.set(alias, digit));
  });
  spec.pointWords.forEach((word) => aliasMap.set(word, "."));
  spec.signWords.negative.forEach((word) => aliasMap.set(word, "-"));
  spec.signWords.positive.forEach((word) => aliasMap.set(word, "+"));
  Object.entries(spec.unitWords).forEach(([unit, aliases]) => {
    const canonical = unit === "10" ? "십" : unit === "100" ? "백" : "천";
    aliases.forEach((alias) => aliasMap.set(alias, canonical));
  });

  const orderedAliases = [...aliasMap.keys()].sort((left, right) => right.length - left.length);
  for (const alias of orderedAliases) {
    output = output.replaceAll(alias, aliasMap.get(alias) ?? alias);
  }

  return output;
}

function parseIntegerPart(input: string): number | null {
  const compact = input.replace(/\s+/g, "");
  if (!compact) {
    return null;
  }

  if (/^-?\d+$/.test(compact)) {
    return Number.parseInt(compact, 10);
  }

  const chars = [...compact];
  const hasUnit = chars.some((char) => unitChars.has(char));
  const allDigits = chars.every((char) => digitChars.has(char));
  if (allDigits && !hasUnit) {
    const digits = chars.map((char) => digitChars.get(char)?.toString() ?? "").join("");
    return Number.parseInt(digits, 10);
  }

  let total = 0;
  let currentDigit = 0;
  for (const char of chars) {
    if (digitChars.has(char)) {
      currentDigit = digitChars.get(char) ?? 0;
      continue;
    }
    if (unitChars.has(char)) {
      const unit = unitChars.get(char) ?? 1;
      total += (currentDigit || 1) * unit;
      currentDigit = 0;
      continue;
    }
    return null;
  }

  return total + currentDigit;
}

function parseDecimalPart(input: string): string | null {
  const compact = input.replace(/\s+/g, "");
  if (!compact) {
    return "";
  }
  const digits: string[] = [];
  for (const char of compact) {
    if (!digitChars.has(char)) {
      return null;
    }
    digits.push(String(digitChars.get(char)));
  }
  return digits.join("");
}

export function parsePossibleNumber(input: string, spec: ValueAliasSpec): number | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  const directMatch = trimmed.match(/[-+]?\d+(?:\.\d+)?/);
  if (directMatch) {
    const value = Number.parseFloat(directMatch[0]);
    return Number.isFinite(value) ? value : null;
  }

  const replaced = replaceAliases(trimmed, spec).replace(/,/g, "").trim();
  let sign = 1;
  let normalized = replaced;
  if (normalized.startsWith("-")) {
    sign = -1;
    normalized = normalized.slice(1);
  }
  if (normalized.startsWith("+")) {
    normalized = normalized.slice(1);
  }

  const [integerPartRaw, decimalPartRaw] = normalized.split(".", 2);
  const integerPart = parseIntegerPart(integerPartRaw);
  if (integerPart == null) {
    return null;
  }

  if (decimalPartRaw == null) {
    return sign * integerPart;
  }

  const decimalDigits = parseDecimalPart(decimalPartRaw);
  if (decimalDigits == null) {
    return null;
  }

  const combined = Number.parseFloat(`${integerPart}.${decimalDigits}`);
  return Number.isFinite(combined) ? sign * combined : null;
}

export function formatNumberByKind(value: number, kind: "integer" | "decimal"): number {
  if (kind === "integer") {
    return Math.round(value);
  }
  return Number.parseFloat(value.toFixed(2));
}

export function normalizeComparableText(input: string): string {
  return input.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeLooseText(input: string): string {
  return input
    .trim()
    .replace(/[,:;]+/g, " ")
    .replace(/\s+/g, " ");
}
