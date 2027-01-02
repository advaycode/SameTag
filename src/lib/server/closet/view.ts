import "server-only";

import type {
  CoatDTO,
  CounterResponse,
  FamilyDTO,
  HookDTO,
  HungDTO,
  PictureDTO,
  PoolResponse,
  SmallCoatDTO,
  SmallResponse,
  StaffCoatDTO,
  TagDTO,
  WornDTO,
} from "@/lib/shared/contract";

import { publicWorn, type Closet, type Where } from "./closet";
import { practiceExamples, WRONG_ON_PURPOSE } from "./practice";
import { holderOf, rests, type Cut, type Hanger, type Photo, type Piece, type Tag, type Worn } from "./store";

/**
 * What leaves this server, and nothing more. Everything a page can ever learn
 * about a child, a volunteer or a visitor passes through this file.
 */

export const NO_VOLUNTEER_YET = "#dfe3e5";

/** The wall in the volunteer's photo. Every page of a closet stands in front of it. */
export const wallOf = (closet: Closet): string => closet.store.model?.photo.wall[0] ?? NO_VOLUNTEER_YET;

const url = (where: Where, photo: Photo) => photo.file ?? `/api/${where}/pictures/${photo.sha}`;

export function pictureDTO(where: Where, photo: Photo): PictureDTO {
  return { url: url(where, photo), width: photo.width, height: photo.height, wall: photo.wall };
}

function hungDTO(where: Where, cut: Cut | null): HungDTO | null {
  if (!cut) return null;
  return { url: url(where, cut), width: cut.width, height: cut.height, ppcm: cut.ppcm, hook: cut.hook, cuffL: cut.cuffL, cuffR: cut.cuffR, hanger: cut.hanger };
}

function wornDTO(where: Where, worn: Worn | null): WornDTO | null {
  if (!worn) return null;
  return { picture: pictureDTO(where, worn.picture), ai: worn.by === "live", checked: worn.verdict, wrong: worn.wrong, ms: worn.ms, calls: worn.calls };
}

const time = (at: number | null) => (at === null ? null : new Date(at).toISOString());

/** The rail as this visitor sees it: every coat, and which one is theirs. */
export function railCoats(closet: Closet, sessionId: string | null): CoatDTO[] {
  const { store, where } = closet;
  const holder = sessionId ? holderOf(sessionId) : null;
  return store
    .pieces("adult")
    .filter((piece) => piece.no !== null)
    .map((piece) => {
      const tag = piece.status === "aside" ? store.tagOf(piece.id) : null;
      return {
        id: piece.id,
        no: piece.no!,
        title: piece.title,
        color: piece.color,
        lengths: piece.lengths,
        hung: hungDTO(where, piece.cut),
        worn: wornDTO(where, publicWorn(closet, piece)),
        ask: tag ? tag.asked : store.ask(piece),
        state: piece.status === "rail" ? "rail" : holder !== null && tag?.holder === holder ? "mine" : "aside",
      };
    });
}

/** What is kept for this visitor. */
export function theirTags(closet: Closet, sessionId: string | null): TagDTO[] {
  return sessionId ? closet.store.tagsOf(sessionId).flatMap((tag) => tagDTO(closet, tag) ?? []) : [];
}

export function tagDTO(closet: Closet, tag: Tag): TagDTO | null {
  const piece = closet.store.pieceOf(tag);
  if (!piece) return null;
  return {
    key: tag.key,
    no: tag.no,
    title: piece.title,
    color: piece.color,
    hung: hungDTO(closet.where, piece.cut),
    printed: tag.asked,
    ask: closet.store.askOfTag(tag),
    status: tag.status,
    until: tag.status === "aside" ? time(tag.expiresAt) : null,
    pickup: tag.status === "aside" ? closet.pickup : null,
    other: !tag.small ? "closet" : tag.small.fit === true ? "home" : "small-coat",
    moved: tag.small ? closet.store.movedBy(tag.small.pieceId) : 0,
  };
}

export function smallCoat(where: Where, piece: Piece): SmallCoatDTO {
  return { id: piece.id, title: piece.title, color: piece.color, lengths: piece.lengths, hung: hungDTO(where, piece.cut) };
}

/** Children's coats that are free to take. Never who they came from. */
export function smallView(closet: Closet): SmallResponse {
  const coats = closet.store.pieces("child").filter((piece) => piece.status === "rail");
  return { name: closet.name, practice: closet.where === "practice", coats: coats.map((piece) => smallCoat(closet.where, piece)) };
}

export function familyDTO(closet: Closet, hanger: Hanger): FamilyDTO {
  const piece = hanger.status === "ready" && hanger.pieceId ? closet.store.piece(hanger.pieceId) : null;
  return {
    code: hanger.code,
    status: hanger.status,
    show: hanger.show,
    sleeveReach: hanger.sleeveReach,
    flatWidth: hanger.flatWidth,
    coat: piece ? smallCoat(closet.where, piece) : null,
    until: hanger.status === "ready" ? time(hanger.readyUntil) : null,
    pickup: hanger.status === "ready" ? closet.pickup : null,
    pool: hanger.hook !== undefined,
  };
}

