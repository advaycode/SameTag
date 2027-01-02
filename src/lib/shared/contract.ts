/**
 * The contract between the browser and this app's own backend. The browser
 * never talks to Clothsy and never sees the API key or a Clothsy image id:
 * it holds opaque handles that only work inside its own session.
 */

import { z } from "zod";

export const TITLE_MAX = 80;
/** Clothsy accepts JPEG or PNG up to 4 MB. We stay just under, in decimal MB. */
export const MAX_IMAGE_BYTES = 4_000_000;
/** Whole-request ceiling for an upload, checked before the body is buffered. */
export const MAX_UPLOAD_REQUEST_BYTES = MAX_IMAGE_BYTES + 64 * 1024;
export const MIN_IMAGE_SIDE = 256;
export const MAX_IMAGE_SIDE = 8000;

export const WRITE_HEADER = "x-sametag-request";
/** One id per press of a button. The same press again, after its answer got lost, has the same one. */
export const PRESS_HEADER = "x-sametag-press";
export const CONSENT_HEADER = "x-sametag-consent";

/**
 * The date of the Clothsy terms our consent text was written from. The
 * browser sends the date it showed; the server refuses any other. When the
 * terms change, somebody rewrites the text, moves this date, and nobody can
 * agree to an old text any more.
 */
export const TERMS_DATE = "2027-01-01";
export const TERMS_URL = "https://clothsyai.fabricvton.com/tos";
export const SUPPORT_EMAIL = "support@fabricvton.com";

/** Which input a problem is about. */
export type ImageKind = "person" | "garment";
/** "simulation" never sends anything to Clothsy and never makes an AI picture. */
export type AppMode = "simulation" | "live";
export type Audience = "adult" | "child";
export type TryOnStatus = "pending" | "success" | "failed";

/* -------------------------------- basics ------------------------------- */

const idSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
const keySchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
/** Whole micrometres, 5 cm to 200 cm. Longer or shorter is a typing slip. */
const lengthSchema = z.number().int().min(50_000).max(2_000_000);

/** Tape lengths in µm. null: nobody has taped it yet. */
export interface LengthsDTO {
  sleeveReach: number | null;
  flatWidth: number | null;
  backLength: number | null;
}

const lengthsSchema = z.strictObject({
  sleeveReach: lengthSchema.nullable(),
  flatWidth: lengthSchema.nullable(),
  backLength: lengthSchema.nullable(),
});

/** One real call this server made to the try-on service, as measured here. */
export interface ProviderCall {
  endpoint: "POST /images" | "POST /tryons" | "GET /tryons/{id}";
  what: "photo" | "piece" | "start" | "check";
  ms: number;
  /** True when an upload from earlier was used again and nothing was sent. */
  reused: boolean;
}

/* ------------------------------- pictures ------------------------------- */

export interface PictureDTO {
  url: string;
  width: number;
  height: number;
  /** Colours of the left and right edge, so the wall can go on past them. */
  wall: [string, string];
}

/** A coat on its own, lifted off the floor it was photographed on. */
export interface HungDTO {
  url: string;
  width: number;
  height: number;
  /** Pixels in this picture per real centimetre. */
  ppcm: number;
  /** Where the hanger's hook meets the rail, in picture pixels. */
  hook: [number, number];
  /** The middle of each sleeve opening, in picture pixels. */
  cuffL: [number, number];
  cuffR: [number, number];
  /** True when the hanger is already in the picture. */
  hanger: boolean;
}

/** What can be wrong with an AI picture, checked against the real coat. */
export const WRONG_PARTS = ["colour", "length", "collar", "pockets", "fastening"] as const;
export type WrongPart = (typeof WRONG_PARTS)[number];

/** The volunteer wearing one coat. */
export interface WornDTO {
  picture: PictureDTO;
  /** False in the practice closet, where nothing was sent to any AI. */
  ai: boolean;
  /** Somebody held the real coat next to it. null: not checked yet. */
  checked: boolean | null;
  wrong: WrongPart | null;
  /** From the start of the try-on to the answer, as this server saw it. */
  ms: number | null;
  calls: ProviderCall[];
}

/* ------------------------------ the closet ------------------------------ */

/** The small coat a grown-up's coat asks for, in whole centimetres. */
export interface AskDTO {
  from: number;
  to: number;
}

export interface CoatDTO {
  id: string;
  /** On both halves of its paper tag. */
  no: string;
  title: string;
  color: string;
  lengths: LengthsDTO;
  hung: HungDTO | null;
  worn: WornDTO | null;
  /** null: nobody is waiting, or the closet asks nothing for this one. */
  ask: AskDTO | null;
  /** "aside" is being kept for somebody else. */
  state: "rail" | "aside" | "mine";
}

