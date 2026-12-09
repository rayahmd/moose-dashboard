import type { SensorKey } from "./types";

export interface SensorMeta {
  key: SensorKey;
  no: string;
  name: string;
  gas: string;
  gasShort: string;
  slot: string;
  rl: string;
  /** R0 acuan (ohm) untuk menilai kondisi hasil kalibrasi */
  r0Ref: number;
  color: string;
  dash?: string;
  width: number;
}

export const SENSORS: SensorMeta[] = [
  { key: "s1", no: "01", name: "MQ-2", gas: "Gas mudah terbakar", gasShort: "Gas mudah terbakar", slot: "ADS1 A0", rl: "10 kΩ", r0Ref: 10000, color: "#F4EFD9", width: 3 },
  { key: "s2", no: "02", name: "MQ-3", gas: "Alkohol", gasShort: "Alkohol", slot: "ADS1 A1", rl: "200 kΩ", r0Ref: 200000, color: "#AFC0EC", width: 3 },
  { key: "s3", no: "03", name: "MQ-9", gas: "Karbon monoksida & gas mudah terbakar", gasShort: "CO & gas mudah terbakar", slot: "ADS1 A2", rl: "20 kΩ", r0Ref: 20000, color: "#7E86E0", width: 3 },
  { key: "s4", no: "04", name: "MQ-135", gas: "Kualitas udara & VOC", gasShort: "VOC", slot: "ADS1 A3", rl: "10 kΩ", r0Ref: 10000, color: "#E9C46A", width: 3.5 },
];

export const PHASE_DURATION: Record<"purge" | "sampling" | "analysis", number> = {
  purge: 60,
  sampling: 180,
  analysis: 15,
};

export const TEST_PHASE_DURATION = { waiting_sample: 2, sampling: 20, analysis: 2 } as const;
