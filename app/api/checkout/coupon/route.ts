import { NextRequest, NextResponse } from 'next/server';
import { couponsEnabled, normalizeCoupon, normalizeCouponItems, quoteCoupon } from '@/lib/couponQuote';
import { checkRateLimit } from '@/lib/rateLimit';
import { getClientIp } from '@/lib/turnstile';

export async function GET() {
  return NextResponse.json({ enabled: await couponsEnabled() });
}

export async function POST(req: NextRequest) {
  // Limits guessing of codes, while leaving room for re-checks as the cart changes.
  if (!checkRateLimit(`coupon:${getClientIp(req)}`, { max: 30, windowMs: 10 * 60 * 1000 }).allowed) {
    return NextResponse.json({ error: 'Too many attempts. Please try again in a few minutes.' }, { status: 429 });
  }
  const body = await req.json().catch(() => null) as { code?: unknown; items?: unknown } | null;
  const code = normalizeCoupon(body?.code);
  const items = normalizeCouponItems(body?.items);
  if (!code) return NextResponse.json({ error: 'Enter a coupon code.' }, { status: 400 });
  if (items.length === 0) return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 });
  const quote = await quoteCoupon(code, items);
  // 200 either way: a rejected code is a normal answer, not a browser console error.
  return NextResponse.json(quote.ok ? { code: quote.code, discount: quote.discount } : { error: quote.error });
}
