import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('WooCommerce fetch diagnostics omit URL query parameters', async () => {
  const source = await readFile(new URL('../lib/woocommerce.ts', import.meta.url), 'utf8');
  assert.match(source, /function safeRequestPath\(url: string\): string/);
  assert.match(source, /return new URL\(url\)\.pathname/);
  assert.match(source, /console\.warn\(`\[perf:b2c-fetch\][^`]*\$\{safeRequestPath\(url\)\}`\)/);
  assert.doesNotMatch(source, /console\.warn\(`\[perf:b2c-fetch\][^`]*\$\{url\}`\)/);
});
