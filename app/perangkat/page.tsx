"use client";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { item, list, listItem, Page, SPRING } from "@/components/Motion";
import { CowPattern } from "@/components/Cow";
import { useToast } from "@/components/Toast";
import { sendCommand, useDevice, useMeasurementState } from "@/lib/hooks";
import { SENSORS } from "@/lib/sensors";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "@/lib/settings";
import { dateTime, ohm, wifiQuality } from "@/lib/format";
import { DEVICE_ID, supabase } from "@/lib/supabase";
import type { Command } from "@/lib/types";

const INTERVALS = [
  { ms: 5000, label: "Setiap 5 detik" },
  { ms: 1000, label: "Setiap 1 detik" },
  { ms: 30000, label: "Setiap 30 detik" },
];

function r0State(v: number | undefined, ref: number) {
  if (!v) return "Belum dikalibrasi";
  return Math.abs(v / ref - 1) > 0.25 ? "Perlu dicek" : "Baik";
}

export default function Perangkat() {
  const { device, online } = useDevice();
  const { active } = useMeasurementState();
  const toast = useToast();
  const [form, setForm] = useState<Settings>(DEFAULT_SETTINGS);
  const [lastCal, setLastCal] = useState<string | null>(null);
  const [pending, setPending] = useState<{ calibrate?: number; restart?: number }>({});

  useEffect(() => setForm(loadSettings()), []);

  // Kalibrasi terakhir & pelacakan perintah yang menunggu
  useEffect(() => {
    const sb = supabase();
    sb.from("commands").select("created_at").eq("device_id", DEVICE_ID).eq("type", "calibrate").eq("done", true)
      .order("created_at", { ascending: false }).limit(1)
      .then(({ data }) => setLastCal(data?.[0]?.created_at ?? null));
    const ch = sb.channel(`perangkat-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "commands", filter: `device_id=eq.${DEVICE_ID}` }, (p) => {
        const c = p.new as Command;
        if (!c.done) return;
        setPending((cur) => {
          const next = { ...cur };
          if (cur.calibrate === c.id) { delete next.calibrate; setLastCal(new Date().toISOString()); toast.show("Kalibrasi R0 selesai."); }
          if (cur.restart === c.id) { delete next.restart; toast.show("Perangkat dimulai ulang."); }
          return next;
        });
      })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(type: "calibrate" | "restart") {
    const msg = type === "calibrate"
      ? "Pastikan ruang sensor berisi udara bersih (tanpa sampel). Mulai kalibrasi ulang R0?"
      : "Mulai ulang perangkat? Pengukuran yang sedang berjalan akan terhenti.";
    if (!confirm(msg)) return;
    try {
      const c = await sendCommand(type);
      setPending((p) => ({ ...p, [type]: c.id }));
      toast.show(type === "calibrate" ? "Perintah kalibrasi dikirim." : "Perintah mulai ulang dikirim.");
    } catch (e) {
      toast.show(`Gagal: ${(e as Error).message}`);
    }
  }

  async function save() {
    if (active) return toast.show("Selesaikan atau batalkan pengukuran sebelum mengubah mode tes.");
    const t = form.thresholds;
    if (t.perhatian >= t.layak) return toast.show('Batas "Perlu perhatian" harus lebih kecil dari batas "Layak".');
    saveSettings(form);
    if (Object.values(form.notif).some(Boolean) && "Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
    try {
      await sendCommand("config", { interval_ms: form.intervalMs, thresholds: form.thresholds, test_mode: form.testMode });
      toast.show("Pengaturan disimpan dan dikirim ke perangkat.");
    } catch {
      toast.show("Pengaturan disimpan di peramban ini (gagal mengirim ke perangkat).");
    }
  }

  const heater = device?.heater_hours;
  const heaterText = heater == null ? "–" : heater >= 48 ? `Stabil · ${Math.round(heater)} jam` : `Pemanasan awal · ${Math.round(heater)} dari 48 jam`;
  const calText = lastCal ? `Kalibrasi terakhir ${dateTime(lastCal)}` : "Belum pernah dikalibrasi";
  const t = form.thresholds;
  const setT = (k: "layak" | "perhatian", v: number) => setForm((f) => ({ ...f, thresholds: { ...f.thresholds, [k]: v } }));
  const setN = (k: keyof Settings["notif"], v: boolean) => setForm((f) => ({ ...f, notif: { ...f.notif, [k]: v } }));

  const info: [string, string][] = [
    ["Mikrokontroler", "ESP32-C3 SuperMini"],
    ["Firmware", device?.firmware ?? "–"],
    ["Sinyal WiFi", wifiQuality(device?.wifi_rssi ?? null)],
    ["Server data", `Supabase · ${online ? "Terhubung" : "Terputus"}`],
    ["Pemanas sensor", heaterText],
    ["Terakhir terlihat", device?.last_seen ? dateTime(device.last_seen) : "–"],
  ];

  const notifs: { k: keyof Settings["notif"]; title: string; desc: string }[] = [
    { k: "bad", title: 'Status "Tidak layak"', desc: "Kirim peringatan segera" },
    { k: "warn", title: 'Status "Perlu perhatian"', desc: "Kirim peringatan saat hasil keluar" },
    { k: "offline", title: "Perangkat terputus", desc: "Jika tidak ada data selama 5 menit" },
    { k: "calib", title: "Pengingat kalibrasi", desc: "Setiap 7 hari" },
  ];

  return (
    <Page>
      <motion.h1 variants={item} className="dsp h1">Perangkat dan Kalibrasi</motion.h1>

      <div className="row">
        <motion.section variants={item} aria-labelledby="dev-h" className="card peri flush" style={{ flex: "1 1 360px" }}>
          <div className="cow dev-cow"><CowPattern variant="card" drift={50} /></div>
          <div className="dev-body">
            <h2 id="dev-h" className="dsp" style={{ fontSize: 24, marginBottom: 4 }}>{device?.name || DEVICE_ID}</h2>
            {!device && <span style={{ fontSize: 14 }}>Perangkat belum pernah terhubung. Jalankan firmware atau simulator.</span>}
            {info.map(([k, v], i) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, paddingBottom: i < info.length - 1 ? 10 : 0, borderBottom: i < info.length - 1 ? "1.5px solid var(--peri-line)" : "none" }}>
                <span>{k}</span><b style={{ textAlign: "right" }}>{v}</b>
              </div>
            ))}
            <button type="button" className="btn outline-ink" style={{ marginTop: 6 }} onClick={() => run("restart")} disabled={!!pending.restart}>
              {pending.restart ? "Menunggu perangkat…" : "Mulai Ulang Perangkat"}
            </button>
          </div>
        </motion.section>

        <motion.section variants={item} aria-labelledby="cal-h" className="card cream h24" style={{ flex: "2 1 560px" }}>
          <div className="cardhead">
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <h2 id="cal-h" className="dsp"><span className="only-d" style={{ display: "inline" }}>Kalibrasi udara bersih (R0)</span><span className="only-m" style={{ display: "inline" }}>Kalibrasi R0</span></h2>
              <span style={{ fontSize: 14, color: "var(--ink2)" }}>{calText} · disarankan setiap 7 hari</span>
            </div>
            <button type="button" className="btn indigo only-d" style={{ display: "inline-flex" }} onClick={() => run("calibrate")} disabled={!!pending.calibrate}>
              {pending.calibrate ? "Kalibrasi berjalan…" : "Kalibrasi Ulang"}
            </button>
          </div>
          <div className="tbl-wrap only-d" style={{ display: "block" }}>
            <table className="tbl">
              <thead><tr><th>Slot</th><th>Sensor</th><th>Target gas</th><th>RL</th><th>R0</th><th>Kondisi</th></tr></thead>
              <motion.tbody variants={list}>
                {SENSORS.map((s) => (
                  <motion.tr variants={listItem} key={s.key}>
                    <td style={{ padding: "12px 8px", color: "var(--ink2)" }}>{s.slot}</td>
                    <td style={{ padding: "12px 8px", fontWeight: 800 }}>{s.name}</td>
                    <td style={{ padding: "12px 8px" }}>{s.gas}</td>
                    <td style={{ padding: "12px 8px" }}>{s.rl}</td>
                    <td style={{ padding: "12px 8px", fontWeight: 700 }}>{ohm(device?.r0?.[s.key])}</td>
                    <td style={{ padding: "12px 8px", fontWeight: 700 }} className={r0State(device?.r0?.[s.key], s.r0Ref) === "Baik" ? "" : "st-perhatian"}>{r0State(device?.r0?.[s.key], s.r0Ref)}</td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
          </div>
          <div className="only-m" style={{ flexDirection: "column" }}>
            {SENSORS.map((s) => (
              <div key={s.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderTop: "1.5px solid var(--sand)" }}>
                <div style={{ display: "flex", flexDirection: "column" }}><b style={{ fontSize: 14 }}>{s.name}</b><span style={{ fontSize: 12, color: "var(--ink2)" }}>{s.slot} · RL {s.rl}</span></div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}><b style={{ fontSize: 14 }}>{ohm(device?.r0?.[s.key])}</b><span style={{ fontSize: 12, fontWeight: 700 }}>{r0State(device?.r0?.[s.key], s.r0Ref)}</span></div>
              </div>
            ))}
            <button type="button" className="btn indigo" style={{ marginTop: 10, minHeight: 48 }} onClick={() => run("calibrate")} disabled={!!pending.calibrate}>
              {pending.calibrate ? "Kalibrasi berjalan…" : "Kalibrasi Ulang"}
            </button>
          </div>
        </motion.section>
      </div>

      <div className="row">
        <motion.section variants={item} aria-labelledby="th-h" className="card dark h24" style={{ flex: "1 1 460px", gap: 18 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 id="th-h" className="dsp">Ambang batas status</h2>
            <span style={{ fontSize: 14, color: "var(--muted)" }}>Menentukan pembagian indeks kesegaran 0–100</span>
          </div>
          <div style={{ height: 18, borderRadius: 9, display: "flex", overflow: "hidden" }}>
            <motion.span style={{ background: "#C9474F" }} animate={{ width: `${t.perhatian}%` }} transition={SPRING} />
            <motion.span style={{ background: "#E9C46A" }} animate={{ width: `${Math.max(0, t.layak - t.perhatian)}%` }} transition={SPRING} />
            <motion.span style={{ background: "#AFC0EC", flex: 1 }} />
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 14, fontWeight: 700 }}>
            <span>Batas minimum &quot;Layak&quot; · <span className="dsp" style={{ fontSize: 22 }}>{t.layak}</span></span>
            <input type="range" min={1} max={100} value={t.layak} onChange={(e) => setT("layak", +e.target.value)} style={{ width: "100%", accentColor: "#AFC0EC" }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 14, fontWeight: 700 }}>
            <span>Batas minimum &quot;Perlu perhatian&quot; · <span className="dsp" style={{ fontSize: 22 }}>{t.perhatian}</span></span>
            <input type="range" min={0} max={99} value={t.perhatian} onChange={(e) => setT("perhatian", +e.target.value)} style={{ width: "100%", accentColor: "#E9C46A" }} />
          </label>
          <label className="field" style={{ fontSize: 14 }}>Interval pengiriman data
            <select className="input dark" value={form.intervalMs} onChange={(e) => setForm((f) => ({ ...f, intervalMs: +e.target.value }))}>
              {INTERVALS.map((i) => <option key={i.ms} value={i.ms}>{i.label}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: 14, borderRadius: 14, background: form.testMode ? "rgba(255, 227, 168, .14)" : "rgba(255,255,255,.05)", border: "1px solid var(--grid)", cursor: "pointer" }}>
            <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <b style={{ color: form.testMode ? "#FFE3A8" : "var(--cream)" }}>Mode tes cepat</b>
              <span style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.45 }}>Siklus sekitar 24 detik, tanpa sampel susu. Hasil ditandai MODE TES.</span>
            </span>
            <input aria-label="Mode tes cepat" type="checkbox" className="check" checked={form.testMode} disabled={!!active} onChange={(e) => setForm((f) => ({ ...f, testMode: e.target.checked }))} />
          </label>
        </motion.section>

        <motion.section variants={item} aria-labelledby="notif-h" className="card dark h24" style={{ flex: "1 1 360px" }}>
          <h2 id="notif-h" className="dsp">Notifikasi</h2>
          {notifs.map((n, i) => (
            <motion.label variants={listItem} key={n.k} style={{ minHeight: 56, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderBottom: i < notifs.length - 1 ? "1.5px solid var(--grid)" : "none", cursor: "pointer" }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <b style={{ fontSize: 15 }}>{n.title}</b>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>{n.desc}</span>
              </span>
              <input type="checkbox" className="check" checked={form.notif[n.k]} onChange={(e) => setN(n.k, e.target.checked)} />
            </motion.label>
          ))}
          <button type="button" className="btn cream" style={{ marginTop: "auto", minHeight: 48, borderRadius: 12, fontSize: 15 }} onClick={save}>Simpan Pengaturan</button>
        </motion.section>
      </div>
      {toast.node}

      <style>{`
        .dev-cow{height:110px}
        .dev-body{padding:24px;display:flex;flex-direction:column;gap:12px;font-size:15px}
        @media (max-width:767px){.dev-cow{height:80px}.dev-body{padding:18px 20px;gap:10px;font-size:14px}}
      `}</style>
    </Page>
  );
}
