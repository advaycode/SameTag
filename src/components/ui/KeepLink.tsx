import { useState, type ReactNode } from "react";

import { useSay } from "./Say";
import ui from "./ui.module.css";

/** What is left to do where the browser lets no page copy anything. */
const BY_HAND = "Copy it from the address bar";

interface KeepLinkProps {
  /** Every browser has a practice closet of its own, so there is nothing to send to another phone. */
  practice: boolean;
  children?: ReactNode;
}

/** Nobody leaves a name here, so a private page is found again by its link. */
export function KeepLink({ practice, children }: KeepLinkProps) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const say = useSay();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      say("Copied.");
    } catch {
      // Browsers only allow it on a page that came over https.
      setCopied(false);
      say(`${BY_HAND}.`);
    }
  };
  return (
    <div className={ui.keep}>
      <button type="button" className={ui.go} onClick={() => void copy()}>
        {copied === null ? "Copy this page’s link" : copied ? "Copied" : BY_HAND}
      </button>
      <p>
        This page is private. {practice ? "In practice its link opens only in this browser." : "Its link is the only sure way back here, so keep it."}
        {children && <> {children}</>}
      </p>
    </div>
  );
}
