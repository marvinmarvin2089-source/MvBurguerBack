import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

import StripeWebhookService from "../../src/app/services/StripeWebhookService.js";
import AppError from "../../src/app/errors/AppError.js";

const stripe = new Stripe("sk_test_local_fake_key");

const WEBHOOK_SECRET = "whsec_local_test_secret";
const OTHER_SECRET = "whsec_other_test_secret";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const PAYMENT_ID = "pi_test123";

function createEvent(overrides = {}) {
  return {
    id: "evt_test123",
    object: "event",
    type: "payment_intent.succeeded",
    livemode: false,
    data: {
      object: {
        id: PAYMENT_ID,
        object: "payment_intent",
        status: "succeeded",
        amount: 5500,
        amount_received: 5500,
        currency: "brl",
        metadata: {
          checkoutId: CHECKOUT_ID,
          userId: USER_ID,
        },
      },
    },
    ...overrides,
  };
}

function createSignature(
  payload,
  {
    secret = WEBHOOK_SECRET,
    timestamp = Math.floor(Date.now() / 1000),
  } = {},
) {
  return stripe.webhooks.generateTestHeaderString({
    payload,
    secret,
    timestamp,
  });
}

function createService() {
  const calls = [];

  const orderFinalizationService = {
    async finalize(data) {
      calls.push(data);

      return {
        id: 1,
        payment_intent_id: PAYMENT_ID,
      };
    },
  };

  const service = new StripeWebhookService({
    stripe,
    webhookSecret: WEBHOOK_SECRET,
    orderFinalizationService,
  });

  return { service, calls };
}

function isAppError(statusCode) {
  return (error) =>
    error instanceof AppError &&
    error.statusCode === statusCode;
}

test("01 - Assinatura criptografica valida e aceita", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());
  const signature = createSignature(payload);

  const result = await service.process({
    rawBody: Buffer.from(payload),
    signature,
  });

  assert.deepEqual(result, {
    received: true,
    processed: true,
  });

  assert.equal(calls.length, 1);
});

test("02 - Assinatura adulterada e rejeitada", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());

  const signature = createSignature(payload).replace(
    /v1=[a-f0-9]+/i,
    `v1=${"0".repeat(64)}`,
  );

  await assert.rejects(
    service.process({
      rawBody: Buffer.from(payload),
      signature,
    }),
    isAppError(400),
  );

  assert.equal(calls.length, 0);
});

test("03 - Corpo modificado invalida assinatura", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());
  const signature = createSignature(payload);

  const modifiedPayload = payload.replace(
    '"amount":5500',
    '"amount":100',
  );

  assert.notEqual(modifiedPayload, payload);

  await assert.rejects(
    service.process({
      rawBody: Buffer.from(modifiedPayload),
      signature,
    }),
    isAppError(400),
  );

  assert.equal(calls.length, 0);
});

test("04 - Segredo incorreto invalida assinatura", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());

  const signature = createSignature(payload, {
    secret: OTHER_SECRET,
  });

  await assert.rejects(
    service.process({
      rawBody: Buffer.from(payload),
      signature,
    }),
    isAppError(400),
  );

  assert.equal(calls.length, 0);
});

test("05 - Assinatura expirada e rejeitada", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());

  const signature = createSignature(payload, {
    timestamp: Math.floor(Date.now() / 1000) - 600,
  });

  await assert.rejects(
    service.process({
      rawBody: Buffer.from(payload),
      signature,
    }),
    isAppError(400),
  );

  assert.equal(calls.length, 0);
});

test("06 - Evento de producao com assinatura valida e rejeitado", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(
    createEvent({ livemode: true }),
  );

  const signature = createSignature(payload);

  await assert.rejects(
    service.process({
      rawBody: Buffer.from(payload),
      signature,
    }),
    isAppError(409),
  );

  assert.equal(calls.length, 0);
});

test("07 - Evento autenticado encaminha identificadores corretos", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());
  const signature = createSignature(payload);

  await service.process({
    rawBody: Buffer.from(payload),
    signature,
  });

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
      expectedPaymentIntentId: PAYMENT_ID,
    },
  ]);
});

test("08 - Evento nao suportado com assinatura valida e ignorado", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(
    createEvent({
      type: "payment_intent.payment_failed",
    }),
  );

  const signature = createSignature(payload);

  const result = await service.process({
    rawBody: Buffer.from(payload),
    signature,
  });

  assert.deepEqual(result, {
    received: true,
    processed: false,
  });

  assert.equal(calls.length, 0);
});

test("09 - Alteracao de espacos no JSON invalida assinatura", async () => {
  const { service, calls } = createService();

  const event = createEvent();

  const payload = JSON.stringify(event);
  const signature = createSignature(payload);

  const formattedPayload = JSON.stringify(event, null, 2);

  await assert.rejects(
    service.process({
      rawBody: Buffer.from(formattedPayload),
      signature,
    }),
    isAppError(400),
  );

  assert.equal(calls.length, 0);
});

test("10 - Corpo convertido em objeto impede verificacao", async () => {
  const { service, calls } = createService();

  const payload = JSON.stringify(createEvent());
  const signature = createSignature(payload);

  await assert.rejects(
    service.process({
      rawBody: JSON.parse(payload),
      signature,
    }),
    isAppError(400),
  );

  assert.equal(calls.length, 0);
});