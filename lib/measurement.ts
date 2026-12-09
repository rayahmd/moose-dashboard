import type { Measurement } from "./types";

const TEST_PREFIX = "[MODE TES] ";
const PARTIAL_PREFIX = "[DATA PARSIAL] ";

export const isTestMeasurement = (m: Pick<Measurement, "sample_name"> | null | undefined) =>
  !!m?.sample_name?.startsWith(TEST_PREFIX);

export const isPartialMeasurement = (m: Pick<Measurement, "sample_name"> | null | undefined) => {
  const name = m?.sample_name ?? "";
  return name.startsWith(PARTIAL_PREFIX) || name.startsWith(TEST_PREFIX + PARTIAL_PREFIX);
};

export function measurementSampleName(name: string | null | undefined) {
  let clean = name ?? "–";
  let changed = true;
  while (changed) {
    changed = false;
    if (clean.startsWith(TEST_PREFIX)) { clean = clean.slice(TEST_PREFIX.length); changed = true; }
    if (clean.startsWith(PARTIAL_PREFIX)) { clean = clean.slice(PARTIAL_PREFIX.length); changed = true; }
  }
  return clean;
}
