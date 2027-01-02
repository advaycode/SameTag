import type { KeyboardEvent } from "react";

/**
 * Watches over the keyboard's place on a page where things come and go by
 * themselves. When whatever has it is taken away, by whom and why ever, it
 * goes to `instead`. A click beside everything lets go of it as usual.
 */
export function holdPlace(instead: () => HTMLElement | null): () => void {
  let last: Element | null = null;
  let timer = 0;
  const remember = ({ target }: FocusEvent) => {
    last = target as Element;
  };
  const look = () => {
    if (!last || document.activeElement !== document.body) return;
    if (last.isConnected && !last.closest("[inert], [hidden]")) return;
    const other = instead();
    if (!other) return;
    if (!other.hasAttribute("tabindex")) other.tabIndex = -1;
    other.focus({ preventScroll: true });
  };
  const watch = new MutationObserver(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(look, 80);
  });
  document.addEventListener("focusin", remember);
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["inert", "hidden"] });
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("focusin", remember);
    watch.disconnect();
  };
}

const TITLE = "main h1";

/**
 * Remembers what has the keyboard now. Call the answer once the page has
 * changed: if the pressed button was switched off or is gone, and the
 * keyboard's place went with it, it goes back there, or to `instead`, or to
 * the title of the page if that is gone, too.
 */
export function keepPlace(instead = TITLE): () => void {
  const pressed = document.activeElement;
  // Safari gives a button that is clicked or tapped no focus. No place was lost then, and
  // moving it would take whoever listens to an iPhone away from the button they pressed.
  if (!(pressed instanceof HTMLElement) || pressed === document.body) return () => undefined;
  return () => {
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      const other = document.querySelector<HTMLElement>(instead) ?? document.querySelector<HTMLElement>(TITLE);
      // A button that is still there may have become another one, and be switched off for a moment.
      if (pressed.isConnected && !pressed.matches(":disabled")) pressed.focus({ preventScroll: true });
      else if (other) {
        other.tabIndex = -1;
        other.focus({ preventScroll: true });
      }
    }, 80);
  };
}

/** How a page scrolls by itself. For whoever wants nothing to move it is there at once. */
export const gently = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** To the first thing in a form that is still missing. What is wrong with it gets its mark with the next picture on the screen, so it is looked for after that. */
export function toGap(form: HTMLElement | null, what: string): void {
  requestAnimationFrame(() => form?.querySelector<HTMLElement>(what)?.focus());
}

/** What a phone's keyboard comes up for. */
const BOXES = "input:not([type=file], [type=radio], [type=checkbox], [type=date])";

/**
 * Enter, which is also what a phone's "next" key sends, goes on to the next
 * box. Left to themselves browsers send the whole form with it, half filled in
 * as it is, and at the counter a form with gaps is a good one.
 */
export function onward(event: KeyboardEvent<HTMLElement>): void {
  const here = event.target;
  if (event.key !== "Enter" || !(here instanceof HTMLInputElement) || !here.matches(BOXES)) return;
  event.preventDefault();
  // It may only have picked a word that somebody spells out.
  if (event.nativeEvent.isComposing) return;
  const all = event.currentTarget;
  const after = (what: string) => [...all.querySelectorAll<HTMLElement>(what)].find((one) => here.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING);
  const next = after(BOXES) ?? after("input[type=radio]:checked") ?? after("input[type=radio], button:not([type=button])");
  if (next) next.focus();
  // That was the last one, and on a phone the keyboard lies over what the page has to say about it.
  else if (window.matchMedia("(pointer: coarse)").matches) here.blur();
  else here.select();
}
