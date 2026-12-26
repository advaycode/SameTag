"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

import { isHere } from "./address";

/**
 * What is open lives behind the # of the address, so the back button closes
 * it, a reload keeps it, and nothing after the # is ever sent to a server.
 *
 * Every step is made with the history's own functions, because Next writes
 * down there which page it belongs to. A step without that, such as the one a
 * plain "#" link makes, is one it cannot come back to: Back from another page
 * would change the address and leave that other page on the screen.
 */

/** The browser is on its way back to the bare page, which takes a moment. For everybody here it is there already. */
let leaving = false;

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("hashchange", tell);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("hashchange", tell);
  };
}

export function useHash(): string {
  // While one page takes the place of another, the address may be that of the other one.
  const here = usePathname();
  return useSyncExternalStore(
    subscribe,
    () => (leaving || !isHere(here) ? "" : window.location.hash.slice(1)),
    () => "",
  );
}

/** `opened`: the step before this one is the bare page, because this page went forward from there. */
function step(how: "pushState" | "replaceState", name: string, opened: boolean): void {
  window.history[how]({ opened }, "", name === "" ? window.location.pathname + window.location.search : `#${name}`);
  tell();
}

const isOpened = () => (window.history.state as { opened?: boolean } | null)?.opened === true;

export function openHash(name: string): void {
  const now = window.location.hash.slice(1);
  if (now === name) return;
  // Something is open already. This takes its place, so that one step back is always the bare page.
  if (now !== "") step("replaceState", name, isOpened());
  else step("pushState", name, true);
}

/** On to the bare page. What was open is one step back from there. */
export function leaveHash(): void {
  if (window.location.hash !== "") step("pushState", "", false);
}

/** Back to the bare page: one step back where this page went forward, or the address without its #. */
export function closeHash(): void {
  // A second step back would leave the page.
  if (window.location.hash === "" || leaving) return;
  if (!isOpened()) return step("replaceState", "", false);
  leaving = true;
  const there = () => {
    clearTimeout(late);
    window.removeEventListener("popstate", there);
    leaving = false;
    tell();
  };
  const late = setTimeout(there, 1500);
  window.addEventListener("popstate", there);
  window.history.back();
  tell();
}
