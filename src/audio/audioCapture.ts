import type { AudioCaptureResult } from "../types/eval";
import { isoNow } from "../utils/time";
import { concatFloat32Arrays, downsampleFloat32, pcmToWavBlob } from "./wav";

const TARGET_SAMPLE_RATE = 16000;
const BUFFER_SIZE = 4096;

function chooseMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") {
    return undefined;
  }
  const preferred = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
  ];
  return preferred.find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

export class AudioCaptureController {
  private stream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private mediaChunks: Blob[] = [];
  private pcmChunks: Float32Array[] = [];
  private startedAt = "";
  private mimeType = "audio/wav";

  async start(onChunk: (chunk: Float32Array, sampleRate: number, at: string) => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    this.audioContext = new AudioContext();
    await this.audioContext.resume();
    this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
    this.processorNode = this.audioContext.createScriptProcessor(BUFFER_SIZE, 1, 1);
    this.startedAt = isoNow();

    this.processorNode.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const chunk = downsampleFloat32(input, this.audioContext?.sampleRate ?? TARGET_SAMPLE_RATE, TARGET_SAMPLE_RATE);
      if (chunk.length === 0) {
        return;
      }
      this.pcmChunks.push(chunk);
      onChunk(chunk, TARGET_SAMPLE_RATE, isoNow());
    };

    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(this.audioContext.destination);

    const mimeType = chooseMimeType();
    if (mimeType && this.stream) {
      this.mimeType = mimeType;
      this.mediaRecorder = new MediaRecorder(this.stream, { mimeType });
      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          this.mediaChunks.push(event.data);
        }
      };
      this.mediaRecorder.start();
    }
  }

  async stop(): Promise<AudioCaptureResult> {
    const stoppedAt = isoNow();
    const pcm = concatFloat32Arrays(this.pcmChunks);
    const wavBlob = pcmToWavBlob(pcm, TARGET_SAMPLE_RATE);

    const recordedBlob = await new Promise<Blob | null>((resolve) => {
      if (!this.mediaRecorder) {
        resolve(null);
        return;
      }

      const recorder = this.mediaRecorder;
      recorder.onstop = () => {
        const blob = this.mediaChunks.length > 0 ? new Blob(this.mediaChunks, { type: this.mimeType }) : null;
        resolve(blob);
      };
      recorder.stop();
    });

    await this.cleanup();

    const outputBlob = recordedBlob ?? wavBlob;
    return {
      blob: outputBlob,
      wavBlob,
      mimeType: recordedBlob ? this.mimeType : "audio/wav",
      durationMs: Math.round((pcm.length / TARGET_SAMPLE_RATE) * 1000),
      pcmSampleRate: TARGET_SAMPLE_RATE,
      pcmData: pcm,
      startedAt: this.startedAt,
      stoppedAt,
    };
  }

  async cancel(): Promise<void> {
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      this.mediaRecorder.stop();
    }
    await this.cleanup();
  }

  private async cleanup(): Promise<void> {
    this.processorNode?.disconnect();
    this.sourceNode?.disconnect();

    for (const track of this.stream?.getTracks() ?? []) {
      track.stop();
    }

    await this.audioContext?.close().catch(() => undefined);

    this.stream = null;
    this.mediaRecorder = null;
    this.audioContext = null;
    this.sourceNode = null;
    this.processorNode = null;
    this.mediaChunks = [];
    this.pcmChunks = [];
  }
}
