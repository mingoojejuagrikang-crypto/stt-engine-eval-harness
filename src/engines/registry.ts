import type { EngineAdapter, EngineType } from "../types/eval";
import { createOpenAiAdapter } from "./openaiAdapter";
import { createSherpaAdapter } from "./sherpaAdapter";
import { createVoskAdapter } from "./voskAdapter";

export const engineLabels: Record<EngineType, string> = {
  sherpa: "sherpa-onnx",
  vosk: "Vosk",
  openai: "OpenAI gpt-4o-mini-transcribe",
};

export function createEngineAdapter(engineType: EngineType): EngineAdapter {
  switch (engineType) {
    case "sherpa":
      return createSherpaAdapter();
    case "vosk":
      return createVoskAdapter();
    case "openai":
      return createOpenAiAdapter();
    default: {
      const exhaustiveCheck: never = engineType;
      throw new Error(`Unsupported engine: ${String(exhaustiveCheck)}`);
    }
  }
}
