"use client";
import { useEffect, useState } from "react";

export interface Thresholds {
  layak: number;
  perhatian: number;
}

export interface Settings {
  testMode: boolean;
  thresholds: Thresholds;
  intervalMs: number;
  notif: { bad: boolean; warn: boolean; offline: boolean; calib: boolean };
}

export const DEFAULT_SETTINGS: Settings = {
  testMode: false,
  thresholds: { layak: 70, perhatian: 40 },
  intervalMs: 5000,
  notif: { bad: true, warn: true, offline: true, calib: false },
};

const KEY = "moose-settings";

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const p = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...p,
      testMode: p.testMode === true,
      thresholds: { ...DEFAULT_SETTINGS.thresholds, ...p.thresholds },
      notif: { ...DEFAULT_SETTINGS.notif, ...p.notif },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new Event("moose-settings"));
}

export function useSettings(): Settings {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    setS(loadSettings());
    const on = () => setS(loadSettings());
    window.addEventListener("moose-settings", on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener("moose-settings", on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return s;
}
