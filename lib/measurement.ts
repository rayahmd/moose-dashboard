import type { Measurement } from "./types";

const TEST_PREFIX = "[MODE TES] ";

export const isTestMeasurement = (m: Pick<Measurement, "sample_name"> | null | undefined) =>
  !!m?.sample_name?.startsWith(TEST_PREFIX);

export const measurementSampleName = (name: string | null | undefined) =>
  name?.startsWith(TEST_PREFIX) ? name.slice(TEST_PREFIX.length) : name ?? "–";
