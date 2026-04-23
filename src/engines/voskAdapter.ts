import { createModel, type KaldiRecognizer, type Model } from "vosk-browser";
import type {
  EngineAdapter,
  EngineAvailability,
  EnginePrepareContext,
  EngineRunResult,
  EngineSession,
  EngineSessionCallbacks,
  ModelManifestEngine,
} from "../types/eval";
import { isoNow } from "../utils/time";

let sharedModelPromise: Promise<Model> | null = null;

async function ensureVoskModel(engineManifest: ModelManifestEngine | undefined): Promise<Model> {
  if (!engineManifest?.modelUrl) {
    throw new Error("Vosk model URL is missing from model-manifest.json");
  }
  if (!sharedModelPromise) {
    sharedModelPromise = createModel(engineManifest.modelUrl, -1);
  }
  return sharedModelPromise;
}

export function createVoskAdapter(): EngineAdapter {
  return {
    config: {
      engineType: "vosk",
      dictMode: "enabled",
      onlineRequired: false,
      supportsPartial: true,
    },
    async prepare(context: EnginePrepareContext): Promise<EngineAvailability> {
      const manifest = context.modelManifest?.engines.vosk;
      if (!manifest?.installed || !manifest.modelUrl) {
        return {
          ready: false,
          reason: manifest?.notes ?? "Vosk 모델이 아직 준비되지 않았습니다.",
        };
      }

      try {
        await ensureVoskModel(manifest);
        return {
          ready: true,
          notes: [
            "vocabulary adaptation은 browser grammar-constrained 구성으로 적용됩니다.",
          ],
        };
      } catch (error) {
        return {
          ready: false,
          reason: error instanceof Error ? error.message : "Vosk model load failed",
        };
      }
    },
    async createSession(
      callbacks: EngineSessionCallbacks,
      context: EnginePrepareContext,
    ): Promise<EngineSession> {
      const manifest = context.modelManifest?.engines.vosk;
      const model = await ensureVoskModel(manifest);
      const recognizer: KaldiRecognizer = new model.KaldiRecognizer(16000, context.voskGrammar);
      recognizer.setWords(true);

      let firstPartialAt: string | undefined;
      let finalResult = "";
      let resultResolver: ((value: EngineRunResult) => void) | null = null;

      recognizer.on("partialresult", (message) => {
        if (!("result" in message) || !("partial" in message.result)) {
          return;
        }
        const partial = message.result.partial?.trim();
        if (!partial) {
          return;
        }
        if (!firstPartialAt) {
          firstPartialAt = isoNow();
        }
        callbacks.onPartial(partial, firstPartialAt);
      });

      recognizer.on("result", (message) => {
        if (!("result" in message) || !("text" in message.result)) {
          return;
        }
        finalResult = message.result.text?.trim() ?? "";
        const finalAt = isoNow();
        if (resultResolver) {
          resultResolver({
            rawTranscript: finalResult,
            alternatives: finalResult ? [finalResult] : [],
            sttFirstPartialAt: firstPartialAt,
            sttFinalAt: finalAt,
            notes: ["grammar-assisted"],
          });
          resultResolver = null;
        }
      });

      return {
        feedAudio(chunk, sampleRate) {
          recognizer.acceptWaveformFloat(chunk, sampleRate);
        },
        async stop(): Promise<EngineRunResult> {
          return new Promise<EngineRunResult>((resolve) => {
            resultResolver = resolve;
            recognizer.retrieveFinalResult();
            window.setTimeout(() => {
              if (resultResolver) {
                resultResolver({
                  rawTranscript: finalResult,
                  alternatives: finalResult ? [finalResult] : [],
                  sttFirstPartialAt: firstPartialAt,
                  sttFinalAt: isoNow(),
                  notes: ["retrieveFinalResult timeout fallback"],
                });
                resultResolver = null;
              }
            }, 700);
          }).finally(() => {
            recognizer.remove();
          });
        },
        async cancel() {
          recognizer.remove();
        },
      };
    },
  };
}
