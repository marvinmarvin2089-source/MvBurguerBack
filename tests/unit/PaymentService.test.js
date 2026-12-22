import { test } from "node:test";
import assert from "node:assert/strict";

import PaymentService from "../../src/app/services/PaymentService.js";
import AppError from "../../src/app/errors/AppError.js";

const CHECKOUT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ID = "33333333-3333-4333-8333-333333333333";
const PAYMENT_ID = "pi_test123";

function createCheckout(overrides = {}) {
  return {
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
    amount: 5500,
    ...overrides,
  };
}

function createPayment(overrides = {}) {
  return {
    id: PAYMENT_ID,
    client_secret: "pi_test123_secret_ficticio",
    livemode: false,
    amount: 5500,
    amount_received: 5500,
    currency: "brl",
    status: "succeeded",
    metadata: {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
    ...overrides,
  };
}

function createService({
  payment = createPayment(),
  createError = null,
  retrieveError = null,
} = {}) {
  const calls = {
    create: [],
    retrieve: [],
  };

  const stripe = {
    paymentIntents: {
      async create(params, options) {
        calls.create.push({ params, options });

        if (createError) {
          throw createError;
        }

        return payment;
      },

      async retrieve(id) {
        calls.retrieve.push(id);

        if (retrieveError) {
          throw retrieveError;
        }

        return payment;
      },
    },
  };

  return {
    service: new PaymentService({ stripe }),
    calls,
  };
}

async function expectError(action, statusCode) {
  await assert.rejects(action, (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, statusCode);
    return true;
  });
}

test("01 - Checkout valido cria pagamento", async () => {
  const { service, calls } = createService();

  const result = await service.createPaymentIntent(createCheckout());

  assert.equal(result.paymentIntentId, PAYMENT_ID);
  assert.equal(result.clientSecret, "pi_test123_secret_ficticio");
  assert.equal(result.status, "succeeded");
  assert.equal(calls.create.length, 1);
});

test("02 - Identificadores de checkout invalidos sao rejeitados", async () => {
  const { service, calls } = createService();

  for (const checkoutId of [null, "", 123, "invalido"]) {
    await expectError(
      () => service.createPaymentIntent(createCheckout({ checkoutId })),
      400,
    );
  }

  assert.equal(calls.create.length, 0);
});

test("03 - Identificadores de usuario invalidos sao rejeitados", async () => {
  const { service, calls } = createService();

  for (const userId of [null, "", 123, "invalido"]) {
    await expectError(
      () => service.createPaymentIntent(createCheckout({ userId })),
      400,
    );
  }

  assert.equal(calls.create.length, 0);
});

test("04 - Valores negativos e zero sao rejeitados", async () => {
  const { service, calls } = createService();

  for (const amount of [-100, -1, 0]) {
    await expectError(
      () => service.createPaymentIntent(createCheckout({ amount })),
      400,
    );
  }

  assert.equal(calls.create.length, 0);
});

test("05 - Valores fracionados sao rejeitados", async () => {
  const { service, calls } = createService();

  await expectError(
    () => service.createPaymentIntent(createCheckout({ amount: 5500.5 })),
    400,
  );

  assert.equal(calls.create.length, 0);
});

test("06 - Valores fora dos limites sao rejeitados", async () => {
  const { service, calls } = createService();

  for (const amount of [49, 100000000]) {
    await expectError(
      () => service.createPaymentIntent(createCheckout({ amount })),
      400,
    );
  }

  assert.equal(calls.create.length, 0);
});

