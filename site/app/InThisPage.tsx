"use client";

import type { ReactNode } from "react";

import { answerWith } from "@/lib/client/api";
import { asset } from "@/lib/client/address";

type Closet = typeof import("../closet/index");

let script: Promise<Closet> | null = null;
let tries = 0;

/** The closet comes when somebody first asks it something, so the page itself is not kept waiting. */
function closet(): Promise<Closet> {
  // A browser remembers a script that did not come, so the next try is another address.
  const url = asset(`/closet-${process.env.NEXT_PUBLIC_SAMETAG_CLOSET}.js${tries > 0 ? `?${tries}` : ""}`);
  script ??= (import(/* turbopackIgnore: true */ /* webpackIgnore: true */ url) as Promise<Closet>).catch((cause: unknown) => {
    script = null;
    tries += 1;
    throw cause;
  });
  return script;
}

answerWith(async (input, init) => (await closet()).ask(input, init));

// Whoever has been here is waiting for their own closet, so this is the first thing they need.
if (typeof document !== "undefined" && document.documentElement.dataset.own !== undefined) void closet().catch(() => undefined);

/** Around every page of this copy: what it asks is answered here, in the same tab. */
export const InThisPage = ({ children }: { children: ReactNode }) => children;
