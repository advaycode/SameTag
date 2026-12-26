import "server-only";

import type { Lengths } from "@/lib/closet/match";
import { UM_PER_CM } from "@/lib/measure/units";
import {
  MAX_UPLOAD_REQUEST_BYTES,
  counterActSchema,
  handInSchema,
  hangSchema,
  modelSchema,
  type Audience,
  type CounterDone,
  type CounterResponse,
} from "@/lib/shared/contract";

import type { Closet, Where } from "../closet/closet";
import { keepPicture } from "../closet/pictures";
import { practiceExample } from "../closet/practice";
import type { StartAnswer } from "../closet/run";
import type { Cut, NewPiece, Photo } from "../closet/store";
import { counterView, pictureDTO } from "../closet/view";
import type { AppContext } from "../context";
import { cutGarment } from "../cutout";
import { ensureSession, failure, guardWrite, json, readForm, readJson, takeLimits } from "../http";
import { intakeImage } from "../image-intake";
import { LIMITS } from "../rate-limit";
import { forgetIn, type Session } from "../session-store";
import { closetOf, guardStaff, staffState } from "./access";

/** The counter: everything a volunteer does. Every request needs their code. */

export async function counterState(ctx: AppContext, closet: Closet, session: Session | null): Promise<CounterResponse> {
  const credits = await closet.budget.credits();
  return { ...counterView(closet, { credits }), staff: staffState(ctx, closet.where, session) };
}

type Ready = { closet: Closet; session: Session; headers: Record<string, string> };

/** Every counter request starts here. */
function enter(ctx: AppContext, request: Request, where: Where, write: boolean): Ready | Response {
  if (write) {
    const blocked = guardWrite(ctx, request);
    if (blocked) return blocked;
  }
  const { session, headers } = ensureSession(ctx, request);
  const denied = guardStaff(ctx, where, session);
  if (denied) {
    for (const [name, value] of Object.entries(headers)) denied.headers.set(name, value);
    return denied;
  }
  return { closet: closetOf(ctx, where, session), session, headers };
}

async function done(ctx: AppContext, { closet, session, headers }: Ready, said: CounterDone["said"], status = 200): Promise<Response> {
  const body: CounterDone = { state: await counterState(ctx, closet, session), said };
  return json(status, body, headers);
}

export async function handleCounter(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const at = enter(ctx, request, where, false);
  if (at instanceof Response) return at;
  return json(200, await counterState(ctx, at.closet, at.session), at.headers);
}

/* --------------------------------- photos -------------------------------- */

type Shot = { ok: true; photo: Photo | null; cut: Cut | null; color: string } | { ok: false; response: Response };

/**
 * How big the coat is in its picture, from what the tape says, so all coats
 * on a rail hang at the same scale. It is a drawing scale and nothing else:
 * no length is ever read off a photo.
 */
function pixelsPerCm(height: number, lengths: Lengths, audience: Audience): number {
  const back = lengths.backLength ?? (audience === "child" ? 54 : 88) * UM_PER_CM;
  // The tape starts at the seam under the collar. The picture starts above it.
  return height / (back / UM_PER_CM + 4);
}

/** Check a photo of a coat, keep the copy that will be sent, and lift the coat off the floor. */
async function shoot(ctx: AppContext, at: Ready, file: FormDataEntryValue | null, lengths: Lengths, audience: Audience): Promise<Shot> {
  if (!(file instanceof Blob) || file.size === 0) return { ok: true, photo: null, cut: null, color: "#8d9296" };
  const limited = takeLimits(ctx, [
    [`shoot:${at.closet.where}:${at.session.id}`, LIMITS.coatPhotosPerSession],
    [`shoot:${at.closet.where}`, LIMITS.coatPhotosGlobal],
  ]);
  if (limited) return { ok: false, response: limited };
  const field = "garment" as const;
  const checked = await intakeImage(new Uint8Array(await file.arrayBuffer()));
  if (!checked.ok) return { ok: false, response: failure(checked.code === "IMAGE_TOO_LARGE" ? 413 : 400, checked.code, checked.message, { field }, at.headers) };
  const photo = await keepPicture(at.closet.pictures, checked.bytes);
  if (!photo) return { ok: false, response: failure(400, "IMAGE_UNREADABLE", "The file could not be read as an image.", { field }, at.headers) };
  const { cutout, color } = await cutGarment(checked.bytes);
  let cut: Cut | null = null;
  if (cutout) {
    const sha = at.closet.pictures.put(cutout.bytes, "image/webp");
    cut = {
      sha,
      file: null,
      type: "image/webp",
      width: cutout.width,
      height: cutout.height,
      wall: ["#ffffff", "#ffffff"],
      ppcm: pixelsPerCm(cutout.height, lengths, audience),
      ...cutout.points,
      hanger: false,
    };
  }
  return { ok: true, photo, cut, color };
}

