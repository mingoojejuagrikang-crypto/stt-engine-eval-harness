import { isoNow } from "../utils/time";

export interface TtsResult {
  ttsStartAt?: string;
  ttsEndAt?: string;
  error?: string;
}

export function cancelSpeech(): void {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakText(text: string): Promise<TtsResult> {
  if (!text.trim() || !("speechSynthesis" in window)) {
    return {};
  }

  cancelSpeech();

  return new Promise<TtsResult>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    let startedAt: string | undefined;
    let finished = false;
    let fallbackTimer = 0;

    const safeResolve = (result: TtsResult) => {
      if (finished) {
        return;
      }
      finished = true;
      if (fallbackTimer) {
        window.clearTimeout(fallbackTimer);
      }
      resolve(result);
    };

    const finish = (result: TtsResult) => {
      safeResolve({
        ttsStartAt: result.ttsStartAt ?? startedAt,
        ttsEndAt: result.ttsEndAt ?? isoNow(),
        error: result.error,
      });
    };

    utterance.onstart = () => {
      startedAt = isoNow();
    };
    utterance.onend = () => {
      finish({
        ttsStartAt: startedAt ?? isoNow(),
        ttsEndAt: isoNow(),
      });
    };
    utterance.onerror = (event) => {
      finish({
        ttsStartAt: startedAt ?? isoNow(),
        ttsEndAt: isoNow(),
        error: event.error,
      });
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      finish({
        ttsStartAt: startedAt,
        ttsEndAt: isoNow(),
        error: error instanceof Error ? error.message : "speechSynthesis.speak failed",
      });
      return;
    }

    window.setTimeout(() => {
      if (!startedAt) {
        startedAt = isoNow();
      }
    }, 250);

    fallbackTimer = window.setTimeout(() => {
      finish({
        ttsStartAt: startedAt ?? isoNow(),
        ttsEndAt: isoNow(),
        error: "speechSynthesis timeout fallback",
      });
    }, 2200);
  });
}
