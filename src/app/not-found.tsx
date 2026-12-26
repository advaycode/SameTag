import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Nothing here" };

const inset = "clamp(1.25rem, 3.4vw, 3rem)";

/** Next.js sends this page along with every other one, so it has no stylesheet of its own: everybody would load it. */
export default function NotFound() {
  return (
    <main style={{ display: "grid", alignContent: "center", gap: "1.75rem", minHeight: "100dvh", padding: `6rem ${inset} 4rem` }}>
      <Link href="/" style={{ position: "absolute", top: 0, left: 0, padding: `1.25rem ${inset}`, fontSize: "var(--t-2)", fontWeight: 800, fontStretch: "120%", lineHeight: 1, textDecoration: "none" }}>
        SameTag
      </Link>
      <h1 style={{ maxWidth: "12ch", fontSize: "var(--t-1)", fontWeight: 800, fontStretch: "116%", lineHeight: 1, letterSpacing: "-0.022em" }}>Nothing hangs here.</h1>
      <p style={{ fontSize: "var(--t-2)", fontWeight: 640 }}>
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", minHeight: "2.75rem" }}>
          Back to the coats
        </Link>
      </p>
    </main>
  );
}
