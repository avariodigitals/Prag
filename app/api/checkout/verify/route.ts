import { NextRequest, NextResponse } from 'next/server';
import { isConfirmedPaidOrder } from '@/lib/confirmedPurchase';
import { referenceBelongsToOrder } from '@/lib/orderAccess';

interface PaystackVerifyResponse {
  status: boolean;
  message: string;
  data?: {
    status: string;
    amount: number;
    currency: string;
    reference: string;
    customer?: { email: string };
  };
}

interface VerifyRequest {
  reference: string;
  order_id: number;
}

interface WooOrder {
  id: number;
  total: string;
  currency: string;
  status: string;
  date_paid?: string | null;
  date_paid_gmt?: string | null;
  transaction_id: string;
}

function wcBase() {
  const url = process.env.NEXT_PUBLIC_WP_API_URL || 'https://central.prag.global/wp-json';
  return url.replace('/wp-json', '/wp-json/wc/v3');
}

function authQuery() {
  return `consumer_key=${process.env.WC_CONSUMER_KEY ?? ''}&consumer_secret=${process.env.WC_CONSUMER_SECRET ?? ''}`;
}

async function fetchOrder(orderId: number): Promise<WooOrder | null> {
  const response = await fetch(`${wcBase()}/orders/${orderId}?${authQuery()}`, { cache: 'no-store' });
  if (!response.ok) return null;
  return await response.json() as WooOrder;
}

export async function POST(req: NextRequest) {
  try {
    if (!process.env.WC_CONSUMER_KEY || !process.env.WC_CONSUMER_SECRET) {
      return NextResponse.json({ error: 'Verification is not configured: missing WooCommerce API keys' }, { status: 500 });
    }

    const body = await req.json() as VerifyRequest;
    const { reference, order_id } = body;

    if (!reference || !order_id) {
      return NextResponse.json({ error: 'Missing reference or order_id' }, { status: 400 });
    }

    // One successful payment must not mark a different order of the same value as paid.
    if (!referenceBelongsToOrder(String(reference), Number(order_id))) {
      return NextResponse.json({ error: 'Payment reference does not belong to this order.' }, { status: 409 });
    }

    const order = await fetchOrder(Number(order_id));
    if (!order || order.id !== Number(order_id)) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return NextResponse.json({ error: 'Payment verification not configured' }, { status: 500 });
    }

    // Verify with Paystack
    const verifyRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    });

    if (!verifyRes.ok) {
      return NextResponse.json({ error: 'Paystack verification request failed' }, { status: 502 });
    }

    const verifyData = await verifyRes.json() as PaystackVerifyResponse;

    if (!verifyData.status || verifyData.data?.status !== 'success') {
      return NextResponse.json({ error: 'Payment not successful', paystackStatus: verifyData.data?.status }, { status: 402 });
    }
    if (verifyData.data?.reference !== reference) {
      return NextResponse.json({ error: 'Verified payment reference does not match this request.' }, { status: 409 });
    }
    const expectedKobo = Math.round(Number(order.total) * 100);
    if (!Number.isFinite(expectedKobo) || verifyData.data?.amount !== expectedKobo || verifyData.data?.currency !== order.currency) {
      return NextResponse.json({ error: 'Verified payment does not match this order.' }, { status: 409 });
    }
    if (isConfirmedPaidOrder(order)) {
      if (order.transaction_id === reference) return NextResponse.json({ success: true, reference, order_id });
      return NextResponse.json({ error: 'This order is already paid with a different transaction.' }, { status: 409 });
    }

    // Mark WooCommerce order as processing
    const updateRes = await fetch(`${wcBase()}/orders/${order_id}?${authQuery()}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'processing',
        set_paid: true,
        transaction_id: reference,
      }),
      cache: 'no-store',
    });

    if (!updateRes.ok) {
      console.error('WC order update failed after successful Paystack payment', order_id, reference);
      return NextResponse.json({ success: false, pending: true }, { status: 202 });
    }

    const confirmed = await fetchOrder(Number(order_id));
    if (!confirmed || !isConfirmedPaidOrder(confirmed) || confirmed.transaction_id !== reference) {
      return NextResponse.json({ success: false, pending: true }, { status: 202 });
    }

    return NextResponse.json({ success: true, reference, order_id });
  } catch {
    return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
  }
}
