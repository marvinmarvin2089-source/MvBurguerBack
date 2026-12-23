import { pathToFileURL } from 'node:url';
import express from 'express';
import Stripe from 'stripe';

// Testa somente transporte e assinatura. Não carrega .env, API ou banco.
export function createProbe(secret, report = console.log) {
  if (!/^whsec_[a-zA-Z0-9]{16,}$/.test(secret ?? '')) {
    throw new Error('Configure MV_PROBE_SECRET para o destino temporário.');
  }
  const app = express();
  // Somente nesta execução. Não substitui a unicidade transacional dos pedidos.
  const received = new Set();
  app.disable('x-powered-by');
  app.post('/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb', inflate: false }), (req, res) => {
    let event;
    try {
      event = Stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), secret);
    } catch {
      return res.sendStatus(400);
    }
    if (event?.livemode !== false) return res.sendStatus(403);
    if (!['payment_intent.succeeded', 'payment_intent.payment_failed'].includes(event.type)) {
      return res.sendStatus(422);
    }
    if (typeof event.id !== 'string' || !/^evt_[a-zA-Z0-9]{1,128}$/.test(event.id)) {
      return res.sendStatus(400);
    }
    if (received.has(event.id)) {
      return res.status(200).json({ received: true, processed: false, duplicate: true });
    }
    if (received.size >= 1000) return res.sendStatus(503);
    received.add(event.id);
    report(new Date().toISOString(), event.type, 'Assinatura válida. Sem persistência.');
    return res.status(200).json({ received: true, processed: false });
  });
  app.use((_req, res) => res.sendStatus(404));
  app.use((error, _req, res, _next) => res.sendStatus(error.status === 413 ? 413 : 400));
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = createProbe(process.env.MV_PROBE_SECRET);
  delete process.env.MV_PROBE_SECRET;
  const server = app.listen(4242, '127.0.0.1', () => {
    console.log('Receptor de teste em 127.0.0.1:4242 por até 15 minutos.');
  });
  server.requestTimeout = 15000;
  setTimeout(() => {
    server.close();
    server.closeAllConnections();
  }, 15 * 60 * 1000).unref();
}
