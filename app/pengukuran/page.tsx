"use client";
import Link from "next/link";
import { AnimatePresence, motion, type MotionStyle } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AnimatedNumber, EASE, item, list, listItem, Page, SPRING } from "@/components/Motion";
import { CowFooter } from "@/components/Cow";
import { IconBack, IconCheck } from "@/components/Icons";
import { Sparkline } from "@/components/SensorChart";
import { useToast } from "@/components/Toast";
import { sendCommand, useDevice, useMeasurementState, useNow, useReadings } from "@/lib/hooks";
import { explanation, headline } from "@/lib/insight";
import { PHASE_DURATION, SENSORS, TEST_PHASE_DURATION } from "@/lib/sensors";
import { useSettings } from "@/lib/settings";
import { clock, mmss, num, STATUS_LABEL, statusFromScore } from "@/lib/format";
import { DEVICE_ID, supabase } from "@/lib/supabase";
import type { Measurement } from "@/lib/types";
import { isPartialMeasurement, measurementSampleName } from "@/lib/measurement";

const MILK = ["UHT", "Pasteurisasi", "Susu sapi segar"];
const STORAGE = ["Lemari pendingin", "Suhu ruang"];
const STAGES = [
  { key: "purge", title: "Menunggu sampel", desc: "Masukkan sampel ke ruang sensor, tutup rapat, lalu tekan Sampel Siap." },
  { key: "sampling", title: "Pengambilan uap", desc: "Sensor membaca gas dari ruang uap sampel." },
  { key: "analysis", title: "Analisis", desc: "Model menentukan indeks dan status kesegaran." },
] as const;
const TEST_STAGES = [
  { key: "waiting_sample", title: "Menunggu singkat", desc: "Firmware melanjutkan sampling otomatis tanpa sampel susu." },
  { key: "sampling", title: "Sampling sensor", desc: "Membaca sensor aktual tanpa membuat nilai sensor buatan." },
  { key: "analysis", title: "Analisis", desc: "Skor hanya tersedia jika pembacaan sensor valid." },
] as const;

const pad = (id: number) => `#${String(id).padStart(4, "0")}`;
const testTagged = (name: string | null | undefined) => !!name?.startsWith("[MODE TES] ");
const NORMAL_WAIT_MAX_SEC = 900;

