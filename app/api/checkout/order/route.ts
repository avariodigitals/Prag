import { NextRequest, NextResponse } from 'next/server';
import { ORDER_COOKIE, orderCookieValue } from '@/lib/orderAccess';
import { normalizeCoupon, quoteCoupon } from '@/lib/couponQuote';
import { fetchShippingCities, findShippingCity } from '@/lib/shippingPrice';

interface CheckoutOrderRequest {
  payment_method?: string;
  payment_method_title?: string;
  shipping_method?: string;
  shipping_method_title?: string;
  shipping_note?: string;
  coupon?: string;
  line_items?: Array<{ product_id: number; quantity: number }>;
  billing?: {
    email?: string;
    firstName?: string;
    lastName?: string;
    company?: string;
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    zip?: string;
    note?: string;
  };
}

interface WooOrderResponse {
  id: number;
  date_created: string;
  order_key?: string;
  payment_url?: string;
  status?: string;
  total?: string;
}

function wcBase() {
  const url = process.env.NEXT_PUBLIC_WP_API_URL || 'https://central.prag.global/wp-json';
  return url.replace('/wp-json', '/wp-json/wc/v3');
}

function authQuery() {
  return `consumer_key=${process.env.WC_CONSUMER_KEY ?? ''}&consumer_secret=${process.env.WC_CONSUMER_SECRET ?? ''}`;
}

export async function POST(req: NextRequest) {
  try {
    if (!process.env.WC_CONSUMER_KEY || !process.env.WC_CONSUMER_SECRET) {
      return NextResponse.json({ error: 'Checkout is not configured: missing WooCommerce API keys' }, { status: 500 });
    }

    const body = await req.json() as CheckoutOrderRequest;

    if (!body.payment_method) {
      return NextResponse.json({ error: 'Missing payment method' }, { status: 400 });
    }

    if (!body.line_items || body.line_items.length === 0) {
      return NextResponse.json({ error: 'No order items found' }, { status: 400 });
    }

    const lineItems = body.line_items
      .map((item) => ({
        product_id: Number(item.product_id),
        quantity: Number(item.quantity),
      }))
      .filter((item) => Number.isFinite(item.product_id) && item.product_id > 0 && Number.isInteger(item.quantity) && item.quantity > 0);

    if (lineItems.length === 0) {
      return NextResponse.json({ error: 'Invalid order items' }, { status: 400 });
    }

    const billing = body.billing ?? {};
    const shippingMethodRaw = body.shipping_method ?? '';
    const [shippingMethodId, shippingInstanceRaw] = shippingMethodRaw.split(':');
    const shippingInstanceId = String(shippingInstanceRaw ?? '').trim();
    // The rate comes from Prag-Admin, never from the browser. Only city delivery has a price.
    let shippingCost = '0';
    if (shippingMethodId === 'city_based') {
      let cities;
      try { cities = await fetchShippingCities(); } catch {
        return NextResponse.json({ error: 'Delivery rates are unavailable right now. Please try again shortly.' }, { status: 503 });
      }
      const match = findShippingCity(cities, billing.state ?? '', billing.city ?? '');
      if (!match) return NextResponse.json({ error: 'This delivery option is no longer available. Please go back and choose another shipping method.' }, { status: 409 });
      shippingCost = String(match.price);
    }

    // Checked again here: the coupon may have expired, or the cart changed, since it was applied.
    const coupon = normalizeCoupon(body.coupon);
    if (coupon) {
      const quote = await quoteCoupon(coupon, lineItems);
      if (!quote.ok) return NextResponse.json({ error: `Coupon problem: ${quote.error} You can change or remove it in your cart.` }, { status: quote.status });
      if (quote.discount >= quote.subtotal && Number(shippingCost) <= 0) {
        return NextResponse.json({ error: 'This coupon covers the full price, so there is nothing to pay online. Please contact us on WhatsApp to complete your order.' }, { status: 409 });
      }
    }

    const payload = {
      payment_method: body.payment_method,
      payment_method_title: body.payment_method_title ?? body.payment_method,
      status: 'pending',
      set_paid: false,
      billing: {
        first_name: billing.firstName ?? '',
        last_name: billing.lastName ?? '',
        company: billing.company ?? '',
        address_1: billing.address ?? '',
        city: billing.city ?? '',
        state: billing.state ?? '',
        postcode: billing.zip ?? '',
        country: 'NG',
        email: billing.email ?? '',
        phone: billing.phone ?? '',
      },
      shipping: {
        first_name: billing.firstName ?? '',
        last_name: billing.lastName ?? '',
        company: billing.company ?? '',
        address_1: billing.address ?? '',
        city: billing.city ?? '',
        state: billing.state ?? '',
        postcode: billing.zip ?? '',
        country: 'NG',
      },
      line_items: lineItems,
      ...(coupon ? { coupon_lines: [{ code: coupon }] } : {}),
      shipping_lines: shippingMethodRaw
        ? [{
            method_id: shippingMethodId || shippingMethodRaw,
            ...(shippingInstanceId ? { instance_id: shippingInstanceId } : {}),
            method_title: body.shipping_method_title ?? body.shipping_method,
            total: shippingCost,
          }]
        : [],
      customer_note: [billing.note, body.shipping_note].filter(Boolean).join(' | '),
    };

    const res = await fetch(`${wcBase()}/orders?${authQuery()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });

    if (!res.ok) {
      const errorText = await res.text();
      // WooCommerce also checks rules that need the customer, such as one use per email address.
      if (coupon && res.status === 400 && /coupon/i.test(errorText)) {
        return NextResponse.json({ error: 'This coupon cannot be used for this order. Please remove it in your cart and try again.' }, { status: 409 });
      }
      return NextResponse.json({ error: `Woo order create failed: ${errorText}` }, { status: res.status });
    }

    const order = await res.json() as WooOrderResponse;
    const shopBase = process.env.NEXT_PUBLIC_SHOP_URL ?? '';
    const fallbackPaymentUrl = order.order_key && shopBase
      ? `${shopBase.replace(/\/$/, '')}/checkout/order-pay/${order.id}/?pay_for_order=true&key=${order.order_key}`
      : '';
    const paymentUrl = fallbackPaymentUrl || order.payment_url || '';

    const origin = req.nextUrl.origin;
    const successUrl = `${origin}/checkout/result?order_id=${order.id}`;
    const failedUrl = `${origin}/checkout/result?order_id=${order.id}&failed=1`;

    const response = NextResponse.json({
      orderId: order.id,
      orderDate: order.date_created,
      orderStatus: order.status ?? 'pending',
      orderTotal: order.total ?? '0',
      paymentUrl,
      successUrl,
      failedUrl,
    });
    if (order.order_key) {
      response.cookies.set(ORDER_COOKIE, orderCookieValue(order.id, order.order_key), {
        httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24,
      });
    }
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not create order';
    return NextResponse.json({ error: message || 'Could not create order' }, { status: 500 });
  }
}
