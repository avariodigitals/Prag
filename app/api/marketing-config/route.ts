import { NextResponse } from 'next/server';

async function fetchConfig() {
  const configuredBase = process.env.MARKETING_ADMIN_API_URL || process.env.NEXT_PUBLIC_ADMIN_URL;
  if (!configuredBase && process.env.NODE_ENV !== 'production') throw new Error('Set MARKETING_ADMIN_API_URL to the development or staging Admin API.');
  const base = (configuredBase || 'https://portal.prag.global').replace(/\/$/, '');
  const response = await fetch(`${base}/api/public/marketing-config?site=shop`, {
    // Tag matches Prag-Admin's revalidateMarketingFrontends(), so saves apply immediately.
    next: { revalidate: 300, tags: ['marketing-integrations'] },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Marketing settings unavailable (${response.status}).`);
  return response.json();
}

export async function GET() {
  try {
    return NextResponse.json(await fetchConfig(), { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch {
    return NextResponse.json({ error: 'Marketing settings unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
