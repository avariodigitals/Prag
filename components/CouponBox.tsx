'use client';

import { useEffect, useRef, useState } from 'react';
import { cartSignature, saveCoupon, useStoredCoupon } from '@/lib/couponStore';

export default function CouponBox({ items }: { items: { id: number; quantity: number }[] }) {
  const applied = useStoredCoupon();
  const signature = cartSignature(items);
  const [enabled, setEnabled] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  useEffect(() => {
    let active = true;
    fetch('/api/checkout/coupon')
      .then((res) => res.json())
      .then((data: { enabled?: boolean }) => {
        if (!active) return;
        setEnabled(Boolean(data.enabled));
        if (data.enabled === false) saveCoupon(null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  async function check(value: string, cart: string) {
    const request = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/checkout/coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: value,
          items: cart.split(',').map((entry) => {
            const [id, quantity] = entry.split(':').map(Number);
            return { product_id: id, quantity };
          }),
        }),
      });
      const data = await res.json() as { code?: string; discount?: number; error?: string };
      if (request !== latest.current) return;
      if (data.code && data.discount) {
        saveCoupon({ code: data.code, discount: data.discount, cart });
        setCode('');
      } else {
        saveCoupon(null);
        setError(data.error ?? 'This coupon cannot be used.');
      }
    } catch {
      if (request !== latest.current) return;
      saveCoupon(null);
      setError('We could not check this coupon right now. Please try again shortly.');
    } finally {
      if (request === latest.current) setBusy(false);
    }
  }

  // The cart changed: the old discount no longer applies, so ask WooCommerce again.
  const staleCode = applied && applied.cart !== signature ? applied.code : '';
  useEffect(() => {
    if (!enabled || !staleCode || !signature) return;
    const timer = window.setTimeout(() => { void check(staleCode, signature); }, 500);
    return () => window.clearTimeout(timer);
  }, [enabled, staleCode, signature]);

  function remove() {
    latest.current++;
    setBusy(false);
    setError('');
    saveCoupon(null);
  }

  if (!enabled) return null;

  return (
    <>
      <div className="flex flex-col gap-3">
        <span className="text-gray-900 text-base font-bold font-['Montserrat'] leading-6">Apply Discount</span>
        {applied ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3 bg-emerald-50 rounded-[30px]">
            <span role="status" className="text-emerald-800 text-sm font-medium font-['Montserrat'] break-all">
              {staleCode ? 'Updating discount...' : `${applied.code.toUpperCase()} applied`}
            </span>
            <button type="button" onClick={remove} className="text-sky-700 text-sm font-medium font-['Montserrat'] underline">
              Remove
            </button>
          </div>
        ) : (
          <form
            className="flex items-start gap-4"
            onSubmit={(event) => { event.preventDefault(); if (code.trim()) void check(code, signature); }}
          >
            <input
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Enter Coupon Code"
              aria-label="Coupon code"
              autoComplete="off"
              maxLength={60}
              className="flex-1 min-w-0 h-14 pl-5 pr-4 py-3 bg-gray-50 rounded-[30px] text-gray-600 text-sm font-normal font-['Montserrat'] outline-none focus:outline-sky-700"
            />
            <button
              type="submit"
              disabled={busy || !code.trim()}
              className="w-28 p-4 bg-sky-700 rounded-3xl text-white text-base font-medium font-['Montserrat'] hover:bg-sky-800 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? 'Checking' : 'Apply'}
            </button>
          </form>
        )}
        {error && <p role="alert" className="text-rose-600 text-sm font-['Montserrat']">{error}</p>}
      </div>
      <div className="w-full h-px bg-gray-200" />
    </>
  );
}
