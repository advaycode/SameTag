import { useEffect, useRef, useState, type ReactNode } from "react";

import { useHash } from "@/lib/client/hash";

import { useSay } from "./Say";
import ui from "./ui.module.css";

/** What is left to do where the browser lets no page copy anything. */
const BY_HAND = "Copy it from the address bar";

interface KeepLinkProps {
  /** Every browser has a practice closet of its own, so there is nothing to send to another phone. */
  practice: boolean;
  /** The page has another link than before, and the old one opens nothing any more. */
  renewed?: boolean;
  /** Across the page, above everything else. */
  wide?: boolean;
  children?: ReactNode;
}

/** Nobody leaves a name here, so a private page is found again by its link. */
export function KeepLink({ practice, renewed = false, wide = false, children }: KeepLinkProps) {
  const hash = useHash();
  /** Which link was copied, and whether that worked. With a new one there is something to copy again. */
  const [copied, setCopied] = useState<{ hash: string; worked: boolean } | null>(null);
  const worked = copied?.hash === hash ? copied.worked : null;
  const say = useSay();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied({ hash, worked: true });
      say("Copied.");
    } catch {
      // Browsers only allow it on a page that came over https.
      setCopied({ hash, worked: false });
      say(`${BY_HAND}.`);
    }
  };

  // Whoever made a new link has to take it along before anything else.
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (renewed) button.current?.focus();
  }, [renewed, hash]);

  return (
    <div className={ui.keep} data-wide={wide || undefined}>
      <p>
        <strong>{renewed ? "This page has a new link now. Copy it again." : "Save this page."}</strong> {practice ? "In this demo its link opens only in this browser." : "Its link is the only sure way back."}
        {children && <> {children}</>}
      </p>
      <button ref={button} type="button" className={ui.go} onClick={() => void copy()}>
        {worked === null ? "Copy this page’s link" : worked ? "Copied" : BY_HAND}
      </button>
    </div>
  );
}