export interface CountsDTO {
  /** Small coats that came in over the counter. */
  smallIn: number;
  /** Small coats a child went home in. */
  smallOut: number;
  /** Sizes still missing. */
  waiting: number;
  /** Grown-ups' coats that went home. */
  coatsOut: number;
  /** Of the small coats that came in, how many were not already on their way to a charity. */
  extra: number;
  /** AI pictures held next to the real coat, and how many were true. */
  checked: number;
  true: number;
}

/** Tap to picture, for every live try-on a visitor waited for. Never only the best. */
export interface TakesDTO {
  count: number;
  middleMs: number;
  slowestMs: number;
  /** Live try-ons that were started and gave no picture. */
  missed: number;
}

export interface ClosetResponse {
  name: string;
  practice: boolean;
  /** The volunteer as photographed, before any AI. null until there is one. */
  bare: PictureDTO | null;
  /** Practice only: the photo that stands in for the visitor's own. */
  standIn: PictureDTO | null;
  coats: CoatDTO[];
  /** Their halves of the coats that are kept for this visitor. Reading them keeps nothing. */
  yours: TagDTO[];
  counts: CountsDTO;
  takes: TakesDTO | null;
  tryOn: {
    mode: AppMode;
    available: boolean;
    unavailableReason: "missing-key" | "missing-judge-code" | null;
    /** An access code is needed and this visitor has not typed it. */
    locked: boolean;
    /** Try-ons this visitor may still start. */
    left: number;
    /** This server still has something of a photo of theirs: its id at Clothsy, or a picture. Also after the page was loaded anew. */
    holds: boolean;
  };
}

/** A grown-up's half of the story, for whoever has the link. */
export interface TagDTO {
  key: string;
  no: string;
  title: string;
  color: string;
  hung: HungDTO | null;
  /** What was written on it when it was torn. */
  printed: AskDTO | null;
  /** What would still help: that size, or by now another one. */
  ask: AskDTO | null;
  status: "aside" | "taken";
  /** While the coat is kept: when it goes back on the rail. */
  until: string | null;
  /** While the coat is kept: where and when it can be picked up, if the closet has said so. */
  pickup: string | null;
  /** Where the other half of the tag is. */
  other: "closet" | "small-coat" | "home";
  /** How many kids have gone home in a coat because of the one they brought. */
  moved: number;
}

export interface SmallCoatDTO {
  id: string;
  title: string;
  color: string;
  lengths: LengthsDTO;
  hung: HungDTO | null;
}

export interface SmallResponse {
  name: string;
  practice: boolean;
  coats: SmallCoatDTO[];
}

/** What a family sees behind its private link. Two numbers, nothing else. */
export interface FamilyDTO {
  /** Read out at the counter. */
  code: string;
  status: "asked" | "waiting" | "ready" | "filled";
  /** May the size, and only the size, be put on a tag? */
  show: boolean;
  sleeveReach: number;
  flatWidth: number;
  coat: SmallCoatDTO | null;
  until: string | null;
  /** While a coat is kept for them: where and when it can be picked up, if the closet has said so. */
  pickup: string | null;
  /** This link opens hooks in the coat pool by now. They are on another page. */
  pool: boolean;
}

/* ------------------------------- the pool ------------------------------- */

/**
 * The pictures over the hooks. A kid in the coat pool has one of these and no
 * name. Two kids of one home never have the same.
 */
export const CARDS = ["star", "moon", "boat", "leaf", "fish", "house", "cloud", "kite", "tree", "sun", "apple", "bell"] as const;
export type Card = (typeof CARDS)[number];

/** One kid in the pool, for whoever has the link. */
export interface HookDTO {
  id: string;
  card: Card;
  /** Read out at the counter. */
  code: string;
  /** "tries": it is at home, and they try it on there. "fits": they have a coat that fits, and nobody knows their size any more. */
  status: "asked" | "waiting" | "ready" | "tries" | "fits";
  /** May the size, and only the size, be put on a tag? */
  show: boolean;
  /** null once a coat fits. */
  sleeveReach: number | null;
  flatWidth: number | null;
  /** They have a coat on, from here or not. Without one they come first. */
  has: boolean;
  /** The one they have on, if it is from here. */
  wears: SmallCoatDTO | null;
  /** The one that is kept for them, or that they try on. */
  coat: SmallCoatDTO | null;
  /** The picture of the bigger kid on this link who has outgrown what they try on. */
  from: Card | null;
  /** When somebody else gets it. Or, if they try it on at home, when it counts as one that fits. */
  until: string | null;
  pickup: string | null;
  /** Their last one, while it has not come back. Without a title if it is not from here. */
  old: SmallCoatDTO | null;
  /** Tried on at home, no good, and not back yet. */
  back: SmallCoatDTO[];
}

