import type { PragEvent } from '@/lib/marketingTracking';

const KEY_PATHS = ['/contact', '/distributor', '/stores', '/power-calculator', '/technical-support', '/checkout', '/cart'];
// The consent banner, chat launcher and popup report their own events or none.
const IGNORED = '[id^="termsfeed-com"], [class*="termsfeed-com"], .chat-launcher-whatsapp, [data-id="zsalesiq"], [aria-label="Promotional flyer"]';

/** Describe a click on a button or key call-to-action link; null when it is not one. */
export function ctaClickEvent(target: Element, origin: string): PragEvent | null {
  const element = target.closest<HTMLElement>('a[href], button');
  if (!element || element.closest(IGNORED)) return null;
  // Buttons need visible text (skips icon-only carousel and menu controls).
  // Submits are excluded: accepted forms already send generate_lead.
  const label = (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  // One character is an icon, a quantity control or the signed-in visitor's initial.
  if (label.length < 2) return null;
  const region = element.closest('header') ? 'header' : element.closest('footer') ? 'footer' : 'page';
  if (element.tagName === 'BUTTON') {
    if ((element as HTMLButtonElement).type === 'submit' && element.closest('form')) return null;
    return { event: 'cta_click', cta_text: label, cta_type: 'button', cta_location: region };
  }
  let url: URL;
  try { url = new URL((element as HTMLAnchorElement).href, origin); } catch { return null; }
  const isMainSite = url.hostname === 'www.prag.global';
  if (!isMainSite && !(url.origin === origin && KEY_PATHS.includes(url.pathname.replace(/\/$/, '')))) return null;
  return { event: 'cta_click', cta_text: label, cta_type: 'link', cta_location: region, cta_destination: isMainSite ? `www${url.pathname}` : url.pathname };
}
