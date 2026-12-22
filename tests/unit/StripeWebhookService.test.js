
import { test } from "node:test";
import assert from "node:assert/strict";

import StripeWebhookService from "../../src/app/services/StripeWebhookService.js";
import AppError from "../../src/app/errors/AppError.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const PAYMENT_ID = "pi_test123";

const WEBHOOK_SECRET = "whsec_fake_test";
const SIGNATURE = "fake_test_signature";
const RAW_BODY = Buffer.from('{"id":"evt_test123"}');

function createEvent(overrides = {}) {
  return {
    id: "evt_test123",
    type: "payment_intent.succeeded",
    livemode: false,
    data: {
      object: {
        id: PAYMENT_ID,
        metadata: {
          checkoutId: CHECKOUT_ID,
          userId: USER_ID,
        },
      },
    },
    ...overrides,
  };
}

function createService({
  event = createEvent(),
  webhookSecret = WEBHOOK_SECRET,
  signatureError = null,
  finalizationError = null,
} = {}) {
  const calls = {
    constructEvent: [],
    finalize: [],
  };

  const stripe = {
    webhooks: {
      constructEvent(rawBody, signature, secret) {
        calls.constructEvent.push({
          rawBody,
          signature,
          secret,
        });

        if (signatureError) {
          throw signatureError;
        }

        return event;
      },
    },
  };

  const orderFinalizationService = {
    async finalize(data) {
      calls.finalize.push(data);

      if (finalizationError) {
        throw finalizationError;
      }

      return { id: 1 };
    },
  };

  const service = new StripeWebhookService({
    stripe,
    webhookSecret,
    orderFinalizationService,
  });

  return { service, calls };
}

function processEvent(service, overrides = {}) {
  return service.process({
    rawBody: RAW_BODY,
    signature: SIGNATURE,
    ...overrides,
  });
}

function isAppError(statusCode) {
  return (error) =>
    error instanceof AppError &&
    error.statusCode === statusCode;
}

test("01 - Evento valido e processado corretamente", async () => {
  const { service, calls } = createService();

  const result = await processEvent(service);

  assert.deepEqual(result, {
    received: true,
    processed: true,
  });

  assert.equal(calls.finalize.length, 1);
});

test("02 - Corpo assinatura e segredo sao encaminhados corretamente", async () => {
  const { service, calls } = createService();

  await processEvent(service);

  assert.deepEqual(calls.constructEvent[0], {
    rawBody: RAW_BODY,
    signature: SIGNATURE,
    secret: WEBHOOK_SECRET,
  });
});

test("03 - Webhook sem configuracao impede processamento", async () => {
  const { service, calls } = createService({
    webhookSecret: "",
  });

  await assert.rejects(
    processEvent(service),
    /Webhook do Stripe nao configurado/,
  );

  assert.equal(calls.constructEvent.length, 0);
  assert.equal(calls.finalize.length, 0);
});

test("04 - Corpo invalido impede processamento", async () => {
  const { service, calls } = createService();

  for (const rawBody of [null, undefined, {}, "texto", 123]) {
    await assert.rejects(
      processEvent(service, { rawBody }),
      isAppError(400),
    );
  }

  assert.equal(calls.constructEvent.length, 0);
  assert.equal(calls.finalize.length, 0);
});

test("05 - Assinatura ausente ou invalida impede processamento", async () => {
  const { service, calls } = createService();

  for (const signature of [null, undefined, "", 123, []]) {
    await assert.rejects(
      processEvent(service, { signature }),
      isAppError(400),
    );
  }

  assert.equal(calls.constructEvent.length, 0);
  assert.equal(calls.finalize.length, 0);
});

test("06 - Falha na verificacao da assinatura retorna 400", async () => {
  const { service, calls } = createService({
    signatureError: new Error("Assinatura incorreta"),
  });

  await assert.rejects(
    processEvent(service),
    isAppError(400),
  );

  assert.equal(calls.constructEvent.length, 1);
  assert.equal(calls.finalize.length, 0);
});

test("07 - Evento de producao e rejeitado", async () => {
  const { service, calls } = createService({
    event: createEvent({ livemode: true }),
  });

  await assert.rejects(
    processEvent(service),
    isAppError(409),
  );

  assert.equal(calls.finalize.length, 0);
});

test("08 - Evento sem ambiente de testes confirmado e rejeitado", async () => {
  const { service, calls } = createService({
    event: createEvent({ livemode: undefined }),
  });

  await assert.rejects(
    processEvent(service),
    isAppError(409),
  );

  assert.equal(calls.finalize.length, 0);
});

test("09 - Eventos nao suportados sao ignorados", async () => {
  for (const type of [
    "payment_intent.created",
    "payment_intent.payment_failed",
    "payment_intent.canceled",
    "charge.refunded",
  ]) {
    const { service, calls } = createService({
      event: createEvent({ type }),
    });

    const result = await processEvent(service);

    assert.deepEqual(result, {
      received: true,
      processed: false,
    });

    assert.equal(calls.finalize.length, 0);
  }
});

test("10 - Pagamento sem metadata e ignorado", async () => {
  const { service, calls } = createService({
    event: createEvent({
      data: {
        object: {
          id: PAYMENT_ID,
        },
      },
    }),
  });

  const result = await processEvent(service);

  assert.equal(result.received, true);
  assert.equal(result.processed, false);
  assert.equal(calls.finalize.length, 0);
});

test("11 - Pagamento sem checkout e ignorado", async () => {
  const { service, calls } = createService({
    event: createEvent({
      data: {
        object: {
          id: PAYMENT_ID,
          metadata: {
            userId: USER_ID,
          },
        },
      },
    }),
  });

  const result = await processEvent(service);

  assert.equal(result.processed, false);
  assert.equal(calls.finalize.length, 0);
});

test("12 - Pagamento sem usuario e ignorado", async () => {
  const { service, calls } = createService({
    event: createEvent({
      data: {
        object: {
          id: PAYMENT_ID,
          metadata: {
            checkoutId: CHECKOUT_ID,
          },
        },
      },
    }),
  });

  const result = await processEvent(service);

  assert.equal(result.processed, false);
  assert.equal(calls.finalize.length, 0);
});

test("13 - Finalizacao recebe identificadores corretos", async () => {
  const { service, calls } = createService();

  await processEvent(service);

  assert.deepEqual(calls.finalize[0], {
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
    expectedPaymentIntentId: PAYMENT_ID,
  });
});

test("14 - Eventos repetidos encaminham os mesmos identificadores", async () => {
  const { service, calls } = createService();

  await processEvent(service);
  await processEvent(service);

  assert.equal(calls.finalize.length, 2);
  assert.deepEqual(calls.finalize[0], calls.finalize[1]);
});

test("15 - Falha na finalizacao preserva erro original", async () => {
  const originalError = new Error("Banco indisponivel");

  const { service, calls } = createService({
    finalizationError: originalError,
  });

  await assert.rejects(
    processEvent(service),
    (error) => error === originalError,
  );

  assert.equal(calls.finalize.length, 1);
});

test("16 - Conflito na finalizacao nao retorna sucesso", async () => {
  const { service } = createService({
    finalizationError: new AppError(
      "Pagamento divergente.",
      409,
    ),
  });

  await assert.rejects(
    processEvent(service),
    isAppError(409),
  );
});