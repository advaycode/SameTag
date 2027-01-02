import type { CSSProperties, ReactNode } from "react";

import { asset } from "@/lib/client/address";
import { UM_PER_CM } from "@/lib/measure/units";
import type { HungDTO, LengthsDTO } from "@/lib/shared/contract";
import { COAT_PATH, COAT_SIZE } from "@/lib/tag/shape";

import styles from "./things.module.css";

/**
 * Things that hang. All of them are placed by the point where they meet the
 * rail, and sized in real centimetres: whoever puts them on a page sets --cm
 * to how much screen one centimetre takes, so everything next to each other
 * is at the same scale.
 */

const cm = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([name, value]) => [`--${name}`, value.toFixed(2)])) as CSSProperties;

/** From props.json. */
const HANGERS = {
  big: { src: asset("/closet/props/hanger.webp"), width: 900, height: 353, hook: [450.1, 11.8], ppcm: 20.27 },
  small: { src: asset("/closet/props/hanger-small.webp"), width: 600, height: 285, hook: [300.1, 11.8], ppcm: 20.27 },
} as const;

export function Hanger({ small = false, className }: { small?: boolean; className?: string }) {
  const { src, width, height, hook, ppcm } = HANGERS[small ? "small" : "big"];
  return (
    <img
      className={className ? `${styles.hung} ${className}` : styles.hung}
      style={cm({ w: width / ppcm, x: hook[0] / ppcm, y: hook[1] / ppcm })}
      src={src}
      width={width}
      height={height}
      alt=""
      draggable={false}
    />
  );
}

/** How far out the cuffs are, from the hook and in centimetres, for anything that comes out of a sleeve. */
export function cuffs(hung: HungDTO): { left: [number, number]; right: [number, number] } {
  const at = ([x, y]: [number, number]): [number, number] => [(x - hung.hook[0]) / hung.ppcm, (y - hung.hook[1]) / hung.ppcm];
  return { left: at(hung.cuffL), right: at(hung.cuffR) };
}

/** A coat without a picture is drawn, and as big as its sleeve says. Nobody measured it: like one with a sleeve of 62 cm. */
const drawn = (lengths?: LengthsDTO) => (lengths?.sleeveReach ? lengths.sleeveReach / UM_PER_CM / 62 : 1);

/** Reach of a coat to both sides of its hook, and down from it. */
export function extent({ hung, lengths }: { hung: HungDTO | null; lengths?: LengthsDTO }): { left: number; right: number; down: number } {
  if (!hung) return { left: 33 * drawn(lengths), right: 33 * drawn(lengths), down: 10 + 72 * drawn(lengths) };
  return { left: hung.hook[0] / hung.ppcm, right: (hung.width - hung.hook[0]) / hung.ppcm, down: (hung.height - hung.hook[1]) / hung.ppcm };
}

interface HungCoatProps {
  hung: HungDTO | null;
  lengths?: LengthsDTO;
  title: string;
  color: string;
  small?: boolean;
  /** Behind the coat: whatever comes out of its sleeves. */
  children?: ReactNode;
  eager?: boolean;
}

export function HungCoat({ hung, lengths, title, color, small = false, children, eager = false }: HungCoatProps) {
  return (
    <>
      {children}
      {(!hung || !hung.hanger) && <Hanger small={small} />}
      {hung ? (
        <img
          className={styles.hung}
          style={cm({ w: hung.width / hung.ppcm, x: hung.hook[0] / hung.ppcm, y: hung.hook[1] / hung.ppcm })}
          src={hung.url}
          width={hung.width}
          height={hung.height}
          alt={title}
          loading={eager ? "eager" : "lazy"}
          // The coat and its mittens come at once, and not the mittens first.
          decoding={eager ? "sync" : "async"}
          draggable={false}
        />
      ) : (
        // No picture of it could be cut out. Its colour is known, so that is what hangs there.
        <svg className={styles.hung} style={cm({ w: 66 * drawn(lengths), x: 33 * drawn(lengths), y: -10 })} viewBox={`${-COAT_SIZE.width / 2} 0 ${COAT_SIZE.width} ${COAT_SIZE.height}`} role="img" aria-label={`${title}, no picture`}>
          <path d={COAT_PATH} fill={color} />
        </svg>
      )}
    </>
  );
}

const STEEL = { backgroundImage: `url("${asset("/closet/props/rail.webp")}")` };

export function Rail({ className }: { className?: string }) {
  return <div className={className ? `${styles.rail} ${className}` : styles.rail} style={STEEL} aria-hidden="true" />;
}

const MITTENS = {
  left: { src: asset("/closet/props/mitten-l.webp"), width: 279, height: 431, at: [119.8, 9.1], ppcm: 26.97 },
  right: { src: asset("/closet/props/mitten-r.webp"), width: 295, height: 429, at: [206.5, 9.2], ppcm: 26.84 },
} as const;

/** From the end of its yarn to the tips of the fingers, in centimetres. */
export const MITTEN_LENGTH = 15.7;

/** Where the wood of a small hanger ends, from its hook and in centimetres. */
export const SHOULDER = { x: 13.5, y: 11.9 };

/**
 * No coat, and still somebody: a small hanger, and the mittens of the child
 * it is for, as far out as their arms reach.
 */
export function EmptyFor({ reachCm }: { reachCm: number }) {
  const out = reachCm - SHOULDER.x;
  return (
    <>
      <Mitten side="left" cuff={[-SHOULDER.x, SHOULDER.y]} out={out} free />
      <Mitten side="right" cuff={[SHOULDER.x, SHOULDER.y]} out={out} free />
      <Hanger small />
    </>
  );
}

/**
 * A mitten on yarn, coming out of a sleeve. `out` is how far the yarn shows
 * below the cuff, in centimetres. Less than nothing: the mitten is still
 * partly in the sleeve, which is what room to grow looks like.
 */
export function Mitten({ side, cuff: [x, y], out, most = 20, free = false, stays = false }: { side: "left" | "right"; cuff: [number, number]; out: number; /** Not further than this, for whatever is written below. */ most?: number; free?: boolean; /** The coats around it change. It goes along to the next cuff. */ stays?: boolean }) {
  const { src, width, height, at, ppcm } = MITTENS[side];
  return (
    <span className={styles.mitten} data-free={free || undefined} data-stays={stays || undefined} style={cm({ x, y, out: free ? out : Math.max(-14, Math.min(most, out)) })} aria-hidden="true">
      <span className={styles.yarn} />
      <img src={src} width={width} height={height} style={cm({ w: width / ppcm, x: at[0] / ppcm, y: at[1] / ppcm })} alt="" draggable={false} />
    </span>
  );
}
