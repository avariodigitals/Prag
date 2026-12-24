import type { ScriptProps } from 'next/script';

export type AdminScript = Pick<ScriptProps,
  'src' | 'id' | 'type' | 'async' | 'defer' | 'noModule' | 'integrity' | 'crossOrigin' | 'referrerPolicy' | 'nonce'
> & { code?: string };

function attributeValue(value: string): string {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, (entity) => {
    const named: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
    const name = entity.toLowerCase();
    if (named[name]) return named[name];
    const numeric = name.startsWith('&#x') ? parseInt(name.slice(3, -1), 16) : parseInt(name.slice(2, -1), 10);
    return numeric > 0 && numeric <= 0x10ffff && !(numeric >= 0xd800 && numeric <= 0xdfff)
      ? String.fromCodePoint(numeric) : '\uFFFD';
  });
}

/**
 * Accept trusted Admin JavaScript or pasted script-tag embeds. HTML wrappers
 * must never become a JavaScript script body. Other HTML remains inert.
 * This is an embed-format adapter, not a sanitizer for untrusted content.
 */
export function parseAdminScripts(snippet?: string): AdminScript[] {
  const raw = snippet?.trim() || '';
  if (!raw) return [];
  if (!raw.startsWith('<')) return [{ code: raw }];

  // Skip comments and noscript blocks as whole tokens so their script-like
  // text cannot become an executable fragment. Preserve script-body bytes.
  const tokens = /<!--[\s\S]*?-->|<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>|<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi;
  const scripts: AdminScript[] = [];
  for (const match of raw.matchAll(tokens)) {
    if (match[1] === undefined) continue;
    const attrs: Record<string, string> = {};
    for (const attribute of match[1].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      const key = attribute[1].toLowerCase();
      // HTML keeps the first occurrence of a duplicate attribute.
      if (!(key in attrs)) attrs[key] = attributeValue(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
    }
    const script: AdminScript = {};
    for (const key of ['src', 'id', 'type', 'integrity', 'nonce'] as const) {
      if (attrs[key]) script[key] = attrs[key];
    }
    for (const key of ['async', 'defer'] as const) {
      if (key in attrs) script[key] = true;
    }
    if ('nomodule' in attrs) script.noModule = true;
    if ('crossorigin' in attrs && ['', 'anonymous', 'use-credentials'].includes(attrs.crossorigin)) {
      script.crossOrigin = attrs.crossorigin === 'use-credentials' ? 'use-credentials' : 'anonymous';
    }
    const referrerPolicies = ['no-referrer', 'no-referrer-when-downgrade', 'origin', 'origin-when-cross-origin', 'same-origin', 'strict-origin', 'strict-origin-when-cross-origin', 'unsafe-url'];
    if (referrerPolicies.includes(attrs.referrerpolicy)) script.referrerPolicy = attrs.referrerpolicy as ScriptProps['referrerPolicy'];
    // A src script ignores its inline body, matching browser HTML behaviour.
    if (!script.src) script.code = match[2];
    if (script.src || script.code?.trim()) scripts.push(script);
  }
  return scripts;
}

/**
 * Google, Meta, TikTok and Snapchat tags are owned by Prag-Admin -> Marketing
 * Integrations and loaded by TrackingLoader. Copies pasted into the
 * script boxes are ignored: a pasted GTM container belonging to another company
 * once ran on every page, ahead of consent and regardless of the saved settings.
 */
export function isManagedTrackingScript({ src = '', code = '' }: AdminScript): boolean {
  return /googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|analytics\.tiktok\.com|sc-static\.net/i.test(`${src}\n${code}`)
    || /['"]?gtm\.start['"]?\s*:|\bgtag\s*\(\s*['"](?:js|config)['"]|\bfbq\s*\(\s*['"]init['"]/.test(code);
}
