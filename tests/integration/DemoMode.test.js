import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import config from '../../src/config/demo.cjs';

test('Falha antes de conectar destinos desconhecidos ou parcialmente configurados', () => {
  assert.equal(config.validateMode({}), false);
  for (const env of [
    { DEMO_MODE: 'yes' },
    { DEMO_MODE: 'true', CHECKOUT_ENABLED: 'false', NODE_ENV: 'production' },
    { CHECKOUT_ENABLED: 'false' },
    { NEON_STORAGE_BUCKET: 'mv-burguer-demo-images' },
    { DB_USER: 'mv_demo_api' },
  ]) assert.throws(() => config.validateMode(env));
});

test('Recusa pagamentos e webhooks na demo sem cliente Stripe', async t => {
  // Isolate routing from the private endpoint fingerprints and external services.
  t.mock.method(config, 'validateMode', () => true);
  Object.assign(process.env, {
    NODE_ENV: 'test',
    MV_BURGUER_TEST_DB_PASSWORD: 'local_ci_only',
    JWT_SECRET: 'demo-http-test-only',
    STRIPE_SECRET_KEY: '',
    STRIPE_WEBHOOK_SECRET: '',
  });
  const { default: app } = await import('../../src/app.js');
  const { stripeClient } = await import('../../src/config/stripe.js');
  assert.equal(stripeClient, null);
  const { verifyDemoTargets } = await import('../../src/config/verifyDemoTargets.js');
  await assert.rejects(verifyDemoTargets({
    query: async () => [[{ project: 'other', role_name: 'mv_demo_api' }]],
  }), /Destino/);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const path of ['checkouts', 'checkouts/1/payment', 'checkouts/1/finalize',
    'orders', 'stripe/webhook', 'webhooks/stripe', 'create-payment-intent']) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/${path}`, { method: 'POST' });
    assert.equal(res.status, 503);
    assert.match((await res.json()).message, /pagamentos temporariamente/);
  }
});
