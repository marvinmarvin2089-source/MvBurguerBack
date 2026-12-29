import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";

import express from "express";
import Stripe from "stripe";

import StripeWebhookService from "../../src/app/services/StripeWebhookService.js";
import StripeWebhookController from "../../src/app/controllers/StripeWebhookController.js";
import errorHandler from "../../src/app/middlewares/errorHandler.js";

const stripe = new Stripe("sk_test_local_fake_key");

const WEBHOOK_SECRET = "whsec_local_http_test_secret";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const PAYMENT_ID = "pi_test123";

function createEvent(overrides = {}) {
  return {
    id: "evt_http_test123",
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
  secret = WEBHOOK_SECRET,
) {
  return stripe.webhooks.generateTestHeaderString({
    payload,
    secret,
    timestamp: Math.floor(Date.now() / 1000),
  });
}

async function createServer(
  t,
  { finalizationError = null } = {},
) {
  const calls = [];

  const orderFinalizationService = {
    async finalize(data) {
      calls.push(data);

      if (finalizationError) {
        throw finalizationError;
      }

      return { id: 1 };
    },
  };

  const stripeWebhookService = new StripeWebhookService({
    stripe,
    webhookSecret: WEBHOOK_SECRET,
    orderFinalizationService,
  });

  const controller = new StripeWebhookController({
    stripeWebhookService,
  });

  const app = express();

  app.post(
    "/webhooks/stripe",
    express.raw({
      type: "application/json",
      limit: "1mb",
    }),
    controller.handle,
  );

  app.use(express.json());

  app.post("/test-json", (request, response) => {
    return response.status(200).json(request.body);
  });

  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });

      server.closeAllConnections();
    });
  });

  await once(server, "listening");

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function sendWebhook(
    payload,
    signature = createSignature(payload),
  ) {
    const headers = {
      "Content-Type": "application/json",
    };

    if (signature !== null) {
      headers["stripe-signature"] = signature;
    }

    const response = await fetch(
      `${baseUrl}/webhooks/stripe`,
      {
        method: "POST",
        headers,
        body: payload,
        signal: AbortSignal.timeout(5000),
      },
    );

    return {
      status: response.status,
      body: await response.json(),
    };
  }

  return {
    calls,
    baseUrl,
    sendWebhook,
  };
}

test("01 - Webhook valido retorna HTTP 200", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(createEvent());

  const response = await sendWebhook(payload);

  assert.equal(response.status, 200);

  assert.deepEqual(response.body, {
    received: true,
    processed: true,
  });

  assert.equal(calls.length, 1);
});

test("02 - Assinatura invalida retorna HTTP 400", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(createEvent());

  const response = await sendWebhook(
    payload,
    "assinatura_invalida",
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("03 - Assinatura ausente retorna HTTP 400", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(createEvent());

  const response = await sendWebhook(payload, null);

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("04 - Corpo adulterado retorna HTTP 400", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const original = JSON.stringify(createEvent());

  const signature = createSignature(original);

  const modified = original.replace("5500", "100");

  const response = await sendWebhook(
    modified,
    signature,
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("05 - Segredo incorreto retorna HTTP 400", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(createEvent());

  const signature = createSignature(
    payload,
    "whsec_wrong_secret",
  );

  const response = await sendWebhook(
    payload,
    signature,
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("06 - Evento de producao retorna HTTP 409", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(
    createEvent({ livemode: true }),
  );

  const response = await sendWebhook(payload);

  assert.equal(response.status, 409);
  assert.equal(calls.length, 0);
});

test("07 - Evento nao suportado retorna HTTP 200", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(
    createEvent({
      type: "payment_intent.payment_failed",
    }),
  );

  const response = await sendWebhook(payload);

  assert.equal(response.status, 200);

  assert.deepEqual(response.body, {
    received: true,
    processed: false,
  });

  assert.equal(calls.length, 0);
});

test("08 - Corpo bruto preserva assinatura original", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(
    createEvent(),
    null,
    4,
  );

  const response = await sendWebhook(payload);

  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
});

test("09 - Finalizacao recebe identificadores corretos", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(createEvent());

  const response = await sendWebhook(payload);

  assert.equal(response.status, 200);

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
      expectedPaymentIntentId: PAYMENT_ID,
    },
  ]);
});

test("10 - Falha interna retorna HTTP 500 seguro", async (t) => {
  const { sendWebhook, calls } = await createServer(t, {
    finalizationError: new Error(
      "Informacao interna confidencial de teste",
    ),
  });

  const payload = JSON.stringify(createEvent());

  const response = await sendWebhook(payload);

  assert.equal(response.status, 500);

  assert.deepEqual(response.body, {
    message: "Erro interno do servidor.",
  });

  assert.equal(calls.length, 1);
});

test("11 - Eventos repetidos sao encaminhados corretamente", async (t) => {
  const { sendWebhook, calls } = await createServer(t);

  const payload = JSON.stringify(createEvent());

  const first = await sendWebhook(payload);
  const second = await sendWebhook(payload);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
});

test("12 - Middleware JSON continua funcionando", async (t) => {
  const { baseUrl } = await createServer(t);

  const data = {
    name: "MV Burguer",
    quantity: 2,
  };

  const response = await fetch(
    `${baseUrl}/test-json`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(data),
      signal: AbortSignal.timeout(5000),
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), data);
});