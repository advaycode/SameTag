/**
 * Where things are. The app stands at the root of its own server. The copy on
 * GitHub Pages (see site/) stands in a folder and has no server, so there every
 * page has to be a file before anybody comes.
 */

type Where = "closet" | "practice";

/** The folder this copy stands in, such as "/SameTag". */
const BASE = process.env.NEXT_PUBLIC_SAMETAG_BASE ?? "";
export const NO_SERVER = process.env.NEXT_PUBLIC_SAMETAG_NO_SERVER === "1";

/** A file of ours, such as a picture of a hanger. */
export const asset = (path: string): string => BASE + path;

/** A page, for a plain link. <Link> knows about the folder by itself. */
export const pageAt = (path: string): string => (NO_SERVER ? `${BASE}${path.replace(/\/*$/, "/")}` : path);

/**
 * The private page of a grown-up's half, for a <Link>. Its key is different
 * for every tag. Where no server could answer for it, the key stands after the
 * #, which browsers keep to themselves.
 */
export const halfOf = (where: Where, key: string): string => `${where === "practice" ? "/practice" : ""}/t/${NO_SERVER ? "#" : ""}${key}`;

/** The same page in full, to be opened somewhere else. */
export const linkToHalf = (where: Where, key: string): string => window.location.origin + BASE + halfOf(where, key);

/** As <Link> and the router want it: without the folder, and with no slash at the end. */
const plain = (path: string): string => (BASE !== "" && path.startsWith(`${BASE}/`) ? path.slice(BASE.length) : path).replace(/(.)\/+$/, "$1");

/** The path of the page that is open. */
export const herePath = (): string => plain(window.location.pathname);

export const isHere = (path: string): boolean => herePath() === plain(path);

/**
 * Once per visit the front page first says how it all works, and it starts
 * inside the hole of a tag. That has to be known before the first picture is
 * painted, so it cannot wait for React.
 */
export const WAY_IN = `try{if(${JSON.stringify(["/", "/practice", "/practice/"].map(asset))}.includes(location.pathname)&&!location.hash&&!sessionStorage.getItem("sametag:opened")){history.replaceState(history.state,"","#how");if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.dataset.opening=""}}catch{}`;
