/**
 * The browser's only way to the backend. It never talks to Clothsy, apart
 * from loading a finished picture, and it never holds a key.
 */

import {
  CONSENT_HEADER,
  PRESS_HEADER,
  TERMS_DATE,
  WRITE_HEADER,
  type ApiErrorBody,
  type AskRequest,
  type AskedResponse,
  type ClosetResponse,
  type CounterAct,
  type CounterDone,
  type CounterResponse,
  type CreateTryOnRequest,
  type FamilyDTO,
  type FamilyRequest,
  type HandInRequest,
  type HangRequest,
  type HooksRequest,
  type ImageKind,
  type JoinRequest,
  type ModelRequest,
  type PoolResponse,
  type SmallResponse,
  type TagDTO,
  type TakesDTO,
  type TryOnResponse,
  type UploadResponse,
} from "@/lib/shared/contract";
import { toUiError, type UiError } from "@/lib/shared/errors";

import { newId } from "./id";

/** "practice" is the visitor's own copy: nothing in it is real or sent anywhere. */
export type Where = "closet" | "practice";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
    readonly field?: ImageKind,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Nobody answered, or something in between did. Only then nobody here can know
 * whether the server has done it.
 */
export const unanswered = (error: unknown): boolean => error instanceof ApiError && (error.code === "NETWORK" || error.code === "");

/** Whatever went wrong, in the app's words. */
export function explain(error: unknown): UiError {
  if (!(error instanceof ApiError)) return toUiError({ code: "UNKNOWN" });
  return toUiError({ code: error.code, status: error.status, message: error.message, retryAfterSeconds: error.retryAfterSeconds });
}

async function parse<T>(response: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not from this app: a proxy's own page, or a server that is starting.
    if (response.ok) throw new ApiError(502, "", "The answer could not be read.");
  }
  if (response.ok) return body as T;
  const { code, error, retryAfterSeconds, field } = (body ?? {}) as Partial<ApiErrorBody>;
  const header = Number(response.headers.get("retry-after"));
  const wait = retryAfterSeconds ?? (Number.isFinite(header) && header > 0 ? Math.ceil(header) : undefined);
  throw new ApiError(response.status, code ?? "", error ?? `Request failed with ${response.status}`, wait, field);
}

export type Api = ReturnType<typeof createApi>;

/** Who answers. A copy of the app that has no server brings its answers along: see site/. */
let answers: typeof fetch = (...args) => fetch(...args);
export const answerWith = (own: typeof fetch): void => void (answers = own);

