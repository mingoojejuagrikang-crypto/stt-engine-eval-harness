import fieldAliasesJson from "../generated/field_aliases.json";
import fieldCatalogJson from "../generated/fieldCatalog.json";
import legacyBootstrapSummaryJson from "../generated/legacyBootstrapSummary.json";
import phraseFallbacksJson from "../generated/phrase_fallbacks.json";
import testCasesJson from "../generated/testCases.json";
import valueAliasesJson from "../generated/value_aliases.json";
import type {
  DomainField,
  FieldAliasEntry,
  PhraseFallbackEntry,
  TestCase,
  TestPreset,
  ValueAliasSpec,
} from "../types/eval";

export const fieldCatalog = (fieldCatalogJson.fields ?? []) as DomainField[];
export const fieldAliasEntries = (fieldAliasesJson.entries ?? []) as FieldAliasEntry[];
export const phraseFallbackEntries = (phraseFallbacksJson.entries ?? []) as PhraseFallbackEntry[];
export const testCases = (testCasesJson.cases ?? []) as TestCase[];
export const testPresets = (testCasesJson.presets ?? []) as TestPreset[];
export const valueAliasSpec = valueAliasesJson as ValueAliasSpec;
export const legacyBootstrapSummary = legacyBootstrapSummaryJson as Record<string, unknown>;

export const fieldByKey = new Map(fieldCatalog.map((field) => [field.key, field]));
export const fieldByName = new Map(fieldCatalog.map((field) => [field.label, field]));
export const testCaseById = new Map(testCases.map((testCase) => [testCase.id, testCase]));
export const presetById = new Map(testPresets.map((preset) => [preset.id, preset]));

type AliasCandidate = {
  fieldKey: string;
  fieldName: string;
  alias: string;
  normalizedAlias: string;
  isCanonical: boolean;
};

const normalizeKey = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

const canonicalAliases = fieldCatalog
  .filter((field) => field.direct)
  .map<AliasCandidate>((field) => ({
    fieldKey: field.key,
    fieldName: field.label,
    alias: field.label,
    normalizedAlias: normalizeKey(field.label),
    isCanonical: true,
  }));

const generatedAliases = fieldAliasEntries.flatMap<AliasCandidate>((entry) =>
  entry.aliases.map((alias) => ({
    fieldKey: entry.fieldKey,
    fieldName: entry.fieldName,
    alias,
    normalizedAlias: normalizeKey(alias),
    isCanonical: normalizeKey(alias) === normalizeKey(entry.fieldName),
  })),
);

export const allFieldAliases = [...canonicalAliases, ...generatedAliases]
  .filter((candidate, index, collection) => {
    const firstIndex = collection.findIndex(
      (other) =>
        other.fieldKey === candidate.fieldKey &&
        other.normalizedAlias === candidate.normalizedAlias,
    );
    return firstIndex === index;
  })
  .sort((left, right) => right.normalizedAlias.length - left.normalizedAlias.length);

export const canonicalFieldAliases = canonicalAliases.sort(
  (left, right) => right.normalizedAlias.length - left.normalizedAlias.length,
);

export const normalizedPhraseFallbacks = phraseFallbackEntries
  .map((entry) => ({
    ...entry,
    normalizedPhrase: normalizeKey(entry.phrase),
  }))
  .sort((left, right) => right.normalizedPhrase.length - left.normalizedPhrase.length);

const allHotwords = new Set<string>();
for (const field of fieldCatalog.filter((item) => item.direct)) {
  allHotwords.add(field.label);
}
for (const candidate of allFieldAliases) {
  allHotwords.add(candidate.alias);
}
for (const fallback of phraseFallbackEntries) {
  allHotwords.add(fallback.phrase);
  allHotwords.add(fallback.canonicalUtterance);
}

export const engineHotwords = [...allHotwords].filter(Boolean).sort((a, b) => a.localeCompare(b, "ko"));

export function buildVoskGrammar(): string {
  const grammarTerms = new Set<string>();
  for (const testCase of testCases) {
    grammarTerms.add(testCase.canonicalUtterance);
  }
  for (const hotword of engineHotwords) {
    grammarTerms.add(hotword);
  }
  for (const fallback of phraseFallbackEntries) {
    grammarTerms.add(fallback.phrase);
  }
  return JSON.stringify([...grammarTerms, "[unk]"]);
}

export function buildOpenAiPrompt(): string {
  const fieldLines = fieldCatalog
    .filter((field) => field.direct)
    .map((field) => {
      const aliases = fieldAliasEntries.find((entry) => entry.fieldKey === field.key)?.aliases ?? [];
      const examples = aliases.slice(0, 4).join(", ");
      return `${field.label}${examples ? ` (aliases: ${examples})` : ""}`;
    });

  return [
    "This is a Korean domain transcription task for short field-value utterances.",
    "Preserve the spoken field and value with minimal rewriting.",
    "Important fields:",
    ...fieldLines,
    "Do not rewrite value-like particles away if they could be actual values.",
    "비고 is free text; all other fields are mainly value-oriented.",
  ].join("\n");
}

export function getPresetCases(presetId: string): TestCase[] {
  const preset = presetById.get(presetId);
  if (!preset) {
    return testCases;
  }
  return preset.caseIds
    .map((caseId) => testCaseById.get(caseId))
    .filter((testCase): testCase is TestCase => Boolean(testCase));
}

export function getFieldLabel(fieldKey: string | null | undefined): string | null {
  if (!fieldKey) {
    return null;
  }
  return fieldByKey.get(fieldKey)?.label ?? null;
}

