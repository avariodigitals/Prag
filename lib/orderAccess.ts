import { timingSafeEqual } from 'node:crypto';

/** httpOnly proof that this browser placed the order; order numbers alone are guessable. */
export const ORDER_COOKIE = 'prag_order';

export function orderCookieValue(orderId: number, orderKey: string): string {
  return `${orderId}.${orderKey}`;
}

export function ownsOrder(cookie: string | undefined, orderId: number, orderKey: string | undefined): boolean {
  if (!cookie || !orderKey) return false;
  const given = Buffer.from(cookie);
  const expected = Buffer.from(orderCookieValue(orderId, orderKey));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Payment references are created as PRAG-<order id>-<timestamp> in PaymentView. */
export function referenceBelongsToOrder(reference: string, orderId: number): boolean {
  return new RegExp(`^PRAG-${orderId}-\\d+$`).test(reference);
}
