"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AnimatePresence, motion, type MotionStyle } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { CowFooter, CowPattern } from "@/components/Cow";
import { AnimatedNumber, Bar, EASE, item, list, listItem, Page, SPRING } from "@/components/Motion";
import SensorChart, { ChartLegend } from "@/components/SensorChart";
import { downsample, useDevice, useMeasurementState, useReadings } from "@/lib/hooks";
import { explanation, headline, trendNote } from "@/lib/insight";
import { SENSORS } from "@/lib/sensors";
import { isPartialMeasurement, isTestMeasurement, measurementSampleName } from "@/lib/measurement";
import { useSettings } from "@/lib/settings";
import { clock, dateTime, relativeDay, STATUS_LABEL, statusFromScore, storageLower } from "@/lib/format";
import type { Status } from "@/lib/types";

const MilkModel = dynamic(() => import("@/components/MilkModel"), { ssr: false });

const MILK_TAG: Record<Status | "none", { label: string; color: string }> = {
  layak: { label: "Susu segar", color: "var(--panel)" },
  perhatian: { label: "Mulai asam", color: "#7A4E00" },
  tidak_layak: { label: "Basi", color: "#962129" },
  none: { label: "Belum diukur", color: "var(--ink2)" },
};

/** Panggung model 3D gelas susu di atas motif sapi. */
function MilkStage({ status, bottom = 0, compact = false }: { status: Status | null; bottom?: number; compact?: boolean }) {
  const tag = MILK_TAG[status ?? "none"];
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: 0, bottom }}>
      <div aria-hidden="true" style={{ position: "absolute", left: "50%", top: "52%", width: compact ? 200 : 320, height: compact ? 200 : 320, transform: "translate(-50%, -50%)", borderRadius: "50%", background: "radial-gradient(circle, rgba(244,239,217,.95) 0%, rgba(244,239,217,.55) 45%, rgba(244,239,217,0) 70%)" }} />
      <motion.div style={{ position: "absolute", inset: 0 }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.8, ease: EASE, delay: 0.3 }}>
        <MilkModel status={status} />
      </motion.div>
      <div style={{ position: "absolute", left: compact ? 14 : 20, top: compact ? 14 : 20, display: "flex", gap: 8, alignItems: "center", pointerEvents: "none" }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={tag.label} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.3, ease: EASE }}
            style={{ background: "var(--cream)", color: tag.color, padding: compact ? "5px 10px" : "7px 14px", borderRadius: 999, fontSize: compact ? 12 : 13, fontWeight: 800, boxShadow: "0 8px 20px -12px rgba(16,18,70,.7)" }}>
            {tag.label}
          </motion.span>
        </AnimatePresence>
      </div>
      {!compact && (
        <span style={{ position: "absolute", right: 20, top: 24, fontSize: 12, fontWeight: 700, color: "var(--navy)", background: "rgba(244,239,217,.75)", padding: "4px 10px", borderRadius: 999, pointerEvents: "none" }}>
          Seret untuk memutar
        </span>
      )}
    </div>
  );
}

const RANGES = [
  { label: "10 menit", sec: 600 },
  { label: "1 jam", sec: 3600 },
  { label: "24 jam", sec: 86400 },
];

/** Teks yang berganti dengan transisi silang. */
function Fade({ k, children, as = "span", ...rest }: { k: string; children: React.ReactNode; as?: "span" | "h1" | "p"; className?: string; style?: MotionStyle }) {
  const C = motion[as] as typeof motion.span;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <C key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3, ease: EASE }} {...rest}>
        {children}
      </C>
    </AnimatePresence>
  );
}