export default function Pengukuran() {
  const settings = useSettings();
  const { active, lastDone } = useMeasurementState();
  const { online } = useDevice();
  const { readings, latest } = useReadings(150);
  const now = useNow(500);
  const toast = useToast();

  const [sample, setSample] = useState("Susu UHT A");
  const [milk, setMilk] = useState(MILK[0]);
  const [storage, setStorage] = useState(STORAGE[0]);
  const [busy, setBusy] = useState(false);
  const [startedId, setStartedId] = useState<number | null>(null);

  // Prefill dari "Ukur Ulang Sampel" (?sample=&milk=&storage=)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("sample")) setSample(q.get("sample")!);
    if (q.get("milk") && MILK.includes(q.get("milk")!)) setMilk(q.get("milk")!);
    if (q.get("storage") && STORAGE.includes(q.get("storage")!)) setStorage(q.get("storage")!);
  }, []);

  // Isi formulir dengan data pengukuran yang sedang berjalan
  useEffect(() => {
    if (!active) return;
    if (active.sample_name) setSample(measurementSampleName(active.sample_name));
    if (active.milk_type) setMilk(active.milk_type);
    if (active.storage) setStorage(active.storage);
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const justFinished: Measurement | null = !active && startedId && lastDone?.id === startedId ? lastDone : null;

  async function start() {
    if (!sample.trim()) return toast.show("Nama sampel wajib diisi.");
    setBusy(true);
    try {
      const sb = supabase();
      const markedSample = settings.testMode ? `[MODE TES] ${sample.trim()}` : sample.trim();
      const { data, error } = await sb
        .from("measurements")
        .insert({ device_id: DEVICE_ID, sample_name: markedSample, milk_type: milk, storage, phase: "purge", phase_started_at: new Date().toISOString() })
        .select()
        .single();
      if (error) throw error;
      const m = data as Measurement;
      await sendCommand("start_measurement", { measurement_id: m.id, sample_name: m.sample_name, milk_type: milk, storage, test_mode: settings.testMode });
      setStartedId(m.id);
      toast.show(`Pengukuran ${pad(m.id)} dimulai.`);
    } catch (e) {
      toast.show(`Gagal memulai: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!active) return;
    if (!confirm(`Batalkan pengukuran ${pad(active.id)}?`)) return;
    setBusy(true);
    try {
      await sendCommand("cancel", { measurement_id: active.id });
      await supabase().from("measurements").update({ phase: "cancelled", finished_at: new Date().toISOString() }).eq("id", active.id);
      toast.show("Pengukuran dibatalkan.");
    } catch (e) {
      toast.show(`Gagal membatalkan: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function sampleReady() {
    if (!active) return;
    setBusy(true);
    try {
      await sendCommand("sample_ready", { measurement_id: active.id });
      toast.show("Sampel siap dikirim ke perangkat.");
    } catch (e) {
      toast.show(`Gagal mengirim: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  // Perhitungan tahap & sisa waktu
  const activeIsTest = active ? testTagged(active.sample_name) : settings.testMode;
  const stages = activeIsTest ? TEST_STAGES : STAGES;
  const currentPhase = active && ["purge", "recovery", "waiting_sample"].includes(active.phase)
    ? activeIsTest ? "waiting_sample" : "purge"
    : active?.phase;
  const stageIdx = active ? stages.findIndex((s) => s.key === currentPhase || (!activeIsTest && s.key === "purge" && currentPhase === "waiting_sample")) : -1;
  const phaseDur = active && stageIdx >= 0
    ? activeIsTest ? TEST_PHASE_DURATION[TEST_STAGES[stageIdx].key] : active.phase === "waiting_sample" || active.phase === "purge" ? NORMAL_WAIT_MAX_SEC : PHASE_DURATION[STAGES[stageIdx].key]
    : 0;
  const elapsed = active ? Math.max(0, (now.getTime() - new Date(active.phase_started_at).getTime()) / 1000) : 0;
  const shownElapsed = Math.min(elapsed, phaseDur);
  const remaining = Math.max(0, phaseDur - elapsed);
  const laterPhases = stages.slice(stageIdx + 1).reduce((a, s) => a + (activeIsTest ? TEST_PHASE_DURATION[s.key as keyof typeof TEST_PHASE_DURATION] : PHASE_DURATION[s.key as keyof typeof PHASE_DURATION]), 0);
  const eta = new Date(now.getTime() + (remaining + laterPhases) * 1000);
  const pct = phaseDur ? (shownElapsed / phaseDur) * 100 : 0;

  const live = useMemo(() => {
    const recent = active ? readings.filter((r) => r.measurement_id === active.id) : readings;
    const src = recent.length >= 2 ? recent : readings;
    return SENSORS.map((s) => ({
      ...s,
      val: latest?.[s.key] ?? null,
      series: src.slice(-24).map((r) => r[s.key]).filter((v): v is number => v !== null),
    }));
  }, [readings, latest, active]);

  const title = active ? "Pengukuran sedang berlangsung" : justFinished ? "Pengukuran selesai" : "Siapkan pengukuran";
  const kicker = active
    ? `Pengukuran ${pad(active.id)} · dimulai ${clock(active.started_at)} WIB`
    : justFinished
    ? `Pengukuran ${pad(justFinished.id)} · selesai ${clock(justFinished.finished_at ?? now)} WIB`
    : online ? `Perangkat ${DEVICE_ID} siap` : `Perangkat ${DEVICE_ID} belum terhubung`;

  const finishedStatus = justFinished ? statusFromScore(justFinished.score, settings.thresholds) ?? justFinished.status : null;

  const view = active ? "active" : justFinished ? "done" : "idle";

  return (
    <Page>
      <motion.div variants={item} className="only-m" style={{ alignItems: "center", gap: 12 }}>
        <Link href="/" aria-label="Kembali" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 14, border: "1.5px solid var(--line)" }}><IconBack /></Link>
        <span style={{ fontSize: 13, color: "var(--muted)", flex: 1 }}>{active ? `Pengukuran ${pad(active.id)}` : "Pengukuran baru"}</span>
      </motion.div>

      <motion.div variants={item} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "end", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Swap k={kicker} className="kicker only-d" style={{ display: "inline" }}>{kicker}</Swap>
          <Swap k={title} as="h1" className="dsp h1">{title}</Swap>
        </div>
        <div className="only-d" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AnimatePresence mode="wait" initial={false}>
            {active ? (
              <motion.div key="active-actions" {...pop} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {!activeIsTest && active.phase === "waiting_sample" && <button type="button" className="btn indigo sm" onClick={sampleReady} disabled={busy}>{busy ? <Spinner /> : null}Sampel Siap</button>}
                <button type="button" className="btn danger sm" onClick={cancel} disabled={busy}>Batalkan Pengukuran</button>
              </motion.div>
            ) : (
              <motion.button key="start" {...pop} type="button" className="btn cream sm" onClick={start} disabled={busy}>
                {busy ? <Spinner /> : null}Mulai Pengukuran
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      <motion.div variants={item} layout transition={{ layout: { duration: 0.45, ease: EASE } }}>
        <AnimatePresence mode="wait" initial={false}>
          {view === "active" && active ? (
            <motion.section key={`active-${active.id}`} {...panel} aria-label="Tahapan pengukuran" className="card cream stage-card">
              <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 6 }}>
                {activeIsTest && <strong style={{ color: "#8A4B08", background: "#FFE3A8", width: "fit-content", borderRadius: 999, padding: "5px 11px", fontSize: 13 }}>MODE TES · hasil bukan pengukuran susu</strong>}
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink2)" }}>Tahap {stageIdx + 1} dari 3</span>
                {!activeIsTest && active.phase === "recovery" ? (
                  <strong style={{ color: "#8A4B08", lineHeight: 1.4 }}>Perangkat masih menjalankan fase firmware lama. Unggah firmware terbaru untuk melewati pemulihan Rs/R0.</strong>
                ) : !activeIsTest && active.phase === "purge" ? (
                  <strong style={{ color: "var(--ink2)", lineHeight: 1.4 }}>Menunggu perangkat menerima perintah pengukuran.</strong>
                ) : !activeIsTest && active.phase === "waiting_sample" ? (
                  <strong style={{ color: "var(--ink2)", lineHeight: 1.4 }}>Pemulihan Rs/R0 dilewati. Masukkan sampel lalu tekan Sampel Siap.</strong>
                ) : <Timer sec={remaining} />}
                <div className="only-m" style={{ height: 8, borderRadius: 4, background: "var(--sand)", marginTop: 6, overflow: "hidden" }}>
                  <motion.div style={{ height: "100%", borderRadius: 4, background: "var(--indigo)" }} animate={{ width: `${pct}%` }} transition={{ duration: 0.5, ease: "linear" }} />
                </div>
                <span style={{ fontSize: 14, color: "var(--ink2)" }}>Perkiraan hasil tersedia pukul {clock(eta)} WIB</span>
              </div>
              <motion.ol className="stages" variants={list} initial="hidden" animate="show">
                {stages.map((s, i) => {
                  const state = i < stageIdx ? "done" : i === stageIdx ? "run" : "wait";
                  const dur = activeIsTest ? TEST_PHASE_DURATION[s.key as keyof typeof TEST_PHASE_DURATION] : PHASE_DURATION[s.key as keyof typeof PHASE_DURATION];
                  return (
                    <motion.li key={s.key} variants={listItem} layout className={`stage ${state}`}
                      animate={{ scale: state === "run" ? 1 : 0.98 }} transition={SPRING}>
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span key={state} className="stage-tag" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}
                          style={{ color: state === "done" ? "var(--panel)" : state === "run" ? "var(--peri)" : "var(--ink2)" }}>
                          {state === "done" && <><motion.span initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 400, damping: 14 }} style={{ display: "flex" }}><IconCheck /></motion.span>Selesai</>}
                          {state === "run" && !activeIsTest && i === 0 && active.phase === "waiting_sample"
                            ? <><PulseDot />Menunggu sampel · tanpa batas Rs/R0</>
                            : state === "run" && !activeIsTest && i === 0 && active.phase === "recovery"
                            ? <><PulseDot />Fase firmware lama</>
                            : state === "run" && !activeIsTest && i === 0 && active.phase === "purge"
                            ? <><PulseDot />Menunggu perangkat</>
                            : state === "run" && <><PulseDot />Berjalan · {Math.floor(shownElapsed)} dari {dur} detik</>}
                          {state === "wait" && "Menunggu"}
                        </motion.span>
                      </AnimatePresence>
                      <b style={{ fontSize: 17 }}>{i + 1}. {s.title}</b>
                      {state === "run" && (
                        <div style={{ height: 8, borderRadius: 4, background: "#5A5EB0", overflow: "hidden" }}>
                          <motion.div style={{ height: "100%", borderRadius: 4, background: "var(--cream)" }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.5, ease: "linear" }} />
                        </div>
                      )}
                      <span style={{ fontSize: 13, lineHeight: 1.5, color: state === "run" ? "var(--soft)" : "var(--ink2)" }}>{s.desc}</span>
                    </motion.li>
                  );
                })}
              </motion.ol>
            </motion.section>
          ) : view === "done" && justFinished ? (
            <motion.section key={`done-${justFinished.id}`} {...panel} className="card peri" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 24 }}>
              {testTagged(justFinished.sample_name) && <strong style={{ flexBasis: "100%", color: "#5B3500", background: "#FFE3A8", width: "fit-content", borderRadius: 999, padding: "7px 12px", fontSize: 13 }}>MODE TES · hasil ini bukan pengukuran susu</strong>}
              {isPartialMeasurement(justFinished) && <strong style={{ flexBasis: "100%", color: "#5B3500", background: "#FFE3A8", width: "fit-content", borderRadius: 999, padding: "7px 12px", fontSize: 13 }}>DATA PARSIAL · indeks memakai sensor yang terbaca saja</strong>}
              <motion.span className="dsp" style={{ fontSize: "clamp(72px, 9vw, 120px)", lineHeight: 0.9 }}
                initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 180, damping: 14, delay: 0.1 }}>
                <AnimatedNumber value={justFinished.score} />
              </motion.span>
              <motion.div variants={list} initial="hidden" animate="show" style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 8 }}>
                <motion.span variants={listItem} style={{ fontSize: 13, fontWeight: 800 }} className={finishedStatus ? `st-${finishedStatus}` : ""}>{finishedStatus ? STATUS_LABEL[finishedStatus] : "–"}</motion.span>
                <motion.h2 variants={listItem} className="dsp" style={{ margin: 0, fontSize: 28 }}>{headline(finishedStatus)}</motion.h2>
                <motion.p variants={listItem} style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{explanation(finishedStatus, justFinished.shelf_life_hours)}</motion.p>
                <motion.div variants={listItem} style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
                  <Link href="/" className="btn indigo">Lihat Ringkasan</Link>
                  <button type="button" className="btn outline-ink" onClick={() => setStartedId(null)}>Ukur Sampel Lain</button>
                </motion.div>
              </motion.div>
            </motion.section>
          ) : (
            <motion.section key="idle" {...panel} className="card cream" style={{ flexDirection: "row", flexWrap: "wrap", gap: 28, alignItems: "center" }}>
              <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink2)" }}>Durasi total</span>
                <span className="dsp timer">{mmss(settings.testMode ? Object.values(TEST_PHASE_DURATION).reduce((a, b) => a + b, 0) : NORMAL_WAIT_MAX_SEC + PHASE_DURATION.sampling + PHASE_DURATION.analysis)}</span>
                <span style={{ fontSize: 14, color: "var(--ink2)" }}>{settings.testMode ? "Siklus tes berjalan tanpa sampel susu." : "Pemulihan sensor dilewati. Masukkan sampel setelah fase menunggu, lalu tekan Sampel Siap."}</span>
              </div>
              <motion.ol className="stages" variants={list} initial="hidden" animate="show">
                {(settings.testMode ? TEST_STAGES : STAGES).map((s, i) => (
                  <motion.li key={s.key} variants={listItem} className="stage wait">
                    <span className="stage-tag" style={{ color: "var(--ink2)" }}>{settings.testMode ? TEST_PHASE_DURATION[s.key as keyof typeof TEST_PHASE_DURATION] : PHASE_DURATION[s.key as keyof typeof PHASE_DURATION]} detik</span>
                    <b style={{ fontSize: 17 }}>{i + 1}. {s.title}</b>
                    <span style={{ fontSize: 13, lineHeight: 1.5, color: "var(--ink2)" }}>{s.desc}</span>
                  </motion.li>
                ))}
              </motion.ol>
            </motion.section>
          )}
        </AnimatePresence>
      </motion.div>

      <div className="row">
        <motion.section variants={item} aria-labelledby="live-h" className="card dark h24 live-card" style={{ flex: "2 1 560px", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
            <h2 id="live-h" className="dsp">Pembacaan langsung</h2>
            <span className="sub l">Rasio Rs/R0 · diperbarui setiap {Math.round(settings.intervalMs / 1000)} detik</span>
          </div>
          <motion.div className="live-grid" variants={list}>
            {live.map((s) => (
              <motion.div key={s.key} className="live-tile" variants={listItem} whileHover={{ y: -3 }} transition={SPRING}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <b style={{ fontSize: 15 }}>{s.name}</b>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{s.gasShort}</span>
                </div>
                <span className="dsp" style={{ fontSize: 32, lineHeight: 1 }}><AnimatedNumber value={s.val} digits={2} /></span>
                <Sparkline values={s.series} />
              </motion.div>
            ))}
          </motion.div>
        </motion.section>

        <motion.section variants={item} aria-labelledby="sampel-h" className="card peri h24" style={{ flex: "1 1 340px" }}>
          <h2 id="sampel-h" className="dsp">Detail sampel</h2>
          <label className="field">Nama sampel
            <input className="input" type="text" value={sample} onChange={(e) => setSample(e.target.value)} disabled={!!active} maxLength={60} />
          </label>
          <label className="field">Jenis susu
            <select className="input" value={milk} onChange={(e) => setMilk(e.target.value)} disabled={!!active}>
              {MILK.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
          <label className="field">Penyimpanan
            <select className="input" value={storage} onChange={(e) => setStorage(e.target.value)} disabled={!!active}>
              {STORAGE.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
          <motion.div variants={list} style={{ borderTop: "1.5px solid var(--peri-line)", paddingTop: 14, display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
            <b>{activeIsTest ? "Mode tes" : "Prosedur pengukuran"}</b>
            {(activeIsTest
              ? ["Tidak perlu memasukkan sampel susu", "Nilai tetap dibaca dari sensor fisik", "Hasil tes tidak mewakili kesegaran susu"]
              : ["Volume sampel 50 ml", "Ruang sensor tertutup rapat", `Suhu ruang sensor ${latest?.temperature != null ? `stabil (${num(latest.temperature, 1)} °C)` : "stabil"}`]
            ).map((t) => (
              <motion.span key={t.slice(0, 12)} variants={listItem} style={{ display: "flex", gap: 8 }}><IconCheck color="#2F3180" />{t}</motion.span>
            ))}
          </motion.div>
        </motion.section>
      </div>

      <motion.div variants={item} className="only-m" style={{ gap: 10 }}>
        {active ? (
          <>
            {!activeIsTest && active.phase === "waiting_sample" && <button type="button" className="btn indigo" style={{ flex: 1, minHeight: 52, borderRadius: 16 }} onClick={sampleReady} disabled={busy}>{busy ? <Spinner /> : null}Sampel Siap</button>}
            <button type="button" className="btn danger" style={{ flex: 1, minHeight: 52, borderRadius: 16 }} onClick={cancel} disabled={busy}>Batalkan</button>
          </>
        ) : (
          <button type="button" className="btn cream" style={{ flex: 1, minHeight: 52, borderRadius: 16 }} onClick={start} disabled={busy}>{busy ? <Spinner /> : null}Mulai Pengukuran</button>
        )}
      </motion.div>

      <motion.div variants={item}><CowFooter /></motion.div>
      {toast.node}

      <style>{`
        .stage-card{flex-direction:row;flex-wrap:wrap;gap:28px;align-items:center}
        .timer{font-size:clamp(72px,9vw,120px);line-height:.9;display:inline-flex}
        .stages{flex:2 1 520px;list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
        .stage{display:flex;flex-direction:column;gap:10px;padding:18px;border-radius:20px;transition:background-color .5s,color .5s,border-color .5s}
        .stage.done{background:var(--sand);border:1.5px solid transparent}
        .stage.run{background:var(--indigo);color:var(--cream);border:1.5px solid transparent;box-shadow:0 16px 32px -20px rgba(16,18,70,.8)}
        .stage.wait{border:1.5px dashed var(--peri-line)}
        .stage-tag{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800}
        .live-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
        .live-tile{background:var(--indigo);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:8px}
        .spin{width:16px;height:16px;border-radius:50%;border:2.5px solid currentColor;border-right-color:transparent;margin-right:10px;display:inline-block}
        @media (max-width:767px){
          .stage-card{flex-direction:column;align-items:stretch;gap:16px}
          .stage-card > div{flex:none!important}
          .timer{font-size:72px;line-height:.95}
          .stages{grid-template-columns:1fr;flex:none}
          .stage{padding:14px 16px;border-radius:18px;gap:6px}
          .live-card{background:transparent!important;padding:0!important}
          .live-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
          .live-tile{background:var(--panel);border-radius:16px;padding:14px}
          .live-tile .dsp{font-size:26px!important}
          .live-tile svg{display:none}
        }
      `}</style>
    </Page>
  );
}

const pop = {
  initial: { opacity: 0, scale: 0.92 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.92 },
  transition: { duration: 0.22, ease: EASE },
};

const panel = {
  initial: { opacity: 0, y: 20, scale: 0.985 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -14, scale: 0.985 },
  transition: { duration: 0.45, ease: EASE },
};

function Swap({ k, children, as = "span", ...rest }: { k: string; children: React.ReactNode; as?: "span" | "h1"; className?: string; style?: MotionStyle }) {
  const C = (as === "h1" ? motion.h1 : motion.span) as typeof motion.span;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <C key={k} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3, ease: EASE }} {...rest}>
        {children}
      </C>
    </AnimatePresence>
  );
}

/** Hitung mundur mm:ss: setiap digit yang berubah bergulir ke atas. */
function Timer({ sec }: { sec: number }) {
  const chars = mmss(sec).split("");
  return (
    <span className="dsp timer" aria-label={`Sisa ${mmss(sec)}`}>
      {chars.map((c, i) => (
        <span key={i} style={{ display: "inline-grid", overflow: "hidden", minWidth: c === ":" ? undefined : "0.62em", justifyItems: "center" }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={c} initial={{ y: "70%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-70%", opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
              {c}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

function PulseDot() {
  return (
    <span style={{ position: "relative", width: 8, height: 8, display: "inline-block" }}>
      <motion.span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "currentColor" }} animate={{ scale: [1, 2.4], opacity: [0.6, 0] }} transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }} />
      <span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "currentColor" }} />
    </span>
  );
}

function Spinner() {
  return <motion.span className="spin" animate={{ rotate: 360 }} transition={{ duration: 0.8, repeat: Infinity, ease: "linear" }} />;
}
