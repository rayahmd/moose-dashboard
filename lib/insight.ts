import { SENSORS } from "./sensors";
import type { Reading, SensorKey, Status } from "./types";
import { clock } from "./format";

/** Rasio Rs/R0 di bawah nilai ini dianggap melampaui ambang (konsentrasi tinggi). */
export const RATIO_ALERT = 0.6;

export function headline(status: Status | null): string {
  if (status === "perhatian") return "Susu perlu segera dikonsumsi.";
  if (status === "tidak_layak") return "Susu tidak layak konsumsi.";
  if (status === "layak") return "Susu dalam kondisi segar.";
  return "Belum ada hasil pengukuran.";
}

function hours(h: number | null): string {
  if (h === null || h === undefined) return "";
  if (h < 1) return "kurang dari 1 jam";
  return `kurang lebih ${Math.round(h)} jam`;
}

export function explanation(status: Status | null, shelf: number | null, short = false): string {
  if (status === "layak") {
    return short
      ? `Konsentrasi gas pada ruang uap sampel di bawah ambang batas. Diperkirakan layak konsumsi ${hours(shelf).replace("kurang lebih ", "sekitar ")} lagi.`
      : `Konsentrasi amonia, hidrogen sulfida, dan alkohol pada ruang uap sampel masih berada di bawah ambang batas. Berdasarkan suhu penyimpanan saat ini, susu diperkirakan tetap layak konsumsi selama ${hours(shelf)}.`;
  }
  if (status === "perhatian") {
    return `Gas hasil penguraian mulai meningkat pada ruang uap sampel. Susu diperkirakan masih layak konsumsi selama ${hours(shelf)}; disarankan segera dikonsumsi atau dipindahkan ke lemari pendingin.`;
  }
  if (status === "tidak_layak") {
    return "Konsentrasi amonia, hidrogen sulfida, dan alkohol pada ruang uap sampel telah melampaui ambang batas. Susu tidak disarankan untuk dikonsumsi.";
  }
  return "Letakkan sampel susu di ruang sensor, lalu mulai pengukuran untuk mengetahui tingkat kesegarannya.";
}

/** Catatan tren dari deret pembacaan: sensor dengan penurunan rasio terbesar. */
export function trendNote(readings: Reading[]): string {
  if (readings.length < 6) return "Data belum cukup untuk menilai tren pembacaan.";
  const n = Math.max(2, Math.floor(readings.length * 0.15));
  const head = readings.slice(0, n);
  const tail = readings.slice(-n);
  const avg = (rs: Reading[], k: SensorKey) => {
    const v = rs.map((r) => r[k]).filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
  };
  let best: { key: SensorKey; drop: number; last: number } | null = null;
  for (const s of SENSORS) {
    const drop = avg(head, s.key) - avg(tail, s.key);
    if (!Number.isNaN(drop) && (!best || drop > best.drop)) best = { key: s.key, drop, last: avg(tail, s.key) };
  }
  if (!best || best.drop < 0.03) return "Seluruh sensor stabil dalam rentang waktu ini; tidak ada perubahan berarti.";
  const meta = SENSORS.find((s) => s.key === best!.key)!;
  const since = clock(readings[0].created_at);
  const tail2 = best.last < RATIO_ALERT ? "dan telah melampaui ambang batas." : "namun belum melampaui ambang batas.";
  return `Sensor ${meta.name} (${meta.gas.toLowerCase()}) menunjukkan penurunan bertahap sejak pukul ${since}, ${tail2}`;
}

export type Fingerprint = Record<SensorKey, number | null>;

export function averageFingerprint(readings: Reading[]): Fingerprint {
  const out = {} as Fingerprint;
  for (const s of SENSORS) {
    const v = readings.map((r) => r[s.key]).filter((x): x is number => x !== null);
    out[s.key] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }
  return out;
}

export function fingerprintNote(fp: Fingerprint, status: Status | null): string {
  const ranked = SENSORS.filter((s) => fp[s.key] !== null).sort((a, b) => (fp[a.key]! - fp[b.key]!));
  const top = ranked.slice(0, 2).map((s) => s.gasShort.toLowerCase());
  const gases = top.length === 2 ? `${top[0]} dan ${top[1]}` : top[0] ?? "gas";
  if (status === "layak") return `Seluruh sensor menunjukkan rasio tinggi; kadar ${gases} masih rendah. Sampel layak konsumsi.`;
  if (status === "perhatian") return `Kadar ${gases} meningkat dibandingkan kondisi segar. Disarankan segera dikonsumsi atau dipindahkan ke lemari pendingin.`;
  if (status === "tidak_layak") return `Kadar ${gases} jauh di atas ambang batas, menandakan penguraian oleh bakteri. Sampel sebaiknya tidak dikonsumsi.`;
  return "Pengukuran belum memiliki hasil.";
}
