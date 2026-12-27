import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../lib/whatsappOrder.ts', import.meta.url), 'utf8');
const compiled = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { module: compiled, exports: compiled.exports, encodeURIComponent });
const text = (...args) => new URL(compiled.exports.whatsappOrderUrl(...args)).searchParams.get('text');

test('the WhatsApp order lists every product, quantity, delivery and the total', () => {
  const message = text([{ name: '15KVA Stabilizer (45-280V) & kit', quantity: 2, price: 100000 }, { name: 'Panel', quantity: 1, price: 50500 }],
    { title: 'Lagos delivery', cost: 5000 });
  assert.match(message, /1\. 15KVA Stabilizer \(45-280V\) & kit x 2 - ₦200,000/);
  assert.match(message, /2\. Panel x 1 - ₦50,500/);
  assert.match(message, /Delivery: Lagos delivery \(₦5,000\)/);
  assert.match(message, /Total: ₦255,500\n/);
});

test('without a delivery choice the total says so', () => {
  assert.match(text([{ name: 'Panel', quantity: 1, price: 0 }]), /price to confirm[\s\S]*\(before delivery\)/);
});

test('unpriced custom delivery is not shown as a final total, but pickup is', () => {
  const items = [{ name: 'Panel', quantity: 1, price: 500 }];
  assert.match(text(items, { title: 'Custom Shipping', cost: 0 }), /Total: ₦500 \(delivery to be confirmed\)/);
  assert.match(text(items, { title: 'Local pickup', cost: 0 }), /Total: ₦500\n/);
});

test('the payment step never puts customer details in the WhatsApp link', () => {
  const view = readFileSync(new URL('../components/PaymentView.tsx', import.meta.url), 'utf8');
  const button = view.slice(view.indexOf('<WhatsAppOrderButton'), view.indexOf('/>', view.indexOf('<WhatsAppOrderButton')));
  assert.match(button, /shipping_method_title/);
  assert.doesNotMatch(button, /firstName|lastName|email|phone|address|city|note/);
});
