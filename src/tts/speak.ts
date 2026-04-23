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

    const finish = (result: TtsResult) => {
      resolve({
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

    window.speechSynthesis.speak(utterance);
    window.setTimeout(() => {
      if (!startedAt) {
        startedAt = isoNow();
      }
    }, 250);
  });
}