/** Everything behind one link. */
export interface PoolResponse {
  key: string;
  hooks: HookDTO[];
}

const needSchema = { sleeveReach: lengthSchema, flatWidth: lengthSchema, /** They have one that is too small. Otherwise they have none. */ has: z.boolean() };

export const joinSchema = z.strictObject({
  /** The link it goes on. null: a new one. */
  key: keySchema.nullable(),
  card: z.enum(CARDS),
  ...needSchema,
  show: z.boolean(),
});
export type JoinRequest = z.infer<typeof joinSchema>;

export const hooksSchema = z.discriminatedUnion("act", [
  z.strictObject({ act: z.literal("look"), key: keySchema }),
  /** It got too small, or it is gone. */
  z.strictObject({ act: z.literal("measure"), key: keySchema, id: idSchema, ...needSchema }),
  /** `coat`: the one their page shows. By now another one may be kept for them. */
  z.strictObject({ act: z.literal("not-this-one"), key: keySchema, id: idSchema, coat: idSchema }),
  /** Tried on at home. */
  z.strictObject({ act: z.literal("it-fits"), key: keySchema, id: idSchema, coat: idSchema }),
  z.strictObject({ act: z.literal("show"), key: keySchema, id: idSchema }),
  z.strictObject({ act: z.literal("keep-private"), key: keySchema, id: idSchema }),
  z.strictObject({ act: z.literal("take-down"), key: keySchema, id: idSchema }),
  /** The old link opens nothing any more. */
  z.strictObject({ act: z.literal("new-link"), key: keySchema }),
]);
export type HooksRequest = z.infer<typeof hooksSchema>;

export const askSchema = z.strictObject({
  sleeveReach: lengthSchema,
  flatWidth: lengthSchema,
  show: z.boolean(),
  /** A coat on the rail they want kept for them. */
  coat: idSchema.nullable(),
});
export type AskRequest = z.infer<typeof askSchema>;

export const familySchema = z.strictObject({
  key: keySchema,
  act: z.enum(["look", "show", "keep-private", "take-down", "keep-hook"]),
  /** For a hook: its picture. */
  card: z.enum(CARDS).optional(),
});
export type FamilyRequest = z.infer<typeof familySchema>;

/* ------------------------------ the counter ----------------------------- */

export interface StaffCoatDTO extends Omit<CoatDTO, "state" | "no"> {
  no: string | null;
  audience: Audience;
  state: "rail" | "aside";
  /** Does the closet want a small coat for this one? */
  asks: boolean;
  /** For small coats: the pickup code it is kept under. */
  keptFor: string | null;
  /** When a coat that is kept goes back on the rail. */
  until: string | null;
  /** Can it be sent to Clothsy at all? Needs a photo of the real coat, and not one that Clothsy has refused. */
  photographed: boolean;
  /** Clothsy began its picture in an earlier run, and nobody has it yet. That is paid for: it only has to be fetched. */
  paid: boolean;
}

export interface StaffHangerDTO {
  id: string;
  code: string;
  /** What people call it: "10", "age 8". Typed by a volunteer, never public. */
  size: string;
  sleeveReach: number;
  flatWidth: number;
  status: "asked" | "waiting" | "ready";
  show: boolean;
  /** Numbers of the tags that ask for this size right now. */
  tags: string[];
  coatTitle: string | null;
  /** In the coat pool: do they have a coat on that is too small, or none? null: not in it, so nobody asked. */
  has: boolean | null;
  /** A coat was kept for them twice and nobody came. None is kept until somebody opens their link. */
  rests: boolean;
  /** Made up, in a practice closet. */
  example: boolean;
}

export interface RunItemDTO {
  id: string;
  no: string | null;
  title: string;
  color: string;
  state: "waiting" | "making" | "saving" | "done" | "failed" | "stopped";
  /** Orders in front of it while it waits. */
  ahead: number;
  /** How long it took. While it is being made: how long it has been going. */
  ms: number | null;
  message: string | null;
}

export interface RunDTO {
  startedAt: string;
  finishedAt: string | null;
  /** From the start to the end, or to now, on this server's clock. */
  elapsedMs: number;
  items: RunItemDTO[];
  /** As Clothsy reports them. null when they could not be read. */
  creditsBefore: number | null;
  creditsAfter: number | null;
  /** The most coats this server starts in one minute. */
  perMinute: number;
  /** Visitors whose own picture is waiting or being made now. They go first. */
  visitors: number;
}

