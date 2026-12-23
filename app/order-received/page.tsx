import OrderReceivedModal from '@/components/OrderReceivedModal';
import { isConfirmedPaidOrder } from '@/lib/confirmedPurchase';

interface WooOrder {
  id: number;
  status: string;
  date_paid?: string | null;
  date_paid_gmt?: string | null;
  transaction_id?: string;
  total: string;
  currency: string;
  line_items?: Array<{ product_id: number; name: string; quantity: number; price?: number; total?: string }>;
}

function wcBase() {
  return (process.env.NEXT_PUBLIC_WP_API_URL || 'https://central.prag.global/wp-json').replace('/wp-json', '/wp-json/wc/v3');
}

function wcAuth() {
  return `consumer_key=${process.env.WC_CONSUMER_KEY ?? ''}&consumer_secret=${process.env.WC_CONSUMER_SECRET ?? ''}`;
}

async function getConfirmedPurchase(orderId: number) {
  if (!Number.isInteger(orderId) || orderId <= 0 || !process.env.WC_CONSUMER_KEY || !process.env.WC_CONSUMER_SECRET) return null;
  try {
    const response = await fetch(`${wcBase()}/orders/${orderId}?${wcAuth()}`, { cache: 'no-store' });
    if (!response.ok) return null;
    const order = await response.json() as WooOrder;
    if (order.id !== orderId || !isConfirmedPaidOrder(order)) return null;
    return {
      transactionId: order.transaction_id?.trim() || String(order.id),
      value: Number(order.total) || 0,
      currency: order.currency || 'NGN',
      items: (order.line_items ?? []).map((item) => ({
        item_id: String(item.product_id), item_name: item.name,
        quantity: Number(item.quantity) || 0, price: Number(item.price) || Number(item.total) / Math.max(1, Number(item.quantity) || 1),
      })),
    };
  } catch { return null; }
}

interface Props {
  searchParams: Promise<{
    order_id?: string;
    order_date?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
  }>;
}

export const metadata = {
  title: 'Order Received – PRAG',
  robots: { index: false, follow: true },
};

export default async function OrderReceivedPage({ searchParams }: Props) {
  const { order_id, order_date, first_name, last_name, email, phone } = await searchParams;
  const purchase = await getConfirmedPurchase(Number(order_id));

  return (
    <main className="w-full min-h-screen bg-white flex flex-col">
      {/* Blurred background content */}
      <div className="w-full min-h-screen px-4 py-8 md:p-20 relative flex flex-col items-center justify-center gap-10">
        <div className="absolute inset-0 bg-zinc-300/50 backdrop-blur-xl z-10" />

        <OrderReceivedModal
          orderId={order_id ?? ''}
          orderDate={order_date ?? new Date().toLocaleDateString('en-GB')}
          firstName={first_name ?? ''}
          lastName={last_name ?? ''}
          email={email ?? ''}
          phone={phone ?? ''}
          purchase={purchase}
        />
      </div>
    </main>
  );
}
