import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function loadTs(path, { mocks = {}, globals = {} } = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const compiled = { exports: {} };
  vm.runInNewContext(outputText, {
    module: compiled, exports: compiled.exports, AbortSignal, process: { env: { WC_CONSUMER_KEY: 'k', WC_CONSUMER_SECRET: 's' } },
    require: name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), ...globals,
  });
  return compiled.exports;
}
const reply = (body, status = 200, headers = {}) => ({ ok: status < 400, status, headers: new Headers(headers), json: async () => body, text: async () => JSON.stringify(body) });
const quoteWith = last => loadTs('../lib/couponQuote.ts', { globals: { fetch: async url =>
  url.endsWith('/cart') ? reply({}, 200, { 'cart-token': 't' }) : reply({ responses: [{ status: 201, body: {} }, last] }) } }).quoteCoupon('save10', [{ product_id: 1, quantity: 2 }]);
const totals = (total_discount, currency_minor_unit = 0) => ({ status: 200, body: { totals: { total_items: '20000', total_discount, currency_minor_unit } } });

test('the discount is the one WooCommerce calculated', async () => {
  assert.equal((await quoteWith(totals('2000'))).discount, 2000);
  assert.equal((await quoteWith(totals('2000', 2))).discount, 20);
});

test("a rejected code shows WooCommerce's reason; an outage is not blamed on the code", async () => {
  const rejected = await quoteWith({ status: 400, body: { message: 'Coupon &quot;save10&quot; has expired.' } });
  assert.equal(rejected.error, 'Coupon "save10" has expired.');
  assert.equal((await quoteWith({ status: 500, body: {} })).status, 503);
  assert.equal((await quoteWith(totals('0'))).ok, false);
});

async function placeOrder(quote, coupon, orderReply = reply({ id: 5, order_key: 'key', total: '18000' })) {
  const sent = [];
  const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200, cookies: { set() {} } }) };
  const { POST } = loadTs('../app/api/checkout/order/route.ts', {
    mocks: {
      'next/server': { NextResponse }, '@/lib/orderAccess': { ORDER_COOKIE: 'c', orderCookieValue: () => 'v' }, '@/lib/shippingPrice': {},
      '@/lib/couponQuote': { normalizeCoupon: value => value ?? '', quoteCoupon: async () => quote },
    },
    globals: { fetch: async (url, options) => { sent.push(JSON.parse(options.body)); return orderReply; } },
  });
  const res = await POST({ nextUrl: { origin: 'https://shop.test' }, json: async () => ({ payment_method: 'paystack', coupon, line_items: [{ product_id: 1, quantity: 2 }], billing: {} }) });
  return { res, sent };
}

test('a valid coupon reaches the WooCommerce order; no coupon sends none', async () => {
  const { sent } = await placeOrder({ ok: true, discount: 2000, subtotal: 20000 }, 'save10');
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0].coupon_lines)), [{ code: 'save10' }]);
  assert.equal('coupon_lines' in (await placeOrder(null, '')).sent[0], false);
});

test('an expired coupon or a zero total never creates an order', async () => {
  const expired = await placeOrder({ ok: false, status: 409, error: 'Expired.' }, 'save10');
  assert.deepEqual([expired.res.status, expired.sent.length], [409, 0]);
  const free = await placeOrder({ ok: true, discount: 20000, subtotal: 20000 }, 'save10');
  assert.deepEqual([free.res.status, free.sent.length], [409, 0]);
});
