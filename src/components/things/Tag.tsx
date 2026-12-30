import { useId, type ReactNode, type Ref } from "react";

import { asset } from "@/lib/client/address";
import type { AskDTO } from "@/lib/shared/contract";
import { COAT_CUFF, TAG, tagHole, tagHoles, tagLines, tagOutline } from "@/lib/tag/shape";

import styles from "./tag.module.css";

/**
 * The tag on the screen is the paper one: same outline, same words, same
 * hole. Whatever lies behind it shows through where the child's coat is cut
 * out. Everything is in millimetres of the paper tag.
 */

const { width: W, height: H, tear, eyelet, lowerEyelet, coat } = TAG;

/** The renders' own numbers, from props.json: where the yarn is tied, in picture pixels. */
const MITTENS = {
  left: { href: asset("/closet/props/mitten-l.webp"), w: 279, h: 431, x: 119.8, y: 9.1 },
  right: { href: asset("/closet/props/mitten-r.webp"), w: 295, h: 429, x: 206.5, y: 9.2 },
} as const;
const MITTEN_TALL = 23;
const PAPER = asset("/closet/props/card.webp");

export type Half = "both" | "upper" | "lower";

const VIEW: Record<Half, string> = {
  both: `0 0 ${W} ${H}`,
  upper: `0 0 ${W} ${tear + 3}`,
  lower: `0 ${tear - 3} ${W} ${H - tear + 3}`,
};

/** A torn edge: small, uneven bites where the pin holes were. */
function tornEdge(side: 1 | -1): string {
  let path = "";
  for (let i = 0; i <= 60; i += 1) {
    const x = (W / 60) * i;
    const bite = i % 2 === 0 ? 0 : 0.9 + ((i * 7) % 5) * 0.16;
    path += `${i === 0 ? "" : "L"}${x.toFixed(1)} ${(tear + side * bite - side * 0.3).toFixed(2)}`;
  }
  return path;
}

/** Everything on one side of the tear. */
function halfClip(half: "upper" | "lower"): string {
  const edge = tornEdge(half === "upper" ? 1 : -1);
  const far = half === "upper" ? -20 : H + 20;
  return `M0 ${far}L${edge}L${W} ${far}Z`;
}

export function yarnPath(points: ReadonlyArray<readonly [number, number]>): string {
  const [first, ...rest] = points;
  if (!first) return "";
  let path = `M${first[0]} ${first[1]}`;
  for (let i = 0; i < rest.length; i += 1) {
    const [x, y] = rest[i]!;
    const [px, py] = i === 0 ? first : rest[i - 1]!;
    path += `C${px} ${(py + y) / 2} ${x} ${(py + y) / 2} ${x} ${y}`;
  }
  return path;
}

/** Two-ply yarn: a dark strand with a lighter one wound round it. */
export function Yarn({ d, width = 1.5 }: { d: string; width?: number }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} stroke="#8f1510" strokeWidth={width} />
      <path d={d} stroke="#c5221c" strokeWidth={width * 0.78} />
      <path d={d} stroke="#ea5a50" strokeWidth={width * 0.42} strokeDasharray={`${width * 0.5} ${width * 0.62}`} strokeLinecap="butt" />
    </g>
  );
}

type Side = "left" | "right";
const DROP = 8;

/** From the cuff down: a bit of yarn and a mitten. */
function OnYarn({ side }: { side: Side }) {
  const { href, w, h, x, y } = MITTENS[side];
  const scale = MITTEN_TALL / h;
  return (
    <>
      <Yarn d={`M0 -1C0 ${DROP * 0.4} 0 ${DROP * 0.6} 0 ${DROP + 0.6}`} />
      <image href={href} x={-x * scale} y={DROP - y * scale} width={w * scale} height={h * scale} />
    </>
  );
}

const cuffAt = (side: Side) => ({ x: coat.x + (side === "left" ? -COAT_CUFF.x : COAT_CUFF.x), y: coat.y + COAT_CUFF.y });

const LOOSE = { w: 26, h: 36, up: 2 } as const;

/**
 * A mitten that can swing while the card stays as it is. Lies on top of a
 * card that was drawn without them, and turns round its top.
 */
export function LooseMitten({ side, ref, className }: { side: Side; ref?: Ref<HTMLElement>; className?: string }) {
  const at = cuffAt(side);
  const share = (mm: number, of: number) => `${((mm / of) * 100).toFixed(3)}%`;
  return (
    <i
      ref={ref}
      className={className}
      style={{ position: "absolute", left: share(at.x - LOOSE.w / 2, W), top: share(at.y - LOOSE.up, H), width: share(LOOSE.w, W), transformOrigin: `50% ${share(LOOSE.up, LOOSE.h)}` }}
    >
      <svg viewBox={`${-LOOSE.w / 2} ${-LOOSE.up} ${LOOSE.w} ${LOOSE.h}`} aria-hidden="true">
        <OnYarn side={side} />
      </svg>
    </i>
  );
}

