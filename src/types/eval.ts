export type EngineType = "sherpa" | "vosk" | "openai";
export type EvalMode = "raw" | "dict_assisted";
export type TestCategory = "core_numeric" | "alias_stress" | "remark";
export type UiStatus = "idle" | "listening" | "processing" | "speaking" | "done" | "error";
export type ParseMethod = "alias" | "value-only" | "alt-fallback" | "unknown";
export type RunStatus = "accepted" | "corrected" | "rejected";

export interface TestCase {
  id: string;
  category: TestCategory;
  fieldKey: string | null;
  fieldName?: string | null;
  canonicalUtterance: string;
  expectedFieldName: string | null;
  expectedValue: string | number | null;
  expectedValueText?: string | null;
  source: "workbook" | "legacy_log" | "manual_seed";
  meta?: Record<string, unknown>;
}

export interface TestPreset {
  id: string;
  label: string;
  description: string;
  caseIds: string[];
}

export interface EngineConfig {
  engineType: EngineType;
  dictMode: "enabled";
  onlineRequired: boolean;
  supportsPartial: boolean;
}

export interface RunRecord {
  id: string;
  createdAt: string;
  sessionId: string;
  suiteId: TestCategory | "mixed";
  presetId: string;
  caseIndex: number;
  engineType: EngineType;
  testCaseId: string;
  deviceInfo: Record<string, unknown>;
  inputAudioRef?: string;
  inputEndAt: string;
  sttFirstPartialAt?: string;
  sttFinalAt?: string;
  ttsStartAt?: string;
  ttsEndAt?: string;
  rawTranscript: string;
  alternatives: string[];
  normalizedTranscript?: string;
  parsedFieldName?: string | null;
  parsedRawValue?: string | null;
  parsedNormalizedValue?: string | number | null;
  expectedFieldName?: string | null;
  expectedValue?: string | number | null;
  rawExactMatch: boolean;
  rawFieldMatch: boolean;
  rawValueMatch: boolean;
  assistedExactMatch: boolean;
  assistedFieldMatch: boolean;
  assistedValueMatch: boolean;
  numericDelta?: number | null;
  status: RunStatus;
  parseMethod?: ParseMethod;
  errorCode?: string;
  errorMessage?: string;
  confidenceIfAvailable?: number | null;
  latencyFinalMs?: number | null;
  latencyToTtsStartMs?: number | null;
  notes?: string[];
}

export interface AudioBlobRecord {
  id: string;
  runId: string;
  createdAt: string;
  mimeType: string;
  fileName: string;
  blob: Blob;
  durationMs: number;
}

export interface StoredSetting<T = unknown> {
  key: string;
  value: T;
  updatedAt: string;
}

export interface DomainField {
  key: string;
  label: string;
  kind: "integer" | "decimal" | "text";
  direct: boolean;
  sheets: string[];
  summary: Record<string, unknown>;
  legacyFieldKeys: string[];
}

export interface FieldAliasEntry {
  fieldKey: string;
  fieldName: string;
  aliases: string[];
}

export interface PhraseFallbackEntry {
  fieldKey: string;
  fieldName: string;
  phrase: string;
  expectedValue: string;
  canonicalUtterance: string;
  source: string;
  count: number;
}

export interface ValueAliasSpec {
  digitWords: Record<string, string[]>;
  pointWords: string[];
  signWords: {
    positive: string[];
    negative: string[];
  };
  unitWords: Record<string, string[]>;
}

export interface ModelManifestEngine {
  installed: boolean;
  assetBase?: string;
  requiredFiles?: string[];
  downloadedFiles?: string[];
  modelUrl?: string;
  notes?: string;
  recognizerConfig?: Record<string, unknown>;
}

export interface ModelManifest {
  generatedAt: string;
  engines: Record<EngineType, ModelManifestEngine>;
}

export interface ParseResult {
  matched: boolean;
  fieldKey: string | null;
  fieldName: string | null;
  rawValue: string | null;
  normalizedValue: string | number | null;
  normalizedTranscript: string;
  status: RunStatus;
  parseMethod: ParseMethod;
  usedAlternativeIndex: number;
  notes: string[];
}

export interface ScoredParseResult {
  parse: ParseResult;
  exactMatch: boolean;
  fieldMatch: boolean;
  valueMatch: boolean;
  numericDelta: number | null;
}

export interface TranscriptEvaluation {
  raw: ScoredParseResult;
  assisted: ScoredParseResult;
}

export interface EngineAvailability {
  ready: boolean;
  reason?: string;
  notes?: string[];
}

export interface AudioCaptureResult {
  blob: Blob;
  wavBlob: Blob;
  mimeType: string;
  durationMs: number;
  pcmSampleRate: number;
  pcmData: Float32Array;
  startedAt: string;
  stoppedAt: string;
}

export interface EngineSessionCallbacks {
  onPartial: (text: string, at: string) => void;
  onDebug?: (message: string) => void;
}

export interface EngineRunResult {
  rawTranscript: string;
  alternatives: string[];
  sttFirstPartialAt?: string;
  sttFinalAt?: string;
  confidenceIfAvailable?: number | null;
  notes?: string[];
}

export interface EnginePrepareContext {
  modelManifest: ModelManifest | null;
  openAiApiKey?: string;
  online: boolean;
  hotwords: string[];
  voskGrammar: string;
  openAiPrompt: string;
}

export interface EngineSession {
  feedAudio: (chunk: Float32Array, sampleRate: number, at: string) => void;
  stop: (audio: AudioCaptureResult, inputEndAt: string) => Promise<EngineRunResult>;
  cancel: () => Promise<void>;
}

export interface EngineAdapter {
  config: EngineConfig;
  prepare: (context: EnginePrepareContext) => Promise<EngineAvailability>;
  createSession: (
    callbacks: EngineSessionCallbacks,
    context: EnginePrepareContext,
  ) => Promise<EngineSession>;
}

export interface EngineStats {
  engineType: EngineType;
  runCount: number;
  rawExactMatchRate: number;
  assistedExactMatchRate: number;
  fieldMatchRate: number;
  valueMatchRate: number;
  numericAccuracy: number;
  decimalAccuracy: number;
  rejectedRate: number;
  correctedRate: number;
  averageLatencyFinalMs: number | null;
  averageLatencyToTtsStartMs: number | null;
  p50LatencyToTtsStartMs: number | null;
  p95LatencyToTtsStartMs: number | null;
  smokePassOnIPhone: boolean;
  fieldMistakes: Array<{
    fieldName: string;
    topExamples: string[];
  }>;
  recentFailures: RunRecord[];
}

export interface EngineSelectionResult {
  recommended: EngineType | null;
  ranking: EngineType[];
  reasons: string[];
  missingRequirements: string[];
}
