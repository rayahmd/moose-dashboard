import type { Status } from "./types";
import type { Thresholds } from "./settings";

const TZ = "Asia/Jakarta";

export function num(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return v.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 22.31 */
export function clock(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).replace(":", ".");
}

/** 5 Des 2026, 22.31 */
export function dateTime(d: string | Date): string {
  const date = typeof d === "string" ? new Date(d) : d;
  const day = date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: TZ }).replace(".", "");
  return `${day}, ${clock(date)}`;
}

export function relativeDay(d: string): string {
  const date = new Date(d);
  const key = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: TZ });
  const today = new Date();
  const yest = new Date(Date.now() - 86400000);
  if (key(date) === key(today)) return clock(date);
  if (key(date) === key(yest)) return "Kemarin";
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: TZ }).replace(".", "");
}

export function statusFromScore(score: number | null | undefined, t: Thresholds): Status | null {
  if (score === null || score === undefined) return null;
  if (score >= t.layak) return "layak";
  if (score >= t.perhatian) return "perhatian";
  return "tidak_layak";
}

export const STATUS_LABEL: Record<Status, string> = {
  layak: "Layak",
  perhatian: "Perlu perhatian",
  tidak_layak: "Tidak layak",
};

export function storageLower(s: string | null): string {
  return s ? s.toLowerCase() : "–";
}

export function wifiQuality(rssi: number | null): string {
  if (rssi === null) return "–";
  if (rssi >= -60) return `${rssi} dBm · Baik`;
  if (rssi >= -72) return `${rssi} dBm · Cukup`;
  return `${rssi} dBm · Lemah`;
}

export function ohm(v: number | null | undefined): string {
  if (!v) return "–";
  if (v >= 100000) return `${Math.round(v / 1000)} kΩ`;
  return `${num(v / 1000, 1)} kΩ`;
}

export function mmss(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
