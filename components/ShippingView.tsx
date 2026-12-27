'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveCheckoutParams, useCheckoutQuery } from '@/lib/checkoutSession';
import CheckoutStepper from './CheckoutStepper';
import CheckoutSummary from './CheckoutSummary';

interface ShippingMethod {
  id: string;
  method_id: string;
  title: string;
  description: string;
  price?: number;
}

export default function ShippingView() {
  const router = useRouter();
  const query = useCheckoutQuery();
  const searchParams = useMemo(() => new URLSearchParams(query ?? ''), [query]);
  const [methods, setMethods] = useState<ShippingMethod[]>([]);
  const [selected, setSelected] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);

  // Opened directly, or the session ended: start again from the details form.
  useEffect(() => {
    if (query === '') router.replace('/checkout');
  }, [query, router]);

  const summaryItems = useMemo(() => {
    const lines = searchParams.getAll('line_item');
    const names = searchParams.getAll('line_name');
    const prices = searchParams.getAll('line_price');

    return lines.map((entry, idx) => {
      const [idRaw, qtyRaw] = entry.split(':');
      const id = Number(idRaw);
      const quantity = Number(qtyRaw);
      const price = Number(String(prices[idx] ?? '').replace(/[^0-9.-]/g, ''));
      return {
        id: Number.isFinite(id) ? id : idx + 1,
        name: names[idx] ?? 'Product',
        quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
        price: Number.isFinite(price) ? price : 0,
      };
    });
  }, [searchParams]);

  const summaryTotal = useMemo(
    () => summaryItems.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [summaryItems]
  );

  useEffect(() => {
    if (!query) return;
    let mounted = true;
    async function loadMethods() {
      try {
        const state = searchParams.get('state') ?? '';
        const city = searchParams.get('city') ?? '';
        const qs = new URLSearchParams();
        if (state) qs.set('state', state);
        if (city) qs.set('city', city);
        const url = `/api/checkout/options${qs.toString() ? `?${qs.toString()}` : ''}`;
        const res = await fetch(url, { cache: 'no-store' });
        const data = await res.json() as { shippingMethods?: ShippingMethod[] };
        const nextMethods = data.shippingMethods ?? [];
        if (!mounted) return;
        setMethods(nextMethods);
        setSelected('');
      } catch {
        if (!mounted) return;
        setMethods([]);
        setSelected('');
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void loadMethods();
    return () => {
      mounted = false;
    };
  }, [query, searchParams]);

  function proceed() {
    if (!selected) return;
    const method = methods.find((m) => m.id === selected);
    if (!method) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('shipping_method', method.id);
    params.set('shipping_method_title', method.title);
    if (method.price !== undefined && method.price > 0) {
      params.set('shipping_cost', String(method.price));
    } else {
      params.delete('shipping_cost');
    }
    if (note) params.set('shipping_note', note);
    saveCheckoutParams(params);
    router.push('/checkout/payment');
  }

  const selectedMethod = methods.find((m) => m.id === selected);
  const selectedShippingCost = selectedMethod?.price !== undefined && selectedMethod.price > 0 ? selectedMethod.price : undefined;

  return (
    <div className="w-full px-4 md:px-20 py-6 md:py-10 flex flex-col items-center gap-6 md:gap-10">
      <CheckoutStepper activeStep={1} />

      <div className="w-full flex flex-col md:flex-row items-start gap-6 md:gap-10">
        <div className="w-full md:w-3/5 p-4 md:p-8 bg-white rounded-2xl outline outline-[1.31px] outline-gray-200 flex flex-col gap-5">
          <h2 className="text-zinc-900 text-lg md:text-xl font-bold font-['Montserrat']">Shipping Method</h2>

          <div className="flex flex-col gap-3">
            {loading && <p className="text-base text-zinc-500 font-['Montserrat']">Loading shipping methods...</p>}
            {!loading && methods.length === 0 && (
              <p className="text-base text-rose-600 font-['Montserrat']">No WooCommerce shipping methods available.</p>
            )}
            {methods.map((method) => {
              const active = selected === method.id;
              return (
                <button
                  key={method.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelected(method.id)}
                  className={`w-full p-3 md:p-4 rounded-2xl outline outline-2 text-left flex flex-col gap-2 transition-colors ${
                    active ? 'bg-slate-50 outline-sky-700' : 'bg-white outline-stone-200 hover:outline-sky-300'
                  }`}
                >
                  <p className={`text-base font-bold font-['Montserrat'] ${active ? 'text-sky-700' : 'text-zinc-500'}`}>
                    {method.title}
                    {method.price !== undefined && method.price > 0 && (
                      <span className="ml-2 text-sky-700">&mdash; &#8358;{method.price.toLocaleString('en-NG')}</span>
                    )}
                  </p>
                  <p className={`text-sm font-normal font-['Montserrat'] ${active ? 'text-sky-700' : 'text-zinc-500'}`}>
                    {method.description || 'Select this option to proceed with checkout.'}
                  </p>
                </button>
              );
            })}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-zinc-900 text-xs font-bold font-['Montserrat']">Delivery Note</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={4}
              className="w-full px-4 py-3 bg-white rounded-[10px] border-[1.31px] border-gray-200 text-zinc-500 text-base font-normal font-['Montserrat'] focus:border-sky-700 focus:text-zinc-900 transition-colors resize-none outline-none"
            />
          </label>

          <button
            onClick={proceed}
            disabled={loading || !selected}
            className="hidden md:block w-full p-4 bg-sky-700 rounded-3xl text-white text-base font-medium font-['Montserrat'] hover:bg-sky-800 transition-colors"
          >
            Proceed to Payment
          </button>
        </div>

        <div className="w-full md:w-2/5 shrink-0">
          <CheckoutSummary
            ctaLabel="Proceed to Payment"
            onCta={proceed}
            ctaDisabled={loading || !selected}
            itemsOverride={summaryItems}
            totalOverride={summaryTotal}
            shippingMethodTitle={selectedMethod?.title}
            shippingCost={selectedShippingCost}
            couponCode={searchParams.get('coupon') ?? undefined}
            discount={Number(searchParams.get('coupon_discount')) || 0}
          />
        </div>
      </div>
    </div>
  );
}
