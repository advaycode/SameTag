/**
 * Lengths are stored as whole micrometres (µm), a metric unit small enough
 * that every value a shopper can type in centimetres or inches is an exact
 * integer or rounds once, at entry. Nothing is ever converted back and forth,
 * so switching units cannot make a number drift.
 *
 *   1 cm = 10 000 µm        1 in = 25 400 µm  (2.54 cm per inch, exact)
 */

export type Unit = "cm" | "in";

export const UM_PER_CM = 10_000;
export const UM_PER_IN = 25_400;

/** Longest length the app accepts: 500 cm. A guard against typos. */
export const MAX_LENGTH_UM = 500 * UM_PER_CM;

export type ParseFailure = "empty" | "not-a-number" | "not-positive" | "too-large" | "too-precise";

export type ParseResult = { ok: true; um: number } | { ok: false; reason: ParseFailure };

const PLAIN_DECIMAL = /^(\d+)(?:[.,](\d+))?$/;
/** As it is read off a tape in inches. */
const TAPE_FRACTION = /^(\d{1,4})[ -]+(\d{1,2})\/(2|4|8|16)$/;
const SIGNS: Record<string, string> = { "¼": " 1/4", "½": " 1/2", "¾": " 3/4", "⅛": " 1/8", "⅜": " 3/8", "⅝": " 5/8", "⅞": " 7/8" };

/**
 * Parse what a shopper typed. Works on the decimal digits directly, so 86.1
 * is exactly 861 000 µm and never 860 999.99.
 */
export function parseLength(text: string, unit: Unit): ParseResult {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };
  const taped = TAPE_FRACTION.exec(trimmed.replace(/[¼½¾⅛⅜⅝⅞]$/, (sign) => SIGNS[sign]!));
  if (taped) {
    const [inches, above, below] = taped.slice(1).map(Number) as [number, number, number];
    if (above === 0 || above >= below) return { ok: false, reason: "not-a-number" };
    // Sixteenths of an inch are half micrometres, rounded once.
    const um = Math.round(((inches * below + above) * (unit === "cm" ? UM_PER_CM : UM_PER_IN)) / below);
    return um > MAX_LENGTH_UM ? { ok: false, reason: "too-large" } : { ok: true, um };
  }
  const match = PLAIN_DECIMAL.exec(trimmed);
  if (!match) return { ok: false, reason: "not-a-number" };
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";
  if (fraction.length > 3) return { ok: false, reason: "too-precise" };
  if (whole.replace(/^0+/, "").length > 4) return { ok: false, reason: "too-large" };

  const thousandths = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  // cm: one thousandth is 10 µm. in: one thousandth is 25.4 µm, rounded once.
  const um = unit === "cm" ? thousandths * 10 : Math.floor((thousandths * 254 + 5) / 10);
  if (um <= 0) return { ok: false, reason: "not-positive" };
  if (um > MAX_LENGTH_UM) return { ok: false, reason: "too-large" };
  return { ok: true, um };
}

/** True for a value the engine may store: a positive whole number of µm in range. */
export function isValidLengthUm(um: unknown): um is number {
  return typeof um === "number" && Number.isInteger(um) && um > 0 && um <= MAX_LENGTH_UM;
}

function trimDecimal(scaled: number, digits: number): string {
  const sign = scaled < 0 ? "-" : "";
  const abs = Math.abs(scaled);
  const factor = 10 ** digits;
  const whole = Math.floor(abs / factor);
  const fraction = String(abs % factor).padStart(digits, "0").replace(/0+$/, "");
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

/** Digits shown after the decimal point. Rounding happens here and nowhere else. */
export const DISPLAY_DIGITS: Record<Unit, number> = { cm: 1, in: 2 };

/** A number for reading, for example "91" or "35.83". No unit suffix. */
export function formatNumber(um: number, unit: Unit, digits: number = DISPLAY_DIGITS[unit]): string {
  const perUnit = unit === "cm" ? UM_PER_CM : UM_PER_IN;
  const scaled = Math.round((um * 10 ** digits) / perUnit);
  return trimDecimal(scaled, digits);
}

/** A length for reading, for example "91 cm" or "35.83 in". No line ends between the number and its unit. */
export function formatLength(um: number, unit: Unit): string {
  return `${formatNumber(um, unit)}\u00a0${unit}`;
}

/**
 * Text to put back in an input box after a unit switch. Keeps three decimals
 * so the box shows the stored value rather than a rounder one.
 */
export function formatForInput(um: number, unit: Unit): string {
  return formatNumber(um, unit, 3);
}

export function unitLabel(unit: Unit): string {
  return unit === "cm" ? "centimeters" : "inches";
}
