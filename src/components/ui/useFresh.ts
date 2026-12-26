"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/** For this long a second press may still be the other half of the first. */
const DOUBLE_MS = 500;
const NOTHING = Symbol("nothing yet");

const never = () => () => {};
/** true while a page that came from the server is waking up: nobody has pressed anything on it yet. */
const useWaking = () => useSyncExternalStore(never, () => false, () => true);

/**
 * true for half a second after `what` has become something else, and after it
 * came up. Many people press everything twice. The buttons that come up then,
 * or move, may lie right under that finger, and nobody has read them yet. So
 * what carries `data-fresh` cannot be pressed (globals.css). The keyboard is
 * not concerned: whoever uses it has been taken to the words first.
 */
export function useFresh(what: string): true | undefined {
  const waking = useWaking();
  const [seen, setSeen] = useState<string | symbol>(waking ? what : NOTHING);
  useEffect(() => {
    const later = setTimeout(() => setSeen(what), DOUBLE_MS);
    return () => clearTimeout(later);
  }, [what]);
  return seen !== what || undefined;
}
