import Link from "next/link";
import type { MouseEvent } from "react";

import { asset, pageAt } from "@/lib/client/address";
import type { Where } from "@/lib/client/api";

import styles from "./places.module.css";

/**
 * The five places there are, by the same names and in the same order on every
 * page: beside the name of the site, and on a phone under the thumb. A piece
 * of red yarn lies under the one somebody is at.
 */

export type PlaceName = "coats" | "kids" | "pool" | "how" | "volunteers";

interface PlacesProps {
  where: Where;
  here: PlaceName;
  /** A page of its own that belongs to that place. Its name in the menu leads away from it. */
  inside?: boolean;
  /** On the front page the name of the site is the name of the page, and two of the places are there already. */
  front?: { coats: () => void; how: () => void; kids: (event: MouseEvent<HTMLAnchorElement>, href: string) => void };
  className?: string;
}

export function Places({ where, here, inside = false, front, className = "" }: PlacesProps) {
  const base = where === "practice" ? "/practice" : "";
  const home = base || "/";
  const is = (name: PlaceName) => (here !== name ? undefined : inside ? "true" : "page");
  /** No page is loaded for what is on this one, and the way back stays as it is. */
  const stay = (go: (() => void) | undefined) => (event: MouseEvent) => {
    if (!go || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go();
  };
  const Name = front ? "h1" : "p";
  return (
    <header className={`${styles.bar} ${className}`}>
      <Name className={styles.brand} data-brand="">
        <Link href={home} onClick={stay(front?.coats)}>
          SameTag
        </Link>
      </Name>
      <nav className={styles.places} aria-label="SameTag">
        <Link href={home} aria-current={is("coats")} onClick={stay(front?.coats)}>
          <Thing name="coat" />
          Coats
        </Link>
        <Link href={`${base}/small`} aria-current={is("kids")} onClick={front && ((event) => front.kids(event, `${base}/small`))}>
          <Thing name="small" />
          Kids’ coats
        </Link>
        <Link href={`${base}/pool`} aria-current={is("pool")}>
          <Thing name="pool" />
          Coat pool
        </Link>
        {/* Not a <Link>: it would take a step in the history that this app cannot come back to. See hash.ts. */}
        <a href={`${pageAt(home)}#how`} aria-current={is("how")} onClick={stay(front?.how)}>
          <Thing name="tag" />
          How it works
        </a>
        <Link href={`${base}/counter`} aria-current={is("volunteers")}>
          <Thing name="hanger" />
          Volunteers
        </Link>
      </nav>
    </header>
  );
}

/** On a phone each place has its thing, so nobody has to read. */
function Thing({ name }: { name: string }) {
  return <img src={asset(`/closet/places/${name}.webp`)} alt="" width={96} height={96} draggable={false} />;
}