export function createApi(where: Where, fetchImpl: typeof fetch = (...args) => answers(...args)) {
  const base = `/api/${where}`;
  const write = { [WRITE_HEADER]: "1" };

  /**
   * The first answer brings the cookie that makes somebody one visitor. Two
   * first requests at once would bring two, and a coat kept by one of them
   * would belong to nobody. So the others wait for the first.
   */
  let first: Promise<unknown> | null = null;

  async function reach(path: string, init: RequestInit): Promise<Response> {
    const ask = () => fetchImpl(path, { credentials: "same-origin", cache: "no-store", ...init });
    if (first) {
      await first;
      return ask();
    }
    const response = ask();
    first = response.catch(() => (first = null));
    return response;
  }

  async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await reach(path, init);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
      throw new ApiError(0, "NETWORK", "The request did not reach the server.");
    }
    return parse<T>(response);
  }

  const get = <T>(path: string, signal?: AbortSignal) => send<T>(path, { signal });

  /**
   * The server knows a press again by the cookie, too. Most pages ask for
   * something when they open, so they have it. One that has not been answered
   * yet asks for something small before its first press.
   */
  async function met(): Promise<void> {
    if (first) await first;
    if (!first) await get(`${base}/small`);
  }

  const post = <T>(path: string, body: unknown, signal?: AbortSignal, headers: Record<string, string> = {}) =>
    send<T>(path, { method: "POST", headers: { ...write, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  const form = <T>(path: string, fields: Record<string, Blob | string | null>, headers: Record<string, string> = {}, signal?: AbortSignal) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      // No file name: it can say more about somebody than the photo does.
      if (value instanceof Blob) data.append(name, value, "photo");
      else if (value !== null) data.append(name, value);
    }
    return send<T>(path, { method: "POST", headers: { ...write, ...headers }, body: data, signal });
  };
  const at = encodeURIComponent;

  /**
   * The press that is waiting for its answer, or whose answer got lost. Nobody
   * can see from here whether the server has done it. So the same press again
   * goes under the same id, and the server does it once.
   */
  let open: { what: string; photo: Blob | null; id: string } | null = null;

  async function once<T>(what: string, photo: Blob | null, press: (headers: Record<string, string>) => Promise<T>): Promise<T> {
    const mine = open?.what === what && open.photo === photo ? open : { what, photo, id: newId() };
    open = mine;
    try {
      await met();
      const answer = await press({ [PRESS_HEADER]: mine.id });
      if (open === mine) open = null;
      return answer;
    } catch (error) {
      // The server has said no itself, so nothing is open.
      if (open === mine && error instanceof ApiError && !unanswered(error)) open = null;
      throw error;
    }
  }
  const press = <T>(path: string, body: unknown) => once<T>(path + JSON.stringify(body), null, (headers) => post<T>(path, body, undefined, headers));
  /** Something for the counter, with a photo. */
  const bring = (path: string, name: string, what: unknown, photo: Blob | null) =>
    once(path + JSON.stringify(what), photo, (headers) => form<CounterDone>(path, { [name]: JSON.stringify(what), file: photo }, headers));

  return {
    where,

    rail: (signal?: AbortSignal) => get<ClosetResponse>(`${base}/rail`, signal),
    /** Which of the two buttons was pressed is not sent, because nobody should know. */
    take: (coat: string) => press<TagDTO>(`${base}/coats/${at(coat)}/take`, {}),
    tag: (key: string, signal?: AbortSignal) => get<TagDTO>(`${base}/tags/${at(key)}`, signal),
    letGo: (key: string) => once(key, null, (headers) => send<{ gone: true }>(`${base}/tags/${at(key)}`, { method: "DELETE", headers: { ...write, ...headers } })),

    small: (signal?: AbortSignal) => get<SmallResponse>(`${base}/small`, signal),
    ask: (body: AskRequest) => press<AskedResponse>(`${base}/small/ask`, body),
    /** The key is in the body, because addresses are written down on the way. */
    look: (key: string) => post<FamilyDTO>(`${base}/small/family`, { key, act: "look" } satisfies FamilyRequest),
    family: (body: FamilyRequest) => press<FamilyDTO | { gone: true }>(`${base}/small/family`, body),

    /** One more kid in the coat pool. */
    join: (body: JoinRequest) => press<PoolResponse>(`${base}/pool/join`, body),
    lookAt: (key: string) => post<PoolResponse>(`${base}/pool/hooks`, { key, act: "look" } satisfies HooksRequest),
    hooks: (body: HooksRequest) => press<PoolResponse>(`${base}/pool/hooks`, body),

    /** `agreed` has to be the date of the terms that were on the screen. `coat` is what the picture will be of. */
    sendPhoto: (photo: Blob, agreed: typeof TERMS_DATE, coat: string, signal?: AbortSignal) =>
      form<UploadResponse>(`${base}/photo`, { file: photo, coat }, { [CONSENT_HEADER]: agreed }, signal),
    tryOn: (body: CreateTryOnRequest, signal?: AbortSignal) => post<TryOnResponse>(`${base}/tryons`, body, signal),
    /** The server holds this open and answers as soon as there is news. */
    picture: (job: string, signal?: AbortSignal) => get<TryOnResponse>(`${base}/tryons/${at(job)}`, signal),
    /** Everything of theirs in this closet, forgotten. */
    clear: () => post<{ cleared: true }>(`${base}/clear`, {}),
    seen: (job: string, ms: number) => post<{ takes: TakesDTO | null }>(`${base}/tryons/${at(job)}/seen`, { ms }),

    counter: (signal?: AbortSignal) => get<CounterResponse>(`${base}/counter`, signal),
    hang: (coat: HangRequest, photo: Blob | null) => bring(`${base}/counter/coats`, "coat", coat, photo),
    handIn: (coat: HandInRequest, photo: Blob | null) => bring(`${base}/counter/small`, "coat", coat, photo),
    model: (release: ModelRequest, photo: Blob) => bring(`${base}/counter/model`, "release", release, photo),
    act: (body: CounterAct) => press<CounterDone>(`${base}/counter/act`, body),

    judge: (code: string) => post<{ unlocked: true }>("/api/judge", { code }),
    volunteer: (code: string) => post<{ unlocked: true }>("/api/volunteer", { code }),
  };
}
