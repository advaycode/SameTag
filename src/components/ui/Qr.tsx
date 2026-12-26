"use client";

import { create } from "qrcode";
import { useMemo } from "react";

import styles from "./ui.module.css";

/** A link to scan. Drawn here, so it is never sent to anybody to be turned into a picture. */
export function Qr({ link, label }: { link: string; label: string }) {
  const { path, size } = useMemo(() => {
    const { modules } = create(link, { errorCorrectionLevel: "M" });
    let d = "";
    for (let y = 0; y < modules.size; y += 1) {
      for (let x = 0; x < modules.size; x += 1) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
    return { path: d, size: modules.size };
  }, [link]);
  return (
    <svg className={styles.qr} viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#15171a" />
    </svg>
  );
}
