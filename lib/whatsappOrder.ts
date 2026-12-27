export const WHATSAPP_ORDER_NUMBER = '2348032170129';

export interface WhatsAppOrderItem { name: string; quantity: number; price: number }

const naira = (amount: number) => `₦${amount.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/**
 * WhatsApp link that carries the order. Analytics records clicked links, so it must never
 * contain the customer's name, address, phone or email: they share those in the chat.
 */
export function whatsappOrderUrl(items: WhatsAppOrderItem[], delivery?: { title?: string; cost?: number }) {
  const cost = delivery?.cost && delivery.cost > 0 ? delivery.cost : 0;
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, cost);
  // Custom delivery has no price yet, so the total must not look final.
  const totalNote = !delivery?.title ? ' (before delivery)' : cost || /pick\s?up/i.test(delivery.title) ? '' : ' (delivery to be confirmed)';
  const message = [
    'Hello PRAG, I would like to place this order:',
    '',
    ...items.map((item, index) =>
      `${index + 1}. ${item.name} x ${item.quantity} - ${item.price > 0 ? naira(item.price * item.quantity) : 'price to confirm'}`),
    '',
    ...(delivery?.title ? [`Delivery: ${delivery.title}${cost ? ` (${naira(cost)})` : ''}`] : []),
    `Total: ${naira(total)}${totalNote}`,
    '',
    'Please confirm availability and how I can pay.',
  ].join('\n');
  return `https://wa.me/${WHATSAPP_ORDER_NUMBER}?text=${encodeURIComponent(message)}`;
}
