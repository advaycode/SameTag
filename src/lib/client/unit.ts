"use client";

import { useSyncExternalStore } from "react";

import type { Unit } from "@/lib/measure/units";

import { createStore } from "./store";

/** Centimetres or inches. The one thing this app remembers on a device. */
const KEY = "sametag:unit";
const unit = createStore<Unit>("cm");
let read = false;

function subscribe(listener: () => void): () => void {
  if (!read) {
    read = true;
    try {
      if (window.localStorage.getItem(KEY) === "in") unit.set("in");
    } catch {
      /* storage is switched off: centimetres it is */
    }
  }
  return unit.subscribe(listener);
}

export function setUnit(next: Unit): void {
  unit.set(next);
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    /* only for this visit, then */
  }
}

export function useUnit(): Unit {
  return useSyncExternalStore(subscribe, unit.get, () => "cm");
}