export default function Ringkasan() {
  const settings = useSettings();
  const [range, setRange] = useState(600);
  const { readings, latest } = useReadings(range);
  const { lastDone, active, recent } = useMeasurementState();
  const { device } = useDevice();

  const measured = lastDone ? statusFromScore(lastDone.score, settings.thresholds) ?? lastDone.status : null;
  // Pratinjau tampilan: /?susu=layak | perhatian | tidak_layak
  const [preview, setPreview] = useState<Status | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("susu");
    if (q === "layak" || q === "perhatian" || q === "tidak_layak") setPreview(q);
  }, []);
  const status = measured;
  const milkStatus = preview ?? status;
  const score = lastDone?.score ?? null;
  const chartData = useMemo(() => downsample(readings, 360), [readings]);
  const note = useMemo(() => trendNote(readings), [readings]);
  const { layak, perhatian } = settings.thresholds;

  const kicker = lastDone
    ? `Pengukuran terakhir · Sampel: ${measurementSampleName(lastDone.sample_name)} · Penyimpanan: ${storageLower(lastDone.storage)}`
    : "Belum ada pengukuran";

  const env = [
    { label: "Suhu ruang sensor", short: "Suhu", val: latest?.temperature ?? null, digits: 1, suffix: "°" },
    { label: "Kelembapan", short: "Kelembapan", val: latest?.humidity != null ? Math.round(latest.humidity) : null, digits: 0, suffix: "%" },
    { label: "pH", short: "pH", val: latest?.ph ?? null, digits: 1, suffix: "" },
  ];

  const heater = device?.heater_hours;

  return (
    <Page>
      {/* Hero — desktop */}
      {isTestMeasurement(active) || isTestMeasurement(lastDone) ? <div role="status" style={{ padding: "10px 14px", borderRadius: 12, color: "#5B3500", background: "#FFE3A8", fontWeight: 800 }}>MODE TES · {active && isTestMeasurement(active) ? "Pengukuran berjalan" : "Hasil terakhir bukan pengukuran susu"}</div> : null}
      {isPartialMeasurement(lastDone) && <div role="status" style={{ padding: "10px 14px", borderRadius: 12, color: "#5B3500", background: "#FFE3A8", fontWeight: 800 }}>DATA PARSIAL · Indeks hanya memakai sensor yang terbaca.</div>}
      <section className="row only-d">
        <motion.div variants={item} style={{ flex: "1 1 420px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 24, padding: "8px 0" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Fade k={kicker} className="kicker">{kicker}</Fade>
            <Fade k={headline(status)} as="h1" className="dsp" style={{ margin: 0, fontSize: "clamp(44px, 5vw, 68px)", lineHeight: 1.05 }}>{headline(status)}</Fade>
            <Fade k={`${status}-${lastDone?.id}`} as="p" style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: "var(--soft)", maxWidth: 470 }}>
              {explanation(status, lastDone?.shelf_life_hours ?? null)}
            </Fade>
          </div>
          <div style={{ display: "flex", alignItems: "end", gap: 18, flexWrap: "wrap" }}>
            <span className="dsp" style={{ fontSize: "clamp(96px, 12vw, 168px)", lineHeight: 0.85, color: "var(--peri)" }}>
              <AnimatedNumber value={score} />
            </span>
            <ScoreScale score={score} layak={layak} perhatian={perhatian} />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <Link href="/pengukuran" className="btn cream">{active ? "Lihat Pengukuran Berjalan" : "Mulai Pengukuran"}</Link>
            <Link href="/riwayat" className="btn ghost">Lihat Riwayat</Link>
          </div>
        </motion.div>
        <motion.div
          className="cow" style={{ flex: "1 1 440px", minHeight: 520, borderRadius: 28 }}
          initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
        >
          <CowPattern variant="hero" drift={90} />
          <MilkStage status={milkStatus} bottom={118} />
          <motion.div
            initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.35 }}
            style={{ position: "absolute", left: 20, right: 20, bottom: 20, background: "var(--cream)", color: "var(--navy)", borderRadius: 20, padding: "18px 20px", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, boxShadow: "0 18px 40px -24px rgba(16,18,70,.7)" }}
          >
            {env.map((e) => (
              <div key={e.label}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink2)" }}>{e.label}</div>
                <div className="dsp" style={{ fontSize: 26 }}><AnimatedNumber value={e.val} digits={e.digits} suffix={e.suffix} /></div>
              </div>
            ))}
          </motion.div>
        </motion.div>
      </section>

      {/* Hero — mobile */}
      <motion.section variants={item} className="only-m" style={{ flexDirection: "column", borderRadius: 24, overflow: "hidden", background: "var(--peri)", color: "var(--navy)" }}>
        <div className="cow" style={{ height: 230 }}>
          <CowPattern variant="card" drift={60} />
          <MilkStage status={milkStatus} compact />
        </div>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--panel)" }}>
            {lastDone ? `${lastDone.sample_name ?? "–"} · ${lastDone.storage ?? "–"} · ${clock(lastDone.finished_at ?? lastDone.started_at)} WIB` : "Belum ada pengukuran"}
          </span>
          <Fade k={headline(status)} as="h1" className="dsp" style={{ margin: 0, fontSize: 30, lineHeight: 1.1 }}>{headline(status)}</Fade>
          <div style={{ display: "flex", alignItems: "end", gap: 14 }}>
            <span className="dsp" style={{ fontSize: 76, lineHeight: 0.85 }}><AnimatedNumber value={score} /></span>
            <ScoreScale score={score} layak={layak} perhatian={perhatian} compact />
          </div>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>{explanation(status, lastDone?.shelf_life_hours ?? null, true)}</p>
        </div>
      </motion.section>
      <motion.div variants={item} className="only-m-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        {env.map((e) => (
          <div key={e.label} style={{ background: "var(--panel)", borderRadius: 16, padding: 12 }}>
            <div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 700 }}>{e.short}</div>
            <div className="dsp" style={{ fontSize: 20 }}><AnimatedNumber value={e.val} digits={e.digits} suffix={e.suffix} /></div>
          </div>
        ))}
      </motion.div>
      <motion.div variants={item} className="only-m" style={{ flexDirection: "column", gap: 10 }}>
        <Link href="/pengukuran" className="btn cream" style={{ minHeight: 54, borderRadius: 16 }}>{active ? "Lihat Pengukuran Berjalan" : "Mulai Pengukuran"}</Link>
      </motion.div>

      <div className="row">
        <motion.section variants={item} aria-labelledby="sensor-h" className="card cream" style={{ flex: "1 1 460px", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
            <h2 id="sensor-h" className="dsp">Pembacaan Sensor Gas</h2>
            <span className="sub only-d">Rasio Rs/R0. Nilai lebih rendah menunjukkan konsentrasi gas lebih tinggi.</span>
          </div>
          <motion.div variants={list}>
            {SENSORS.map((s) => {
              const v = latest?.[s.key] ?? null;
              return (
                <motion.div variants={listItem} key={s.key} className="sensor-row">
                  <span className="dsp only-d" style={{ fontSize: 16, color: "var(--line)" }}>{s.no}</span>
                  <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 16 }}>{s.name}</b>
                    <span style={{ fontSize: 13, color: "var(--ink2)" }}>{s.gas}</span>
                  </div>
                  <Bar pct={v === null ? 0 : v * 100} />
                  <span className="dsp" style={{ fontSize: 18, textAlign: "right" }}><AnimatedNumber value={v} digits={2} /></span>
                </motion.div>
              );
            })}
          </motion.div>
          <Fade k={note} as="p" className="only-d" style={{ margin: "8px 0 0", fontSize: 13, color: "var(--ink2)" }}>{note}</Fade>
          <style>{`
            .sensor-row{display:grid;grid-template-columns:28px minmax(0,1.3fr) minmax(0,1.6fr) 52px;align-items:center;gap:14px;padding:12px 0;border-top:1.5px solid var(--sand)}
            @media (max-width:767px){.sensor-row{grid-template-columns:minmax(0,1fr) 90px 40px;gap:10px;padding:10px 0}.sensor-row b{font-size:14px!important}.sensor-row .bar{height:8px}.sensor-row .dsp{font-size:15px!important}}
          `}</style>
        </motion.section>

        <motion.section variants={item} aria-labelledby="chart-h" className="card dark" style={{ flex: "1 1 520px", gap: 16 }}>
          <div className="cardhead">
            <h2 id="chart-h" className="dsp"><span className="only-d" style={{ display: "inline" }}>Grafik Pembacaan Real-time</span><span className="only-m" style={{ display: "inline" }}>Grafik {RANGES.find((r) => r.sec === range)?.label}</span></h2>
            <div role="group" aria-label="Rentang waktu" className="seg">
              {RANGES.map((r) => (
                <button key={r.sec} type="button" className={range === r.sec ? "on" : ""} aria-pressed={range === r.sec} onClick={() => setRange(r.sec)}>
                  {range === r.sec && <motion.span layoutId="range-pill" className="seg-pill" transition={SPRING} />}
                  <span style={{ position: "relative" }}>{r.label}</span>
                </button>
              ))}
            </div>
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={range} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              {chartData.length ? <SensorChart data={chartData} /> : <div className="empty" style={{ color: "var(--muted)", height: 250, display: "flex", alignItems: "center" }}>Belum ada pembacaan dalam rentang ini.</div>}
            </motion.div>
          </AnimatePresence>
          <ChartLegend />
          <span className="only-m" style={{ fontSize: 12, color: "var(--muted)" }}>{note}</span>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, borderTop: "1.5px solid var(--grid)", paddingTop: 16 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <b style={{ fontSize: 15 }}>Pemanas Sensor</b>
              <span style={{ fontSize: 13, color: "var(--muted)" }}>
                {heater == null ? "Belum ada data dari perangkat" : heater >= 48 ? `Stabil selama ${Math.round(heater)} jam` : `Pemanasan awal · ${Math.round(heater)} dari 48 jam`}
              </span>
            </div>
            <span style={{ fontSize: 13, color: "var(--muted)", fontWeight: 700 }}>
              {latest ? <>Pembaruan terakhir <Fade k={latest.created_at}>{clock(latest.created_at)} WIB</Fade></> : "Menunggu data…"}
            </span>
          </div>
        </motion.section>
      </div>

      <motion.section variants={item} aria-labelledby="riwayat-h" className="card peri" style={{ gap: 12 }}>
        <div className="cardhead">
          <h2 id="riwayat-h" className="dsp"><span className="only-d" style={{ display: "inline" }}>Riwayat Pengukuran</span><span className="only-m" style={{ display: "inline" }}>Terbaru</span></h2>
          <Link href="/riwayat" style={{ minHeight: 44, display: "flex", alignItems: "center", fontWeight: 800, fontSize: 14, color: "var(--navy)", textUnderlineOffset: 5 }}>Lihat semua riwayat</Link>
        </div>
        {recent.length === 0 ? (
          <div className="empty">Belum ada pengukuran yang selesai.</div>
        ) : (
          <>
            <div className="tbl-wrap only-d" style={{ display: "block" }}>
              <table className="tbl" style={{ minWidth: 600 }}>
                <thead><tr><th>Waktu</th><th>Sampel</th><th>Penyimpanan</th><th>Skor</th><th>Hasil</th></tr></thead>
                <tbody>
                  <AnimatePresence initial={false}>
                    {recent.map((m, i) => {
                      const st = statusFromScore(m.score, settings.thresholds) ?? m.status;
                      return (
                        <motion.tr key={m.id} layout
                          initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0, transition: { delay: 0.25 + i * 0.05, duration: 0.4, ease: EASE } }}
                          exit={{ opacity: 0 }}>
                          <td style={{ fontWeight: 700 }}>{dateTime(m.finished_at ?? m.started_at)}</td>
                          <td>{measurementSampleName(m.sample_name)}{isTestMeasurement(m) && <strong style={{ display: "block", color: "#8A4B08", fontSize: 11 }}>MODE TES</strong>}{isPartialMeasurement(m) && <strong style={{ display: "block", color: "#8A4B08", fontSize: 11 }}>DATA PARSIAL</strong>}</td>
                          <td>{m.storage}</td>
                          <td className="dsp" style={{ fontSize: 18 }}>{m.score ?? "–"}</td>
                          <td style={{ fontWeight: 800 }} className={st && st !== "layak" ? `st-${st}` : ""}>{st ? STATUS_LABEL[st] : "–"}</td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>
            <div className="only-m" style={{ flexDirection: "column" }}>
              {recent.slice(0, 3).map((m) => {
                const st = statusFromScore(m.score, settings.thresholds) ?? m.status;
                return (
                  <motion.div key={m.id} layout style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderTop: "1.5px solid var(--peri-line)" }}>
                    <div style={{ display: "flex", flexDirection: "column" }}>
                      <b style={{ fontSize: 14 }}>{measurementSampleName(m.sample_name)}{isTestMeasurement(m) && <small style={{ display: "block", color: "#8A4B08" }}>MODE TES</small>}{isPartialMeasurement(m) && <small style={{ display: "block", color: "#8A4B08" }}>DATA PARSIAL</small>}</b>
                      <span style={{ fontSize: 12, fontWeight: st === "layak" ? 400 : 700 }} className={st && st !== "layak" ? `st-${st}` : ""}>
                        {relativeDay(m.finished_at ?? m.started_at)} · {st ? STATUS_LABEL[st] : "–"}
                      </span>
                    </div>
                    <span className="dsp" style={{ fontSize: 22 }}>{m.score ?? "–"}</span>
                  </motion.div>
                );
              })}
            </div>
          </>
        )}
      </motion.section>

      <motion.div variants={item}><CowFooter /></motion.div>
    </Page>
  );
}

