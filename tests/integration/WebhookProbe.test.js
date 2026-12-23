import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import Stripe from 'stripe';
import { createProbe } from '../../scripts/webhook-probe.js';

const secret = `whsec_${randomUUID().replaceAll('-', '')}`;
test('Receptor isolado exige segredo próprio', () => {
  assert.throws(() => createProbe(''));
});

for (const [type, live, signed, status] of [
  ['payment_intent.succeeded', false, true, 200],
  ['payment_intent.payment_failed', false, true, 200],
  ['payment_intent.succeeded', false, false, 400],
  ['payment_intent.succeeded', true, true, 403],
  ['customer.created', false, true, 422],
]) {
  test(`Receptor isolado ${type} HTTP ${status}`, async (t) => {
    const server = createProbe(secret, () => {}).listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const payload = JSON.stringify({ id: 'evt_test', type, livemode: live });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    const response = await fetch(`${origin}/webhooks/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': signed ? signature : 'invalid' },
      body: payload,
    });
    assert.equal(response.status, status);
    if (status === 200) assert.deepEqual(await response.json(), { received: true, processed: false });
    assert.equal((await fetch(`${origin}/orders`)).status, 404);
  });
}

test('Valida assinatura antes de deduplicar e não registra dados do evento', async (t) => {
  const reports = [];
  const server = createProbe(secret, (...args) => reports.push(args)).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/webhooks/stripe`;
  const data = { id: 'evt_private', type: 'payment_intent.succeeded', livemode: false };
  const payload = JSON.stringify(data);
  const sign = (body, timestamp) => Stripe.webhooks.generateTestHeaderString({ payload: body, secret, timestamp });
  const send = (body, signature) => fetch(url, {
    method: 'POST', body,
    headers: { 'content-type': 'application/json', ...(signature ? { 'stripe-signature': signature } : {}) },
  });
  const valid = sign(payload);
  assert.equal((await send(payload)).status, 400);
  assert.equal((await send(payload, sign(payload, Math.floor(Date.now() / 1000) - 600))).status, 400);
  assert.equal((await send(`${payload} `, valid)).status, 400);
  const missing = JSON.stringify({ ...data, id: undefined });
  assert.equal((await send(missing, sign(missing))).status, 400);
  assert.equal((await send('a'.repeat(262145), valid)).status, 413);
  const responses = await Promise.all(Array.from({ length: 5 }, () => send(payload, valid)));
  const bodies = await Promise.all(responses.map(r => r.json()));
  assert.ok(responses.every(r => r.status === 200));
  assert.equal(bodies.filter(b => b.duplicate).length, 4);
  assert.equal((await send(payload, 'invalid')).status, 400);
  assert.equal(reports.length, 1);
  assert.ok(!JSON.stringify(reports).includes(data.id));
  assert.ok(!JSON.stringify(reports).includes(secret));
});
