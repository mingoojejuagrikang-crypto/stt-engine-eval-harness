import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import "./App.css";
import { AudioCaptureController } from "./audio/audioCapture";
import {
  buildOpenAiPrompt,
  buildVoskGrammar,
  engineHotwords,
  getPresetCases,
  legacyBootstrapSummary,
  testCaseById,
  testCases,
  testPresets,
} from "./domain/assets";
import { createEngineAdapter, engineLabels } from "./engines/registry";
import { evaluateTranscript } from "./parser/parseTranscript";
import { renderEngineSelectionReport } from "./report/renderReport";
import { computeEngineStats, computeSelection, summarizeRun } from "./stats/computeStats";
import { db, getSetting, setSetting } from "./storage/db";
import { cancelSpeech, speakText } from "./tts/speak";
import type {
  AudioBlobRecord,
  AudioCaptureResult,
  EngineAvailability,
  EnginePrepareContext,
  EngineRunResult,
  EngineSession,
  EngineType,
  ModelManifest,
  RunRecord,
  TestCase,
  UiStatus,
} from "./types/eval";
import { getDeviceInfo } from "./utils/deviceInfo";
import { downloadJson, downloadText, runsToCsv } from "./utils/export";
import { differenceMs, isoNow } from "./utils/time";

declare const __APP_VERSION__: string;

const OPENAI_KEY_SETTING = "openai_api_key";
const SAVE_AUDIO_SETTING = "save_audio_enabled";
const DEFAULT_ENGINE: EngineType = "vosk";
const APP_VERSION = __APP_VERSION__;

type AppTab = "guide" | "run" | "results" | "stats";

const tabLabels: Record<AppTab, string> = {
  guide: "테스트 방법",
  run: "테스트 실행",
  results: "로그",
  stats: "통계",
};

const guideSteps = [
  "엔진과 preset을 고른 뒤 화면의 발화 문장을 한 번만 읽습니다.",
  "`시작`을 누르고 말한 뒤, 발화가 끝나면 `정지`를 누릅니다.",
  "`현재 인식`에서 raw, normalized, parsed를 바로 확인합니다.",
  "`로그` 탭에서 최근 결과와 실패 케이스를 확인하고 export합니다.",
  "`통계` 탭에서 엔진별 exact match, latency, rejected rate를 비교합니다.",
];

const benchmarkFlow = [
  "Compatibility Smoke (10)로 설치, 마이크, 로그 저장이 되는지 먼저 확인",
  "Primary Benchmark (46)로 같은 엔진을 연속 측정",
  "Secondary Validation (20)로 다른 기기에서 축약 검증",
];

const devicePriority = [
  "1순위: iPhone Safari / 홈 화면 PWA",
  "2순위: Android 태블릿 Chrome",
  "3순위: 노트북 Chrome",
];

function buildAudioFileName(engineType: EngineType, testCase: TestCase, audio: AudioCaptureResult): string {
  const timestamp = new Date().toISOString().replaceAll(":", "-");
  const expectedValue = String(testCase.expectedValueText ?? testCase.expectedValue ?? "na").replace(/\s+/g, "-");
  const extension = audio.mimeType.includes("wav") ? "wav" : "webm";
  return `${timestamp}_engine-${engineType}_field-${testCase.expectedFieldName ?? "unknown"}_expected-${expectedValue}.${extension}`;
}

