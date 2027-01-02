import "server-only";

import { UM_PER_CM } from "@/lib/measure/units";
import practice from "@/lib/practice/garments.json";
import pool from "@/lib/practice/pool.json";
import { TERMS_DATE, type Audience, type WrongPart } from "@/lib/shared/contract";

import { emptyCloset, type ClosetState, type Cut, type Hanger, type NewPiece, type Photo, type Piece } from "./store";

/**
 * What a practice closet starts with. The coats are the app's own renders. The
 * volunteer was made by an image model: nobody real is in these pictures (see
 * art/people). The three sizes that are waiting are examples. The pages say
 * all of that. Every count starts at zero, because nothing has happened yet.
 *
 * Somebody else, in another room and just as made up, stands in for whoever is
 * looking.
 */

interface PracticePicture {
  sha: string;
  file: string;
  width: number;
  height: number;
  wall: string[];
}

export interface PracticeGarment {
  id: string;
  for: string;
  title: string;
  color: string;
  cm: { sleeve: number; width: number; back: number };
  /** On the volunteer. */
  worn: PracticePicture | null;
  /** On the one who stands in for the visitor. */
  you: PracticePicture | null;
  hung: PracticePicture & { ppcm: number; hook: number[]; cuffL: number[]; cuffR: number[]; hanger: boolean };
}

const GARMENTS = practice.garments as PracticeGarment[];

/** Not on the rail yet, so whoever plays the volunteer has something to hang. The small ones all fit the first size below. */
export const EXAMPLES = ["rust-puffer", "sunny-puffer", "teal-fleece", "navy-parka"] as const;

/** Smaller ones, from the page of the coat pool. Whoever has put up a hook can play the one who hands in its coat, too. */
export const SMALLER = ["gray", "blue", "mint"] as const;

/** Sleeve and width in centimetres. The first one is what the examples can fill. */
const WAITING: ReadonlyArray<{ size: string; sleeve: number; width: number }> = [
  { size: "10", sleeve: 62, width: 41 },
  { size: "14", sleeve: 71, width: 48 },
  { size: "6", sleeve: 46, width: 34 },
];

/** This coat has the number that is on the printed example. The others are numbered along the rail. */
const NUMBERED = { id: "camel-overcoat", no: 27 };

const photoOf = (picture: PracticePicture, type: Photo["type"]): Photo => ({
  sha: picture.sha,
  file: picture.file,
  type,
  width: picture.width,
  height: picture.height,
  wall: [picture.wall[0] ?? "#ffffff", picture.wall[1] ?? "#ffffff"],
});

const point = (value: number[]): [number, number] => [value[0] ?? 0, value[1] ?? 0];

function cutOf(garment: PracticeGarment): Cut {
  const { hung } = garment;
  return { ...photoOf(hung, "image/webp"), ppcm: hung.ppcm, hook: point(hung.hook), cuffL: point(hung.cuffL), cuffR: point(hung.cuffR), hanger: hung.hanger };
}

const lengthsOf = (garment: PracticeGarment) => ({
  sleeveReach: garment.cm.sleeve * UM_PER_CM,
  flatWidth: garment.cm.width * UM_PER_CM,
  backLength: garment.cm.back * UM_PER_CM,
});

/** A coat that can be hung or handed in without taking a photo. */
export function practiceExample(id: string, audience: Audience): NewPiece | null {
  const smaller = audience === "child" ? smallerOnes().find((one) => one.id === id) : undefined;
  if (smaller) return { title: smaller.title, color: smaller.color, lengths: smaller.lengths, photo: smaller.cut, cut: smaller.cut };
  const garment = GARMENTS.find((one) => one.id === id && one.for === audience);
  if (!garment) return null;
  const cut = cutOf(garment);
  return { title: garment.title, color: garment.color, lengths: lengthsOf(garment), photo: cut, cut };
}

interface PracticeExample {
  id: string;
  title: string;
  color: string;
  audience: Audience;
  lengths: NewPiece["lengths"];
  cut: Cut;
}

export function practiceExamples(): PracticeExample[] {
  const garments = GARMENTS.filter((garment) => (EXAMPLES as readonly string[]).includes(garment.id)).map(
    (garment): PracticeExample => ({
      id: garment.id,
      title: garment.title,
      color: garment.color,
      audience: garment.for === "child" ? "child" : "adult",
      lengths: lengthsOf(garment),
      cut: cutOf(garment),
    }),
  );
  return [...garments, ...smallerOnes()];
}

