"use client";
import { useEffect, useRef } from "react";
import { useDevice, useMeasurementState, useNow } from "@/lib/hooks";
import { useSettings } from "@/lib/settings";
import { STATUS_LABEL, statusFromScore } from "@/lib/format";
import { DEVICE_ID, supabase } from "@/lib/supabase";
import { isPartialMeasurement, isTestMeasurement } from "@/lib/measurement";

function notify(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  try { new Notification(title, { body, tag: title }); } catch { /* beberapa peramban seluler tidak mendukung */ }
}

/** Notifikasi peramban sesuai pengaturan di halaman Perangkat. */
export default function Notifier() {
  const s = useSettings();
  const { lastDone } = useMeasurementState();
  const { device } = useDevice();
  const now = useNow(30_000);
  const seenId = useRef<number | null | undefined>(undefined);
  const offlineSent = useRef(false);
  const calibChecked = useRef(false);

  useEffect(() => {
    if (lastDone === null && seenId.current === undefined) return;
    const id = lastDone?.id ?? null;
    if (seenId.current === undefined) { seenId.current = id; return; } // muatan awal
    if (id === seenId.current || !lastDone) return;
    seenId.current = id;
    if (isPartialMeasurement(lastDone) || isTestMeasurement(lastDone)) return;
    const st = statusFromScore(lastDone.score, s.thresholds) ?? lastDone.status;
    if ((st === "tidak_layak" && s.notif.bad) || (st === "perhatian" && s.notif.warn)) {
      notify(`MOOSE · ${STATUS_LABEL[st]}`, `${lastDone.sample_name ?? "Sampel"}: indeks kesegaran ${lastDone.score}.`);
    }
  }, [lastDone, s]);

  useEffect(() => {
    if (!device?.last_seen || !s.notif.offline) return;
    const gone = now.getTime() - new Date(device.last_seen).getTime() > 5 * 60_000;
    if (gone && !offlineSent.current) {
      offlineSent.current = true;
      notify("MOOSE · Perangkat terputus", `${DEVICE_ID} tidak mengirim data selama lebih dari 5 menit.`);
    }
    if (!gone) offlineSent.current = false;
  }, [now, device, s.notif.offline]);

  useEffect(() => {
    if (!s.notif.calib || calibChecked.current) return;
    calibChecked.current = true;
    supabase().from("commands").select("created_at").eq("device_id", DEVICE_ID).eq("type", "calibrate").eq("done", true)
      .order("created_at", { ascending: false }).limit(1)
      .then(({ data }) => {
        const last = data?.[0]?.created_at;
        if (!last || Date.now() - new Date(last).getTime() > 7 * 86400_000) {
          notify("MOOSE · Pengingat kalibrasi", "Kalibrasi R0 terakhir lebih dari 7 hari yang lalu.");
        }
      });
  }, [s.notif.calib]);

  return null;
}
