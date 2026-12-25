"use client";
/** Where the owner stopped reading and what they finished. A convenience, so it lives in this browser only. */
import { useSyncExternalStore } from "react";

export type Reading = { last?: string; at?: string; read: string[] };
const KEY = "rithvik-handbook", NONE: Reading = { read: [] };
let cache: { raw: string | null; v: Reading } = { raw: null, v: NONE };
const subs = new Set<() => void>();

/** The saved state; the same object until it changes. Blocked or broken storage reads as empty. */
export function reading(): Reading {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== cache.raw) { const j = JSON.parse(raw || "{}") as Partial<Reading>; cache = { raw, v: { last: j.last, at: j.at, read: Array.isArray(j.read) ? j.read : [] } }; }
  } catch { /* keep what we have */ }
  return cache.v;
}
export function saveReading(p: Partial<Reading>) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...reading(), ...p })); } catch { /* private window */ }
  subs.forEach((f) => f());
}
export const useReading = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, reading, () => NONE);