function ScoreScale({ score, layak, perhatian, compact }: { score: number | null; layak: number; perhatian: number; compact?: boolean }) {
  const left = score === null ? null : Math.max(0, Math.min(100, score));
  const bg = compact
    ? `linear-gradient(90deg, #C9474F 0 ${perhatian}%, #E9C46A ${perhatian}% ${layak}%, #F4EFD9 ${layak}% 100%)`
    : `linear-gradient(90deg, #C9474F 0 ${perhatian}%, #E9C46A ${perhatian}% ${layak}%, #AFC0EC ${layak}% 100%)`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 6 : 10, paddingBottom: compact ? 6 : 10, minWidth: compact ? 0 : 200, flex: 1 }}>
      <span style={{ fontSize: compact ? 12 : 14, fontWeight: 700 }}>Indeks kesegaran ({compact ? "0–100" : "skala 0–100"})</span>
      <motion.div
        style={{ position: "relative", height: compact ? 10 : 14, borderRadius: 7, background: bg, transformOrigin: "left" }}
        initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: EASE, delay: 0.2 }}
      >
        {left !== null && (
          <motion.span
            style={{ position: "absolute", top: compact ? -5 : -6, width: 4, height: compact ? 20 : 26, borderRadius: 2, background: compact ? "#1C2470" : "#F4EFD9", x: -2 }}
            initial={{ left: "0%" }} animate={{ left: `${left}%` }}
            transition={{ type: "spring", stiffness: 90, damping: 16, delay: 0.5 }}
          />
        )}
      </motion.div>
      {!compact && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
          <span>Tidak layak</span><span>Perlu perhatian</span><span>Layak</span>
        </div>
      )}
    </div>
  );
}
