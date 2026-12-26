"use client";

import { useEffect, useState } from "react";

/** Milliseconds on this page's clock, moving while something is being made. */
export function useNow(moving: boolean, every = 200): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!moving) return;
    const tick = () => setNow(performance.now());
    const timer = setInterval(tick, every);
    return () => clearInterval(timer);
  }, [moving, every]);
  return now;
}
