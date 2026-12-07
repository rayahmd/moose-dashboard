"use client";
import { useId } from "react";
import { Drift } from "./Motion";

type Variant = "hero" | "foot" | "card";

const SHAPES: Record<Variant, { w: number; h: number; d: string[] }> = {
  hero: {
    w: 300, h: 260,
    d: [
      "M18 30c40-32 112-8 110 32s-52 70-96 56S-20 60 18 30z",
      "M196 18c28-18 80-4 80 30s-36 48-70 40-40-50-10-70z",
      "M150 160c34-22 102 2 94 40s-54 54-92 42-40-60-2-82z",
      "M8 190c20-12 54 0 52 22s-32 32-52 24-20-34 0-46z",
      "M262 120c10-6 28 0 26 12s-16 16-26 12-10-18 0-24z",
    ],
  },
  foot: {
    w: 260, h: 160,
    d: [
      "M10 24c34-24 92-4 90 26s-42 56-78 46S-18 48 10 24z",
      "M160 80c24-14 70 0 68 26s-36 40-66 32-30-44-2-58z",
      "M140 6c12-8 32 0 30 12s-18 18-30 12-12-16 0-24z",
    ],
  },
  card: {
    w: 240, h: 140,
    d: [
      "M12 20c30-22 84-4 82 24s-38 50-70 42S-14 42 12 20z",
      "M150 60c22-12 62 0 60 22s-32 36-58 28-26-38-2-50z",
    ],
  },
};

/** Motif corak sapi: bercak navy di atas periwinkle. */
export function CowPattern({ variant = "card", drift = 0 }: { variant?: Variant; drift?: number }) {
  const id = useId().replace(/:/g, "");
  const s = SHAPES[variant];
  const svg = (
    <svg aria-hidden="true" width="100%" height="100%">
      <defs>
        <pattern id={`cow${id}`} width={s.w} height={s.h} patternUnits="userSpaceOnUse">
          <g fill="#1C2470">{s.d.map((d) => <path key={d} d={d} />)}</g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#cow${id})`} />
    </svg>
  );
  return drift ? <Drift tile={s.w} duration={drift}>{svg}</Drift> : svg;
}

export function CowFooter() {
  return (
    <footer aria-hidden="true" className="cow footer-cow">
      <CowPattern variant="foot" drift={70} />
    </footer>
  );
}
