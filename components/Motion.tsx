"use client";
import { animate, motion, useMotionValue, useReducedMotion, useTransform, type Variants } from "framer-motion";
import { useEffect, useRef } from "react";

export const EASE = [0.22, 1, 0.36, 1] as const;
export const SPRING = { type: "spring", stiffness: 260, damping: 30, mass: 0.8 } as const;

/** Kontainer halaman: anak-anak dengan `variants={item}` muncul berurutan. */
export const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.04 } },
};

export const item: Variants = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
};

export const list: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045 } },
};

export const listItem: Variants = {
  hidden: { opacity: 0, x: -10 },
  show: { opacity: 1, x: 0, transition: { duration: 0.4, ease: EASE } },
};

export function Page({ children }: { children: React.ReactNode }) {
  return (
    <motion.div className="stack" variants={container} initial="hidden" animate="show">
      {children}
    </motion.div>
  );
}

/** Angka yang bergulir halus ke nilai baru (format Indonesia). */
export function AnimatedNumber({ value, digits = 0, suffix = "", fallback = "–" }: { value: number | null | undefined; digits?: number; suffix?: string; fallback?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) =>
    v.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + suffix,
  );
  const first = useRef(true);

  useEffect(() => {
    if (value === null || value === undefined) return;
    if (reduce) { mv.set(value); return; }
    const from = first.current ? 0 : mv.get();
    const dur = first.current ? 1.1 : 0.7;
    first.current = false;
    mv.set(from);
    const c = animate(mv, value, { duration: dur, ease: EASE });
    return () => c.stop();
  }, [value, mv, reduce]);

  if (value === null || value === undefined) return <span>{fallback}</span>;
  return <motion.span>{text}</motion.span>;
}

/** Bilah progres dengan lebar beranimasi pegas. */
export function Bar({ pct, className = "bar", fill, height }: { pct: number; className?: string; fill?: string; height?: number }) {
  return (
    <div className={className} style={height ? { height } : undefined}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        transition={{ ...SPRING, stiffness: 120, damping: 22 }}
        style={fill ? { background: fill } : undefined}
      />
    </div>
  );
}

/** Pola sapi yang bergeser sangat pelan, berulang mulus selebar satu ubin pola. */
export function Drift({ tile, duration = 60, children }: { tile: number; duration?: number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      aria-hidden="true"
      style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: `calc(100% + ${tile}px)` }}
      animate={reduce ? undefined : { x: [0, -tile] }}
      transition={{ duration, ease: "linear", repeat: Infinity }}
    >
      {children}
    </motion.div>
  );
}
