"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatedNumber, Bar, EASE, item, list, listItem, Page, SPRING } from "@/components/Motion";
import { CowPattern } from "@/components/Cow";
import { IconSearch } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { averageFingerprint, fingerprintNote, type Fingerprint } from "@/lib/insight";
import { SENSORS } from "@/lib/sensors";
import { isPartialMeasurement, isTestMeasurement, measurementSampleName } from "@/lib/measurement";
import { useSettings, type Thresholds } from "@/lib/settings";
import { dateTime, num, STATUS_LABEL, statusFromScore } from "@/lib/format";
import { DEVICE_ID, supabase } from "@/lib/supabase";
import type { Measurement, Reading, Status } from "@/lib/types";

const PER_PAGE = 8;
type Filter = "all" | Status;
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: "layak", label: "Layak" },
  { key: "perhatian", label: "Perlu perhatian" },
  { key: "tidak_layak", label: "Tidak layak" },
];

const pad = (id: number) => `#${String(id).padStart(4, "0")}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilter(q: any, f: Filter, t: Thresholds) {
  if (f === "layak") return q.gte("score", t.layak);
  if (f === "perhatian") return q.gte("score", t.perhatian).lt("score", t.layak);
  if (f === "tidak_layak") return q.lt("score", t.perhatian);
  return q;
}

export default function Riwayat() {
  const settings = useSettings();
  const t = settings.thresholds;
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Measurement[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ all: 0, layak: 0, perhatian: 0, tidak_layak: 0 });
  const [selected, setSelected] = useState<Measurement | null>(null);
  const [tick, setTick] = useState(0);

  // debounce pencarian
  useEffect(() => {
    const h = setTimeout(() => { setQuery(search.trim()); setPage(0); }, 300);
    return () => clearTimeout(h);
  }, [search]);

  // realtime: muat ulang saat ada perubahan pengukuran
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`riwayat-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "measurements", filter: `device_id=eq.${DEVICE_ID}` }, () => setTick((x) => x + 1))
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, []);

  const base = useCallback(
    (head = false) =>
      supabase().from("measurements").select("*", head ? { count: "exact", head: true } : { count: "exact" })
        .eq("device_id", DEVICE_ID).eq("phase", "done"),
    [],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const [all, a, b, c] = await Promise.all([
        base(true),
        base(true).gte("score", t.layak),
        base(true).gte("score", t.perhatian).lt("score", t.layak),
        base(true).lt("score", t.perhatian),
      ]);
      if (alive) setCounts({ all: all.count ?? 0, layak: a.count ?? 0, perhatian: b.count ?? 0, tidak_layak: c.count ?? 0 });
    })();
    return () => { alive = false; };
  }, [base, t.layak, t.perhatian, tick]);

  useEffect(() => {
    let alive = true;
    (async () => {
      let q = base();
      if (query) q = q.ilike("sample_name", `%${query}%`);
      q = applyFilter(q, filter, t);
      const { data, count } = await q.order("finished_at", { ascending: false, nullsFirst: false })
        .range(page * PER_PAGE, page * PER_PAGE + PER_PAGE - 1);
      if (!alive) return;
      const list = (data as Measurement[]) ?? [];
      setRows(list);
      setTotal(count ?? 0);
      setSelected((cur) => (cur && list.some((m) => m.id === cur.id) ? cur : list[0] ?? cur ?? null));
    })();
    return () => { alive = false; };
  }, [base, query, filter, page, t, tick]);

  const statusOf = (m: Measurement) => statusFromScore(m.score, t) ?? m.status;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const from = total ? page * PER_PAGE + 1 : 0;
  const to = Math.min(total, (page + 1) * PER_PAGE);

  async function downloadCsv() {
    try {
      const all: Measurement[] = [];
      for (let i = 0; ; i += 1000) {
        const { data, error } = await base().order("finished_at", { ascending: false }).range(i, i + 999);
        if (error) throw error;
        all.push(...((data as Measurement[]) ?? []));
        if (!data || data.length < 1000) break;
      }

      // Rata-rata hanya dari readings yang ditautkan ke masing-masing pengukuran.
      const sensorTotals = new Map<number, Map<(typeof SENSORS)[number]["key"], { sum: number; count: number }>>();
      for (const m of all) sensorTotals.set(m.id, new Map());
      const sb = supabase();
      for (let start = 0; start < all.length; start += 100) {
        const ids = all.slice(start, start + 100).map((m) => m.id);
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await sb.from("readings")
            .select("measurement_id,s1,s2,s3,s4")
            .in("measurement_id", ids)
            .order("created_at", { ascending: true })
            .range(offset, offset + 999);
          if (error) throw error;
          const readings = (data ?? []) as Array<Pick<Reading, "measurement_id" | "s1" | "s2" | "s3" | "s4">>;
          for (const reading of readings) {
            if (reading.measurement_id == null) continue;
            const totals = sensorTotals.get(reading.measurement_id);
            if (!totals) continue;
            for (const sensor of SENSORS) {
              // CSV hanya mengekspor empat sensor yang aktif; SENSORS memakai
              // tipe SensorKey bersama yang juga mencakup s5/s6 lama.
              const value = reading[sensor.key as "s1" | "s2" | "s3" | "s4"];
              if (value == null || !Number.isFinite(value)) continue;
              const current = totals.get(sensor.key) ?? { sum: 0, count: 0 };
              current.sum += value;
              current.count++;
              totals.set(sensor.key, current);
            }
          }
          if (readings.length < 1000) break;
        }
      }

      const head = ["id", "waktu_selesai", "sampel", "kelengkapan_sensor", "jenis_susu", "penyimpanan", "indeks", "status", "perkiraan_layak_jam",
        ...SENSORS.map((sensor) => `${sensor.name}_Rs_R0_rata_rata`)];
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = all.map((m) => {
        const totals = sensorTotals.get(m.id);
        const sensorValues = SENSORS.map((sensor) => {
          const value = totals?.get(sensor.key);
          return value?.count ? Number((value.sum / value.count).toFixed(3)) : null;
        });
        const completeness = isPartialMeasurement(m) ? "Parsial" : m.score == null ? "Tidak tersedia" : "Lengkap";
        return [m.id, m.finished_at, measurementSampleName(m.sample_name), completeness, m.milk_type, m.storage, m.score, statusOf(m) ? STATUS_LABEL[statusOf(m)!] : "", m.shelf_life_hours, ...sensorValues].map(esc).join(",");
      });
      const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `moose-riwayat-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast.show(`Gagal mengunduh: ${(e as Error).message}`);
    }
  }

  const stats = [
    { label: "Total pengukuran", val: counts.all, color: undefined, m: false },
    { label: "Layak", val: counts.layak, color: "#AFC0EC", m: true },
    { label: "Perlu perhatian", val: counts.perhatian, color: "#E9C46A", m: true },
    { label: "Tidak layak", val: counts.tidak_layak, color: "#F2A2A8", m: true },
  ];

  return (
    <Page>
      <motion.div variants={item} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "end", gap: 16 }}>
        <h1 className="dsp h1">Riwayat Pengukuran</h1>
        <button type="button" onClick={downloadCsv} className="btn ghost sm">Unduh Data (CSV)</button>
      </motion.div>

      <motion.div variants={list} className="stats">
        {stats.map((s) => (
          <motion.div variants={item} whileHover={{ y: -3 }} key={s.label} className={`stat ${s.m ? "" : "only-d-block"}`}>
            <div className="stat-l">{s.label}</div>
            <div className="dsp stat-v" style={{ color: s.color }}><AnimatedNumber value={s.val} /></div>
          </motion.div>
        ))}
      </motion.div>

      <div className="row" style={{ alignItems: "flex-start" }}>
        <motion.section variants={item} layout="position" aria-label="Daftar pengukuran" className="card cream list-card" style={{ flex: "3 1 560px", padding: 24 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <label className="search">
              <IconSearch />
              <span className="sr">Cari sampel</span>
              <input type="search" placeholder="Cari nama sampel" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <div role="group" aria-label="Filter status" className="chips">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" className={filter === f.key ? "on" : ""} aria-pressed={filter === f.key}
                  onClick={() => { setFilter(f.key); setPage(0); }}>
                  {filter === f.key && <motion.span layoutId="chip-pill" className="chip-pill" transition={SPRING} />}
                  <span style={{ position: "relative" }}>{f.label}</span>
                </button>
              ))}
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="empty">{query || filter !== "all" ? "Tidak ada pengukuran yang cocok." : "Belum ada pengukuran yang selesai."}</div>
          ) : (
            <>
              <div className="tbl-wrap only-d" style={{ display: "block" }}>
                <table className="tbl">
                  <thead><tr><th>Waktu</th><th>Sampel</th><th>Penyimpanan</th><th>Indeks</th><th>Hasil</th></tr></thead>
                  <motion.tbody key={`${page}-${filter}-${query}`} variants={list} initial="hidden" animate="show">
                    {rows.map((m) => {
                      const st = statusOf(m);
                      return (
                        <motion.tr variants={listItem} key={m.id} className={`click ${selected?.id === m.id ? "sel" : ""}`} onClick={() => setSelected(m)}
                          tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setSelected(m)} aria-selected={selected?.id === m.id}>
                          <td style={{ fontWeight: 700, padding: "13px 10px" }}>{dateTime(m.finished_at ?? m.started_at)}</td>
                          <td style={{ padding: "13px 10px" }}>{measurementSampleName(m.sample_name)}{isTestMeasurement(m) && <strong style={{ display: "block", color: "#8A4B08", fontSize: 11 }}>MODE TES</strong>}{isPartialMeasurement(m) && <strong style={{ display: "block", color: "#8A4B08", fontSize: 11 }}>DATA PARSIAL</strong>}</td>
                          <td style={{ padding: "13px 10px" }}>{m.storage}</td>
                          <td className="dsp" style={{ fontSize: 18, padding: "13px 10px" }}>{m.score ?? "–"}</td>
                          <td style={{ fontWeight: 800, padding: "13px 10px" }} className={st ? `st-${st}` : ""}>{st ? STATUS_LABEL[st] : "–"}</td>
                        </motion.tr>
                      );
                    })}
                  </motion.tbody>
                </table>
              </div>
              <motion.div key={`m-${page}-${filter}-${query}`} variants={list} initial="hidden" animate="show" className="only-m" style={{ flexDirection: "column" }}>
                {rows.map((m) => {
                  const st = statusOf(m);
                  return (
                    <motion.button variants={listItem} whileTap={{ scale: 0.98 }} key={m.id} type="button" className="mrow" onClick={() => { setSelected(m); setTimeout(() => document.getElementById("detail-h")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, textAlign: "left" }}>
                        <b style={{ fontSize: 15 }}>{measurementSampleName(m.sample_name)}{isTestMeasurement(m) && <small style={{ display: "block", color: "#8A4B08" }}>MODE TES</small>}{isPartialMeasurement(m) && <small style={{ display: "block", color: "#8A4B08" }}>DATA PARSIAL</small>}</b>
                        <span style={{ fontSize: 12, color: "var(--ink2)" }}>{dateTime(m.finished_at ?? m.started_at)} · {m.storage}</span>
                        <span style={{ fontSize: 12, fontWeight: 800 }} className={st ? `st-${st}` : ""}>{st ? STATUS_LABEL[st] : "–"}</span>
                      </div>
                      <span className="dsp" style={{ fontSize: 26 }}>{m.score ?? "–"}</span>
                    </motion.button>
                  );
                })}
              </motion.div>
            </>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, fontSize: 14, color: "var(--ink2)" }}>
            <span>Menampilkan {from}–{to} dari {total} pengukuran</span>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" aria-label="Halaman sebelumnya" className={`pg ${page > 0 ? "on" : ""}`} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>‹</button>
              <button type="button" aria-label="Halaman berikutnya" className={`pg ${page < pages - 1 ? "on" : ""}`} disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>›</button>
            </div>
          </div>
        </motion.section>

        <AnimatePresence mode="wait" initial={false}>
          {selected && <Detail key={selected.id} m={selected} status={statusOf(selected)} onError={toast.show} />}
        </AnimatePresence>
      </div>
      {toast.node}

      <style>{`
        .fp-bar{background:#CBD6F4;border-radius:5px}
        .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
        .stat{background:var(--panel);border-radius:20px;padding:18px 20px}
        .stat-l{font-size:13px;color:var(--muted);font-weight:700}
        .stat-v{font-size:36px}
        .search{flex:1 1 220px;display:flex;align-items:center;gap:8px;min-height:46px;padding:0 14px;border-radius:12px;border:1.5px solid var(--peri-line);background:#fff}
        .search input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:500 15px inherit;font-family:inherit;color:var(--navy)}
        .pg{width:44px;height:44px;border-radius:12px;border:1.5px solid var(--peri-line);background:transparent;color:var(--navy);font:800 16px sans-serif}
        .pg.on{background:var(--indigo);color:var(--cream);border-color:var(--indigo)}
        .mrow{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;border:none;border-bottom:1.5px solid var(--sand);background:transparent;color:var(--navy);width:100%}
        @media (max-width:767px){
          .stats{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
          .stat{border-radius:16px;padding:12px}
          .stat-l{font-size:11px}
          .stat-v{font-size:24px}
          .only-d-block{display:none}
          .list-card{padding:6px 18px!important}
        }
      `}</style>
    </Page>
  );
}

function Detail({ m, status, onError }: { m: Measurement; status: Status | null; onError: (s: string) => void }) {
  const [fp, setFp] = useState<Fingerprint | null>(null);
  const [temp, setTemp] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    setFp(null);
    supabase().from("readings").select("*").eq("measurement_id", m.id).order("created_at", { ascending: false }).limit(12)
      .then(({ data }) => {
        if (!alive) return;
        const rs = (data as Reading[]) ?? [];
        setFp(rs.length ? averageFingerprint(rs) : null);
        const temps = rs.map((r) => r.temperature).filter((x): x is number => x !== null);
        setTemp(temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null);
      });
    return () => { alive = false; };
  }, [m.id]);

  const storeText = m.storage === "Suhu ruang" ? "suhu ruang" : m.storage ? m.storage.toLowerCase() : "–";
  const note = useMemo(() => {
    if (!fp) return "Data sidik aroma tidak tersedia untuk pengukuran ini.";
    if (isPartialMeasurement(m)) {
      const valid = SENSORS.filter((sensor) => fp[sensor.key] !== null).map((sensor) => sensor.name);
      const missing = SENSORS.filter((sensor) => fp[sensor.key] === null).map((sensor) => sensor.name);
      return `DATA PARSIAL: indeks dihitung dari ${valid.join(", ") || "sensor yang tersedia"}. Pembacaan ${missing.join(", ") || "sensor lainnya"} tidak tersedia.`;
    }
    return fingerprintNote(fp, status);
  }, [fp, status, m]);
  const reMeasure = `/pengukuran?${new URLSearchParams({ sample: m.sample_name ?? "", milk: m.milk_type ?? "", storage: m.storage ?? "" })}`;

  function printReport() {
    const w = window.open("", "_blank", "width=800,height=900");
    if (!w) return onError("Jendela laporan diblokir oleh peramban.");
    const rowsHtml = SENSORS.map((s) => `<tr><td>${s.name}</td><td>${s.gas}</td><td style="text-align:right">${num(fp?.[s.key] ?? null)}</td></tr>`).join("");
    const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan ${pad(m.id)}</title>
      <style>body{font-family:system-ui,sans-serif;color:#1C2470;padding:32px;max-width:720px;margin:auto}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{padding:8px;border-bottom:1px solid #ccc;text-align:left}.score{font-size:64px;font-weight:800}</style></head><body>
      <p>MOOSE · Laporan Pengukuran ${pad(m.id)}</p>
      ${isTestMeasurement(m) ? '<p style="padding:10px;background:#FFE3A8;color:#5B3500;font-weight:800">MODE TES · bukan hasil pengukuran susu</p>' : ""}
      ${isPartialMeasurement(m) ? '<p style="padding:10px;background:#FFE3A8;color:#5B3500;font-weight:800">DATA PARSIAL · indeks memakai sensor yang terbaca saja</p>' : ""}
      <h1>${esc(measurementSampleName(m.sample_name))}</h1>
      <p>${esc(m.milk_type ?? "–")} · ${esc(m.storage ?? "–")} · ${dateTime(m.finished_at ?? m.started_at)} WIB</p>
      <div class="score">${m.score ?? "–"}</div><p><b>${status ? STATUS_LABEL[status] : "–"}</b>${m.shelf_life_hours != null ? ` · perkiraan layak ${num(m.shelf_life_hours, 0)} jam` : ""}</p>
      <table><thead><tr><th>Sensor</th><th>Gas</th><th style="text-align:right">Rs/R0</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <p>${esc(note)}</p></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <motion.section aria-labelledby="detail-h" className="card peri flush" style={{ flex: "2 1 380px" }}
      initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.4, ease: EASE }}>
      <div className="cow" style={{ height: 120 }}>
        <CowPattern variant="card" />
        <span style={{ position: "absolute", left: 24, bottom: 16, background: "var(--cream)", padding: "6px 12px", borderRadius: 10, fontSize: 13, fontWeight: 800 }}
          className={status ? `st-${status}` : ""}>{status ? STATUS_LABEL[status] : "–"}</span>
        {isTestMeasurement(m) && <span style={{ position: "absolute", right: 20, bottom: 16, background: "#FFE3A8", color: "#5B3500", padding: "6px 12px", borderRadius: 10, fontSize: 13, fontWeight: 800 }}>MODE TES</span>}
      </div>
      <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--panel)" }}>Pengukuran {pad(m.id)} · {dateTime(m.finished_at ?? m.started_at)}</span>
            <h2 id="detail-h" className="dsp">{measurementSampleName(m.sample_name)}</h2>
            <span style={{ fontSize: 14 }}>Disimpan pada {storeText}{temp !== null ? ` (${num(temp, 1)} °C)` : ""}{m.milk_type ? ` · ${m.milk_type}` : ""}</span>
          </div>
          <span className="dsp" style={{ fontSize: 56, lineHeight: 0.9 }}><AnimatedNumber value={m.score} /></span>
        </div>
        {isPartialMeasurement(m) && <strong style={{ color: "#5B3500", background: "#FFE3A8", borderRadius: 10, padding: "9px 12px", fontSize: 13 }}>DATA PARSIAL · skor memakai sensor yang tersedia saja</strong>}
        <motion.div variants={list} initial="hidden" animate={fp ? "show" : "hidden"} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <b style={{ fontSize: 14 }}>Sidik aroma (Rs/R0)</b>
          {SENSORS.map((s) => {
            const v = fp?.[s.key] ?? null;
            return (
              <motion.div variants={listItem} key={s.key} style={{ display: "grid", gridTemplateColumns: "76px minmax(0, 1fr) 40px", alignItems: "center", gap: 10, fontSize: 13 }}>
                <span style={{ fontWeight: 700 }}>{s.name}</span>
                <Bar pct={v === null ? 0 : v * 100} className="bar fp-bar" fill="var(--panel)" height={10} />
                <span style={{ textAlign: "right", fontWeight: 800 }}>{num(v)}</span>
              </motion.div>
            );
          })}
        </motion.div>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, background: "var(--cream)", borderRadius: 14, padding: 14 }}>{note}</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="btn indigo" onClick={printReport}>Unduh Laporan (PDF)</button>
          <Link href={reMeasure} className="btn outline-ink">Ukur Ulang Sampel</Link>
        </div>
      </div>
    </motion.section>
  );
}
