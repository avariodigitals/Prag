import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
function loadTs(path, { mocks = {}, globals = {} } = {}) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const compiled = { exports: {} };
  vm.runInNewContext(outputText, {
    module: compiled, exports: compiled.exports, process: { env: {} },
    require: name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), ...globals,
  });
  return compiled.exports;
}

test('pasted Google/Meta tags in admin script boxes never render', () => {
  const { parseAdminScripts, isManagedTrackingScript } = loadTs('../lib/adminScripts.ts');
  const kept = snippet => parseAdminScripts(snippet).filter(script => !isManagedTrackingScript(script));
  // The exact shape that loaded another company's container in production.
  assert.equal(kept(`<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-OTHER"></script>
<script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date());</script>`).length, 0);
  assert.equal(kept(`(function(w,d,s,l,i){w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'})})(window,document,'script','dataLayer','GTM-OTHER');`).length, 0);
  assert.equal(kept(`<script>fbq('init','1');</script>`).length, 0);
  assert.equal(kept(`<script src="https://example.com/widget.js"></script><script>window.ok = true;</script>`).length, 2);
});

test('gtag queue pushes arguments objects, which Google requires', () => {
  const window = {};
  const { ensureGtag } = loadTs('../lib/marketingTracking.ts', { globals: { window }, mocks: { '@/lib/marketingDelivery': {} } });
  ensureGtag()('event', 'generate_lead');
  assert.equal(Object.prototype.toString.call(window.dataLayer[0]), '[object Arguments]');
  assert.deepEqual([...window.dataLayer[0]], ['event', 'generate_lead']);
});

test('direct GA4 plus a GTM-managed provider emits one dataLayer event', () => {
  const ga = [];
  const window = {
    location: { pathname: '/' }, dataLayer: [], gtag: (...args) => ga.push(args),
    __pragMarketingConsent: { analytics: true, marketing: true },
    __pragMarketingConfig: { migrated: true, providers: {
      ga4: { enabled: true, delivery: 'direct', id: 'G-TEST' }, googleAds: { enabled: true, delivery: 'gtm', id: '' },
      gtm: { enabled: true, delivery: 'direct', id: 'GTM-TEST' },
    } },
  };
  const delivery = loadTs('../lib/marketingDelivery.ts', { globals: { window } });
  const library = loadTs('../lib/marketingTracking.ts', { globals: { window }, mocks: { '@/lib/marketingDelivery': delivery } });
  for (const provider of ['ga4', 'gtm']) delivery.markMarketingProviderReady(provider);
  library.emitMarketingEvent({ event: 'whatsapp_click' });
  assert.equal(ga.length + window.dataLayer.length, 1);
});

test('GA4 gets the first page view only; in-site navigations come from Enhanced Measurement', () => {
  const ga = [], meta = [];
  const window = {
    location: { pathname: '/' }, dataLayer: [], gtag: (...args) => ga.push(args), fbq: (...args) => meta.push(args),
    __pragMarketingConsent: { analytics: true, marketing: true },
    __pragMarketingConfig: { migrated: true, providers: {
      ga4: { enabled: true, delivery: 'direct', id: 'G-TEST' }, meta: { enabled: true, delivery: 'direct', id: '1' },
    } },
  };
  const delivery = loadTs('../lib/marketingDelivery.ts', { globals: { window } });
  const library = loadTs('../lib/marketingTracking.ts', { globals: { window }, mocks: { '@/lib/marketingDelivery': delivery } });
  for (const provider of ['ga4', 'meta']) delivery.markMarketingProviderReady(provider);
  for (const page_location of ['/contact', '/faq']) library.emitMarketingEvent({ event: 'page_view', page_location });
  assert.equal(ga.length, 1);
  assert.equal(meta.length, 2);
});

test('chat start reports no personal data and chat/CTA events respect provider mapping', () => {
  const events = [];
  let callback;
  const window = { __pragSalesIqCode: 'siqtest', $zoho: undefined };
  const document = { getElementById: () => null, createElement: () => ({}), body: { appendChild() {} } };
  const { loadSalesIq } = loadTs('../lib/salesiqLoader.ts', { globals: { window, document }, mocks: { '@/lib/marketingTracking': { emitMarketingEvent: e => events.push(e) } } });
  loadSalesIq();
  window.$zoho.salesiq.visitor = { chat: fn => { callback = fn; } };
  window.$zoho.salesiq.ready();
  callback('visit-1', { name: 'Private Name', email: 'private@example.invalid', question: 'private' });
  assert.equal(JSON.stringify(events), JSON.stringify([{ event: 'live_chat_started', link_type: 'live_chat' }]));
});

test('campaign parameters are kept and all other query values dropped', () => {
  const { campaignQuery } = loadTs('../lib/campaignParams.ts', { globals: { URLSearchParams } });
  assert.equal(campaignQuery('?utm_source=meta&fbclid=abc&email=private%40example.invalid&q=x'), 'utm_source=meta&fbclid=abc');
});

test('layout has no hard-coded or legacy tracking loader', () => {
  assert.doesNotMatch(read('../app/layout.tsx'), /googletagmanager|fbevents|G-[A-Z0-9]{10}|GTM-/);
});

test('the unverified Meta gateway is switched off before the pixel starts, and not allowed by the CSP', () => {
  const loader = readFileSync(new URL('../components/TrackingLoader.tsx', import.meta.url), 'utf8');
  assert.match(loader, /fbq\('skipOpenbridge','\$\{metaId\}'\);fbq\('init'/);
  assert.doesNotMatch(readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8'), /https:\/\/[^ ]*(run\.app|conversionsapigateway)/);
});