async function readParts(request: Request, name: string, headers: Record<string, string>): Promise<{ ok: true; file: FormDataEntryValue | null; meta: unknown } | { ok: false; response: Response }> {
  const read = await readForm(request, MAX_UPLOAD_REQUEST_BYTES, "garment", headers);
  if (!read.ok) return read;
  const raw = read.form.get(name);
  let meta: unknown = null;
  try {
    meta = typeof raw === "string" && raw.length < 4096 ? JSON.parse(raw) : null;
  } catch {
    /* the schema says no */
  }
  return { ok: true, file: read.form.get("file"), meta };
}

/** A grown-up's coat goes on the rail. */
export async function handleHang(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const at = enter(ctx, request, where, true);
  if (at instanceof Response) return at;
  const { closet, headers } = at;
  const parts = await readParts(request, "coat", headers);
  if (!parts.ok) return parts.response;
  const parsed = hangSchema.safeParse(parts.meta);
  if (!parsed.success) return failure(400, "BAD_REQUEST", "Something about this coat is missing or not a length.", {}, headers);
  const { title, no, lengths, asks, example } = parsed.data;
  const taken = () => failure(409, "NUMBER_TAKEN", `Number ${no} is already on another tag.`, {}, headers);
  if (no !== null && !closet.store.isFreeNo(no)) return taken();

  let coat: NewPiece | null;
  if (example !== null) {
    coat = where === "practice" ? practiceExample(example, "adult") : null;
    if (!coat) return failure(400, "BAD_REQUEST", "There is no such example.", {}, headers);
  } else {
    const shot = await shoot(ctx, at, parts.file, lengths, "adult");
    if (!shot.ok) return shot.response;
    // The picture is what makes somebody want this coat.
    if (!shot.photo) return failure(400, "PHOTO_NEEDED", "Add a photo of the coat.", { field: "garment" }, headers);
    coat = { title, color: shot.color, lengths, photo: shot.photo, cut: shot.cut };
  }
  // While the photo was being cut out, somebody else may have been quicker.
  if (no !== null && !closet.store.isFreeNo(no)) return taken();
  const piece = closet.store.hang({ ...coat, no, asks });
  if (!piece) return failure(409, "CLOSET_FULL", "The rail is full.", {}, headers);
  return done(ctx, at, { kind: "hung", id: piece.id, no: piece.no!, title: piece.title, ask: closet.store.ask(piece), cut: piece.cut !== null }, 201);
}

/** A small coat comes over the counter. Never turned away for its size. */
export async function handleHandIn(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const at = enter(ctx, request, where, true);
  if (at instanceof Response) return at;
  const { closet, headers } = at;
  const parts = await readParts(request, "coat", headers);
  if (!parts.ok) return parts.response;
  const parsed = handInSchema.safeParse(parts.meta);
  if (!parsed.success) return failure(400, "BAD_REQUEST", "Something about this coat is missing or not a length.", {}, headers);
  const { title, color, lengths, no, already, example } = parsed.data;
  if (no !== null && !closet.store.tagByNo(no)) return failure(404, "TAG_UNKNOWN", `No coat has left, or is being kept, with number ${no}.`, {}, headers);

  let coat: NewPiece | null;
  if (example !== null) {
    coat = where === "practice" ? practiceExample(example, "child") : null;
    if (!coat) return failure(400, "BAD_REQUEST", "There is no such example.", {}, headers);
  } else {
    const shot = await shoot(ctx, at, parts.file, lengths, "child");
    if (!shot.ok) return shot.response;
    coat = { title, color: shot.photo ? shot.color : (color ?? shot.color), lengths, photo: shot.photo, cut: shot.cut };
  }
  const result = closet.store.handIn({ ...coat, no, already });
  if (!result) return failure(409, "CLOSET_FULL", "The rail is full.", {}, headers);
  return done(ctx, at, { kind: "handed-in", id: result.piece.id, title: result.piece.title, no: result.tag?.no ?? null, code: result.hanger?.code ?? null }, 201);
}

const DAY = 24 * 60 * 60 * 1000;

/** The volunteer's photo. Everything made from an earlier one goes at once. */
export async function handleModel(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const at = enter(ctx, request, where, true);
  if (at instanceof Response) return at;
  const { closet, headers } = at;
  if (where === "practice") return failure(403, "PRACTICE_ONLY", "The volunteer in the practice closet is a dummy.", {}, headers);
  const parts = await readParts(request, "release", headers);
  if (!parts.ok) return parts.response;
  // The release is checked before the photo is looked at.
  const parsed = modelSchema.safeParse(parts.meta);
  if (!parsed.success) return failure(403, "RELEASE_REQUIRED", "The signed release, today's terms and an end date are needed first.", { field: "person" }, headers);
  const until = Date.parse(`${parsed.data.until}T23:59:59Z`);
  if (!(until > ctx.now() && until < ctx.now() + 3 * 366 * DAY)) return failure(400, "BAD_END_DATE", "The end date has to be in the next three years.", { field: "person" }, headers);
  const field = "person" as const;
  if (!(parts.file instanceof Blob)) return failure(400, "PHOTO_NEEDED", "Add the volunteer's photo.", { field }, headers);
  const checked = await intakeImage(new Uint8Array(await parts.file.arrayBuffer()));
  if (!checked.ok) return failure(checked.code === "IMAGE_TOO_LARGE" ? 413 : 400, checked.code, checked.message, { field }, headers);
  const photo = await keepPicture(closet.pictures, checked.bytes);
  if (!photo) return failure(400, "IMAGE_UNREADABLE", "The file could not be read as an image.", { field }, headers);
  closet.run.stop();
  closet.store.setModel({ photo, terms: parsed.data.terms, until });
  return done(ctx, at, { kind: "ok" }, 201);
}

