import { presetById, testCaseById } from "../domain/assets";
import type { EngineSelectionResult, EngineStats, EngineType, RunRecord } from "../types/eval";
import { getDeviceTier } from "../utils/deviceInfo";
import { average, percentile, rate } from "../utils/time";

const ENGINE_TYPES: EngineType[] = ["sherpa", "vosk", "openai"];

export function computeEngineStats(runs: RunRecord[]): EngineStats[] {
  return ENGINE_TYPES.map((engineType) => {
    const engineRuns = runs.filter((run) => run.engineType === engineType);
    const numericRuns = engineRuns.filter((run) => typeof run.expectedValue === "number");
    const decimalRuns = numericRuns.filter((run) => String(run.expectedValue).includes("."));
    const failures = engineRuns
      .filter((run) => run.status === "rejected" || Boolean(run.errorCode))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, 20);

    const smokePreset = presetById.get("smoke_10");
    const smokeIPhoneRuns = engineRuns.filter(
      (run) => run.presetId === "smoke_10" && getDeviceTier(run.deviceInfo) === "iphone",
    );
    const smokePassOnIPhone =
      Boolean(smokePreset) &&
      new Set(smokeIPhoneRuns.map((run) => run.testCaseId)).size >= (smokePreset?.caseIds.length ?? 0) &&
      smokeIPhoneRuns.every((run) => !run.errorCode);

    const fieldMistakes = Object.entries(
      engineRuns.reduce<Record<string, string[]>>((accumulator, run) => {
        if (run.assistedExactMatch || !run.expectedFieldName) {
          return accumulator;
        }
        const entry = accumulator[run.expectedFieldName] ?? [];
        entry.push(run.rawTranscript);
        accumulator[run.expectedFieldName] = entry;
        return accumulator;
      }, {}),
    )
      .map(([fieldName, examples]) => ({
        fieldName,
        topExamples: [...new Set(examples)].slice(0, 3),
      }))
      .slice(0, 8);

    return {
      engineType,
      runCount: engineRuns.length,
      rawExactMatchRate: rate(engineRuns.filter((run) => run.rawExactMatch).length, engineRuns.length),
      assistedExactMatchRate: rate(
        engineRuns.filter((run) => run.assistedExactMatch).length,
        engineRuns.length,
      ),
      fieldMatchRate: rate(engineRuns.filter((run) => run.assistedFieldMatch).length, engineRuns.length),
      valueMatchRate: rate(engineRuns.filter((run) => run.assistedValueMatch).length, engineRuns.length),
      numericAccuracy: rate(
        numericRuns.filter((run) => run.assistedValueMatch).length,
        numericRuns.length,
      ),
      decimalAccuracy: rate(
        decimalRuns.filter((run) => run.assistedValueMatch).length,
        decimalRuns.length,
      ),
      rejectedRate: rate(
        engineRuns.filter((run) => run.status === "rejected").length,
        engineRuns.length,
      ),
      correctedRate: rate(
        engineRuns.filter((run) => run.status === "corrected").length,
        engineRuns.length,
      ),
      averageLatencyFinalMs: average(engineRuns.map((run) => run.latencyFinalMs)),
      averageLatencyToTtsStartMs: average(engineRuns.map((run) => run.latencyToTtsStartMs)),
      p50LatencyToTtsStartMs: percentile(
        engineRuns.map((run) => run.latencyToTtsStartMs),
        0.5,
      ),
      p95LatencyToTtsStartMs: percentile(
        engineRuns.map((run) => run.latencyToTtsStartMs),
        0.95,
      ),
      smokePassOnIPhone,
      fieldMistakes,
      recentFailures: failures,
    };
  });
}

export function computeSelection(runs: RunRecord[]): EngineSelectionResult {
  const stats = computeEngineStats(runs);
  const byEngine = new Map(stats.map((stat) => [stat.engineType, stat]));
  const primaryIPhoneRuns = runs.filter(
    (run) => run.presetId === "primary_46" && getDeviceTier(run.deviceInfo) === "iphone",
  );

  const passingEngines = stats.filter((stat) => stat.smokePassOnIPhone);
  const missingRequirements: string[] = [];
  if (passingEngines.length === 0) {
    missingRequirements.push("iPhone smoke preset을 통과한 엔진이 아직 없습니다.");
  }

  const ranking = [...ENGINE_TYPES].sort((left, right) => {
    const leftStat = byEngine.get(left);
    const rightStat = byEngine.get(right);
    const leftPrimary = primaryIPhoneRuns.filter((run) => run.engineType === left);
    const rightPrimary = primaryIPhoneRuns.filter((run) => run.engineType === right);

    const leftMetrics = {
      smoke: Number(leftStat?.smokePassOnIPhone),
      exact: rate(leftPrimary.filter((run) => run.assistedExactMatch).length, leftPrimary.length),
      decimal: rate(
        leftPrimary.filter(
          (run) => typeof run.expectedValue === "number" && String(run.expectedValue).includes(".") && run.assistedValueMatch,
        ).length,
        leftPrimary.filter(
          (run) => typeof run.expectedValue === "number" && String(run.expectedValue).includes("."),
        ).length,
      ),
      latency: leftStat?.p50LatencyToTtsStartMs ?? Number.POSITIVE_INFINITY,
      rejected: leftStat?.rejectedRate ?? Number.POSITIVE_INFINITY,
    };
    const rightMetrics = {
      smoke: Number(rightStat?.smokePassOnIPhone),
      exact: rate(rightPrimary.filter((run) => run.assistedExactMatch).length, rightPrimary.length),
      decimal: rate(
        rightPrimary.filter(
          (run) => typeof run.expectedValue === "number" && String(run.expectedValue).includes(".") && run.assistedValueMatch,
        ).length,
        rightPrimary.filter(
          (run) => typeof run.expectedValue === "number" && String(run.expectedValue).includes("."),
        ).length,
      ),
      latency: rightStat?.p50LatencyToTtsStartMs ?? Number.POSITIVE_INFINITY,
      rejected: rightStat?.rejectedRate ?? Number.POSITIVE_INFINITY,
    };

    if (leftMetrics.smoke !== rightMetrics.smoke) {
      return rightMetrics.smoke - leftMetrics.smoke;
    }
    if (leftMetrics.exact !== rightMetrics.exact) {
      return rightMetrics.exact - leftMetrics.exact;
    }
    if (leftMetrics.decimal !== rightMetrics.decimal) {
      return rightMetrics.decimal - leftMetrics.decimal;
    }
    if (leftMetrics.latency !== rightMetrics.latency) {
      return leftMetrics.latency - rightMetrics.latency;
    }
    return leftMetrics.rejected - rightMetrics.rejected;
  });

  const recommended = ranking.length > 0 && passingEngines.length > 0 ? ranking[0] : null;
  const reasons = recommended
    ? [
        `${recommended}가 현재 정렬 규칙에서 1위입니다.`,
        "우선순위: iPhone smoke 통과 -> iPhone assisted exact match -> decimal accuracy -> p50 inputEnd→ttsStart -> rejected rate",
      ]
    : ["아직 추천 엔진을 계산할 수 있는 iPhone 기준 데이터가 충분하지 않습니다."];

  return {
    recommended,
    ranking,
    reasons,
    missingRequirements,
  };
}

export function summarizeRun(run: RunRecord): string {
  const testCase = testCaseById.get(run.testCaseId);
  const label = testCase?.canonicalUtterance ?? run.testCaseId;
  return `${run.engineType} · ${label} · raw="${run.rawTranscript}" · assisted=${run.assistedExactMatch ? "match" : "miss"}`;
}

