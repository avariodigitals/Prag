export type DeliveryProvider = 'gtm' | 'ga4' | 'meta' | 'tiktok' | 'snapchat';
export type DeliveryConsent = { analytics: boolean; marketing: boolean };

declare global {
  interface Window {
    __pragMarketingReady?: Partial<Record<DeliveryProvider, string>>;
    __pragMarketingDeliveryQueue?: Partial<Record<DeliveryProvider, Array<() => void>>>;
  }
}

const MAX_PENDING_PER_PROVIDER = 100;

export function eligibleMarketingProvider(provider: DeliveryProvider, captured?: DeliveryConsent): boolean {
  if (typeof window === 'undefined') return false;
  const config = window.__pragMarketingConfig;
  if (!config?.migrated) return false;
  const item = config.providers[provider];
  if (!item?.enabled || item.delivery !== 'direct' || !item.id.trim()) return false;
  const current = window.__pragMarketingConsent ?? { analytics: false, marketing: false };
  const allowed = (category: keyof DeliveryConsent) => current[category] && (captured?.[category] ?? true);
  if (provider !== 'gtm') return allowed(provider === 'ga4' ? 'analytics' : 'marketing');
  return Object.entries(config.providers).some(([key, value]) =>
    key !== 'gtm' && value?.enabled && value.delivery === 'gtm' && allowed(key === 'ga4' ? 'analytics' : 'marketing'),
  );
}

export function readyMarketingProvider(provider: DeliveryProvider): boolean {
  if (typeof window === 'undefined') return false;
  const id = window.__pragMarketingConfig?.providers[provider]?.id;
  if (!id || window.__pragMarketingReady?.[provider] !== id) return false;
  if (provider === 'ga4') return typeof window.gtag === 'function';
  if (provider === 'meta') return typeof window.fbq === 'function';
  if (provider === 'tiktok') return typeof window.ttq?.track === 'function';
  if (provider === 'snapchat') return typeof window.snaptr === 'function';
  return Array.isArray(window.dataLayer);
}

/** Keep events in memory only, under the consent and destination at capture. */
export function deliverWhenMarketingReady(provider: DeliveryProvider, captured: DeliveryConsent, send: () => void) {
  if (!eligibleMarketingProvider(provider, captured)) return;
  const destination = window.__pragMarketingConfig!.providers[provider].id;
  const deliver = () => {
    if (window.__pragMarketingConfig?.providers[provider]?.id === destination
      && eligibleMarketingProvider(provider, captured) && readyMarketingProvider(provider)) send();
  };
  if (readyMarketingProvider(provider)) {
    deliver();
    return;
  }
  const queues = window.__pragMarketingDeliveryQueue ??= {};
  const pending = queues[provider] ??= [];
  if (pending.length < MAX_PENDING_PER_PROVIDER) pending.push(deliver);
}

/** Call only after the provider bootstrap/configuration can accept events. */
export function markMarketingProviderReady(provider: DeliveryProvider) {
  if (typeof window === 'undefined') return;
  const id = window.__pragMarketingConfig?.providers[provider]?.id;
  if (!id) return;
  (window.__pragMarketingReady ??= {})[provider] = id;
  const pending = window.__pragMarketingDeliveryQueue?.[provider] ?? [];
  if (window.__pragMarketingDeliveryQueue) window.__pragMarketingDeliveryQueue[provider] = [];
  pending.forEach(send => send());
}

/** Withdrawal must not be undone by a delayed script or later consent grant. */
export function discardRevokedMarketingEvents(consent: DeliveryConsent) {
  if (typeof window === 'undefined') return;
  const queues = window.__pragMarketingDeliveryQueue;
  if (queues) {
    if (!consent.analytics) queues.ga4 = [];
    if (!consent.marketing) for (const provider of ['meta', 'tiktok', 'snapchat'] as const) queues[provider] = [];
    if (!consent.analytics || !consent.marketing) queues.gtm = [];
  }
  window.__pragMarketingPendingEvents = (window.__pragMarketingPendingEvents ?? [])
    .map(pending => ({ ...pending, consent: {
      analytics: pending.consent.analytics && consent.analytics,
      marketing: pending.consent.marketing && consent.marketing,
    } }))
    .filter(pending => pending.consent.analytics || pending.consent.marketing);
}

export function hasReadyMarketingDestination(): boolean {
  return (['gtm', 'ga4', 'meta', 'tiktok', 'snapchat'] as const)
    .some(provider => eligibleMarketingProvider(provider) && readyMarketingProvider(provider));
}
