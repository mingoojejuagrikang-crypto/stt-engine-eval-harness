export const isoNow = () => new Date().toISOString();

export function differenceMs(startAt?: string, endAt?: string): number | null {
  if (!startAt || !endAt) {
    return null;
  }
  const difference = new Date(endAt).getTime() - new Date(startAt).getTime();
  if (!Number.isFinite(difference)) {
    return null;
  }
  return difference;
}

export function average(values: Array<number | null | undefined>): number | null {
  const filtered = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (filtered.length === 0) {
    return null;
  }
  return filtered.reduce((total, value) => total + value, 0) / filtered.length;
}

export function percentile(values: Array<number | null | undefined>, ratio: number): number | null {
  const filtered = values
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .sort((left, right) => left - right);
  if (filtered.length === 0) {
    return null;
  }
  if (filtered.length === 1) {
    return filtered[0];
  }
  const position = (filtered.length - 1) * ratio;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) {
    return filtered[lower];
  }
  const weight = position - lower;
  return filtered[lower] * (1 - weight) + filtered[upper] * weight;
}

export function rate(numerator: number, denominator: number): number {
  if (denominator === 0) {
    return 0;
  }
  return numerator / denominator;
}

