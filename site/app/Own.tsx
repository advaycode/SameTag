"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import { HomePage } from "@/components/home/HomePage";
import { PoolPage } from "@/components/pool/PoolPage";
import { SmallPage } from "@/components/small/SmallPage";
import { createApi } from "@/lib/client/api";
import { lastRail, rememberRail } from "@/lib/client/rail";
import type { ClosetResponse, SmallResponse } from "@/lib/shared/contract";

import { wasHere } from "./was-here";

/**
 * These pages were made before anybody came, so they show the closet as it is
 * for everybody at the start. Whoever has been here has changed it. They wait
 * a moment for their own, which with a server would have come with the page.
 */

const api = createApi("practice");
/** Longer than this nobody looks at a bare wall. */
const PATIENCE_MS = 4000;

function useOwn<T>(made: T, known: () => T | null, ask: () => Promise<T>): T | null {
  const [own, setOwn] = useState<T | null>(() => (typeof window === "undefined" ? made : (known() ?? (wasHere() ? null : made))));
  const [{ look }] = useState({ look: ask });
  const waiting = own === null;
  useEffect(() => {
    if (!waiting) return;
    let late: ReturnType<typeof setTimeout>;
    let left = false;
    const enough = new Promise<T>((resolve) => (late = setTimeout(() => resolve(made), PATIENCE_MS)));
    void Promise.race([look(), enough])
      .catch(() => made)
      .then((now) => !left && setOwn(now));
    return () => {
      left = true;
      clearTimeout(late);
    };
  }, [waiting, look, made]);
  return own;
}

/** What lies here came with the file, and is out of sight. It is not brought to life: that would be somebody else's closet. */
const Made = () => <div style={{ display: "contents" }} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} />;

function Theirs({ children }: { children: ReactNode }) {
  useLayoutEffect(() => void delete document.documentElement.dataset.own, []);
  return <div style={{ display: "contents" }}>{children}</div>;
}

const wallOf = ({ bare }: ClosetResponse, otherwise: string): string => bare?.wall[0] ?? otherwise;

/** `plain`: the wall while there is no volunteer. */
interface Walls {
  wall: string;
  plain: string;
}

export function OwnRail({ wall, plain, data }: Walls & { data: ClosetResponse }) {
  const own = useOwn(data, () => lastRail("practice"), async () => {
    const now = await api.rail();
    rememberRail("practice", now);
    return now;
  });
  if (own === null) return <Made key="made" />;
  return (
    <Theirs key="theirs">
      <HomePage where="practice" wall={own === data ? wall : wallOf(own, plain)} data={own} />
    </Theirs>
  );
}

export function OwnSmall({ wall, plain, data }: Walls & { data: SmallResponse }) {
  const [made] = useState({ wall, data });
  const own = useOwn(made, () => null, async () => {
    // The rail knows the wall, and is wanted next.
    const rail = await api.rail();
    rememberRail("practice", rail);
    return { wall: wallOf(rail, plain), data: await api.small() };
  });
  if (own === null) return <Made key="made" />;
  return (
    <Theirs key="theirs">
      <SmallPage where="practice" wall={own.wall} data={own.data} />
    </Theirs>
  );
}

/** The example is the same for everybody. Only the wall is their own. */
export function OwnPool({ wall, plain }: Walls) {
  const known = () => {
    const rail = lastRail("practice");
    return rail && wallOf(rail, plain);
  };
  const own = useOwn(wall, known, async () => {
    const rail = await api.rail();
    rememberRail("practice", rail);
    return wallOf(rail, plain);
  });
  if (own === null) return <Made key="made" />;
  return (
    <Theirs key="theirs">
      <PoolPage where="practice" wall={own} />
    </Theirs>
  );
}