async function fetchModelManifest(): Promise<ModelManifest | null> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}model-assets/model-manifest.json`, {
      cache: "no-store",
    });
    if (!response.ok) {
      return null;
    }
    const manifest = (await response.json()) as ModelManifest;
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
    const normalizeAssetUrl = (assetUrl?: string): string | undefined => {
      if (!assetUrl) {
        return undefined;
      }
      return new URL(assetUrl.replace(/^\/+/, ""), baseUrl).toString();
    };

    return {
      ...manifest,
      engines: {
        ...manifest.engines,
        sherpa: manifest.engines.sherpa
          ? {
              ...manifest.engines.sherpa,
              assetBase: normalizeAssetUrl(manifest.engines.sherpa.assetBase),
            }
          : manifest.engines.sherpa,
        vosk: manifest.engines.vosk
          ? {
              ...manifest.engines.vosk,
              modelUrl: normalizeAssetUrl(manifest.engines.vosk.modelUrl),
            }
          : manifest.engines.vosk,
        openai: manifest.engines.openai,
      },
    };
  } catch {
    return null;
  }
}

function App() {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [selectedEngine, setSelectedEngine] = useState<EngineType>(DEFAULT_ENGINE);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("primary_46");
  const [activeTab, setActiveTab] = useState<AppTab>("run");
  const [caseIndex, setCaseIndex] = useState(0);
  const [uiStatus, setUiStatus] = useState<UiStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [rawTranscript, setRawTranscript] = useState("");
  const [normalizedTranscript, setNormalizedTranscript] = useState("");
  const [parsedSummary, setParsedSummary] = useState("");
  const [lastSpokenText, setLastSpokenText] = useState("");
  const [latestRun, setLatestRun] = useState<RunRecord | null>(null);
  const [saveAudioEnabled, setSaveAudioEnabled] = useState(true);
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [modelManifest, setModelManifest] = useState<ModelManifest | null>(null);
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const [engineAvailability, setEngineAvailability] = useState<Record<EngineType, EngineAvailability>>({
    sherpa: { ready: false, reason: "not checked yet" },
    vosk: { ready: false, reason: "not checked yet" },
    openai: { ready: false, reason: "not checked yet" },
  });
  const [debugNotes, setDebugNotes] = useState<string[]>([]);

  const captureRef = useRef<AudioCaptureController | null>(null);
  const engineSessionRef = useRef<EngineSession | null>(null);

  const currentCases = useMemo(() => getPresetCases(selectedPresetId), [selectedPresetId]);
  const currentCase = currentCases[caseIndex] ?? currentCases[0] ?? testCases[0];
  const currentPreset = useMemo(
    () => testPresets.find((preset) => preset.id === selectedPresetId) ?? testPresets[0],
    [selectedPresetId],
  );
  const engineStats = useMemo(() => computeEngineStats(runs), [runs]);
  const selection = useMemo(() => computeSelection(runs), [runs]);
  const latestRuns = useMemo(
    () => [...runs].sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 12),
    [runs],
  );
  const latestFailures = useMemo(
    () => engineStats.flatMap((stat) => stat.recentFailures).slice(0, 20),
    [engineStats],
  );

  useEffect(() => {
    void (async () => {
      const [storedRuns, storedKey, storedSaveAudio, manifest] = await Promise.all([
        db.runs.toArray(),
        getSetting(OPENAI_KEY_SETTING, ""),
        getSetting(SAVE_AUDIO_SETTING, true),
        fetchModelManifest(),
      ]);
      setRuns(storedRuns.sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
      setOpenAiApiKey(storedKey);
      setSaveAudioEnabled(storedSaveAudio);
      setModelManifest(manifest);
    })();
  }, []);

  useEffect(() => {
    const handleOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOnline);
    };
  }, []);

  useEffect(() => {
    void setSetting(SAVE_AUDIO_SETTING, saveAudioEnabled);
  }, [saveAudioEnabled]);

  async function ensureEngineReady(engineType: EngineType): Promise<EnginePrepareContext> {
    const adapter = createEngineAdapter(engineType);
    const prepareContext: EnginePrepareContext = {
      modelManifest,
      openAiApiKey,
      online,
      hotwords: engineHotwords,
      voskGrammar: buildVoskGrammar(),
      openAiPrompt: buildOpenAiPrompt(),
    };

    const availability = await adapter.prepare(prepareContext);
    setEngineAvailability((current) => ({ ...current, [engineType]: availability }));
    if (!availability.ready) {
      throw new Error(availability.reason ?? "Engine is not ready");
    }
    return prepareContext;
  }

  async function handleStart(): Promise<void> {
    if (!currentCase) {
      return;
    }

    cancelSpeech();
    setUiStatus("processing");
    setErrorMessage("");
    setRawTranscript("");
    setNormalizedTranscript("");
    setParsedSummary("");
    setDebugNotes([]);

    try {
      const prepareContext = await ensureEngineReady(selectedEngine);
      const adapter = createEngineAdapter(selectedEngine);
      const session = await adapter.createSession(
        {
          onPartial: (text, at) => {
            setRawTranscript(text);
            setDebugNotes((current) => [...current.slice(-6), `partial ${at}: ${text}`]);
          },
          onDebug: (message) => {
            setDebugNotes((current) => [...current.slice(-8), message]);
          },
        },
        prepareContext,
      );

      const capture = new AudioCaptureController();
      engineSessionRef.current = session;
      captureRef.current = capture;

      await capture.start((chunk, sampleRate, at) => {
        engineSessionRef.current?.feedAudio(chunk, sampleRate, at);
      });

      setUiStatus("listening");
    } catch (error) {
      setUiStatus("error");
      setErrorMessage(error instanceof Error ? error.message : "Failed to start engine");
    }
  }

  async function saveAudioIfNeeded(runId: string, audio: AudioCaptureResult, testCase: TestCase): Promise<string | undefined> {
    if (!saveAudioEnabled) {
      return undefined;
    }

    const fileName = buildAudioFileName(selectedEngine, testCase, audio);
    const audioRecord: AudioBlobRecord = {
      id: `audio:${runId}`,
      runId,
      createdAt: isoNow(),
      mimeType: audio.mimeType,
      fileName,
      blob: audio.blob,
      durationMs: audio.durationMs,
    };
    await db.audio.put(audioRecord);
    return audioRecord.id;
  }

  async function finalizeRun(audio: AudioCaptureResult, engineResult: EngineRunResult): Promise<void> {
    if (!currentCase) {
      return;
    }

    const evaluation = evaluateTranscript(
      engineResult.rawTranscript,
      engineResult.alternatives,
      currentCase.expectedFieldName,
      currentCase.expectedValue,
    );

    const speakableText =
      evaluation.assisted.parse.normalizedTranscript ||
      engineResult.rawTranscript ||
      currentCase.canonicalUtterance;

    setRawTranscript(engineResult.rawTranscript);
    setNormalizedTranscript(evaluation.assisted.parse.normalizedTranscript);
    setParsedSummary(
      [
        `field: ${evaluation.assisted.parse.fieldName ?? "-"}`,
        `rawValue: ${evaluation.assisted.parse.rawValue ?? "-"}`,
        `normalizedValue: ${String(evaluation.assisted.parse.normalizedValue ?? "-")}`,
        `status: ${evaluation.assisted.parse.status}`,
        `method: ${evaluation.assisted.parse.parseMethod}`,
      ].join(" | "),
    );

    setUiStatus("speaking");
    const ttsResult = await speakText(speakableText);
    setLastSpokenText(speakableText);
    setUiStatus("done");

    const runId = crypto.randomUUID();
    const audioRef = await saveAudioIfNeeded(runId, audio, currentCase);

    const runRecord: RunRecord = {
      id: runId,
      createdAt: isoNow(),
      sessionId: `${new Date().toISOString().slice(0, 16)}_${selectedEngine}`,
      suiteId: currentCase.category,
      presetId: selectedPresetId,
      caseIndex,
      engineType: selectedEngine,
      testCaseId: currentCase.id,
      deviceInfo: getDeviceInfo(),
      inputAudioRef: audioRef,
      inputEndAt: audio.stoppedAt,
      sttFirstPartialAt: engineResult.sttFirstPartialAt,
      sttFinalAt: engineResult.sttFinalAt,
      ttsStartAt: ttsResult.ttsStartAt,
      ttsEndAt: ttsResult.ttsEndAt,
      rawTranscript: engineResult.rawTranscript,
      alternatives: engineResult.alternatives,
      normalizedTranscript: evaluation.assisted.parse.normalizedTranscript,
      parsedFieldName: evaluation.assisted.parse.fieldName,
      parsedRawValue: evaluation.assisted.parse.rawValue,
      parsedNormalizedValue: evaluation.assisted.parse.normalizedValue,
      expectedFieldName: currentCase.expectedFieldName,
      expectedValue: currentCase.expectedValue,
      rawExactMatch: evaluation.raw.exactMatch,
      rawFieldMatch: evaluation.raw.fieldMatch,
      rawValueMatch: evaluation.raw.valueMatch,
      assistedExactMatch: evaluation.assisted.exactMatch,
      assistedFieldMatch: evaluation.assisted.fieldMatch,
      assistedValueMatch: evaluation.assisted.valueMatch,
      numericDelta: evaluation.assisted.numericDelta,
      status: evaluation.assisted.parse.status,
      parseMethod: evaluation.assisted.parse.parseMethod,
      confidenceIfAvailable: engineResult.confidenceIfAvailable ?? null,
      latencyFinalMs: differenceMs(audio.stoppedAt, engineResult.sttFinalAt),
      latencyToTtsStartMs: differenceMs(audio.stoppedAt, ttsResult.ttsStartAt),
      notes: [...(engineResult.notes ?? []), ...(evaluation.assisted.parse.notes ?? [])],
      errorMessage: ttsResult.error,
    };

    await db.runs.put(runRecord);
    startTransition(() => {
      setRuns((current) => [runRecord, ...current]);
      setLatestRun(runRecord);
      setActiveTab("results");
    });
  }

  async function handleStop(): Promise<void> {
    const capture = captureRef.current;
    const engineSession = engineSessionRef.current;
    if (!capture || !engineSession) {
      return;
    }

    setUiStatus("processing");
    try {
      const audio = await capture.stop();
      const engineResult = await engineSession.stop(audio, audio.stoppedAt);
      await finalizeRun(audio, engineResult);
      setCaseIndex((current) => Math.min(current + 1, Math.max(currentCases.length - 1, 0)));
    } catch (error) {
      setUiStatus("error");
      setErrorMessage(error instanceof Error ? error.message : "Failed to stop session");
    } finally {
      captureRef.current = null;
      engineSessionRef.current = null;
    }
  }

  async function handleCancel(): Promise<void> {
    await captureRef.current?.cancel().catch(() => undefined);
    await engineSessionRef.current?.cancel().catch(() => undefined);
    captureRef.current = null;
    engineSessionRef.current = null;
    setUiStatus("idle");
  }

  async function handleExportJson(): Promise<void> {
    const exportPayload = {
      exportedAt: isoNow(),
      count: runs.length,
      runs,
    };
    downloadJson(exportPayload, `engine-eval-runs-${new Date().toISOString().replaceAll(":", "-")}.json`);
  }

  async function handleExportCsv(): Promise<void> {
    downloadText(runsToCsv(runs), `engine-eval-runs-${new Date().toISOString().replaceAll(":", "-")}.csv`, "text/csv;charset=utf-8");
  }

  async function handleExportReport(): Promise<void> {
    downloadText(
      renderEngineSelectionReport(runs),
      "engine-selection-report.md",
      "text/markdown;charset=utf-8",
    );
  }

  function handleEngineChange(engineType: EngineType): void {
    setSelectedEngine(engineType);
    setEngineAvailability((current) => ({
      ...current,
      [engineType]: current[engineType] ?? { ready: false, reason: "not checked yet" },
    }));
  }

  async function handleOpenAiKeyChange(value: string): Promise<void> {
    setOpenAiApiKey(value);
    await setSetting(OPENAI_KEY_SETTING, value);
  }

  function getEngineStatusText(engineType: EngineType): string {
    const availability = engineAvailability[engineType];
    if (availability.ready) {
      return availability.notes?.[0] ?? "ready";
    }
    if (availability.reason && availability.reason !== "not checked yet") {
      return availability.reason;
    }

    if (engineType === "sherpa") {
      return modelManifest?.engines.sherpa?.notes ?? "sherpa 자산 상태를 아직 읽지 못했습니다.";
    }
    if (engineType === "vosk") {
      return modelManifest?.engines.vosk?.notes ?? "Vosk 모델 상태를 아직 읽지 못했습니다.";
    }
    if (!online) {
      return "온라인 상태에서만 OpenAI 엔진을 사용할 수 있습니다.";
    }
    if (!openAiApiKey) {
      return "OpenAI API 키를 입력해야 합니다.";
    }
    return "API 키가 입력되면 direct-call 테스트를 시작할 수 있습니다.";
  }

  const selectedEngineAvailabilityText = getEngineStatusText(selectedEngine);
  const selectedEngineHints = engineAvailability[selectedEngine].notes?.length
    ? engineAvailability[selectedEngine].notes!
    : [selectedEngineAvailabilityText];

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div>
          <div className="hero-meta">
            <p className="eyebrow">Engine Selection Harness</p>
            <span className="version-pill">v{APP_VERSION}</span>
          </div>
          <h1>STT 성능 검증 PWA</h1>
          <p className="hero-copy">
            같은 케이스, 같은 사전, 같은 로그 포맷으로 `sherpa-onnx`, `Vosk`, `OpenAI`를 비교합니다.
          </p>
        </div>
        <div className="status-strip">
          <span className={`badge ${online ? "online" : "offline"}`}>{online ? "online" : "offline"}</span>
          <span className={`badge state-${uiStatus}`}>{uiStatus}</span>
          <span className="badge neutral">{currentCases.length} cases</span>
          <span className="badge neutral">engine {engineLabels[selectedEngine]}</span>
        </div>
      </section>

      <section className="warning-grid">
        <article className="warning-card danger">
          <strong>OpenAI direct-call 경고</strong>
          <p>이 빌드는 테스트 전용이며 OpenAI API 키가 클라이언트에 노출될 수 있으므로 외부 배포 금지</p>
          <p>테스트 후 키 폐기 또는 재발급 권장</p>
        </article>
        <article className="warning-card muted">
          <strong>Legacy bootstrap</strong>
          <p>
            dedupe 후 {String((legacyBootstrapSummary.archiveSummary as { uniqueLogCount?: number })?.uniqueLogCount ?? 0)}건 로그를
            사전 bootstrap에 사용했습니다.
          </p>
        </article>
      </section>

      <nav className="tab-bar" aria-label="기능 탭">
        {(Object.keys(tabLabels) as AppTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`tab-button ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
            aria-pressed={activeTab === tab}
          >
            {tabLabels[tab]}
          </button>
        ))}
      </nav>

      {activeTab === "guide" ? (
        <section className="guide-grid">
          <article className="panel">
            <h2>테스트 방법</h2>
            <ol className="step-list">
              {guideSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </article>

          <article className="panel">
            <h2>권장 실행 순서</h2>
            <ul className="compact-list">
              {benchmarkFlow.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </article>

          <article className="panel">
            <h2>우선 점검 기기</h2>
            <ul className="compact-list">
              {devicePriority.map((device) => (
                <li key={device}>{device}</li>
              ))}
            </ul>
          </article>

          <article className="panel">
            <h2>현재 선택 엔진 상태</h2>
            <p className="panel-subcopy">{engineLabels[selectedEngine]}</p>
            <ul className="compact-list">
              {selectedEngineHints.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            <p className="inline-note">preset: {currentPreset.label}</p>
            <p className="inline-note">현재 문장: {currentCase?.canonicalUtterance ?? "-"}</p>
          </article>
        </section>
      ) : null}

      {activeTab === "run" ? (
        <>
          <section className="control-grid">
            <article className="panel">
              <h2>1. 엔진 선택</h2>
              <div className="engine-list">
                {(["sherpa", "vosk", "openai"] as EngineType[]).map((engineType) => (
                  <button
                    key={engineType}
                    className={`engine-card ${selectedEngine === engineType ? "selected" : ""}`}
                    onClick={() => handleEngineChange(engineType)}
                    type="button"
                  >
                    <span className="engine-name">{engineLabels[engineType]}</span>
                    <span className="engine-note">{getEngineStatusText(engineType)}</span>
                  </button>
                ))}
              </div>
            </article>

            <article className="panel">
              <h2>2. 테스트 세트</h2>
              <label className="field-label" htmlFor="preset">
                preset
              </label>
              <select
                id="preset"
                value={selectedPresetId}
                onChange={(event) => {
                  setSelectedPresetId(event.target.value);
                  setCaseIndex(0);
                }}
              >
                {testPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <p className="panel-subcopy">{currentPreset.description}</p>
              <div className="toggle-row">
                <label className="checkbox">
                  <input
                    checked={saveAudioEnabled}
                    onChange={(event) => setSaveAudioEnabled(event.target.checked)}
                    type="checkbox"
                  />
                  오디오 저장
                </label>
              </div>
              {selectedEngine === "openai" ? (
                <div className="openai-box">
                  <label className="field-label" htmlFor="openai-key">
                    OpenAI API key
                  </label>
                  <input
                    id="openai-key"
                    type="password"
                    value={openAiApiKey}
                    placeholder="sk-..."
                    onChange={(event) => {
                      void handleOpenAiKeyChange(event.target.value);
                    }}
                  />
                </div>
              ) : null}
            </article>

            <article className="panel primary-panel">
              <h2>3. Guided Prompt</h2>
              <div className="case-header">
                <span className="case-counter">
                  {Math.min(caseIndex + 1, currentCases.length)} / {currentCases.length}
                </span>
                <span className="badge neutral">{currentCase?.category}</span>
              </div>
              <p className="prompt-text">{currentCase?.canonicalUtterance}</p>
              <div className="expectation-grid">
                <div>
                  <span className="field-label">expected field</span>
                  <strong>{currentCase?.expectedFieldName ?? "-"}</strong>
                </div>
                <div>
                  <span className="field-label">expected value</span>
                  <strong>{String(currentCase?.expectedValueText ?? currentCase?.expectedValue ?? "-")}</strong>
                </div>
              </div>
              <div className="button-row">
                <button className="primary" onClick={() => void handleStart()} type="button" disabled={uiStatus === "listening"}>
                  시작
                </button>
                <button className="secondary" onClick={() => void handleStop()} type="button" disabled={uiStatus !== "listening"}>
                  정지
                </button>
                <button className="ghost" onClick={() => void handleCancel()} type="button">
                  취소
                </button>
                <button className="ghost" onClick={() => setCaseIndex((current) => Math.max(current - 1, 0))} type="button">
                  이전
                </button>
                <button
                  className="ghost"
                  onClick={() => setCaseIndex((current) => Math.min(current + 1, currentCases.length - 1))}
                  type="button"
                >
                  다음
                </button>
              </div>
              {errorMessage ? <p className="error-text">{errorMessage}</p> : null}
            </article>
          </section>

          <section className="result-grid">
            <article className="panel">
              <h2>현재 인식</h2>
              <div className="result-stack">
                <div>
                  <span className="field-label">raw</span>
                  <p>{rawTranscript || "-"}</p>
                </div>
                <div>
                  <span className="field-label">normalized</span>
                  <p>{normalizedTranscript || "-"}</p>
                </div>
                <div>
                  <span className="field-label">parsed</span>
                  <p>{parsedSummary || "-"}</p>
                </div>
                <div>
                  <span className="field-label">last tts</span>
                  <p>{lastSpokenText || "-"}</p>
                </div>
              </div>
            </article>

            <article className="panel">
              <h2>직전 결과</h2>
              {latestRun ? (
                <div className="result-stack">
                  <p>{summarizeRun(latestRun)}</p>
                  <p>latency final: {latestRun.latencyFinalMs ?? "N/A"} ms</p>
                  <p>latency to tts: {latestRun.latencyToTtsStartMs ?? "N/A"} ms</p>
                  <p>status: {latestRun.status}</p>
                </div>
              ) : (
                <p className="panel-subcopy">아직 저장된 결과가 없습니다.</p>
              )}
            </article>

            <article className="panel">
              <h2>디버그 노트</h2>
              <ul className="compact-list">
                {debugNotes.length > 0 ? debugNotes.map((note) => <li key={note}>{note}</li>) : <li>기록 없음</li>}
              </ul>
            </article>
          </section>
        </>
      ) : null}

      {activeTab === "results" ? (
        <section className="guide-grid">
          <article className="panel">
            <div className="section-head">
              <h2>로그 export</h2>
              <div className="button-row export-row">
                <button className="ghost" onClick={() => void handleExportJson()} type="button">
                  JSON export
                </button>
                <button className="ghost" onClick={() => void handleExportCsv()} type="button">
                  CSV export
                </button>
                <button className="ghost" onClick={() => void handleExportReport()} type="button">
                  Report export
                </button>
              </div>
            </div>
            <p className="panel-subcopy">로그는 IndexedDB에 누적되며 export 시점의 결과를 내려받습니다.</p>
          </article>

          <article className="panel">
            <h2>최근 로그</h2>
            <ul className="compact-list">
              {latestRuns.length > 0 ? (
                latestRuns.map((run) => (
                  <li key={run.id}>
                    {new Date(run.createdAt).toLocaleString()} · {summarizeRun(run)}
                  </li>
                ))
              ) : (
                <li>아직 로그가 없습니다.</li>
              )}
            </ul>
          </article>

          <article className="panel">
            <h2>최근 실패 20개</h2>
            <ul className="compact-list">
              {latestFailures.length > 0 ? (
                latestFailures.map((run) => (
                  <li key={run.id}>
                    {run.engineType} · {testCaseById.get(run.testCaseId)?.canonicalUtterance ?? run.testCaseId} · {run.rawTranscript || run.errorMessage || "실패"}
                  </li>
                ))
              ) : (
                <li>최근 실패 로그가 없습니다.</li>
              )}
            </ul>
          </article>
        </section>
      ) : null}

      {activeTab === "stats" ? (
        <section className="panel">
          <div className="section-head">
            <h2>엔진별 통계</h2>
            <span className="inline-note">추천 기준: iPhone smoke → assisted exact → decimal accuracy → p50 tts</span>
          </div>
          <div className="stats-grid">
            {engineStats.map((stat) => (
              <article key={stat.engineType} className="stat-card">
                <h3>{engineLabels[stat.engineType]}</h3>
                <p>runs: {stat.runCount}</p>
                <p>raw exact: {(stat.rawExactMatchRate * 100).toFixed(1)}%</p>
                <p>assisted exact: {(stat.assistedExactMatchRate * 100).toFixed(1)}%</p>
                <p>field match: {(stat.fieldMatchRate * 100).toFixed(1)}%</p>
                <p>value match: {(stat.valueMatchRate * 100).toFixed(1)}%</p>
                <p>decimal acc: {(stat.decimalAccuracy * 100).toFixed(1)}%</p>
                <p>p50 tts: {stat.p50LatencyToTtsStartMs?.toFixed(0) ?? "N/A"} ms</p>
                <p>rejected: {(stat.rejectedRate * 100).toFixed(1)}%</p>
                <p>iPhone smoke: {stat.smokePassOnIPhone ? "pass" : "pending"}</p>
              </article>
            ))}
          </div>
          <div className="selection-box">
            <strong>추천 엔진</strong>
            <p>{selection.recommended ? engineLabels[selection.recommended] : "아직 계산 불가"}</p>
            <p>{selection.reasons[0]}</p>
          </div>
        </section>
      ) : null}
    </main>
  );
}

export default App;
