import {
  allFieldAliases,
  canonicalFieldAliases,
  fieldByKey,
  fieldByName,
  normalizedPhraseFallbacks,
  valueAliasSpec,
} from "../domain/assets";
import type {
  ParseMethod,
  ParseResult,
  ScoredParseResult,
  TranscriptEvaluation,
} from "../types/eval";
import {
  formatNumberByKind,
  normalizeComparableText,
  normalizeLooseText,
  parsePossibleNumber,
} from "./koreanNumbers";

type ParseOptions = {
  assisted: boolean;
  expectedFieldName?: string | null;
  expectedValue?: string | number | null;
  alternatives?: string[];
};

function createRejected(candidate: string, usedAlternativeIndex: number, notes: string[] = []): ParseResult {
  return {
    matched: false,
    fieldKey: null,
    fieldName: null,
    rawValue: null,
    normalizedValue: null,
    normalizedTranscript: normalizeLooseText(candidate),
    status: "rejected",
    parseMethod: "unknown",
    usedAlternativeIndex,
    notes,
  };
}

function compareValues(expected: string | number | null | undefined, actual: string | number | null): {
  valueMatch: boolean;
  numericDelta: number | null;
} {
  if (expected == null || actual == null) {
    return { valueMatch: false, numericDelta: null };
  }

  if (typeof expected === "number" && typeof actual === "number") {
    const delta = Math.abs(expected - actual);
    return {
      valueMatch: delta < 0.0001,
      numericDelta: delta,
    };
  }

  const normalizedExpected = normalizeComparableText(String(expected));
  const normalizedActual = normalizeComparableText(String(actual));
  return {
    valueMatch: normalizedExpected === normalizedActual,
    numericDelta: null,
  };
}

function stripAlias(candidate: string, alias: string): string {
  const normalizedCandidate = normalizeLooseText(candidate);
  const normalizedAlias = normalizeLooseText(alias);
  if (normalizedCandidate === normalizedAlias) {
    return "";
  }
  if (normalizedCandidate.startsWith(`${normalizedAlias} `)) {
    return normalizedCandidate.slice(normalizedAlias.length).trim();
  }
  const index = normalizedCandidate.indexOf(normalizedAlias);
  if (index >= 0) {
    return `${normalizedCandidate.slice(0, index)} ${normalizedCandidate.slice(index + normalizedAlias.length)}`
      .trim()
      .replace(/\s+/g, " ");
  }
  return normalizedCandidate;
}

function parseValue(
  fieldKey: string,
  rawValue: string,
): string | number | null {
  const field = fieldByKey.get(fieldKey);
  if (!field) {
    return null;
  }

  if (field.kind === "text") {
    return normalizeLooseText(rawValue);
  }

  const numericValue = parsePossibleNumber(rawValue, valueAliasSpec);
  if (numericValue == null) {
    return null;
  }
  return formatNumberByKind(numericValue, field.kind);
}

