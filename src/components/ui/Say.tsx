"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

const SayContext = createContext<(text: string) => void>(() => undefined);

/** Reads short news aloud for people who do not see it happen. */
export function SayProvider({ children }: { children: ReactNode }) {
  const [news, setNews] = useState({ text: "", turn: 0 });
  const say = useCallback((text: string) => setNews((now) => ({ text, turn: now.turn + 1 })), []);
  return (
    <SayContext.Provider value={say}>
      {children}
      <p className="sr" role="status">
        {/* A new element each time, so the same words are read twice when they happen twice. */}
        <span key={news.turn}>{news.text}</span>
      </p>
    </SayContext.Provider>
  );
}

export const useSay = () => useContext(SayContext);
