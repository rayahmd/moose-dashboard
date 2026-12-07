"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { EASE } from "./Motion";

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3200);
    return () => clearTimeout(t);
  }, [msg]);
  const show = useCallback((text: string) => setMsg({ text, id: Date.now() }), []);
  const node = (
    <AnimatePresence>
      {msg && (
        <motion.div
          key={msg.id}
          className="toast"
          role="status"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.35, ease: EASE }}
        >
          {msg.text}
        </motion.div>
      )}
    </AnimatePresence>
  );
  return { show, node };
}
