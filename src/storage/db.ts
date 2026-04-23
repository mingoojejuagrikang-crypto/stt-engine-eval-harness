import Dexie, { type Table } from "dexie";
import type { AudioBlobRecord, RunRecord, StoredSetting } from "../types/eval";
import { isoNow } from "../utils/time";

class EvalDb extends Dexie {
  runs!: Table<RunRecord, string>;
  audio!: Table<AudioBlobRecord, string>;
  settings!: Table<StoredSetting, string>;

  constructor() {
    super("stt-engine-eval-db");
    this.version(1).stores({
      runs: "id, createdAt, engineType, sessionId, presetId, testCaseId",
      audio: "id, runId, createdAt",
      settings: "key, updatedAt",
    });
  }
}

export const db = new EvalDb();

export async function getSetting<T>(key: string, fallbackValue: T): Promise<T> {
  const stored = await db.settings.get(key);
  if (!stored) {
    return fallbackValue;
  }
  return (stored.value as T) ?? fallbackValue;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await db.settings.put({
    key,
    value,
    updatedAt: isoNow(),
  });
}

