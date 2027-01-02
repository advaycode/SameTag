import { asset } from "@/lib/client/address";

/** Where the closet of this browser is kept: see ../closet/shelf.ts. */
export const LIST = "sametag:practice";

export function wasHere(): boolean {
  try {
    return localStorage.getItem(LIST) !== null;
  } catch {
    return false;
  }
}

/**
 * Before anything is painted: whoever has been here does not see the closet of
 * everybody first. If their own never comes, four seconds.
 */
export const WHOSE = `try{if(localStorage.getItem(${JSON.stringify(LIST)})&&${JSON.stringify(["/", "/practice/", "/practice/small/", "/practice/pool/"].map(asset))}.includes(location.pathname))document.documentElement.dataset.own=""}catch{}`;
export const HIDDEN = "html[data-own] main{visibility:hidden;animation:own 0s 4s forwards}@keyframes own{to{visibility:visible}}";
