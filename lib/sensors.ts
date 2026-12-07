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
  { key: "s1", no: "01", name: "MQ-135", gas: "VOC & amonia", gasShort: "VOC & amonia", slot: "ADS1 A0", rl: "10 kΩ", r0Ref: 41200, color: "#F4EFD9", width: 3 },
  { key: "s2", no: "02", name: "MQ-137", gas: "Amonia", gasShort: "Amonia", slot: "ADS1 A1", rl: "200 kΩ", r0Ref: 612000, color: "#AFC0EC", width: 3 },
  { key: "s3", no: "03", name: "MQ-136", gas: "Hidrogen sulfida", gasShort: "H₂S", slot: "ADS1 A2", rl: "20 kΩ", r0Ref: 58700, color: "#7E86E0", width: 3 },
  { key: "s4", no: "04", name: "MQ-3", gas: "Alkohol", gasShort: "Alkohol", slot: "ADS1 A3", rl: "10 kΩ", r0Ref: 23900, color: "#E9C46A", width: 3.5 },
  { key: "s5", no: "05", name: "TGS2602", gas: "VOC & bau", gasShort: "VOC & bau", slot: "ADS2 A0", rl: "10 kΩ", r0Ref: 18400, color: "#AFC0EC", dash: "8 6", width: 2.5 },
  { key: "s6", no: "06", name: "MQ-138", gas: "Keton & aldehida", gasShort: "Keton", slot: "ADS2 A1", rl: "10 kΩ", r0Ref: 35600, color: "#F4EFD9", dash: "2 6", width: 2.5 },
];

export const PHASE_DURATION: Record<"purge" | "sampling" | "analysis", number> = {
  purge: 60,
  sampling: 180,
  analysis: 15,
};