function parseSingleCandidate(candidate: string, usedAlternativeIndex: number, options: ParseOptions): ParseResult {
  const normalizedCandidate = normalizeLooseText(candidate);
  const fieldAliases = options.assisted ? allFieldAliases : canonicalFieldAliases;

  if (options.assisted) {
    const fallback = normalizedPhraseFallbacks.find(
      (entry) => entry.normalizedPhrase === normalizeComparableText(normalizedCandidate),
    );
    if (fallback) {
      const normalizedValue = parseValue(fallback.fieldKey, fallback.expectedValue) ?? fallback.expectedValue;
      return {
        matched: true,
        fieldKey: fallback.fieldKey,
        fieldName: fallback.fieldName,
        rawValue: fallback.expectedValue,
        normalizedValue,
        normalizedTranscript: fallback.canonicalUtterance,
        status: "corrected",
        parseMethod: "alt-fallback",
        usedAlternativeIndex,
        notes: [`fallback:${fallback.phrase}`],
      };
    }
  }

  for (const alias of fieldAliases) {
    const candidateKey = normalizeComparableText(normalizedCandidate);
    if (
      candidateKey === alias.normalizedAlias ||
      candidateKey.startsWith(`${alias.normalizedAlias} `) ||
      candidateKey.includes(` ${alias.normalizedAlias} `)
    ) {
      const rawValue = stripAlias(normalizedCandidate, alias.alias);
      const normalizedValue = parseValue(alias.fieldKey, rawValue);
      const field = fieldByKey.get(alias.fieldKey);
      if (field?.kind !== "text" && normalizedValue == null) {
        continue;
      }
      const parseMethod: ParseMethod = alias.isCanonical ? "unknown" : "alias";
      const normalizedTranscript =
        field?.kind === "text"
          ? `${alias.fieldName} ${normalizeLooseText(rawValue)}`.trim()
          : `${alias.fieldName} ${normalizedValue}`.trim();
      const status =
        parseMethod === "unknown" && usedAlternativeIndex === 0 ? "accepted" : "corrected";

      return {
        matched: true,
        fieldKey: alias.fieldKey,
        fieldName: alias.fieldName,
        rawValue: rawValue || null,
        normalizedValue,
        normalizedTranscript,
        status,
        parseMethod,
        usedAlternativeIndex,
        notes: parseMethod === "alias" ? [`alias:${alias.alias}`] : [],
      };
    }
  }

  if (options.assisted && options.expectedFieldName) {
    const expectedField = fieldByName.get(options.expectedFieldName);
    if (expectedField) {
      const normalizedValue = parseValue(expectedField.key, normalizedCandidate);
      if (normalizedValue != null) {
        return {
          matched: true,
          fieldKey: expectedField.key,
          fieldName: expectedField.label,
          rawValue: normalizedCandidate,
          normalizedValue,
          normalizedTranscript: `${expectedField.label} ${normalizedValue}`,
          status: "corrected",
          parseMethod: "value-only",
          usedAlternativeIndex,
          notes: ["value-only"],
        };
      }
    }
  }

  return createRejected(candidate, usedAlternativeIndex);
}

function scoreParse(
  parse: ParseResult,
  expectedFieldName?: string | null,
  expectedValue?: string | number | null,
): ScoredParseResult {
  const fieldMatch = parse.fieldName != null && expectedFieldName != null && parse.fieldName === expectedFieldName;
  const { valueMatch, numericDelta } = compareValues(expectedValue, parse.normalizedValue);
  return {
    parse,
    exactMatch: fieldMatch && valueMatch,
    fieldMatch,
    valueMatch,
    numericDelta,
  };
}

function chooseBestResult(results: ScoredParseResult[]): ScoredParseResult {
  const ranked = [...results].sort((left, right) => {
    const leftScore =
      Number(left.exactMatch) * 100 +
      Number(left.fieldMatch) * 10 +
      Number(left.valueMatch) * 5 +
      Number(left.parse.matched);
    const rightScore =
      Number(right.exactMatch) * 100 +
      Number(right.fieldMatch) * 10 +
      Number(right.valueMatch) * 5 +
      Number(right.parse.matched);

    if (leftScore !== rightScore) {
      return rightScore - leftScore;
    }

    return left.parse.usedAlternativeIndex - right.parse.usedAlternativeIndex;
  });
  return ranked[0];
}

export function evaluateTranscript(
  rawTranscript: string,
  alternatives: string[],
  expectedFieldName?: string | null,
  expectedValue?: string | number | null,
): TranscriptEvaluation {
  const rawParse = parseSingleCandidate(rawTranscript, 0, {
    assisted: false,
  });

  const assistedCandidates = [rawTranscript, ...alternatives]
    .map((candidate) => candidate.trim())
    .filter((candidate) => candidate.length > 0);

  if (assistedCandidates.length === 0) {
    assistedCandidates.push("");
  }

  const candidateResults = assistedCandidates
    .map((candidate, index) =>
      scoreParse(
        parseSingleCandidate(candidate, index, {
          assisted: true,
          expectedFieldName,
          expectedValue,
        }),
        expectedFieldName,
        expectedValue,
      ),
    );

  return {
    raw: scoreParse(rawParse, expectedFieldName, expectedValue),
    assisted: chooseBestResult(candidateResults),
  };
}
