import type { EngineAdapter, EngineAvailability, EnginePrepareContext, EngineRunResult, EngineSession, EngineSessionCallbacks } from "../types/eval";
import { isoNow } from "../utils/time";

export function createOpenAiAdapter(): EngineAdapter {
  return {
    config: {
      engineType: "openai",
      dictMode: "enabled",
      onlineRequired: true,
      supportsPartial: false,
    },
    async prepare(context: EnginePrepareContext): Promise<EngineAvailability> {
      if (!context.online) {
        return { ready: false, reason: "온라인 상태에서만 OpenAI 엔진을 사용할 수 있습니다." };
      }
      if (!context.openAiApiKey) {
        return { ready: false, reason: "OpenAI API 키를 입력해야 합니다." };
      }
      return {
        ready: true,
        notes: [
          "이 빌드는 테스트 전용이며 OpenAI API 키가 클라이언트에 노출될 수 있으므로 외부 배포 금지",
          "테스트 후 키 폐기 또는 재발급 권장",
        ],
      };
    },
    async createSession(
      _callbacks: EngineSessionCallbacks,
      context: EnginePrepareContext,
    ): Promise<EngineSession> {
      return {
        feedAudio() {
          // OpenAI direct transcription uses the final recorded blob only.
        },
        async stop(audio): Promise<EngineRunResult> {
          const formData = new FormData();
          const fileName = audio.mimeType.includes("wav") ? "input.wav" : "input.webm";
          formData.append("file", audio.blob, fileName);
          formData.append("model", "gpt-4o-mini-transcribe");
          formData.append("language", "ko");
          formData.append("prompt", context.openAiPrompt);

          const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${context.openAiApiKey}`,
            },
            body: formData,
          });

          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`OpenAI transcription failed: ${response.status} ${errorText}`);
          }

          const payload = (await response.json()) as { text?: string };
          return {
            rawTranscript: payload.text?.trim() ?? "",
            alternatives: payload.text ? [payload.text.trim()] : [],
            sttFinalAt: isoNow(),
            notes: ["direct-call"],
          };
        },
        async cancel() {
          return Promise.resolve();
        },
      };
    },
  };
}

