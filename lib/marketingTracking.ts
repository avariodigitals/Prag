import { deliverWhenMarketingReady, hasReadyMarketingDestination, type DeliveryConsent } from '@/lib/marketingDelivery';
export type MarketingProviderName = 'gtm' | 'ga4' | 'meta' | 'tiktok' | 'snapchat' | 'googleAds' | 'linkedin' | 'pinterest' | 'x' | 'reddit' | 'microsoftAds' | 'other';
export type MarketingDelivery = 'direct' | 'gtm' | 'off';
export type TrackingProviderConfig = { enabled: boolean; delivery: MarketingDelivery; id: string };
export type PublicMarketingConfig = { migrated: boolean; providers: Record<MarketingProviderName, TrackingProviderConfig> };
export type PragEvent = { event: string; [key: string]: unknown };
const isVercelPreview = process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview';
const previewMarketingEnabled = process.env.NEXT_PUBLIC_MARKETING_PREVIEW_ENABLED === 'true';
// On by default. Set NEXT_PUBLIC_MARKETING_INTEGRATIONS_ENABLED=false to switch all tracking off.
export const MARKETING_INTEGRATIONS_ENABLED = (!isVercelPreview || previewMarketingEnabled)
  && process.env.NEXT_PUBLIC_MARKETING_INTEGRATIONS_ENABLED !== 'false';

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    ttq?: { track?: (name: string, payload?: Record<string, unknown>) => void; page?: () => void; revokeConsent?: () => void; grantConsent?: () => void };
    snaptr?: (...args: unknown[]) => void;
    __pragMarketingConfig?: PublicMarketingConfig;
    __pragMarketingConsent?: { analytics: boolean; marketing: boolean };
    __pragMarketingPendingEvents?: Array<{ event: PragEvent; consent: DeliveryConsent }>;
    __pragFirstPageLocation?: string;
    __pragSeenPageViews?: Record<string, Record<string, boolean>>;
  }
}

/**
 * Define the gtag queue. Google's script only processes `arguments` objects;
 * a rest-parameter array is silently ignored and nothing reaches GA4.
 */
export function ensureGtag(): (...args: unknown[]) => void {
  const layer = (window.dataLayer = window.dataLayer || []);
  if (!window.gtag) {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      (window.dataLayer ?? layer).push(arguments as unknown as Record<string, unknown>);
    };
  }
  return window.gtag;
}

// An event without a Meta/TikTok/Snapchat name goes to GA4 and GTM only.
const EVENT_MAP: Record<string, { ga: string; meta?: string; tiktok?: string; snapchat?: string }> = {
  page_view: { ga: 'page_view', meta: 'PageView', tiktok: 'PageView', snapchat: 'PAGE_VIEW' },
  generate_lead: { ga: 'generate_lead', meta: 'Lead', tiktok: 'Lead', snapchat: 'SIGN_UP' },
  whatsapp_click: { ga: 'whatsapp_click', meta: 'Contact', tiktok: 'Contact', snapchat: 'CONTACT' },
  phone_click: { ga: 'phone_click', meta: 'Contact', tiktok: 'Contact', snapchat: 'CONTACT' },
  email_click: { ga: 'email_click', meta: 'Contact', tiktok: 'Contact', snapchat: 'CONTACT' },
  live_chat_started: { ga: 'live_chat_started', meta: 'Contact', tiktok: 'Contact', snapchat: 'CONTACT' },
  live_chat_open: { ga: 'live_chat_open' },
  cta_click: { ga: 'cta_click' },
  view_item: { ga: 'view_item', meta: 'ViewContent', tiktok: 'ViewContent', snapchat: 'VIEW_CONTENT' },
  add_to_cart: { ga: 'add_to_cart', meta: 'AddToCart', tiktok: 'AddToCart', snapchat: 'ADD_CART' },
  begin_checkout: { ga: 'begin_checkout', meta: 'InitiateCheckout', tiktok: 'InitiateCheckout', snapchat: 'START_CHECKOUT' },
  purchase: { ga: 'purchase', meta: 'Purchase', tiktok: 'Purchase', snapchat: 'PURCHASE' },
};

export function hasMarketingEventDestination(eventName: string): boolean {
  return Boolean(EVENT_MAP[eventName]) && hasReadyMarketingDestination();
}

export function flushPendingMarketingEvents() {
  if (typeof window === 'undefined') return;
  const pending = window.__pragMarketingPendingEvents ?? [];
  window.__pragMarketingPendingEvents = [];
  pending.forEach(item => emitMarketingEvent(item.event, item.consent));
}