/** Everything behind one link to the coat pool. Coats that have gone home are seen only by whoever wears them. */
export function poolView(closet: Closet, key: string, hangers: readonly Hanger[]): PoolResponse {
  const coat = (id: string | null) => {
    const piece = closet.store.worn(id);
    return piece ? smallCoat(closet.where, piece) : null;
  };
  return {
    key,
    hooks: hangers.flatMap((hanger): HookDTO[] => {
      const { id, hook, code, status, show } = hanger;
      if (!hook) return [];
      const ready = status === "ready";
      /** A smaller one is going to wear it. */
      const handed = hangers.some((other) => other.hook?.tries && other.pieceId !== null && other.pieceId === hook.old);
      return [
        {
          id,
          card: hook.card,
          code,
          status: status === "filled" ? "fits" : hook.tries ? "tries" : status,
          show,
          sleeveReach: hanger.sleeveReach || null,
          flatWidth: hanger.flatWidth || null,
          has: hook.own || hook.wears !== null,
          wears: coat(hook.wears),
          coat: ready ? coat(hanger.pieceId) : null,
          from: closet.store.handedDownBy(hanger),
          until: ready ? time(hanger.readyUntil) : null,
          pickup: ready && !hook.tries ? closet.pickup : null,
          old: hook.keeps || handed ? null : coat(hook.old),
          back: (hook.back ?? []).flatMap((each) => coat(each) ?? []),
        },
      ];
    }),
  };
}

function staffCoat(closet: Closet, piece: Piece, paid: ReadonlySet<string>): StaffCoatDTO {
  const { store, where } = closet;
  const hanger = piece.audience === "child" ? store.hangerFor(piece.id) : null;
  const tag = piece.audience === "adult" && piece.status === "aside" ? store.tagOf(piece.id) : null;
  // A picture from another engine, or of an earlier volunteer, is not this one's.
  const worn = piece.worn && piece.worn.by === closet.mode && piece.worn.model === store.model?.photo.sha ? piece.worn : null;
  return {
    id: piece.id,
    no: piece.no,
    title: piece.title,
    audience: piece.audience,
    color: piece.color,
    lengths: piece.lengths,
    hung: hungDTO(where, piece.cut),
    worn: wornDTO(where, worn),
    ask: tag ? tag.asked : store.ask(piece),
    state: piece.status === "aside" ? "aside" : "rail",
    asks: piece.asks,
    keptFor: hanger?.code ?? null,
    until: tag ? time(tag.expiresAt) : hanger ? time(hanger.readyUntil) : null,
    photographed: piece.photo !== null && !closet.uploads.isRefused(piece.photo.sha),
    paid: paid.has(piece.id),
  };
}

function trickOf(adults: readonly Piece[]): CounterResponse["trick"] {
  const piece = adults.find((one) => one.worn?.picture.sha === WRONG_ON_PURPOSE.sha);
  return piece?.worn && piece.no !== null ? { no: piece.no, part: WRONG_ON_PURPOSE.part, said: piece.worn.verdict } : null;
}

export function counterView(closet: Closet, options: { credits: number | null }): Omit<CounterResponse, "staff"> {
  const { store, where } = closet;
  const adults = store.pieces("adult");
  const small = store.pieces("child").filter(({ status }) => status !== "basket");
  const hangers = store.hangers();
  const used = new Set([...adults, ...small].map((piece) => piece.title));
  const model = store.model;
  const paid = closet.run.paid();
  const trick = where === "practice" ? trickOf(adults) : null;
  const best = store.best();
  return {
    name: closet.name,
    practice: where === "practice",
    mode: closet.mode,
    tryOnReady: closet.provider !== null,
    model: model ? { picture: pictureDTO(where, model.photo), until: new Date(model.until).toISOString().slice(0, 10) } : null,
    coats: adults.map((piece) => staffCoat(closet, piece, paid)),
    small: small.map((piece) => staffCoat(closet, piece, paid)),
    waiting: hangers.map((hanger) => ({
      id: hanger.id,
      code: hanger.code,
      size: hanger.size,
      sleeveReach: hanger.sleeveReach,
      flatWidth: hanger.flatWidth,
      status: hanger.status === "filled" ? "ready" : hanger.status,
      show: hanger.show,
      tags: adults.filter((piece) => piece.askFor === hanger.id && piece.no !== null).map((piece) => piece.no!),
      coatTitle: hanger.pieceId ? (store.piece(hanger.pieceId)?.title ?? null) : null,
      has: hanger.hook ? hanger.hook.own || hanger.hook.wears !== null : null,
      rests: hanger.status === "waiting" && rests(hanger),
      example: hanger.example === true,
    })),
    out: store.out().map(({ hanger, piece }) => ({ code: hanger.code, coat: smallCoat(where, piece) })),
    basket: store.basket().map((piece) => smallCoat(where, piece)),
    best: best && { ...best.need, helps: best.helps },
    openHalves: store.openHalves().map((tag) => tag.no),
    run: closet.run.view(),
    credits: options.credits,
    nextNo: store.nextNo(),
    counts: store.counts(),
    examples:
      where === "practice"
        ? practiceExamples()
            .filter((example) => !used.has(example.title))
            .map(({ cut, ...example }) => ({ ...example, hung: hungDTO(where, cut) }))
        : [],
    trick,
    trickNext: where === "practice" && trick === null && adults.some(({ title, worn }) => title === WRONG_ON_PURPOSE.title && worn !== null && worn.verdict !== false),
  };
}
