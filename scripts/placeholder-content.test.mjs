import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const woo = read('../lib/woocommerce.ts');
const fallback = woo.slice(woo.indexOf('const SETTINGS_FALLBACK'), woo.indexOf('export const getSiteSettings'));

test('no invented reviews or installations can appear when settings fail to load', () => {
  assert.match(fallback, /testimonial_enabled: false/);
  assert.match(fallback, /testimonial_items: \[\]/);
  assert.doesNotMatch(woo, /trust_signal_installations/);
  assert.doesNotMatch(read('../components/Testimonials.tsx'), /quote: '/);
});

test('built-in copy does not promise free shipping', () => {
  assert.doesNotMatch(fallback + read('../components/CheckoutFaq.tsx') + read('../app/shipping-policy/page.tsx'), /shipping is free|free shipping on orders/i);
});
