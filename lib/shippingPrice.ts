export interface ShippingCity {
  id: number;
  state: string;
  city: string;
  price: number;
  status: 'active' | 'suspended';
}

export function normalizePlace(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, ' ');
}

export function findShippingCity(cities: ShippingCity[], state: string, city: string): ShippingCity | undefined {
  return cities.find((c) => c.status === 'active' && c.price > 0
    && normalizePlace(c.state) === normalizePlace(state)
    && normalizePlace(c.city) === normalizePlace(city));
}

/** The flat rates managed in Prag-Admin. Throws when they cannot be read. */
export async function fetchShippingCities(): Promise<ShippingCity[]> {
  const base = process.env.NEXT_PUBLIC_WP_API_URL || 'https://central.prag.global/wp-json';
  const res = await fetch(`${base}/prag-core/v1/shipping/cities`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Shipping rates unavailable (${res.status})`);
  return await res.json() as ShippingCity[];
}
