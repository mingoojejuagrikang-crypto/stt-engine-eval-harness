import type {
  EngineAdapter,
  EngineAvailability,
  EnginePrepareContext,
  EngineSession,
  EngineSessionCallbacks,
} from "../types/eval";
import { isoNow } from "../utils/time";

type SherpaModule = {
  locateFile?: (path: string, scriptDirectory?: string) => string;
  setStatus?: (status: string) => void;
  onRuntimeInitialized?: () => void;
};

type SherpaOfflineStream = {
  acceptWaveform: (sampleRate: number, samples: Float32Array) => void;
  free: () => void;
};

type SherpaOfflineRecognizer = {
  createStream: () => SherpaOfflineStream;
  decode: (stream: SherpaOfflineStream) => void;
  getResult: (stream: SherpaOfflineStream) => { text?: string };
  free: () => void;
};

declare global {
  interface Window {
    Module?: SherpaModule;
    OfflineRecognizer?: new (config: Record<string, unknown>, module: SherpaModule) => SherpaOfflineRecognizer;
  }
}

let sherpaRuntimePromise: Promise<SherpaModule> | null = null;

function appendScript(source: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-src="${source}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${source}`)), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = source;
    script.async = true;
    script.dataset.src = source;
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      resolve();
    });
    script.addEventListener("error", () => reject(new Error(`Failed to load ${source}`)));
    document.body.appendChild(script);
  });
}

async function loadSherpaRuntime(assetBase: string): Promise<SherpaModule> {
  if (!sherpaRuntimePromise) {
    sherpaRuntimePromise = new Promise(async (resolve, reject) => {
      try {
        await appendScript(`${assetBase}/sherpa-onnx-asr.js`);
        const moduleObject: SherpaModule = {
          locateFile: (path) => `${assetBase}/${path}`,
          setStatus: () => undefined,
          onRuntimeInitialized: () => resolve(moduleObject),
        };
        window.Module = moduleObject;
        await appendScript(`${assetBase}/sherpa-onnx-wasm-main-vad-asr.js`);
      } catch (error) {
        reject(error);
      }
    });
  }
  return sherpaRuntimePromise;
}

function createMoonshineRecognizer(moduleObject: SherpaModule): SherpaOfflineRecognizer {
  if (!window.OfflineRecognizer) {
    throw new Error("OfflineRecognizer is not available on window");
  }

  return new window.OfflineRecognizer(
    {
      modelConfig: {
        debug: 0,
        provider: "cpu",
        tokens: "./tokens.txt",
        moonshine: {
          encoder: "./moonshine-encoder.ort",
          mergedDecoder: "./moonshine-merged-decoder.ort",
        },
      },
      decodingMethod: "greedy_search",
    },
    moduleObject,
  );
}

export function createSherpaAdapter(): EngineAdapter {
  return {
    config: {
      engineType: "sherpa",
      dictMode: "enabled",
      onlineRequired: false,
      supportsPartial: false,
    },
    async prepare(context: EnginePrepareContext): Promise<EngineAvailability> {
      const manifest = context.modelManifest?.engines.sherpa;
      if (!manifest?.assetBase) {
        return { ready: false, reason: "sherpa assetBase가 model-manifest.json에 없습니다." };
      }
      if (!manifest.installed) {
        return {
          ready: false,
          reason:
            manifest.notes ??
            "sherpa Korean Moonshine wasm pack이 아직 준비되지 않았습니다. npm run prepare:models 를 먼저 실행하세요.",
        };
      }

      try {
        await loadSherpaRuntime(manifest.assetBase);
        return {
          ready: true,
          notes: [
            manifest.notes ?? "",
            "현재 sherpa 비교 모드는 offline decode라 partial은 제공하지 않습니다.",
            "도메인 사전은 공통 후처리 파이프라인에서 적용됩니다.",
          ].filter(Boolean),
        };
      } catch (error) {
        return {
          ready: false,
          reason: error instanceof Error ? error.message : "sherpa runtime load failed",
        };
      }
    },
    async createSession(
      _callbacks: EngineSessionCallbacks,
      context: EnginePrepareContext,
    ): Promise<EngineSession> {
      const manifest = context.modelManifest?.engines.sherpa;
      if (!manifest?.assetBase) {
        throw new Error("Missing sherpa asset base");
      }

      const moduleObject = await loadSherpaRuntime(manifest.assetBase);
      const recognizer = createMoonshineRecognizer(moduleObject);

      return {
        feedAudio() {
          // Current sherpa quick-test build decodes the full recorded utterance on stop.
        },
        async stop(audio) {
          const stream = recognizer.createStream();
          try {
            stream.acceptWaveform(audio.pcmSampleRate, audio.pcmData);
            recognizer.decode(stream);
            const finalAt = isoNow();
            const result = recognizer.getResult(stream);
            return {
              rawTranscript: result.text?.trim() ?? "",
              alternatives: result.text?.trim() ? [result.text.trim()] : [],
              sttFinalAt: finalAt,
              notes: ["offline-moonshine-v2-tiny-ko", "no-partial"],
            };
          } finally {
            stream.free();
            recognizer.free();
          }
        },
        async cancel() {
          recognizer.free();
        },
      };
    },
  };
}
