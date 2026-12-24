const CAMPAIGN_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
  'gclid', 'dclid', 'fbclid', 'msclkid', 'ttclid', 'twclid', 'wbraid', 'gbraid', '_gl', 'li_fat_id',
]);

/** Ad and campaign identifiers only; other query values (searches, form data) are never reported. */
export function campaignQuery(search: string): string {
  const source = new URLSearchParams(search);
  const kept = new URLSearchParams();
  source.forEach((value, key) => { if (CAMPAIGN_PARAMS.has(key.toLowerCase())) kept.append(key, value); });
  return kept.toString();
}

// Held in memory only: nothing is stored on the device before consent.
const landingQuery = typeof window === 'undefined' ? '' : campaignQuery(window.location.search);

/**
 * A visitor may browse before answering the cookie banner, which drops the ad
 * click id from the address bar. Put it back just before the tags load so
 * Google and Meta attribute the visit, without contacting them earlier.
 */
export function restoreCampaignParams() {
  if (!landingQuery || campaignQuery(window.location.search)) return;
  const url = new URL(window.location.href);
  new URLSearchParams(landingQuery).forEach((value, key) => url.searchParams.set(key, value));
  window.history.replaceState(window.history.state, '', url);
}
