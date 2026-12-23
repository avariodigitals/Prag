export interface PaidOrderState {
  status: string;
  date_paid?: string | null;
  date_paid_gmt?: string | null;
}

/** Read the persisted payment date; set_paid is a write-only WC API input. */
export function isConfirmedPaidOrder(order: PaidOrderState): boolean {
  if (!['processing', 'completed'].includes(order.status)) return false;
  return [order.date_paid, order.date_paid_gmt].some(
    (date) => typeof date === 'string' && date.trim() !== '' && Number.isFinite(Date.parse(date)),
  );
}
