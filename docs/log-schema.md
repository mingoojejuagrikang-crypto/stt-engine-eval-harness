# 공통 로그 스키마

핵심 타입은 `RunRecord`입니다.

```ts
interface RunRecord {
  id: string;
  engineType: "sherpa" | "vosk" | "openai";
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
  status: "accepted" | "corrected" | "rejected";
  parseMethod?: "alias" | "value-only" | "alt-fallback" | "unknown";
  errorCode?: string;
  errorMessage?: string;
}
```

추가 저장 필드:

- `suiteId`
- `presetId`
- `caseIndex`
- `createdAt`
- `sessionId`
- `evalMode`
- `latencyFinalMs`
- `latencyToTtsStartMs`
- `confidenceIfAvailable`
- `notes`

오디오 저장 정책:

- MediaRecorder가 가능하면 원본 blob 우선
- 불가능하면 PCM 기반 WAV fallback
