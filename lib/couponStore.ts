'use client';

import { useMemo, useSyncExternalStore } from 'react';

export interface AppliedCoupon { code: string; discount: number; cart: string }

const KEY = 'prag_coupon';
let memory = '';
const listeners = new Set<() => void>();

function read() {
  try { return window.sessionStorage.getItem(KEY) ?? memory; } catch { return memory; }
}

export function saveCoupon(coupon: AppliedCoupon | null) {
  memory = coupon ? JSON.stringify(coupon) : '';
  try {
    if (coupon) window.sessionStorage.setItem(KEY, memory);
    else window.sessionStorage.removeItem(KEY);
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Identifies the exact products and quantities a discount was worked out for. */
export function cartSignature(items: { id: number; quantity: number }[]) {
  return items.map((item) => `${item.id}:${item.quantity}`).sort().join(',');
}

export function useStoredCoupon(): AppliedCoupon | null {
  const raw = useSyncExternalStore(subscribe, read, () => '');
  return useMemo(() => {
    try { return raw ? JSON.parse(raw) as AppliedCoupon : null; } catch { return null; }
  }, [raw]);
}
