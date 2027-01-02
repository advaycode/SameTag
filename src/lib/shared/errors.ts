/**
 * Every failure somebody can meet, in the app's own words, and the one thing
 * to do about it. Logic branches on the stable `code`, never on the wording.
 */

export type Recovery =
  | "retry" // send the identical request again
  | "wait" // the same, after the time the server asked for
  | "new-photo" // this photo will never work, at least not with this coat
  | "agree" // the photo is still here, but it has to be sent, and agreed to, again
  | "code" // an access code is needed
  | "reload" // this page is out of date
  | "again" // nothing is left of the old request: a new, deliberate one is fine
  | "other-coat" // this coat is out, the others are not
  | "none";

export interface UiError {
  code: string;
  title: string;
  detail: string;
  action: Recovery;
  retryAfterSeconds?: number;
}

type Template = readonly [title: string, detail: string, action: Recovery];

const SAME = "Trying again sends the same request, so nothing counts twice.";
const COAT_STAYS = "The coat is still yours to take.";

const TEMPLATES = {
  // The way there and back
  NETWORK: ["The connection dropped", SAME, "retry"],
  TIMEOUT: ["That took too long", SAME, "retry"],
  RATE_LIMITED: ["Too many at once", "Wait a moment, then try again.", "wait"],
  INTERNAL_ERROR: ["Something broke on our side", SAME, "retry"],
  UNKNOWN: ["Something went wrong", SAME, "retry"],
  BAD_REQUEST: ["That did not arrive the way it should", "Reload the page and try again.", "reload"],
  METHOD_NOT_ALLOWED: ["That did not arrive the way it should", "Reload the page and try again.", "reload"],
  CROSS_SITE: ["That was blocked", "It did not come from this page. Reload it and try again.", "reload"],

  // The photo
  UNSUPPORTED_IMAGE: ["That is not a JPEG or a PNG", "Pick a photo saved as one of those.", "new-photo"],
  IMAGE_UNREADABLE: ["That photo would not open", "The file may be damaged. Pick another one.", "new-photo"],
  IMAGE_TOO_SMALL: ["That photo is too small", "It needs at least 256 pixels on its shorter side.", "new-photo"],
  IMAGE_TOO_LARGE: ["That photo is too big", "4 MB is the most Clothsy takes. Pick a smaller one.", "new-photo"],
  PAYLOAD_TOO_LARGE: ["That photo is too big", "4 MB is the most Clothsy takes. Pick a smaller one.", "new-photo"],
  PERSON_PHOTO_REJECTED: ["Clothsy could not use that photo", "It has to show exactly one adult, clearly. This one will not be sent again.", "new-photo"],
  IMAGE_REJECTED: ["Clothsy could not use one of the two photos", "Yours, or ours of the coat. It does not say which. Another photo of you may work, or another coat.", "new-photo"],
  INVALID_IMAGE_ID: ["Your photo has expired", "It is good for 24 hours. If you agree again, it is sent once more.", "agree"],
  CONSENT_REQUIRED: ["You have not agreed yet", "Nothing was sent.", "agree"],
  TERMS_CHANGED: ["Clothsy's terms have changed", "Reload the page to read the new ones first. Nothing was sent.", "reload"],

  // Making the picture
  START_FAILED: ["It could not be started", `No credit was used. ${SAME}`, "retry"],
  WITHDRAWN: ["Your photo was removed", "So no picture was made from it.", "new-photo"],
  UNAVAILABLE: ["Clothsy is not working right now", `${COAT_STAYS} ${SAME}`, "retry"],
  TRYON_FAILED: ["This one did not work", "Clothsy gave the credit back. You can try once more.", "again"],
  REQUEST_MISMATCH: ["That was not the same request", "Start again from the coat.", "again"],
  NOT_FOUND: ["That picture is gone", "This visit was cleared, or the server started again. Start over if you still want it.", "again"],
  RESULT_LOAD_FAILED: ["The picture would not load", "Its link works for 24 hours. Try to load it again.", "retry"],
  // Asking about it again is free. Making it again is not, and it would come from the same place.
  RESULT_BLOCKED: ["The picture came from a place we don't know", "So it is not shown. Whoever runs this closet has to look into it.", "retry"],
  GARMENT_REJECTED: ["This coat can't be tried on", `Clothsy did not accept our photo of it. ${COAT_STAYS}`, "other-coat"],
  NO_COAT_PHOTO: ["This coat can't be tried on yet", `Nobody has photographed it. ${COAT_STAYS}`, "other-coat"],
  ADULTS_ONLY: ["Trying on is for adults only", "For a child, a tape measure does the work.", "none"],

  // Credits and codes
  JUDGE_CODE_REQUIRED: ["This needs an access code", "Every picture costs the closet a credit. Everything else works without a code.", "code"],
  INVALID_JUDGE_CODE: ["That code did not work", "Check it and try again.", "code"],
  INSUFFICIENT_CREDITS: ["The closet is out of try-ons", COAT_STAYS, "none"],
  CREDIT_RESERVE: ["Try-ons are paused", `The last credits are being saved. ${COAT_STAYS}`, "none"],
  // One visit's own limit, or the one for everybody. The page says what is true for both.
  GENERATION_CAP: ["There are no more try-ons for now", `There are only so many, for each visit and for everyone together. ${COAT_STAYS}`, "none"],
  PROVIDER_AUTH: ["Try-ons are switched off", "Clothsy did not accept this server's key. Whoever runs this closet has to fix that.", "none"],
  LIVE_UNAVAILABLE: ["Try-ons are not set up here", `This server has no Clothsy key. ${COAT_STAYS}`, "none"],

  // Coats and tags
  COAT_GONE: ["That coat has gone home with someone", "Have a look at the others.", "other-coat"],
  COAT_TAKEN: ["Someone was quicker", "That coat is being kept for them. It comes back if they don't pick it up.", "other-coat"],
  TAG_LIMIT: ["Two coats are being kept for you already", "Let one go first, so there is enough for everyone.", "none"],
  KEPT_ENOUGH: ["Half of the coats are being kept already", "So this one stays on the rail for whoever comes first. Come by and take it.", "none"],
  TAG_UNKNOWN: ["Nothing has this number", "Check it on the paper tag.", "none"],

  // For a child
  ASK_LIMIT: ["That is as many sizes as one visit can leave", "A volunteer at the closet can write down more.", "none"],
  LIST_FULL: ["Our list is full for now", "Please ask at the closet. A volunteer can still write it down.", "none"],
  FAMILY_UNKNOWN: ["Nothing is waiting under this link", "Once a size is taken down or filled, nothing of it is kept for long.", "none"],
  CARD_TAKEN: ["Another kid on this link has that picture", "Pick a different one, so you can tell them apart.", "none"],
  HOOKS_ENOUGH: ["That is as many hooks as you can put up here", "A volunteer at the closet can write down more sizes.", "none"],

  // The counter
  VOLUNTEER_CODE_REQUIRED: ["The counter is for volunteers", "Type the volunteer code.", "code"],
  INVALID_VOLUNTEER_CODE: ["That code did not work", "Check it and try again.", "code"],
  VOLUNTEER_UNAVAILABLE: ["The counter is not set up here", "Whoever runs this server has to set SAMETAG_VOLUNTEER_CODE.", "none"],
  CLOSET_FULL: ["The list is full", "Something has to come off it first.", "none"],
  NUMBER_TAKEN: ["That number is on another coat", "Check the paper tag, or leave it empty for the next free number.", "none"],
  PHOTO_NEEDED: ["A photo is needed", "For a coat: lay it flat on a plain floor and take it from straight above.", "none"],
  PRACTICE_ONLY: ["Not in the practice closet", "The volunteer here is made up, and stays that way.", "none"],
  RELEASE_REQUIRED: ["The signed release comes first", "Without it, no photo of a volunteer is stored or sent.", "none"],
  BAD_END_DATE: ["That end date won't work", "Pick a day in the next three years.", "none"],
  NO_MODEL: ["There is no volunteer yet", "Add their photo first.", "none"],
  RELEASE_OLD: ["Clothsy's terms have changed", "The volunteer has to read the new ones and sign again. Nothing was sent.", "none"],
  NOTHING_TO_DRESS: ["Every coat has its picture", "Hang a new one first.", "none"],
  RUN_BUSY: ["The pictures are being made already", "Wait until it is done.", "none"],
  ALREADY_DONE: ["Somebody was quicker", "This is how it is now.", "none"],
  CODE_UNKNOWN: ["No coat is kept under that code", "Check it with the family: three letters and three digits.", "none"],
} as const satisfies Record<string, Template>;

