export type MarketingConsent = { analytics: boolean; marketing: boolean };
const STORAGE_KEY = 'prag_marketing_consent_v1';

export function getMarketingConsent(): MarketingConsent {
  if (typeof window === 'undefined') return { analytics: false, marketing: false };
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as Partial<MarketingConsent> | null;
    return { analytics: value?.analytics === true, marketing: value?.marketing === true };
  } catch { return { analytics: false, marketing: false }; }
}

export function setMarketingConsent(value: MarketingConsent) {
  if (typeof window === 'undefined') return;
  const consent = { analytics: value.analytics === true, marketing: value.marketing === true };
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(consent)); } catch {}
  window.dispatchEvent(new CustomEvent('prag:consent-change', { detail: consent }));
}

export function subscribeMarketingConsent(listener: (consent: MarketingConsent) => void) {
  if (typeof window === 'undefined') return () => {};
  const update = (event: Event) => listener((event as CustomEvent<MarketingConsent>).detail ?? getMarketingConsent());
  window.addEventListener('prag:consent-change', update);
  return () => window.removeEventListener('prag:consent-change', update);
}
