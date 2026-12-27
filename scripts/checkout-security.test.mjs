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
    module: compiled, exports: compiled.exports, Buffer, console, URLSearchParams, AbortSignal,
    process: { env: { WC_CONSUMER_KEY: 'k', WC_CONSUMER_SECRET: 's', PAYSTACK_SECRET_KEY: 'p' } },
    require: name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), ...globals,
  });
  return compiled.exports;
}
const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200, cookies: { jar: {}, set(name, value, options) { this.jar[name] = { value, options }; } } }) };
const access = loadTs('../lib/orderAccess.ts');
const request = body => ({ json: async () => body, nextUrl: { origin: 'https://shop.test' } });

test('only the browser holding the order key owns the order', () => {
  const cookie = access.orderCookieValue(12, 'wc_order_abc');
  assert.equal(access.ownsOrder(cookie, 12, 'wc_order_abc'), true);
  assert.equal(access.ownsOrder(cookie, 13, 'wc_order_abc'), false);
  assert.equal(access.ownsOrder(cookie, 12, 'wc_order_xyz'), false);
  assert.equal(access.ownsOrder(undefined, 12, 'wc_order_abc'), false);
  assert.equal(access.ownsOrder(cookie, 12, undefined), false);
});

test('a payment made for one order is refused for another before any lookup', async () => {
  let calls = 0;
  const { POST } = loadTs('../app/api/checkout/verify/route.ts', {
    mocks: { 'next/server': { NextResponse }, '@/lib/confirmedPurchase': {}, '@/lib/orderAccess': access },
    globals: { fetch: async () => { calls += 1; throw new Error('unexpected'); } },
  });
  for (const reference of ['PRAG-11-1700000000000', 'PRAG-121-1', 'PRAG-12-', 'other']) {
    assert.equal((await POST(request({ reference, order_id: 12 }))).status, 409);
  }
  assert.equal(calls, 0);
});

test('delivery price comes from the server, whatever the browser sends', async () => {
  let sent;
  const cities = [{ id: 1, state: 'Lagos', city: 'Ikeja', price: 5000, status: 'active' }, { id: 2, state: 'Lagos', city: 'Epe', price: 9000, status: 'suspended' }];
  const fetch = async (url, init) => {
    if (url.includes('/shipping/cities')) return { ok: true, json: async () => cities };
    sent = JSON.parse(init.body);
    return { ok: true, json: async () => ({ id: 12, order_key: 'wc_order_abc', total: '15000', date_created: '2026-12-24' }) };
  };
  const shipping = loadTs('../lib/shippingPrice.ts', { globals: { fetch } });
  const { POST } = loadTs('../app/api/checkout/order/route.ts', {
    mocks: { 'next/server': { NextResponse }, '@/lib/orderAccess': access, '@/lib/couponQuote': { normalizeCoupon: () => '' }, '@/lib/shippingPrice': shipping }, globals: { fetch },
  });
  const order = { payment_method: 'paystack', shipping_method: 'city_based', shipping_cost: 1, line_items: [{ product_id: 5, quantity: 1 }], billing: { state: 'Lagos', city: ' ikeja ' } };
  const response = await POST(request(order));
  assert.equal(sent.shipping_lines[0].total, '5000');
  assert.equal(response.cookies.jar.prag_order.value, '12.wc_order_abc');
  assert.equal(response.cookies.jar.prag_order.options.httpOnly, true);
  assert.equal(JSON.stringify(response.body).includes('"order_key"'), false);
  sent = undefined;
  assert.equal((await POST(request({ ...order, billing: { state: 'Lagos', city: 'Epe' } }))).status, 409);
  assert.equal(sent, undefined);
});

test('customer details never enter a checkout URL', () => {
  for (const file of ['CheckoutView', 'ShippingView', 'PaymentView', 'OrderFailedModal']) {
    const source = read(`../components/${file}.tsx`);
    assert.doesNotMatch(source, /\/checkout\/(shipping|payment)\?/);
    assert.doesNotMatch(source, /retry=/);
  }
  assert.doesNotMatch(read('../app/order-received/page.tsx'), /first_name|phone|email/);
});

test('card payment is offered only when it can also be verified', () => {
  const { usablePaystackKey } = loadTs('../lib/paystackConfig.ts');
  const gateway = { testmode: { value: 'no' }, live_public_key: { value: 'pk_live_x' }, test_public_key: { value: 'pk_test_x' } };
  assert.equal(usablePaystackKey('', gateway, 'sk_live_y'), 'pk_live_x');
  assert.equal(usablePaystackKey('pk_live_admin', gateway, 'sk_live_y'), 'pk_live_admin');
  assert.equal(usablePaystackKey('', { ...gateway, testmode: { value: 'yes' } }, 'sk_test_y'), 'pk_test_x');
  assert.equal(usablePaystackKey('', gateway, undefined), '');
  assert.equal(usablePaystackKey('', gateway, 'sk_test_y'), '');
  assert.equal(usablePaystackKey('', undefined, 'sk_live_y'), '');
});