/** A coat of the app's own, for somebody trying out the practice counter without one. */
export interface ExampleDTO {
  id: string;
  title: string;
  color: string;
  audience: Audience;
  lengths: LengthsDTO;
  hung: HungDTO | null;
}

export interface CounterResponse {
  name: string;
  practice: boolean;
  staff: { available: boolean; locked: boolean };
  mode: AppMode;
  tryOnReady: boolean;
  /** `until` is a day: the release ends with it. */
  model: { picture: PictureDTO; until: string } | null;
  coats: StaffCoatDTO[];
  small: StaffCoatDTO[];
  waiting: StaffHangerDTO[];
  /** Coats at home that may come back: old ones of kids who have a better one now, and what somebody tries on there. By the code they say. */
  out: Array<{ code: string; coat: SmallCoatDTO }>;
  /** Old coats that are back and have not been looked over. One that is not from here has no title and no lengths yet. */
  basket: SmallCoatDTO[];
  /** The one coat that would help the most kids, one after the other, if it came in. null: none would help more than one. */
  best: { sleeveReach: number; flatWidth: number; helps: number } | null;
  /** Numbers whose other half is still at the closet, oldest first. */
  openHalves: string[];
  run: RunDTO | null;
  credits: number | null;
  /** The number the next paper tag should carry. */
  nextNo: string;
  counts: CountsDTO;
  /** Practice closet only: coats that can still be hung or handed in. */
  examples: ExampleDTO[];
  /** Practice closet only: the picture that is wrong on purpose, and what somebody said about it. */
  trick: { no: string; part: WrongPart; said: boolean | null } | null;
  /** Practice closet only: made once more, one of the pictures would be wrong on purpose. */
  trickNext: boolean;
}

const noSchema = z.string().trim().regex(/^\d{1,4}$/);
const sizeSchema = z.string().trim().max(12);
const codeSchema = z.string().trim().min(4).max(12);

/** Sent with the photo when a coat is hung. */
export const hangSchema = z.strictObject({
  title: z.string().trim().min(1).max(TITLE_MAX),
  /** The number on the paper tag. null: take the next free one. */
  no: noSchema.nullable(),
  lengths: lengthsSchema,
  /** Only coats the closet can spare ask for a small one. */
  asks: z.boolean(),
  /** Practice closet only: hang a built-in coat, with no photo to take. */
  example: idSchema.nullable(),
});
export type HangRequest = z.infer<typeof hangSchema>;

export const modelSchema = z.strictObject({
  /** Signed on paper: public display, the film, and Clothsy's AI training. */
  release: z.literal(true),
  terms: z.literal(TERMS_DATE),
  /** The day the release ends. Every picture of the volunteer goes that day. */
  until: z.iso.date(),
});
export type ModelRequest = z.infer<typeof modelSchema>;