test("07 - Valores numericos invalidos sao rejeitados", async () => {
  const { service, calls } = createService();

  for (const amount of [
    "5500",
    null,
    undefined,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    await expectError(
      () => service.createPaymentIntent(createCheckout({ amount })),
      400,
    );
  }

  assert.equal(calls.create.length, 0);
});

test("08 - Limites configurados sao aceitos", async () => {
  for (const amount of [50, 99999999]) {
    const { service, calls } = createService({
      payment: createPayment({ amount }),
    });

    await service.createPaymentIntent(createCheckout({ amount }));

    assert.equal(calls.create[0].params.amount, amount);
  }
});

test("09 - Stripe recebe valor moeda e metadados corretos", async () => {
  const { service, calls } = createService();

  await service.createPaymentIntent(createCheckout());

  assert.deepEqual(calls.create[0].params, {
    amount: 5500,
    currency: "brl",
    metadata: {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
  });
});

test("10 - Mesmo checkout utiliza a mesma chave de idempotencia", async () => {
  const { service, calls } = createService();

  await service.createPaymentIntent(createCheckout());
  await service.createPaymentIntent(createCheckout());

  const expectedKey = `mv-burguer-checkout-${CHECKOUT_ID}`;

  assert.equal(calls.create[0].options.idempotencyKey, expectedKey);

  assert.equal(calls.create[1].options.idempotencyKey, expectedKey);
});

test("11 - Checkouts diferentes utilizam chaves diferentes", async () => {
  const first = createService();

  const second = createService({
    payment: createPayment({
      metadata: {
        checkoutId: OTHER_ID,
        userId: USER_ID,
      },
    }),
  });

  await first.service.createPaymentIntent(createCheckout());

  await second.service.createPaymentIntent(
    createCheckout({ checkoutId: OTHER_ID }),
  );

  assert.notEqual(
    first.calls.create[0].options.idempotencyKey,
    second.calls.create[0].options.idempotencyKey,
  );
});

test("12 - Pagamento em producao e rejeitado na criacao", async () => {
  const { service } = createService({
    payment: createPayment({ livemode: true }),
  });

  await expectError(() => service.createPaymentIntent(createCheckout()), 409);
});

test("13 - Valor divergente e rejeitado na criacao", async () => {
  const { service } = createService({
    payment: createPayment({ amount: 100 }),
  });

  await expectError(() => service.createPaymentIntent(createCheckout()), 409);
});

test("14 - Falha na criacao preserva o erro original", async () => {
  const originalError = new Error("Falha simulada");

  const { service } = createService({
    createError: originalError,
  });

  await assert.rejects(
    () => service.createPaymentIntent(createCheckout()),
    (error) => error === originalError,
  );
});

test("15 - Pagamento confirmado e verificado corretamente", async () => {
  const { service, calls } = createService();

  const result = await service.verifyPayment(PAYMENT_ID, createCheckout());

  assert.deepEqual(result, {
    paymentIntentId: PAYMENT_ID,
    status: "succeeded",
    amount: 5500,
    currency: "brl",
  });

  assert.deepEqual(calls.retrieve, [PAYMENT_ID]);
});

test("16 - Identificadores de pagamento invalidos sao rejeitados", async () => {
  const { service, calls } = createService();

  for (const id of [null, "", 123, "invalido", "pi_", "pi_test_secret_123"]) {
    await expectError(() => service.verifyPayment(id, createCheckout()), 400);
  }

  assert.equal(calls.retrieve.length, 0);
});

test("17 - Checkout invalido impede consulta ao Stripe", async () => {
  const { service, calls } = createService();

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout({ amount: -1 })),
    400,
  );

  assert.equal(calls.retrieve.length, 0);
});

test("18 - Identificador divergente e rejeitado", async () => {
  const { service } = createService({
    payment: createPayment({ id: "pi_outro123" }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("19 - Pagamento de producao nao pode ser confirmado", async () => {
  const { service } = createService({
    payment: createPayment({ livemode: true }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("20 - Pagamento de outro checkout e rejeitado", async () => {
  const { service } = createService({
    payment: createPayment({
      metadata: {
        checkoutId: OTHER_ID,
        userId: USER_ID,
      },
    }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("21 - Pagamento de outro usuario e rejeitado", async () => {
  const { service } = createService({
    payment: createPayment({
      metadata: {
        checkoutId: CHECKOUT_ID,
        userId: OTHER_ID,
      },
    }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("22 - Pagamento sem metadata e rejeitado", async () => {
  const { service } = createService({
    payment: createPayment({ metadata: undefined }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("23 - Valor original divergente e rejeitado", async () => {
  const { service } = createService({
    payment: createPayment({ amount: 100 }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("24 - Moeda diferente de BRL e rejeitada", async () => {
  const { service } = createService({
    payment: createPayment({ currency: "usd" }),
  });

  await expectError(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    409,
  );
});

test("25 - Pagamentos nao confirmados sao rejeitados", async () => {
  for (const status of [
    "requires_payment_method",
    "requires_confirmation",
    "requires_action",
    "processing",
    "requires_capture",
    "canceled",
  ]) {
    const { service } = createService({
      payment: createPayment({ status }),
    });

    await expectError(
      () => service.verifyPayment(PAYMENT_ID, createCheckout()),
      409,
    );
  }
});

test("26 - Valor recebido divergente e rejeitado", async () => {
  for (const amount_received of [0, 100, 6000]) {
    const { service } = createService({
      payment: createPayment({ amount_received }),
    });

    await expectError(
      () => service.verifyPayment(PAYMENT_ID, createCheckout()),
      409,
    );
  }
});

test("27 - Falha na consulta preserva o erro original", async () => {
  const originalError = new Error("Consulta indisponivel");

  const { service } = createService({
    retrieveError: originalError,
  });

  await assert.rejects(
    () => service.verifyPayment(PAYMENT_ID, createCheckout()),
    (error) => error === originalError,
  );
});