/** What the card, or one half of it, throws on the wall: its own shape, and nothing behind the card itself. */
export function TagShadow({ half = "both" }: { half?: Half }) {
  const id = useId();
  const card = (
    <g clipPath={half === "both" ? undefined : `url(#${id}half)`}>
      <path d={tagOutline()} />
    </g>
  );
  const around = { x: -90, y: -90, width: W + 180, height: H + 180 };
  return (
    <svg className={styles.tag} viewBox={VIEW[half]} aria-hidden="true">
      {half !== "both" && (
        <clipPath id={`${id}half`}>
          <path d={halfClip(half)} />
        </clipPath>
      )}
      <filter id={`${id}close`} filterUnits="userSpaceOnUse" {...around}>
        <feGaussianBlur stdDeviation="1.4" />
      </filter>
      <filter id={`${id}wide`} filterUnits="userSpaceOnUse" {...around}>
        <feGaussianBlur stdDeviation="9.5" />
      </filter>
      <mask id={`${id}out`} maskUnits="userSpaceOnUse" {...around}>
        <rect {...around} fill="#fff" />
        <g fill="#000">{card}</g>
      </mask>
      <g mask={`url(#${id}out)`} fill="#0c1018">
        <g filter={`url(#${id}close)`} opacity=".34">
          <g transform="translate(1 2)">{card}</g>
        </g>
        <g filter={`url(#${id}wide)`} opacity=".44">
          <g transform="translate(7 12)">{card}</g>
        </g>
      </g>
    </svg>
  );
}

/** The other side: the same card with the same hole, and nothing printed on it. */
export function TagBack({ ask, className }: { ask: boolean; className?: string }) {
  const id = useId();
  const shape = tagOutline() + tagHoles(ask);
  return (
    <svg className={className ? `${styles.tag} ${className}` : styles.tag} viewBox={VIEW.both} aria-hidden="true">
      <clipPath id={id}>
        <path d={shape} clipRule="evenodd" />
      </clipPath>
      {/* Seen from behind, left is right. */}
      <g transform={`translate(${W} 0) scale(-1 1)`}>
        <path d={shape} fillRule="evenodd" fill="#d3d0c6" transform="translate(-.35 .7)" />
        <g clipPath={`url(#${id})`}>
          <rect width={W} height={H} fill="#f9f8f5" />
          <image href={PAPER} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
        </g>
        <Ring {...eyelet} />
        <Ring {...lowerEyelet} />
      </g>
    </svg>
  );
}

/** "No." first, like on the paper one. A bare number on a price tag is read as a price. */
function TagNumber({ no, y }: { no: string; y: number }) {
  return (
    <text className={styles.no} x="14" y={y}>
      <tspan className={styles.sign}>No.</tspan>
      <tspan dx="3">{no}</tspan>
    </text>
  );
}

interface TagProps {
  no: string;
  ask: AskDTO | null;
  half?: Half;
  /** false: without them, because they swing on their own. */
  mittens?: boolean;
  className?: string;
  /** Read out instead of the drawing. "" when the words are already on the page. */
  label?: string;
  /** Other words for the lower half. */
  children?: ReactNode;
}

export function Tag({ no, ask, half = "both", mittens = true, className, label, children }: TagProps) {
  const id = useId();
  const lines = tagLines(ask);
  const upper = half !== "lower";
  const lower = half !== "upper";
  const holes = tagHoles(ask !== null);
  const outline = tagOutline();
  const said = label ?? `Tag number ${no}. ${lines.join(" ")}`;
  return (
    <svg className={className ? `${styles.tag} ${className}` : styles.tag} viewBox={VIEW[half]} {...(said === "" ? { "aria-hidden": true } : { role: "img", "aria-label": said })}>
      <defs>
        <clipPath id={`${id}card`}>
          <path d={outline + holes} clipRule="evenodd" />
        </clipPath>
        {half !== "both" && (
          <clipPath id={`${id}half`}>
            <path d={halfClip(half)} />
          </clipPath>
        )}
        {ask && (
          <clipPath id={`${id}hole`}>
            <path d={tagHole()} />
          </clipPath>
        )}
        <filter id={`${id}soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.7" />
        </filter>
      </defs>
      <g clipPath={half === "both" ? undefined : `url(#${id}half)`}>
        {/* The card is a millimetre thick, so its edge throws a shadow on the cloth behind it. */}
        {ask && upper && (
          <g clipPath={`url(#${id}hole)`}>
            <path d={`M-20 -20H${W + 20}V${H}H-20Z${tagHole()}`} fillRule="evenodd" fill="#0b0d10" opacity=".5" transform="translate(1.6 2.6)" filter={`url(#${id}soft)`} />
            <path d={tagHole()} fill="none" stroke="#cfccc2" strokeWidth="1.5" />
          </g>
        )}
        <path d={outline + holes} fillRule="evenodd" fill="#d3d0c6" transform="translate(.35 .7)" />
        <g clipPath={`url(#${id}card)`}>
          <rect width={W} height={H} fill="#f9f8f5" />
          <image href={PAPER} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
        </g>
        <Ring {...eyelet} />
        <Ring {...lowerEyelet} />
        {half === "both" && <path className={styles.tear} d={`M0 ${tear}H${W}`} />}
        {upper && <TagNumber no={no} y={tear - 5} />}
        {lower && (
          <>
            <TagNumber no={no} y={tear + 18} />
            {children ??
              lines.map((line, index) => (
                <text key={line} className={styles.words} x="14" y={tear + 38 + index * 16}>
                  {line}
                </text>
              ))}
          </>
        )}
      </g>
      {ask &&
        upper &&
        mittens &&
        (["left", "right"] as const).map((side) => (
          <g key={side} transform={`translate(${cuffAt(side).x} ${cuffAt(side).y})`}>
            <OnYarn side={side} />
          </g>
        ))}
    </svg>
  );
}

function Ring({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={r + 1.5} fill="none" stroke="#8f1510" strokeWidth="3.2" />
      <circle cx={x} cy={y} r={r + 1.5} fill="none" stroke="#c5221c" strokeWidth="2.7" />
      <path d={`M${x - r - 1.4} ${y - 0.6}a${r + 1.5} ${r + 1.5} 0 0 1 ${r + 1.2} ${-r - 0.7}`} fill="none" stroke="#f08a82" strokeWidth=".7" strokeLinecap="round" />
    </>
  );
}
