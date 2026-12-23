export type MarketingConsent = { analytics: boolean; marketing: boolean };
const STORAGE_KEY = 'prag_marketing_consent_v1';

/** Read the saved TermsFeed 4.2 categories; answering is not acceptance of every category. */
export function marketingConsentFromCookies(cookies: string): MarketingConsent {
  const denied = { analytics: false, marketing: false };
  const read = (name: string) => cookies.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))?.[1];
  if (read('cookie_consent_user_accepted') !== 'true') return denied;
  const encoded = read('cookie_consent_level');
  if (!encoded) return denied;
  try {
    const levels: unknown = JSON.parse(decodeURIComponent(encoded));
    if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return denied;
    const saved = levels as Record<string, unknown>;
    return { analytics: saved.tracking === true, marketing: saved.targeting === true };
  } catch { return denied; }
}

export function getMarketingConsent(): MarketingConsent {
  if (typeof document === 'undefined') return { analytics: false, marketing: false };
  return marketingConsentFromCookies(document.cookie);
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