const smallerOnes = (): PracticeExample[] =>
  pool
    .filter(({ id }) => (SMALLER as readonly string[]).includes(id))
    .map(({ id, title, color, sleeve, width, sha, hung: { url, hook, cuffL, cuffR, ...hung } }) => ({
      id,
      title,
      color,
      audience: "child",
      lengths: { sleeveReach: Math.round(sleeve * UM_PER_CM), flatWidth: Math.round(width * UM_PER_CM), backLength: null },
      cut: { ...hung, sha, file: url, type: "image/webp", wall: ["#ffffff", "#ffffff"], hook: point(hook), cuffL: point(cuffL), cuffR: point(cuffR) },
    }));

/** The photo that stands in for the visitor's own, so nobody has to send one to a pretend AI. */
export const STAND_IN: Photo = photoOf(practice.you, "image/jpeg");

/**
 * One picture comes out wrong on purpose, because that is what the checking is
 * for. Once somebody has said so, the next one of that coat is right.
 */
export const WRONG_ON_PURPOSE = {
  id: practice.wrong.id,
  title: GARMENTS.find((garment) => garment.id === practice.wrong.id)!.title,
  sha: practice.wrong.picture.sha,
  file: practice.wrong.picture.file,
  part: practice.wrong.part as WrongPart,
};

/** The picture that answers a simulated try-on: this coat on whoever was photographed. Without a picture of it, they wear no coat. */
export function practiceLook(title: string, volunteer: boolean, { mayBeWrong = false } = {}): string {
  const garment = GARMENTS.find((one) => one.title === title);
  if (volunteer && mayBeWrong && garment?.id === WRONG_ON_PURPOSE.id) return WRONG_ON_PURPOSE.file;
  return volunteer ? (garment?.worn ?? practice.bare).file : (garment?.you ?? practice.you).file;
}

export function practiceStart(now: number): ClosetState {
  const state = emptyCloset();
  const model = photoOf(practice.bare, "image/jpeg");
  state.model = { photo: model, addedAt: now, terms: TERMS_DATE, until: now + 365 * 24 * 60 * 60 * 1000 };
  state.hangers = WAITING.map(
    ({ size, sleeve, width }, index): Hanger => ({
      id: `example-${index + 1}`,
      key: `example-size-${index + 1}-no-child`,
      code: `EXA-${index + 1}01`,
      size,
      sleeveReach: sleeve * UM_PER_CM,
      flatWidth: width * UM_PER_CM,
      status: "waiting",
      read: true,
      show: true,
      since: now - (WAITING.length - index) * 1000,
      pieceId: null,
      readyUntil: null,
      doneAt: null,
      filledBy: null,
      tried: [],
      example: true,
    }),
  );
  const onRail = GARMENTS.filter((garment) => !(EXAMPLES as readonly string[]).includes(garment.id));
  const grownUps = onRail.filter((garment) => garment.for === "adult");
  const numbered = grownUps.findIndex((garment) => garment.id === NUMBERED.id);
  /** Along the rail, 0 for the numbered one. */
  const from = (garment: PracticeGarment) => grownUps.indexOf(garment) - Math.max(0, numbered);
  state.pieces = onRail.map((garment, index): Piece => {
    const adult = garment.for === "adult";
    const nth = from(garment);
    const sizes = state.hangers.length;
    return {
      id: garment.id,
      no: adult ? String(NUMBERED.no + nth) : null,
      title: garment.title,
      audience: adult ? "adult" : "child",
      color: garment.color,
      lengths: lengthsOf(garment),
      photo: cutOf(garment),
      cut: cutOf(garment),
      worn:
        adult && garment.worn
          ? { picture: photoOf(garment.worn, "image/jpeg"), by: "simulation", model: model.sha, madeAt: now, ms: null, calls: [], verdict: true, wrong: null }
          : null,
      attempt: 1,
      asks: adult,
      // That coat asks for the size the example coat can fill.
      askFor: adult ? state.hangers[((nth % sizes) + sizes) % sizes]!.id : null,
      status: "rail",
      createdAt: now - index * 1000,
      leftAt: null,
    };
  });
  return state;
}
