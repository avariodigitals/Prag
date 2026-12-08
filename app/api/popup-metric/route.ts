import { NextRequest, NextResponse } from 'next/server';
import { resolveAdminApiUrl } from '@/lib/b2cContent';

const ALLOWED_EVENTS = new Set(['impression', 'click', 'dismiss', 'opt_out']);

export async function POST(request: NextRequest) {
  let body: { event?: unknown; site?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (body.site !== 'b2c' || typeof body.event !== 'string' || !ALLOWED_EVENTS.has(body.event)) {
    return NextResponse.json({ error: 'Unsupported popup metric event' }, { status: 400 });
  }

  const adminBaseUrl = resolveAdminApiUrl();
  if (!adminBaseUrl) {
    return NextResponse.json({ error: 'Popup metrics service is not configured' }, { status: 503 });
  }

  try {
    const response = await fetch(`${adminBaseUrl}/api/public/popup-metric`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: body.event, site: body.site }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      console.error(`Popup metrics service returned ${response.status}`);
      return NextResponse.json({ error: 'Popup metrics service failed' }, { status: 502 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Unable to reach popup metrics service', error);
    return NextResponse.json({ error: 'Unable to reach popup metrics service' }, { status: 502 });
  }
}
