"use client";

import Link from 'next/link';
import { CheckCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { clearCheckoutParams, useCheckoutQuery } from '@/lib/checkoutSession';
import { emitMarketingEvent, hasMarketingEventDestination } from '@/lib/marketingTracking';
import { getMarketingConsent, subscribeMarketingConsent } from '@/lib/marketingConsent';

interface Props {
  orderId: string;
  orderDate: string;
  purchase?: { transactionId: string; value: number; currency: string; items: Array<{ item_id: string; item_name: string; quantity: number; price: number }> } | null;
  /** Paid by card but not yet confirmed: check again shortly so the sale is recorded. */
  awaitingPayment?: boolean;
}

function buildPassword() {
  const random = Array.from(window.crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(36).padStart(2, '0')).join('');
  return `Prag#${random}A1`;
}

export default function OrderReceivedModal({
  orderId,
  orderDate,
  purchase = null,
  awaitingPayment = false,
}: Props) {
  const router = useRouter();
  const refreshes = useRef(0);
  const customer = new URLSearchParams(useCheckoutQuery() ?? '');
  const email = (customer.get('email') ?? '').trim();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);
  const [accountError, setAccountError] = useState('');

  useEffect(() => {
    if (!purchase || !purchase.transactionId) return;
    const dedupeKey = `prag_purchase_sent_${purchase.transactionId}`;
    const maybeSend = () => {
      const marketingConfig = window.__pragMarketingConfig;
      const consent = getMarketingConsent();
      if (!marketingConfig?.migrated || (!consent.analytics && !consent.marketing) || !hasMarketingEventDestination('purchase')) return;
      try { if (window.localStorage.getItem(dedupeKey)) return; } catch {}
      emitMarketingEvent({
        event: 'purchase', transaction_id: purchase.transactionId,
        value: purchase.value, currency: purchase.currency, items: purchase.items,
      });
      try { window.localStorage.setItem(dedupeKey, '1'); } catch {}
      window.clearInterval(interval);
    };
    const interval = window.setInterval(maybeSend, 500);
    const unsubscribe = subscribeMarketingConsent(maybeSend);
    maybeSend();
    return () => { window.clearInterval(interval); unsubscribe(); };
  }, [purchase]);

  useEffect(() => {
    if (!awaitingPayment) return;
    const timer = window.setInterval(() => {
      refreshes.current += 1;
      if (refreshes.current >= 12) window.clearInterval(timer);
      router.refresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [awaitingPayment, router]);

  // Customer details stay only while this page can still use them.
  useEffect(() => {
    window.addEventListener('pagehide', clearCheckoutParams);
    return () => window.removeEventListener('pagehide', clearCheckoutParams);
  }, []);

  async function createAccount() {
    if (!email) {
      setAccountError('Missing order email. Please use the Register page instead.');
      return;
    }

    setCreating(true);
    setAccountError('');

    try {
      const payload = {
        first_name: customer.get('firstName') || 'Valued',
        last_name: customer.get('lastName') || 'Customer',
        email,
        phone: customer.get('phone') ?? '',
        password: buildPassword(),
      };

      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAccountError(data?.message || 'Could not create account. Please try again.');
        return;
      }

      setCreated(true);
    } catch {
      setAccountError('Could not create account. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="relative z-20 w-full max-w-[762px] pb-4 md:pb-6 bg-white rounded-2xl md:rounded-3xl shadow-lg outline outline-1 outline-zinc-100 flex flex-col items-center gap-4 md:gap-5 overflow-hidden">
      {/* Header bar */}
      <div className="w-full h-14 md:h-20 px-4 md:px-6 py-4 md:py-6 bg-white border-b border-stone-50" />

      {/* Body */}
      <div className="w-full flex flex-col items-center gap-6">
        <div className="px-4 md:px-6 flex flex-col items-center gap-6 md:gap-8">
          {/* Icon + title */}
          <div className="flex flex-col items-center gap-2">
            <div className="p-2.5 bg-sky-700/10 rounded-full">
              <CheckCircle className="w-14 h-14 text-sky-700" />
            </div>
            <h1 className="text-neutral-950 text-xl md:text-2xl font-medium font-['Montserrat'] leading-7 text-center">
              Order Received
            </h1>
            <p className="text-zinc-500 text-base md:text-lg font-normal font-['Montserrat'] leading-5 text-center">
              Thank you for your order!
            </p>
          </div>
        </div>

        <div className="w-full px-4 md:px-8 py-4 md:py-6 flex flex-col items-center gap-6 md:gap-8">
          {/* Order details */}
          <div className="w-full flex flex-col gap-5">
            <div className="flex justify-between items-start">
              <span className="text-neutral-950 text-base font-medium font-['Montserrat'] leading-6">
                Order Number
              </span>
              <span className="text-sky-700 text-lg md:text-2xl font-medium font-['Montserrat'] leading-7 text-right break-all">
                {orderId ? `#${orderId}` : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-neutral-950 text-base font-medium font-['Montserrat'] leading-6">
                Order Date
              </span>
              <span className="text-neutral-700 text-base md:text-lg font-medium font-['Montserrat'] leading-7 text-right">
                {orderDate}
              </span>
            </div>
          </div>

          {/* Confirmation message */}
          <div className="w-full p-4 md:p-6 bg-sky-700/10 rounded-xl flex justify-center items-center">
            <p className="text-center text-sky-700 text-base md:text-lg font-medium font-['Montserrat'] leading-6 md:leading-7">
              We&apos;ve sent a confirmation email with your order details. Our sales representative will reach out to you in a short while.
            </p>
          </div>

          {/* CTA */}
          <div className="w-full flex flex-col gap-3">
            <Link
              href="/products"
              className="w-full h-12 md:h-16 px-6 py-3 md:py-4 bg-sky-700 rounded-[30px] flex justify-center items-center hover:bg-sky-800 transition-colors"
            >
              <span className="text-white text-base md:text-lg font-medium font-['Montserrat'] leading-7">
                Continue Shopping
              </span>
            </Link>

            <button
              type="button"
              onClick={() => void createAccount()}
              disabled={creating || created}
              className="w-full h-12 md:h-16 px-6 py-3 md:py-4 rounded-[30px] border border-sky-700 text-sky-700 text-base md:text-lg font-medium font-['Montserrat'] leading-7 hover:bg-sky-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {created ? 'Account Created' : creating ? 'Creating Account...' : 'Create an Account'}
            </button>

            {created && (
              <p className="text-center text-emerald-700 text-base md:text-lg font-medium font-['Montserrat']">
                Account created successfully. Please check your email for OTP verification.
              </p>
            )}

            {accountError && (
              <p className="text-center text-rose-600 text-base md:text-lg font-medium font-['Montserrat']">
                {accountError}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