/* ---------------------------------- acts --------------------------------- */

const NOT_STARTED: Record<Exclude<StartAnswer, "started">, [number, string, string]> = {
  unavailable: [503, "LIVE_UNAVAILABLE", "This server has no Clothsy key."],
  "no-model": [409, "NO_MODEL", "Add the volunteer's photo first."],
  "old-terms": [409, "RELEASE_OLD", "The release was signed for other terms."],
  "photo-refused": [422, "PERSON_PHOTO_REJECTED", "Clothsy did not accept the volunteer's photo."],
  nothing: [409, "NOTHING_TO_DRESS", "Every coat already has a picture."],
  busy: [409, "RUN_BUSY", "The rail is already being dressed."],
};

export async function handleAct(ctx: AppContext, request: Request, where: Where): Promise<Response> {
  const at = enter(ctx, request, where, true);
  if (at instanceof Response) return at;
  const { closet, headers } = at;
  const parsed = counterActSchema.safeParse(await readJson(request, 8192));
  if (!parsed.success) return failure(400, "BAD_REQUEST", "That request was not valid.", {}, headers);
  const act = parsed.data;
  const { store, run } = closet;
  const missing = (code: string, message: string) => failure(404, code, message, {}, headers);
  const ok = (worked: boolean) => (worked ? done(ctx, at, { kind: "ok" }) : missing("ALREADY_DONE", "That is not here any more."));

  switch (act.act) {
    case "true":
    case "not-true": {
      const picture = store.piece(act.id)?.worn?.picture;
      // Only what somebody has looked at. Another one may have taken its place since.
      const same = picture !== undefined && pictureDTO(where, picture).url === act.picture;
      return ok(same && store.judge(act.id, act.act === "true", act.act === "true" ? null : act.wrong));
    }
    case "remove":
      return ok(store.remove(act.id));
    case "dress": {
      // Somebody has hung another coat since the button said what it costs. The page looks again and says the new number.
      if (act.ids === null && act.offered !== undefined && run.missing().length > act.offered) return failure(409, "ALREADY_DONE", "There are more coats now.", {}, headers);
      const answer = run.start(act.ids);
      if (answer === "started") return done(ctx, at, { kind: "ok" }, 202);
      const [status, code, message] = NOT_STARTED[answer];
      return failure(status, code, message, {}, headers);
    }
    case "stop":
      run.stop();
      return done(ctx, at, { kind: "ok" });
    case "remove-model":
      run.stop();
      return ok(store.removeModel());
    case "hand-over": {
      // Whoever has just kept it at home would read that it went home with them.
      if (!act.kept && store.tagByNo(act.no)?.status === "aside") return missing("ALREADY_DONE", "Somebody at home has just kept that one.");
      const tag = store.handOver(act.no);
      if (!tag) return missing("TAG_UNKNOWN", `There is no coat with number ${act.no} on the rail.`);
      const key = tag.holder === "" ? tag.key : null;
      return done(ctx, at, { kind: "handed-over", no: tag.no, title: store.pieceOf(tag)?.title ?? "", asked: tag.askFor !== null, torn: tag.small !== null, key });
    }
    case "let-go": {
      const tag = store.tagByNo(act.no);
      return ok(tag !== null && store.letGo(tag.key));
    }
    case "take-back":
      return ok(store.takeBack(act.no));
    case "missing": {
      const { size, sleeveReach, flatWidth, show } = act;
      const hanger = store.askForSize({ size, sleeveReach, flatWidth, show, up: true });
      if (!hanger) return failure(409, "CLOSET_FULL", "The list is full.", {}, headers);
      return done(ctx, at, { kind: "missing", code: hanger.code, key: hanger.key }, 201);
    }
    case "hang-up":
      return ok(store.hangUp(act.id));
    case "take-down":
      return ok(store.takeDown(act.id));
    case "filled":
      return ok(store.filledElsewhere(act.id));
    case "small-home":
      return ok(store.smallHome(act.id));
    case "collected": {
      const hanger = store.collected(act.code, act.fit);
      if (!hanger) return missing("CODE_UNKNOWN", "Nothing is ready under that code.");
      return done(ctx, at, { kind: "collected", fit: act.fit });
    }
    case "start-again":
      if (where !== "practice") return failure(403, "PRACTICE_ONLY", "Only a practice closet can start again.", {}, headers);
      ctx.practice.forget(at.session.id);
      // The dummy that stood in for this visitor was only known there.
      forgetIn(at.session, "practice");
      return done(ctx, { ...at, closet: closetOf(ctx, where, at.session) }, { kind: "started-again" });
  }
}
