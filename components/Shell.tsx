"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useDevice, useNow } from "@/lib/hooks";
import { clock } from "@/lib/format";
import { DEVICE_ID, isConfigured } from "@/lib/supabase";
import Notifier from "./Notifier";
import { EASE, SPRING } from "./Motion";
import { IconChip, IconClock, IconHome, IconList, IconTimer } from "./Icons";

const LINKS = [
  { href: "/", label: "Ringkasan", Icon: IconHome },
  { href: "/pengukuran", label: "Pengukuran", Icon: IconTimer },
  { href: "/riwayat", label: "Riwayat", Icon: IconList },
  { href: "/perangkat", label: "Perangkat", Icon: IconChip },
];

function StatusDot({ online, light }: { online: boolean; light?: boolean }) {
  const color = online ? (light ? "var(--peri)" : "#7EE0A6") : "var(--red)";
  return (
    <span style={{ position: "relative", width: 8, height: 8, flex: "none" }}>
      {online && (
        <motion.span
          style={{ position: "absolute", inset: 0, borderRadius: "50%", background: color }}
          animate={{ scale: [1, 2.6], opacity: [0.55, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
        />
      )}
      <motion.span
        style={{ position: "absolute", inset: 0, borderRadius: "50%" }}
        animate={{ backgroundColor: color }}
        transition={{ duration: 0.4 }}
      />
    </span>
  );
}

function SwapText({ text }: { text: string }) {
  return (
    <span style={{ display: "inline-grid", overflow: "hidden" }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={text}
          initial={{ y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-100%", opacity: 0 }}
          transition={{ duration: 0.35, ease: EASE }}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { online } = useDevice();
  const now = useNow(10_000);
  const isOn = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <MotionConfig reducedMotion="user">
      <div className="page">
        <div className="wrap">
          <motion.header className="hdr" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
            <Link href="/" className="dsp logo">MOOSE</Link>
            <nav aria-label="Navigasi utama" className="nav">
              {LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={isOn(l.href) ? "on" : ""} aria-current={isOn(l.href) ? "page" : undefined}>
                  {l.label}
                  {isOn(l.href) && <motion.span layoutId="nav-underline" className="nav-underline" transition={SPRING} />}
                </Link>
              ))}
            </nav>
            <div className="pills">
              <span className="pill dark" role="status">
                <StatusDot online={online} />
                {DEVICE_ID} · <SwapText text={online ? "Terhubung" : "Terputus"} />
              </span>
              <span className="pill light" suppressHydrationWarning>
                <IconClock />
                <SwapText text={`${clock(now)} WIB`} />
              </span>
            </div>
          </motion.header>

          <header className="mhdr">
            <Link href="/" className="dsp logo">MOOSE</Link>
            <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)" }}>
              <StatusDot online={online} light />
              {DEVICE_ID} <SwapText text={online ? "terhubung" : "terputus"} />
            </span>
          </header>

          {!isConfigured ? (
            <div className="notice">
              <b>Supabase belum dikonfigurasi.</b> Salin <code>.env.example</code> menjadi <code>.env.local</code>, isi{" "}
              <code>NEXT_PUBLIC_SUPABASE_URL</code> dan <code>NEXT_PUBLIC_SUPABASE_KEY</code>, lalu jalankan ulang server.
            </div>
          ) : (
            <>
              {children}
              <Notifier />
            </>
          )}
        </div>

        <nav aria-label="Navigasi utama" className="tabbar">
          {LINKS.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className={isOn(href) ? "on" : ""} aria-current={isOn(href) ? "page" : undefined}>
              {isOn(href) && <motion.span layoutId="tab-pill" className="tab-pill" transition={SPRING} />}
              <motion.span style={{ position: "relative", display: "flex" }} animate={{ y: isOn(href) ? -2 : 0, scale: isOn(href) ? 1.08 : 1 }} transition={SPRING}>
                <Icon />
              </motion.span>
              <span style={{ position: "relative" }}>{label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </MotionConfig>
  );
}