export type ErrorCode = keyof typeof TEMPLATES;
export const ERROR_CODES = Object.keys(TEMPLATES) as ErrorCode[];

const known = (code: string | null | undefined): code is ErrorCode => typeof code === "string" && Object.hasOwn(TEMPLATES, code);

/** For an answer without a code of ours: a proxy, a gateway, a crashed server. None of that is Clothsy. */
const BY_STATUS: Record<number, ErrorCode> = {
  400: "BAD_REQUEST",
  402: "INSUFFICIENT_CREDITS",
  403: "CROSS_SITE",
  404: "NOT_FOUND",
  405: "METHOD_NOT_ALLOWED",
  413: "PAYLOAD_TOO_LARGE",
  429: "RATE_LIMITED",
  500: "INTERNAL_ERROR",
  502: "NETWORK",
  503: "NETWORK",
  504: "TIMEOUT",
};

export interface ErrorInput {
  code?: string | null;
  status?: number;
  message?: string | null;
  retryAfterSeconds?: number;
}

export function toUiError(input: ErrorInput): UiError {
  const code: ErrorCode = known(input.code) ? input.code : ((input.status !== undefined ? BY_STATUS[input.status] : undefined) ?? "UNKNOWN");
  const [title, standard, action] = TEMPLATES[code] as Template;
  let detail = standard;
  if (code === "TRYON_FAILED" && input.message?.trim()) detail = input.message.trim();
  if (action === "wait" && input.retryAfterSeconds !== undefined) {
    detail = `Try again in ${input.retryAfterSeconds} second${input.retryAfterSeconds === 1 ? "" : "s"}.`;
  }
  const error: UiError = { code, title, detail, action };
  if (input.retryAfterSeconds !== undefined) error.retryAfterSeconds = input.retryAfterSeconds;
  return error;
}

/** This photo of a person is refused for good, whatever the coat. */
export const refusesPhoto = (code: string): boolean => code === "PERSON_PHOTO_REJECTED";

/** Sending the identical request again is the right move. */
export const sameAgain = (action: Recovery): boolean => action === "retry" || action === "wait";
