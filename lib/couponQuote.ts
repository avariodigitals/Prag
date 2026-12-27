export interface CouponItem { product_id: number; quantity: number }
export type CouponQuote = { ok: true; code: string; discount: number; subtotal: number } | { ok: false; status: number; error: string };

const wpBase = () => process.env.NEXT_PUBLIC_WP_API_URL || 'https://central.prag.global/wp-json';
const UNAVAILABLE = 'We could not check this coupon right now. Please try again shortly.';

export function normalizeCoupon(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 60) : '';
}

export function normalizeCouponItems(value: unknown): CouponItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50)
    .map((item) => ({ product_id: Number(item?.product_id), quantity: Number(item?.quantity) }))
    .filter((item) => Number.isInteger(item.product_id) && item.product_id > 0 && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 9999);
}

/** Whether PRAG has switched coupons on (WooCommerce > Settings > General). */
export async function couponsEnabled(): Promise<boolean> {
  try {
    const auth = `consumer_key=${process.env.WC_CONSUMER_KEY ?? ''}&consumer_secret=${process.env.WC_CONSUMER_SECRET ?? ''}`;
    const res = await fetch(`${wpBase()}/wc/v3/settings/general/woocommerce_enable_coupons?${auth}`, {
      next: { revalidate: 60 }, signal: AbortSignal.timeout(8000),
    });
    return res.ok && (await res.json() as { value?: string }).value === 'yes';
  } catch { return false; }
}

interface StoreCart { code?: string; message?: string; totals?: { total_items: string; total_discount: string; currency_minor_unit: number } }

/**
 * WooCommerce itself checks the code and works out the discount, in a throwaway cart, so
 * expiry, minimum spend and product rules always match PRAG's settings.
 */
export async function quoteCoupon(code: string, items: CouponItem[]): Promise<CouponQuote> {
  try {
    const store = `${wpBase()}/wc/store/v1`;
    const signal = AbortSignal.timeout(15000);
    const token = (await fetch(`${store}/cart`, { cache: 'no-store', signal })).headers.get('cart-token');
    if (!token) return { ok: false, status: 503, error: UNAVAILABLE };
    const post = (path: string, body: unknown) => ({ path: `/wc/store/v1/cart/${path}`, method: 'POST', headers: { 'Cart-Token': token }, body });
    const res = await fetch(`${store}/batch`, {
      method: 'POST', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', 'Cart-Token': token },
      body: JSON.stringify({ requests: [
        ...items.map((item) => post('add-item', { id: item.product_id, quantity: item.quantity })),
        post('apply-coupon', { code }),
      ] }),
    });
    const responses = (await res.json() as { responses?: { status: number; body: StoreCart }[] }).responses;
    if (!responses || responses.length !== items.length + 1) return { ok: false, status: 503, error: UNAVAILABLE };
    const failed = responses.find((response) => response.status >= 400);
    if (failed) {
      if (failed.status >= 500) return { ok: false, status: 503, error: UNAVAILABLE };
      const message = (failed.body.message ?? '').replace(/<[^>]*>/g, '').replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&#8358;/g, '₦').replace(/&amp;/g, '&').trim();
      return { ok: false, status: 409, error: message || 'This coupon cannot be used.' };
    }
    const totals = responses[responses.length - 1].body.totals;
    const amount = (value?: string) => Number(value) / 10 ** (totals?.currency_minor_unit ?? 0);
    const discount = amount(totals?.total_discount);
    const subtotal = amount(totals?.total_items);
    if (!Number.isFinite(discount) || !Number.isFinite(subtotal)) return { ok: false, status: 503, error: UNAVAILABLE };
    if (discount <= 0) return { ok: false, status: 409, error: 'This coupon does not reduce the price of these products.' };
    return { ok: true, code, discount, subtotal };
  } catch {
    return { ok: false, status: 503, error: UNAVAILABLE };
  }
}
