import { presetById } from "../domain/assets";
import type { RunRecord } from "../types/eval";
import { computeEngineStats, computeSelection } from "../stats/computeStats";

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatLatency(value: number | null): string {
  return value == null ? "N/A" : `${value.toFixed(0)} ms`;
}

export function renderEngineSelectionReport(runs: RunRecord[]): string {
  const stats = computeEngineStats(runs);
  const selection = computeSelection(runs);
  const primaryCaseCount = presetById.get("primary_46")?.caseIds.length ?? 46;
  const smokeCaseCount = presetById.get("smoke_10")?.caseIds.length ?? 10;

  const lines: string[] = [];
  lines.push("# Engine Selection Report");
  lines.push("");
  lines.push(`Generated at: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("## Scope");
  lines.push("");
  lines.push(`- Smoke preset target: ${smokeCaseCount} cases`);
  lines.push(`- Primary preset target: ${primaryCaseCount} cases`);
  lines.push("- Ranking rule: iPhone smoke pass -> iPhone assisted exact match -> decimal accuracy -> p50 inputEnd->ttsStart -> rejected rate");
  lines.push("");
  lines.push("## Recommendation");
  lines.push("");
  if (selection.recommended) {
    lines.push(`- Recommended engine: \`${selection.recommended}\``);
  } else {
    lines.push("- Recommended engine: 아직 없음");
  }
  for (const reason of selection.reasons) {
    lines.push(`- ${reason}`);
  }
  for (const requirement of selection.missingRequirements) {
    lines.push(`- Missing: ${requirement}`);
  }
  lines.push("");
  lines.push("## Engine Stats");
  lines.push("");
  for (const stat of stats) {
    lines.push(`### ${stat.engineType}`);
    lines.push("");
    lines.push(`- Runs: ${stat.runCount}`);
    lines.push(`- iPhone smoke pass: ${stat.smokePassOnIPhone ? "yes" : "no"}`);
    lines.push(`- Raw exact match rate: ${percent(stat.rawExactMatchRate)}`);
    lines.push(`- Assisted exact match rate: ${percent(stat.assistedExactMatchRate)}`);
    lines.push(`- Field match rate: ${percent(stat.fieldMatchRate)}`);
    lines.push(`- Value match rate: ${percent(stat.valueMatchRate)}`);
    lines.push(`- Numeric accuracy: ${percent(stat.numericAccuracy)}`);
    lines.push(`- Decimal accuracy: ${percent(stat.decimalAccuracy)}`);
    lines.push(`- Rejected rate: ${percent(stat.rejectedRate)}`);
    lines.push(`- Corrected rate: ${percent(stat.correctedRate)}`);
    lines.push(`- Avg latency inputEnd->final: ${formatLatency(stat.averageLatencyFinalMs)}`);
    lines.push(`- Avg latency inputEnd->ttsStart: ${formatLatency(stat.averageLatencyToTtsStartMs)}`);
    lines.push(`- P50 latency inputEnd->ttsStart: ${formatLatency(stat.p50LatencyToTtsStartMs)}`);
    lines.push(`- P95 latency inputEnd->ttsStart: ${formatLatency(stat.p95LatencyToTtsStartMs)}`);
    if (stat.fieldMistakes.length > 0) {
      lines.push("- Field mistakes:");
      stat.fieldMistakes.forEach((item) => {
        lines.push(`  - ${item.fieldName}: ${item.topExamples.join(" / ")}`);
      });
    }
    lines.push("");
  }

  lines.push("## Next Step");
  lines.push("");
  lines.push("- Pick the recommended engine if it also meets your device compatibility requirement.");
  lines.push("- After engine selection, move to the next phase: input UX, storage workflow, and field-specific tuning.");
  lines.push("");
  return lines.join("\n");
}