export function emitMarketingEvent(event: PragEvent, capturedConsent?: DeliveryConsent) {
  if (typeof window === 'undefined') return;
  const safeEvent = { ...event };
  delete safeEvent.customer;
  delete safeEvent.email;
  delete safeEvent.phone;
  delete safeEvent.address;
  delete safeEvent.form;
  if (!EVENT_MAP[event.event]) return;
  const currentConsent = window.__pragMarketingConsent ?? { analytics: false, marketing: false };
  const consent = {
    analytics: currentConsent.analytics && (capturedConsent?.analytics ?? true),
    marketing: currentConsent.marketing && (capturedConsent?.marketing ?? true),
  };
  const config = window.__pragMarketingConfig;
  if (!config) {
    if (!consent.analytics && !consent.marketing) return;
    window.__pragMarketingPendingEvents = window.__pragMarketingPendingEvents || [];
    if (window.__pragMarketingPendingEvents.length < 100) window.__pragMarketingPendingEvents.push({ event: safeEvent, consent });
    return;
  }
  if (!config.migrated) return;
  const providers = config.providers;
  const pageKey = typeof safeEvent.page_location === 'string' ? safeEvent.page_location : window.location.pathname;
  const isPageView = event.event === 'page_view';
  if (isPageView && !window.__pragFirstPageLocation) window.__pragFirstPageLocation = pageKey;
  const shouldPageView = (provider: string) => {
    if (!isPageView) return true;
    window.__pragSeenPageViews = window.__pragSeenPageViews || {};
    const seen = window.__pragSeenPageViews[provider] || (window.__pragSeenPageViews[provider] = {});
    if (seen[pageKey]) return false;
    seen[pageKey] = true;
    return true;
  };
  const allowed = (name: MarketingProviderName, required: 'analytics' | 'marketing') => {
    const item = providers[name];
    return Boolean(item?.enabled && item.delivery === 'direct' && consent[required]);
  };
  const mapping = EVENT_MAP[event.event];
  const tiktokEvent = mapping.tiktok;
  const gtmManagedProvider = Object.entries(providers).some(([key, value]) => key !== 'gtm' && value?.enabled && value.delivery === 'gtm' && consent[key === 'ga4' ? 'analytics' : 'marketing']);
  // GTM custom-event triggers also fire on gtag('event', …) calls in the shared
  // dataLayer, so a second push here would count the same action twice.
  if (providers.gtm?.enabled && providers.gtm.delivery === 'direct' && gtmManagedProvider && !allowed('ga4', 'analytics')) {
    deliverWhenMarketingReady('gtm', consent, () => {
      if (!shouldPageView('gtm')) return;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(safeEvent);
    });
  }
  // GA4 Enhanced Measurement already reports in-site navigations.
  const ga4ReportsNavigation = isPageView && pageKey !== window.__pragFirstPageLocation;
  if (allowed('ga4', 'analytics') && !ga4ReportsNavigation) {
    deliverWhenMarketingReady('ga4', consent, () => {
      if (!shouldPageView('ga4')) return;
      ensureGtag()('event', mapping.ga, { ...safeEvent, send_to: config.providers.ga4.id });
    });
  }
  const items = Array.isArray(safeEvent.items) ? safeEvent.items as Array<Record<string, unknown>> : [];
  if (mapping.meta && allowed('meta', 'marketing')) {
    deliverWhenMarketingReady('meta', consent, () => {
      if (!shouldPageView('meta')) return;
      const metaPayload = items.length ? {
        content_type: 'product',
        content_ids: items.map((item) => String(item.item_id ?? '')),
        contents: items.map((item) => ({ id: String(item.item_id ?? ''), quantity: Number(item.quantity) || 1, item_price: Number(item.price) || 0 })),
        value: safeEvent.value, currency: safeEvent.currency,
      } : {
        content_name: safeEvent.content_name,
        content_category: safeEvent.content_category,
        form_id: safeEvent.form_id,
        lead_type: safeEvent.lead_type,
      };
      const eventOptions = event.event === 'purchase' && safeEvent.transaction_id ? { eventID: String(safeEvent.transaction_id) } : undefined;
      window.fbq?.('track', mapping.meta, metaPayload, eventOptions);
    });
  }
  if (tiktokEvent && allowed('tiktok', 'marketing')) {
    deliverWhenMarketingReady('tiktok', consent, () => {
      if (!shouldPageView('tiktok')) return;
      const tiktokPayload = items.length ? {
        content_type: 'product',
        contents: items.map((item) => ({ content_id: String(item.item_id ?? ''), content_name: String(item.item_name ?? ''), quantity: Number(item.quantity) || 1, price: Number(item.price) || 0 })),
        value: safeEvent.value, currency: safeEvent.currency,
        ...(event.event === 'purchase' && safeEvent.transaction_id ? { event_id: String(safeEvent.transaction_id) } : {}),
      } : undefined;
      if (event.event === 'page_view') {
        window.ttq?.page?.();
      }
      else window.ttq?.track?.(tiktokEvent, tiktokPayload);
    });
  }
  if (mapping.snapchat && allowed('snapchat', 'marketing')) {
    deliverWhenMarketingReady('snapchat', consent, () => {
      if (!shouldPageView('snapchat')) return;
      const snapchatPayload = {
        transaction_id: safeEvent.transaction_id,
        price: safeEvent.value,
        currency: safeEvent.currency,
        item_ids: items.map((item) => String(item.item_id ?? '')),
        number_items: items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0),
      };
      window.snaptr?.('track', mapping.snapchat, snapchatPayload);
    });
  }
}
