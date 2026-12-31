/**
 * Where this copy keeps the practice closet of the one person it has: in their
 * own browser, so that a new page and a second tab find the same coats. The
 * list is in localStorage, because every tab has to see it at once. Photos of
 * coats are too big for that and lie in IndexedDB. Whoever comes back more than
 * a day after the last change begins afresh.
 */
import practice from "@/lib/practice/garments.json";
import { MemoryPictures, shaOf, type PictureStore, type PictureType, type StoredPicture } from "@/lib/server/closet/disk";
import type { ClosetDisk, ClosetState } from "@/lib/server/closet/store";

import { LIST } from "../app/was-here";

/** Changes with every change to the list, and is quicker to read. */
const MARK = "sametag:practice:mark";
const DAY = 24 * 60 * 60 * 1000;

/** The coats this copy comes with. A list from before they were changed is no use any more. */
const COATS = shaOf(new TextEncoder().encode(JSON.stringify(practice))).slice(0, 16);

interface Kept {
  coats: string;
  at: number;
  state: ClosetState;
}

/** Some people let no page keep anything. Then it is forgotten with the page, and nothing else changes. */
function kept(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function read(): ClosetState | null {
  try {
    const { coats, at, state } = JSON.parse(kept(LIST) ?? "null") as Kept;
    return coats === COATS && state.version === 3 && Date.now() - at < DAY ? state : null;
  } catch {
    return null;
  }
}

export class PageDisk implements ClosetDisk {
  #seen: string | null = null;

  readonly load = (): ClosetState | null => {
    this.#seen = kept(MARK);
    return read();
  };

  readonly save = (state: ClosetState): void => {
    const mark = `${Date.now()}.${Math.random()}`;
    try {
      localStorage.setItem(LIST, JSON.stringify({ coats: COATS, at: Date.now(), state } satisfies Kept));
      localStorage.setItem(MARK, mark);
      this.#seen = mark;
    } catch {
      /* full, or not allowed */
    }
  };

  readonly news = (): ClosetState | null => {
    const mark = kept(MARK);
    if (mark === null || mark === this.#seen) return null;
    this.#seen = mark;
    return read();
  };
}

/** Another tab of theirs has changed the list. A browser tells every tab but the one that did it. */
export const onNews = (hear: () => void): void => window.addEventListener("storage", ({ key }) => key === MARK && hear());

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const asked = indexedDB.open("sametag", 1);
      asked.onupgradeneeded = () => asked.result.createObjectStore("pictures");
      asked.onsuccess = () => resolve(asked.result);
      asked.onerror = asked.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export class PagePictures implements PictureStore {
  readonly #near = new MemoryPictures(80_000_000);
  readonly #far = open();
  readonly #urls = new Map<string, string>();
  readonly #busy = new Set<Promise<unknown>>();

  readonly put = (bytes: Uint8Array, type: PictureType): string => {
    const sha = this.#near.put(bytes, type);
    this.#write((pictures) => pictures.put({ bytes, type } satisfies StoredPicture, sha));
    return sha;
  };

  readonly get = (sha: string): StoredPicture | null => this.#near.get(sha);

  readonly remove = (shas: readonly string[]): void => {
    this.#near.remove(shas);
    for (const sha of shas) {
      const url = this.#urls.get(sha);
      if (url) URL.revokeObjectURL(url);
      this.#urls.delete(sha);
    }
    if (shas.length > 0) this.#write((pictures) => shas.forEach((sha) => pictures.delete(sha)));
  };

  /** Nothing is left from an earlier day. */
  empty(): void {
    this.#write((pictures) => pictures.clear());
  }

  #write(what: (pictures: IDBObjectStore) => unknown): void {
    const work = this.#far.then(
      (far) =>
        new Promise<void>((resolve) => {
          if (!far) return resolve();
          const turn = far.transaction("pictures", "readwrite");
          turn.oncomplete = turn.onabort = turn.onerror = () => resolve();
          what(turn.objectStore("pictures"));
        }),
    ).catch(() => undefined);
    this.#busy.add(work);
    void work.finally(() => this.#busy.delete(work));
  }

  /** Before somebody hears that it is done, so that it is still there on the next page. */
  async written(): Promise<void> {
    await Promise.all(this.#busy);
  }

  /** Photos that were taken in another tab, or before this page was opened. */
  async bring(shas: Iterable<string>): Promise<void> {
    const missing = [...shas].filter((sha) => this.#near.get(sha) === null);
    const far = missing.length > 0 ? await this.#far : null;
    if (!far) return;
    const pictures = far.transaction("pictures").objectStore("pictures");
    await Promise.all(
      missing.map(
        (sha) =>
          new Promise<void>((resolve) => {
            const asked = pictures.get(sha) as IDBRequest<StoredPicture | undefined>;
            asked.onsuccess = () => {
              if (asked.result) this.#near.put(asked.result.bytes, asked.result.type);
              resolve();
            };
            asked.onerror = () => resolve();
          }),
      ),
    );
  }

  /** An address for an <img>. The same one for as long as this page is open. */
  url(sha: string): string | null {
    const known = this.#urls.get(sha);
    if (known) return known;
    const picture = this.#near.get(sha);
    if (!picture) return null;
    const url = URL.createObjectURL(new Blob([picture.bytes as BlobPart], { type: picture.type }));
    this.#urls.set(sha, url);
    return url;
  }
}
