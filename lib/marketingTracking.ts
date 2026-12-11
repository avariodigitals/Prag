export type MarketingProviderName = 'gtm' | 'ga4' | 'meta' | 'tiktok' | 'snapchat' | 'googleAds' | 'linkedin' | 'pinterest' | 'x' | 'reddit' | 'microsoftAds' | 'other';
export type MarketingDelivery = 'direct' | 'gtm' | 'off';
export type TrackingProviderConfig = { enabled: boolean; delivery: MarketingDelivery; id: string };
export type PublicMarketingConfig = { migrated: boolean; providers: Record<MarketingProviderName, TrackingProviderConfig> };
export type PragEvent = { event: string; [key: string]: unknown };
export const MARKETING_INTEGRATIONS_ENABLED = process.env.NODE_ENV !== 'production'
  || process.env.NEXT_PUBLIC_MARKETING_INTEGRATIONS_ENABLED === 'true';

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    ttq?: { track?: (name: string, payload?: Record<string, unknown>) => void; page?: () => void; revokeConsent?: () => void };
    snaptr?: (...args: unknown[]) => void;
    __pragMarketingConfig?: PublicMarketingConfig;
    __pragMarketingConsent?: { analytics: boolean; marketing: boolean };
    __pragMarketingPendingEvents?: PragEvent[];
    __pragFirstPageLocation?: string;
    __pragSeenPageViews?: Record<string, Record<string, boolean>>;
  }
}

const EVENT_MAP: Record<string, { ga: string; meta: string; tiktok: string; snapchat: string }> = {
  page_view: { ga: 'page_view', meta: 'PageView', tiktok: 'PageView', snapchat: 'PAGE_VIEW' },
  generate_lead: { ga: 'generate_lead', meta: 'Lead', tiktok: 'Lead', snapchat: 'SIGN_UP' },
  whatsapp_click: { ga: 'whatsapp_click', meta: 'Contact', tiktok: 'Contact', snapchat: 'CONTACT' },
  phone_click: { ga: 'phone_click', meta: 'Contact', tiktok: 'Contact', snapchat: 'CONTACT' },
  view_item: { ga: 'view_item', meta: 'ViewContent', tiktok: 'ViewContent', snapchat: 'VIEW_CONTENT' },
  add_to_cart: { ga: 'add_to_cart', meta: 'AddToCart', tiktok: 'AddToCart', snapchat: 'ADD_CART' },
  begin_checkout: { ga: 'begin_checkout', meta: 'InitiateCheckout', tiktok: 'InitiateCheckout', snapchat: 'START_CHECKOUT' },
  purchase: { ga: 'purchase', meta: 'Purchase', tiktok: 'Purchase', snapchat: 'PURCHASE' },
};

export function hasMarketingEventDestination(eventName: string): boolean {
  if (typeof window === 'undefined' || !EVENT_MAP[eventName]) return false;
  const config = window.__pragMarketingConfig;
  if (!config?.migrated) return false;
  const consent = window.__pragMarketingConsent ?? { analytics: false, marketing: false };
  const providers = config.providers;
  const hasGtmDestination = providers.gtm?.enabled && providers.gtm.delivery === 'direct' && Object.entries(providers).some(([key, value]) => key !== 'gtm' && value?.enabled && value.delivery === 'gtm' && consent[key === 'ga4' ? 'analytics' : 'marketing']);
  const hasDirectDestination = Object.entries(providers).some(([key, value]) => key !== 'gtm' && value?.enabled && value.delivery === 'direct' && consent[key === 'ga4' ? 'analytics' : 'marketing']);
  return Boolean(hasGtmDestination || hasDirectDestination);
}

export function emitMarketingEvent(event: PragEvent) {
  if (typeof window === 'undefined') return;
  const safeEvent = { ...event };
  delete safeEvent.customer;
  delete safeEvent.email;
  delete safeEvent.phone;
  delete safeEvent.address;
  delete safeEvent.form;
  const config = window.__pragMarketingConfig;
  if (!config) {
    window.__pragMarketingPendingEvents = window.__pragMarketingPendingEvents || [];
    window.__pragMarketingPendingEvents.push(safeEvent);
    return;
  }
  if (!config.migrated) return;
  const consent = window.__pragMarketingConsent ?? { analytics: false, marketing: false };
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
  const gtmManagedProvider = Object.entries(providers).some(([key, value]) => key !== 'gtm' && value?.enabled && value.delivery === 'gtm' && consent[key === 'ga4' ? 'analytics' : 'marketing']);
  if (mapping && providers.gtm?.enabled && providers.gtm.delivery === 'direct' && gtmManagedProvider && shouldPageView('gtm')) {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(safeEvent);
  }
  if (mapping && allowed('ga4', 'analytics') && shouldPageView('ga4')) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || ((...args) => window.dataLayer?.push(args as unknown as Record<string, unknown>));
    window.gtag('event', mapping.ga, safeEvent);
  }
  const items = Array.isArray(safeEvent.items) ? safeEvent.items as Array<Record<string, unknown>> : [];
  if (mapping && allowed('meta', 'marketing') && shouldPageView('meta')) {
    const metaPayload = items.length ? {
      content_type: 'product',
      content_ids: items.map((item) => String(item.item_id ?? '')),
      contents: items.map((item) => ({ id: String(item.item_id ?? ''), quantity: Number(item.quantity) || 1, item_price: Number(item.price) || 0 })),
      value: safeEvent.value, currency: safeEvent.currency,
    } : undefined;
    const eventOptions = event.event === 'purchase' && safeEvent.transaction_id ? { eventID: String(safeEvent.transaction_id) } : undefined;
    window.fbq?.('track', mapping.meta, metaPayload, eventOptions);
  }
  if (mapping && allowed('tiktok', 'marketing') && shouldPageView('tiktok')) {
    const tiktokPayload = items.length ? {
      content_type: 'product',
      contents: items.map((item) => ({ content_id: String(item.item_id ?? ''), content_name: String(item.item_name ?? ''), quantity: Number(item.quantity) || 1, price: Number(item.price) || 0 })),
      value: safeEvent.value, currency: safeEvent.currency,
      ...(event.event === 'purchase' && safeEvent.transaction_id ? { event_id: String(safeEvent.transaction_id) } : {}),
    } : undefined;
    if (event.event === 'page_view') {
      if (pageKey !== window.__pragFirstPageLocation) window.ttq?.page?.();
    }
    else window.ttq?.track?.(mapping.tiktok, tiktokPayload);
  }
  if (mapping && allowed('snapchat', 'marketing') && shouldPageView('snapchat')) {
    const snapchatPayload = {
      transaction_id: safeEvent.transaction_id,
      price: safeEvent.value,
      currency: safeEvent.currency,
      item_ids: items.map((item) => String(item.item_id ?? '')),
      number_items: items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0),
    };
    window.snaptr?.('track', mapping.snapchat, snapchatPayload);
  }
}
