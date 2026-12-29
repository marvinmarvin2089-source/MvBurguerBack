import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { catalog, prepare } from './prepare.mjs';

test('preserva nomes, relações, ofertas e preços da referência D1', () => {
  const plan = prepare(catalog);
  assert.equal(createHash('sha256').update(JSON.stringify(plan.groups)).digest('hex'),
    'ca8d8c7bf5885744100d1d9e2314c5c153d854dfc5d58b1909ab83550205a20f');
  assert.equal(Object.keys(plan.images).length, 52);
  assert.equal(plan.readyForImport, true);
});

test('rejeita conversões indevidas, dados extras e referências inválidas', () => {
  for (const change of [{price: 259000}, {price: 25.9}, {category: 'unknown'},
    {user_id: 1}, {path: 'original.png'}, {offer: 'true'}, {code: 'bebidas'}]) {
    const input = structuredClone(catalog);
    Object.assign(input.products[0], change);
    assert.throws(() => prepare(input));
  }
  assert.throws(() => prepare({...catalog, images: {}}));
});
