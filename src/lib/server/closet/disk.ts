import "server-only";

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { ClosetDisk, ClosetState } from "./store";

/**
 * Where a closet lives between restarts: one JSON file and a folder of
 * pictures named by the SHA-256 of their exact bytes. Nothing here ever
 * decodes or re-encodes a picture, so Clothsy's own AI label stays in the
 * file, and a changed byte would be noticed by its name.
 *
 * The folder is chosen by whoever runs the server. The "turbopackIgnore"
 * notes keep Next from packing the whole project into a deployment because
 * it cannot know which files are meant.
 */

export type PictureType = "image/jpeg" | "image/png" | "image/webp";

export interface StoredPicture {
  bytes: Uint8Array;
  type: PictureType;
}

export interface PictureStore {
  /** Returns the SHA-256 of the bytes. Putting the same bytes twice keeps one copy. */
  put: (bytes: Uint8Array, type: PictureType) => string;
  get: (sha: string) => StoredPicture | null;
  remove: (shas: readonly string[]) => void;
}

const EXTENSION: Record<PictureType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const SHA = /^[0-9a-f]{64}$/;

export function shaOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Write next to the target and move it over, so a crash never leaves half a file. */
function writeWhole(file: string, data: string | Uint8Array): void {
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, data);
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(next, file);
      return;
    } catch (error) {
      // On Windows a virus scanner can hold the old file for a moment.
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY")) {
        rmSync(next, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (attempt + 1));
    }
  }
}

type Log = (event: string, data?: Record<string, string | number | boolean | null>) => void;

export class FolderCloset implements ClosetDisk {
  readonly #file: string;
  readonly #log: Log;
  /** A file that could not be read is never overwritten. */
  #locked = false;
  #loaded = false;

  constructor(dir: string, log: Log) {
    this.#file = path.join(dir, "closet.json");
    this.#log = log;
    mkdirSync(dir, { recursive: true });
  }

  /** True once a saved closet was read. Only then is it known which pictures are still needed. */
  get loaded(): boolean {
    return this.#loaded;
  }

  /** One was put aside earlier. Whoever repairs it needs its pictures. */
  get hasUnreadable(): boolean {
    return readdirSync(/* turbopackIgnore: true */ path.dirname(this.#file)).some((name) => name.startsWith("closet.unreadable-"));
  }

  readonly load = (): ClosetState | null => {
    if (!existsSync(this.#file)) return null;
    try {
      const state = JSON.parse(readFileSync(this.#file, "utf8")) as ClosetState;
      if (state.version !== 3) throw new Error(`version ${String(state.version)}`);
      this.#loaded = true;
      return state;
    } catch (error) {
      // Somebody's whole closet may be in there: put it aside, never over it.
      const aside = this.#file.replace(/\.json$/, `.unreadable-${Date.now()}.json`);
      try {
        renameSync(this.#file, aside);
        // Not the message: for broken JSON it quotes the file, and the names and links in there are nobody's business.
        this.#log("closet-file-unreadable", { kept: path.basename(aside), reason: error instanceof SyntaxError ? "not-json" : ((error as NodeJS.ErrnoException).code ?? "other-version") });
      } catch {
        this.#locked = true;
        this.#log("closet-file-locked", { file: path.basename(this.#file) });
      }
      return null;
    }
  };

  readonly save = (state: ClosetState): void => {
    if (this.#locked) return;
    try {
      writeWhole(this.#file, JSON.stringify(state));
    } catch (error) {
      this.#log("closet-save-failed", { code: (error as NodeJS.ErrnoException).code ?? "unknown" });
    }
  };
}

export class FolderPictures implements PictureStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = path.join(/* turbopackIgnore: true */ dir, "pictures");
    mkdirSync(this.#dir, { recursive: true });
  }

  #file(sha: string, extension: string): string {
    return path.join(/* turbopackIgnore: true */ this.#dir, `${sha}.${extension}`);
  }

  readonly put = (bytes: Uint8Array, type: PictureType): string => {
    const sha = shaOf(bytes);
    const file = this.#file(sha, EXTENSION[type]);
    if (!existsSync(/* turbopackIgnore: true */ file)) writeWhole(file, bytes);
    return sha;
  };

  readonly get = (sha: string): StoredPicture | null => {
    if (!SHA.test(sha)) return null;
    for (const [type, extension] of Object.entries(EXTENSION) as Array<[PictureType, string]>) {
      try {
        return { bytes: new Uint8Array(readFileSync(/* turbopackIgnore: true */ this.#file(sha, extension))), type };
      } catch {
        /* not this kind */
      }
    }
    return null;
  };

  readonly remove = (shas: readonly string[]): void => {
    for (const sha of shas) {
      if (!SHA.test(sha)) continue;
      for (const extension of Object.values(EXTENSION)) rmSync(/* turbopackIgnore: true */ this.#file(sha, extension), { force: true });
    }
  };

  /**
   * Delete pictures that no coat and no volunteer refers to. After a crash
   * there may be one, and a volunteer who withdrew must not be in it.
   */
  tidy(used: ReadonlySet<string>): void {
    for (const name of readdirSync(this.#dir)) {
      const sha = name.split(".")[0]!;
      if (SHA.test(sha) && !used.has(sha)) rmSync(path.join(this.#dir, name), { force: true });
    }
  }
}

/**
 * Pictures in memory, for the practice closets and for tests. The same bytes
 * are kept once however many closets use them, and the oldest go first when
 * the ceiling is reached.
 */
export class MemoryPictures implements PictureStore {
  readonly #pictures = new Map<string, StoredPicture>();
  readonly #maxBytes: number;
  #bytes = 0;

  constructor(maxBytes = 120_000_000) {
    this.#maxBytes = maxBytes;
  }

  readonly put = (bytes: Uint8Array, type: PictureType): string => {
    const sha = shaOf(bytes);
    const known = this.#pictures.get(sha);
    if (known) {
      // Most recently used last.
      this.#pictures.delete(sha);
      this.#pictures.set(sha, known);
      return sha;
    }
    this.#pictures.set(sha, { bytes, type });
    this.#bytes += bytes.byteLength;
    for (const [oldest, picture] of this.#pictures) {
      if (this.#bytes <= this.#maxBytes || oldest === sha) break;
      this.#pictures.delete(oldest);
      this.#bytes -= picture.bytes.byteLength;
    }
    return sha;
  };

  readonly get = (sha: string): StoredPicture | null => this.#pictures.get(sha) ?? null;

  readonly remove = (shas: readonly string[]): void => {
    for (const sha of shas) {
      const picture = this.#pictures.get(sha);
      if (!picture) continue;
      this.#pictures.delete(sha);
      this.#bytes -= picture.bytes.byteLength;
    }
  };

  get size(): number {
    return this.#pictures.size;
  }
}
