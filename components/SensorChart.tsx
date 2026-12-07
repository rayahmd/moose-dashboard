"use client";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SENSORS } from "@/lib/sensors";
import { clock, num } from "@/lib/format";
import type { Reading } from "@/lib/types";

export default function SensorChart({ data, height = 250, keys }: { data: Reading[]; height?: number; keys?: string[] }) {
  const rows = data.map((r) => ({ ...r, t: new Date(r.created_at).getTime() }));
  const sensors = keys ? SENSORS.filter((s) => keys.includes(s.key)) : SENSORS;
  const ticks = timeTicks(rows.length ? rows[0].t : 0, rows.length ? rows[rows.length - 1].t : 0);
  return (
    <div style={{ width: "100%", height }} role="img" aria-label="Grafik rasio Rs/R0 enam sensor">
      <ResponsiveContainer>
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <CartesianGrid stroke="#454899" vertical={false} />
          <XAxis
            dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={ticks}
            tickFormatter={(t) => clock(new Date(t))} stroke="#6D72C4" tick={{ fill: "#C7CEF2", fontSize: 12 }}
            tickLine={false} minTickGap={24}
          />
          <YAxis stroke="#6D72C4" tick={{ fill: "#C7CEF2", fontSize: 12 }} tickLine={false} axisLine={false}
            domain={[(min: number) => Math.max(0, Math.floor((min - 0.03) * 20) / 20), (max: number) => Math.min(1.2, Math.ceil((max + 0.02) * 20) / 20)]}
            tickCount={5} allowDecimals tickFormatter={(v) => num(v, 2)} />
          <Tooltip
            contentStyle={{ background: "#1C2470", border: "1.5px solid #6D72C4", borderRadius: 12, color: "#F4EFD9", fontSize: 13 }}
            labelFormatter={(t) => `${clock(new Date(t as number))} WIB`}
            formatter={(v: number, name: string) => [num(v, 2), SENSORS.find((s) => s.key === name)?.name ?? name]}
          />
          {sensors.map((s) => (
            <Line key={s.key} type="monotone" dataKey={s.key} stroke={s.color} strokeWidth={s.width}
              strokeDasharray={s.dash} strokeLinecap="round" dot={false} isAnimationActive={false} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Tick waktu yang dibulatkan ke menit/jam agar label tidak berulang. */
function timeTicks(a: number, b: number): number[] {
  const span = b - a;
  if (span <= 0) return [];
  const steps = [60e3, 120e3, 300e3, 600e3, 900e3, 1800e3, 3600e3, 7200e3, 10800e3, 21600e3];
  const step = steps.find((s) => span / s <= 7) ?? 21600e3;
  const tzOffset = 7 * 3600e3; // WIB
  const out: number[] = [];
  for (let t = Math.ceil((a + tzOffset) / step) * step - tzOffset; t <= b; t += step) out.push(t);
  return out;
}

export function ChartLegend() {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", fontSize: 13, fontWeight: 700, color: "var(--soft)" }}>
      {SENSORS.map((s) => (
        <span key={s.key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {s.dash ? (
            <i style={{ width: 18, height: 0, borderTop: `3px ${s.dash.startsWith("2") ? "dotted" : "dashed"} ${s.color}` }} />
          ) : (
            <i style={{ width: 18, height: 4, background: s.color, borderRadius: 2 }} />
          )}
          {s.name}
        </span>
      ))}
    </div>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <svg width="100%" height="34" aria-hidden="true" />;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 0.05;
  const pts = values.map((v, i) => `${2 + (i / (values.length - 1)) * 126},${4 + (1 - (v - min) / span) * 26}`).join(" ");
  return (
    <svg width="100%" height="34" viewBox="0 0 130 34" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="#AFC0EC" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