export const handInSchema = z.strictObject({
  title: z.string().trim().min(1).max(TITLE_MAX),
  color: z.string().regex(/^#[0-9a-f]{6}$/).nullable(),
  lengths: lengthsSchema,
  /** The number on the grown-up's half, if they have it with them. */
  no: noSchema.nullable(),
  /** "Was this coat already on its way to a charity?" null: not asked. */
  already: z.boolean().nullable(),
  /** One from the basket that is not from here. It is taped now, and it completes no tag. */
  old: idSchema.optional(),
  /** Practice closet only: a built-in small coat, with no photo to take. */
  example: idSchema.nullable(),
});
export type HandInRequest = z.infer<typeof handInSchema>;

/** Everything a volunteer can do that needs no picture. */
export const counterActSchema = z.discriminatedUnion("act", [
  /** `picture`: the address of the one that was held against the real coat. By now there may be another. */
  z.strictObject({ act: z.literal("true"), id: idSchema, picture: z.string().max(300) }),
  z.strictObject({ act: z.literal("not-true"), id: idSchema, picture: z.string().max(300), wrong: z.enum(WRONG_PARTS) }),
  z.strictObject({ act: z.literal("remove"), id: idSchema }),
  /** `ids`: these. null: all that have no picture yet. `offered`: how many the button said, so that nobody pays for more. */
  z.strictObject({ act: z.literal("dress"), ids: z.array(idSchema).max(60).nullable(), offered: z.number().int().min(0).optional() }),
  z.strictObject({ act: z.literal("stop") }),
  z.strictObject({ act: z.literal("remove-model") }),
  /** `kept`: what the counter's page said. Is somebody at home counting on it? */
  z.strictObject({ act: z.literal("hand-over"), no: noSchema, kept: z.boolean() }),
  z.strictObject({ act: z.literal("let-go"), no: noSchema }),
  /** It was the wrong number that went home. */
  z.strictObject({ act: z.literal("take-back"), no: noSchema }),
  z.strictObject({ act: z.literal("missing"), size: sizeSchema, sleeveReach: lengthSchema, flatWidth: lengthSchema, show: z.boolean() }),
  z.strictObject({ act: z.literal("hang-up"), id: idSchema }),
  z.strictObject({ act: z.literal("take-down"), id: idSchema }),
  z.strictObject({ act: z.literal("filled"), id: idSchema }),
  /** A small coat straight off the rail for kids, on a child. `code`: one who is in line. */
  z.strictObject({ act: z.literal("small-home"), id: idSchema, code: codeSchema.optional() }),
  /** `id`: the coat the volunteer has in hand. "tries": they take it home to try it on. */
  z.strictObject({ act: z.literal("collected"), code: codeSchema, id: idSchema, how: z.enum(["fits", "no", "tries"]) }),
  /** One from `out` is here. */
  z.strictObject({ act: z.literal("old-back"), code: codeSchema, id: idSchema }),
  /** They keep it, and nobody asks again. */
  z.strictObject({ act: z.literal("old-stays"), code: codeSchema }),
  /** An old one is clean and whole, and goes to the next kid. */
  z.strictObject({ act: z.literal("wearable"), id: idSchema }),
  /** Practice closet only: as it was in the beginning. */
  z.strictObject({ act: z.literal("start-again") }),
]);
export type CounterAct = z.infer<typeof counterActSchema>;

/** What just happened, so the page can say it in one line. */
export interface CounterDone {
  state: CounterResponse;
  said:
    | { kind: "hung"; id: string; no: string; title: string; ask: AskDTO | null; cut: boolean }
    /** `moves`: how many kids can move up, one after the other, because of it. */
    | { kind: "handed-in"; id: string; title: string; no: string | null; code: string | null; moves: number }
    | { kind: "missing"; code: string; key: string }
    /**
     * `asked`: its tag has a half with a hole in it.
     * `torn`: that half is on a small coat already, so there is nothing left to tear.
     * `key`: only for somebody who took it off the rail here. Nobody has given them their link yet.
     */
    | { kind: "handed-over"; no: string; title: string; asked: boolean; torn: boolean; key: string | null }
    /** `old`: in the coat pool, and they had another one. It may come back now. No title: it is not from here. */
    | { kind: "collected"; how: "fits" | "no" | "tries"; old: SmallCoatDTO | null }
    | { kind: "wearable"; title: string; code: string | null; moves: number }
    /** Another closet hangs here now, and it looks like the first one. */
    | { kind: "started-again" }
    | { kind: "ok" };
}

/** What the family's private link opens, and what the page needs to make it. */
export interface AskedResponse {
  key: string;
  family: FamilyDTO;
}

/* ------------------------------ see it on me ---------------------------- */

/**
 * The browser names a coat on the rail and nothing more. The server looks up
 * its picture and title, so nobody can try on, or pay for, anything else.
 */
export const createTryOnRequestSchema = z.strictObject({
  photo: keySchema,
  coat: idSchema,
  terms: z.literal(TERMS_DATE),
  /** One id per intentional tap. Retries of that tap reuse it. */
  requestId: z.uuid(),
});
export type CreateTryOnRequest = z.infer<typeof createTryOnRequestSchema>;

export const seenSchema = z.strictObject({ ms: z.number().int().min(0).max(30 * 60_000) });

export const codeRequestSchema = z.strictObject({ code: z.string().min(1).max(200) });

export interface UploadResponse {
  photo: string;
  /** ISO time after which the upload can no longer be used. */
  expiresAt: string;
  calls: ProviderCall[];
}

export interface TryOnResponse {
  job: string;
  status: TryOnStatus;
  /** While pending: waiting for a turn, being asked for, not taken and about to be asked for again, or being made. */
  stage: "queued" | "asking" | "again" | "making" | "finished";
  /** People in front of this one while it is queued. */
  ahead: number;
  resultUrl: string | null;
  message: string | null;
  kind: AppMode;
  /** Everything this server has asked the try-on service for this picture. */
  calls: ProviderCall[];
  /** Once it is there: milliseconds from the order to the picture, on this server's clock. */
  took: number | null;
}

/* -------------------------------- errors -------------------------------- */

export interface ApiErrorBody {
  error: string;
  code: string;
  retryAfterSeconds?: number;
  /** Which input the problem is about, when the server can tell. */
  field?: ImageKind;
}
