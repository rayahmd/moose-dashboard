"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEVICE_ID, isConfigured, supabase } from "./supabase";
import type { Command, CommandType, Device, Measurement, Reading } from "./types";

let chanSeq = 0;
const chanName = (base: string) => `${base}-${++chanSeq}-${Math.random().toString(36).slice(2, 7)}`;

/** Waktu sekarang yang diperbarui berkala (untuk jam & hitung mundur). */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Baris `devices` + status koneksi (berdasarkan last_seen). */
export function useDevice() {
  const [device, setDevice] = useState<Device | null>(null);
  const [loading, setLoading] = useState(true);
  const now = useNow(5000);

  useEffect(() => {
    if (!isConfigured) return setLoading(false);
    const sb = supabase();
    let alive = true;
    sb.from("devices").select("*").eq("id", DEVICE_ID).maybeSingle().then(({ data }) => {
      if (!alive) return;
      setDevice(data as Device | null);
      setLoading(false);
    });
    const ch = sb
      .channel(chanName("dev"))
      .on("postgres_changes", { event: "*", schema: "public", table: "devices", filter: `id=eq.${DEVICE_ID}` }, (p) => {
        if (p.new && (p.new as Device).id) setDevice(p.new as Device);
      })
      .subscribe();
    return () => {
      alive = false;
      sb.removeChannel(ch);
    };
  }, []);

  const online = !!device?.last_seen && now.getTime() - new Date(device.last_seen).getTime() < 30_000;
  return { device, online, loading };
}

const PAGE = 1000;

/** Pembacaan dalam jendela waktu terakhir, ditambah realtime. */
export function useReadings(windowSec: number) {
  const [readings, setReadings] = useState<Reading[]>([]);
  const [loading, setLoading] = useState(true);
  const windowRef = useRef(windowSec);
  windowRef.current = windowSec;

  useEffect(() => {
    if (!isConfigured) return setLoading(false);
    const sb = supabase();
    let alive = true;
    setLoading(true);
    const since = new Date(Date.now() - windowSec * 1000).toISOString();

    (async () => {
      const all: Reading[] = [];
      for (let from = 0; from < 50_000; from += PAGE) {
        const { data, error } = await sb
          .from("readings")
          .select("*")
          .eq("device_id", DEVICE_ID)
          .gte("created_at", since)
          .order("created_at", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error || !data) break;
        all.push(...(data as Reading[]));
        if (data.length < PAGE) break;
      }
      if (!alive) return;
      setReadings(all);
      setLoading(false);
    })();

    const ch = sb
      .channel(chanName("rd"))
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "readings", filter: `device_id=eq.${DEVICE_ID}` },
        (p) => {
          const r = p.new as Reading;
          const cutoff = Date.now() - windowRef.current * 1000;
          setReadings((prev) => {
            const next = prev.length && new Date(prev[0].created_at).getTime() < cutoff
              ? prev.filter((x) => new Date(x.created_at).getTime() >= cutoff)
              : prev.slice();
            next.push(r);
            return next;
          });
        },
      )
      .subscribe();

    return () => {
      alive = false;
      sb.removeChannel(ch);
    };
  }, [windowSec]);

  return { readings, latest: readings[readings.length - 1] ?? null, loading };
}

/** Pengukuran terakhir yang selesai & pengukuran yang sedang berjalan. */
export function useMeasurementState() {
  const [lastDone, setLastDone] = useState<Measurement | null>(null);
  const [active, setActive] = useState<Measurement | null>(null);
  const [recent, setRecent] = useState<Measurement[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!isConfigured) return setLoading(false);
    const sb = supabase();
    const [done, act] = await Promise.all([
      sb.from("measurements").select("*").eq("device_id", DEVICE_ID).eq("phase", "done")
        .order("finished_at", { ascending: false, nullsFirst: false }).limit(5),
      sb.from("measurements").select("*").eq("device_id", DEVICE_ID).in("phase", ["purge", "recovery", "waiting_sample", "sampling", "analysis"])
        .order("started_at", { ascending: false }).limit(1),
    ]);
    const d = (done.data as Measurement[]) ?? [];
    setRecent(d);
    setLastDone(d[0] ?? null);
    setActive(((act.data as Measurement[]) ?? [])[0] ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isConfigured) return setLoading(false);
    refresh();
    const sb = supabase();
    const ch = sb
      .channel(chanName("ms"))
      .on("postgres_changes", { event: "*", schema: "public", table: "measurements", filter: `device_id=eq.${DEVICE_ID}` }, () => refresh())
      .subscribe();
    return () => {
      sb.removeChannel(ch);
    };
  }, [refresh]);

  return { lastDone, active, recent, loading, refresh };
}

export async function sendCommand(type: CommandType, payload: Record<string, unknown> = {}) {
  const { data, error } = await supabase()
    .from("commands")
    .insert({ device_id: DEVICE_ID, type, payload })
    .select()
    .single();
  if (error) throw error;
  return data as Command;
}

/** Turunkan jumlah titik agar grafik tetap ringan. */
export function downsample<T>(arr: T[], max: number): T[] {
  if (arr.length <= max) return arr;
  const step = arr.length / max;
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(arr[Math.floor(i * step)]);
  out.push(arr[arr.length - 1]);
  return out;
}
