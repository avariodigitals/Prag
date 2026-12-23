/**
 * Meta Pixel event helpers.
 *
 * The Meta Pixel base code is loaded by `components/TrackingLoader.tsx` using
 * the `metaPixelId` configured in Prag-Admin. These helpers fire standard
 * Meta Pixel events on meaningful user actions (button clicks, form
 * submissions) — never on passive page views.
 *
 * Every helper is safe to call even when the pixel is not loaded (e.g. in
 * development or when no Meta Pixel ID is configured): it silently no-ops.
 */

import { emitMarketingEvent, MARKETING_INTEGRATIONS_ENABLED } from '@/lib/marketingTracking';
import { getMarketingConsent } from '@/lib/marketingConsent';
import { leadTrackingData } from '@/lib/leadTracking';

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

/**
 * Fire the Meta Pixel `Lead` event.
 *
 * Call this the instant a user performs a high-intent action that should be
 * counted as a lead — e.g. clicking "Get Recommendation" on the Power
 * Calculator, or successfully submitting a contact / distributor / support
 * form.
 *
 * @param data Optional extra data to attach (e.g. `{ content_name: 'Power Calculator' }`).
 */
export function trackLead(data?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  const payload = leadTrackingData(data);
  if (MARKETING_INTEGRATIONS_ENABLED && (!window.__pragMarketingConfig || window.__pragMarketingConfig.migrated)) {
    emitMarketingEvent({ event: 'generate_lead', ...payload });
    return;
  }
  if (!MARKETING_INTEGRATIONS_ENABLED) {
    if (typeof window.fbq === 'function') window.fbq('track', 'Lead', payload);
    return;
  }
  if (!getMarketingConsent().marketing || typeof window.fbq !== 'function') return;
  window.fbq('track', 'Lead', payload);
}

/**
 * Fire the Meta Pixel `Contact` event — a softer intent signal than `Lead`,
 * useful for general enquiry form submissions.
 */
export function trackContact(data?: Record<string, unknown>): void {
  if (typeof window === 'undefined' || !getMarketingConsent().marketing || typeof window.fbq !== 'function') return;
  window.fbq('track', 'Contact', data ?? {});
}
