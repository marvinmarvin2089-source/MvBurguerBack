import { test } from "node:test";
import assert from "node:assert/strict";

import StripeWebhookController from "../../src/app/controllers/StripeWebhookController.js";
import AppError from "../../src/app/errors/AppError.js";

const RAW_BODY = Buffer.from('{"id":"evt_test123"}');
const SIGNATURE = "fake_test_signature";

function createController({
  result = {
    received: true,
    processed: true,
  },
  serviceError = null,
} = {}) {
  const calls = {
    process: [],
    status: [],
    json: [],
  };

  const stripeWebhookService = {
    async process(data) {
      calls.process.push(data);

      if (serviceError) {
        throw serviceError;
      }

      return result;
    },
  };

  const controller = new StripeWebhookController({
    stripeWebhookService,
  });

  const request = {
    body: RAW_BODY,
    headers: {
      "stripe-signature": SIGNATURE,
    },
  };

  const response = {
    status(code) {
      calls.status.push(code);
      return this;
    },

    json(data) {
      calls.json.push(data);
      return this;
    },
  };

  return {
    controller,
    request,
    response,
    calls,
  };
}

test("01 - Controller encaminha corpo bruto e assinatura", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.handle(request, response);

  assert.deepEqual(calls.process[0], {
    rawBody: RAW_BODY,
    signature: SIGNATURE,
  });
});

test("02 - Evento processado retorna HTTP 200", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.handle(request, response);

  assert.deepEqual(calls.status, [200]);

  assert.deepEqual(calls.json[0], {
    received: true,
    processed: true,
  });
});

test("03 - Evento ignorado tambem retorna HTTP 200", async () => {
  const { controller, request, response, calls } =
    createController({
      result: {
        received: true,
        processed: false,
      },
    });

  await controller.handle(request, response);

  assert.deepEqual(calls.status, [200]);

  assert.deepEqual(calls.json[0], {
    received: true,
    processed: false,
  });
});

test("04 - Falha no servico impede resposta de sucesso", async () => {
  const originalError = new Error("Falha no processamento");

  const { controller, request, response, calls } =
    createController({
      serviceError: originalError,
    });

  await assert.rejects(
    controller.handle(request, response),
    (error) => error === originalError,
  );

  assert.equal(calls.status.length, 0);
  assert.equal(calls.json.length, 0);
});

test("05 - Erro de assinatura e propagado corretamente", async () => {
  const originalError = new AppError(
    "Assinatura invalida.",
    400,
  );

  const { controller, request, response, calls } =
    createController({
      serviceError: originalError,
    });

  await assert.rejects(
    controller.handle(request, response),
    (error) => error === originalError,
  );

  assert.equal(calls.status.length, 0);
  assert.equal(calls.json.length, 0);
});

test("06 - Metodo handle preserva contexto do controller", async () => {
  const { controller, request, response, calls } =
    createController();

  const handle = controller.handle;

  await handle(request, response);

  assert.equal(calls.process.length, 1);
  assert.deepEqual(calls.status, [200]);
});