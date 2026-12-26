"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties } from "react";

import { HalfPage } from "@/components/half/HalfPage";
import styles from "@/components/half/half.module.css";
import { Trouble } from "@/components/ui/Trouble";
import ui from "@/components/ui/ui.module.css";
import { createApi, explain } from "@/lib/client/api";
import { useHash } from "@/lib/client/hash";
import { onWall } from "@/lib/client/wall";
import type { TagDTO } from "@/lib/shared/contract";
import type { UiError } from "@/lib/shared/errors";

const api = createApi("practice");

type Found = { key: string; tag: TagDTO | null } | { key: string; error: UiError };

/** With a server the tag comes with the page. Here the page has to look for it first. */
export function YourHalf({ wall }: { wall: string }) {
  const key = useHash();
  const [found, setFound] = useState<Found | null>(null);
  const look = useCallback(async () => {
    try {
      setFound({ key, tag: await api.tag(key) });
    } catch (cause) {
      const error = explain(cause);
      setFound(error.code === "TAG_UNKNOWN" || error.code === "BAD_REQUEST" ? { key, tag: null } : { key, error });
    }
  }, [key]);
  useEffect(() => {
    // On the first look at the address nothing may stand after the # yet.
    const soon = setTimeout(() => void look(), key === "" ? 300 : 0);
    return () => clearTimeout(soon);
  }, [look, key]);

  const mine = found?.key === key ? found : null;
  if (mine && "tag" in mine) return <HalfPage key={key} where="practice" wall={wall} tagKey={key} data={mine.tag} />;
  return (
    <main className={styles.page} style={{ "--wall": wall, "--on-wall": onWall(wall) } as CSSProperties} data-empty="">
      <Link className={styles.brand} href="/practice">
        SameTag
      </Link>
      <div className={styles.words}>
        <h1>{mine ? "Your half did not come." : "One moment."}</h1>
        {mine && (
          <>
            <Trouble error={mine.error} />
            <button type="button" className={ui.go} onClick={() => void look()}>
              Try again
            </button>
          </>
        )}
      </div>
    </main>
  );
}
