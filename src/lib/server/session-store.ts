import "server-only";

import { randomBytes } from "node:crypto";

/**
 * Sessions live in this one Node process, in memory, bounded and expiring.
 * That is deliberate: there is no database of people's photos or previews.
 * The cost is that a restart forgets everything, and that several server
 * instances would not share state. The README explains how to run one
 * persistent instance for the demo.
 */

/** A visitor's own photo, as an id at the try-on service. Never the photo itself. */
export interface ImageRecord {
  /** The closet it was sent for. A practice photo is no use in the real one. */
  where: string;
  /** Tells the same photo from another one. */
  sha: string;
  providerId: string;
  expiresAt: number;
  /** When the visitor's agreement arrived with this upload, and to which terms. */
  consentAt: number;
  terms: string;
  /** How long the upload took. Shown on the first picture made from it. */
  ms: number;
  used: boolean;
  /** Clothsy will not use it. Remembered, so that it is not sent again. */
  refused: boolean;
  /**
   * Orders that did not start as far as this server knows, by what was ordered. An answer may have got lost, so
   * whoever asks for the same picture again, after a reload too, asks with the same idempotency key.
   */
  unanswered: Map<string, string>;
}

export interface JobRecord {
  where: string;
  /** When the photo was on its way: nobody can have tapped long before that. */
  photoAt: number;
  /** Its seconds, or that it failed, have been written down. */
  counted: boolean;
  /** Whoever waited for it went away and came back, so nobody knows how long they waited. */
  resumed: boolean;
}

/** One press of the button, and the job at the desk it became. */
export interface RequestRecord {
  /** The exact inputs. A retry with different inputs is refused. */
  payloadKey: string;
  /** Under which it was ordered. The same for whoever joined it later. */
  idempotencyKey: string;
  jobId: string;
}

export interface Session {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  unlocked: boolean;
  /** Typed the volunteer code. */
  staff: boolean;
  images: Map<string, ImageRecord>;
  /** Desk jobs this session may ask about. */
  jobs: Map<string, JobRecord>;
  requests: Map<string, RequestRecord>;
  /** What the last presses were answered, in case an answer gets lost on its way. */
  presses: Map<string, Promise<Response>>;
  generationsStarted: number;
  /** Sizes this visitor has asked the closet to look for. */
  asked: number;
  /** Aborted as soon as they take their yes back. Nothing of theirs may be sent after that. */
  left: AbortController;
}

/** Visits at one time. When there are more, the quietest ends. */
export const MAX_SESSIONS = 500;

export interface SessionStoreOptions {
  now?: () => number;
  maxSessions?: number;
  idleMs?: number;
  maxAgeMs?: number;
  perSessionItems?: number;
  /** A visit has ended, whatever the reason. */
  onGone?: (session: Session) => void;
}

export function newHandle(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

/** Everything a visit has sent to one closet, out of its memory. Answers with the jobs that went. */
export function forgetIn(session: Session, where: string): string[] {
  const jobs = [...session.jobs].filter(([, one]) => one.where === where).map(([id]) => id);
  for (const id of jobs) session.jobs.delete(id);
  for (const [id, one] of session.requests) if (jobs.includes(one.jobId)) session.requests.delete(id);
  for (const [id, one] of session.images) if (one.where === where) session.images.delete(id);
  return jobs;
}

export function trim<K, V>(map: Map<K, V>, max: number): void {
  while (map.size > max) {
    const oldest = map.keys().next();
    if (oldest.done) return;
    map.delete(oldest.value);
  }
}

export class SessionStore {
  readonly #sessions = new Map<string, Session>();
  readonly #now: () => number;
  readonly #maxSessions: number;
  readonly #idleMs: number;
  readonly #maxAgeMs: number;
  readonly #perSessionItems: number;
  readonly #onGone: (session: Session) => void;

  constructor(options: SessionStoreOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#maxSessions = options.maxSessions ?? MAX_SESSIONS;
    this.#idleMs = options.idleMs ?? 6 * 60 * 60 * 1000;
    this.#maxAgeMs = options.maxAgeMs ?? 24 * 60 * 60 * 1000;
    this.#perSessionItems = options.perSessionItems ?? 24;
    this.#onGone = options.onGone ?? (() => undefined);
  }

  get size(): number {
    return this.#sessions.size;
  }

  /** `id`: only for a visitor who is known already, because this whole server is theirs. */
  create(id = newHandle(32)): Session {
    this.sweep();
    while (this.#sessions.size >= this.#maxSessions) this.destroy(this.#leastMissed().id);
    const now = this.#now();
    const session: Session = {
      id,
      createdAt: now,
      lastSeenAt: now,
      unlocked: false,
      staff: false,
      images: new Map(),
      jobs: new Map(),
      requests: new Map(),
      presses: new Map(),
      generationsStarted: 0,
      asked: 0,
      left: new AbortController(),
    };
    this.#sessions.set(session.id, session);
    return session;
  }

  get(id: string | null | undefined): Session | null {
    if (!id) return null;
    const session = this.#sessions.get(id);
    if (!session) return null;
    const now = this.#now();
    if (now - session.lastSeenAt > this.#idleMs || now - session.createdAt > this.#maxAgeMs) {
      this.destroy(id);
      return null;
    }
    session.lastSeenAt = now;
    return session;
  }

  /** Who goes when it is full: first whoever never came back with their cookie, then whoever has been quiet longest. */
  #leastMissed(): Session {
    const back = (session: Session) => Number(session.lastSeenAt > session.createdAt);
    return [...this.#sessions.values()].reduce((least, one) => ((back(one) - back(least) || one.lastSeenAt - least.lastSeenAt) < 0 ? one : least));
  }

  /** The visit is over: every handle it could use goes with it. */
  destroy(id: string): void {
    const session = this.#sessions.get(id);
    if (!session) return;
    this.#sessions.delete(id);
    this.#onGone(session);
  }

  /** Keep each session's maps small. Oldest entries go first. */
  bound(session: Session): void {
    trim(session.images, this.#perSessionItems);
    trim(session.jobs, this.#perSessionItems);
    trim(session.requests, this.#perSessionItems);
  }

  sweep(): void {
    const now = this.#now();
    for (const [id, session] of this.#sessions) {
      if (now - session.lastSeenAt > this.#idleMs || now - session.createdAt > this.#maxAgeMs) this.destroy(id);
    }
  }
}
