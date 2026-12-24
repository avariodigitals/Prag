'use client';

import { useSyncExternalStore } from 'react';

/**
 * Checkout details travel between steps in this tab's sessionStorage, never in
 * the address bar: URLs reach analytics and ad tags, browser history and logs.
 */
const KEY = 'prag_checkout';
// Fallback when the browser blocks storage; survives in-site navigation.
let memory = '';
const listeners = new Set<() => void>();

function read(): string {
  try { return window.sessionStorage.getItem(KEY) ?? memory; } catch { return memory; }
}

export function saveCheckoutParams(params: URLSearchParams) {
  memory = params.toString();
  try { window.sessionStorage.setItem(KEY, memory); } catch {}
  listeners.forEach((listener) => listener());
}

export function clearCheckoutParams() {
  memory = '';
  try { window.sessionStorage.removeItem(KEY); } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** null until the browser has hydrated, then the stored query string ('' when nothing is stored). */
export function useCheckoutQuery(): string | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
