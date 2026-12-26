"use client";
import { useSyncExternalStore } from "react";
import { visitorHour } from "./pixel";

const noop = () => () => {};

let hour: number | undefined; // fixed for the page view, like the mockup's render-time bake
/** The visitor's local hour (or `?hour=`), null during SSR/hydration. */
export function useVisitorHour(): number | null {
  return useSyncExternalStore(noop, () => (hour ??= visitorHour(location.search)), () => null);
}

