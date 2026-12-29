import { test } from "node:test";
import assert from "node:assert/strict";

import CheckoutController from "../../src/app/controllers/CheckoutController.js";
import AppError from "../../src/app/errors/AppError.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const IDEMPOTENCY_KEY = "44444444-4444-4444-8444-444444444444";

const PAYMENT_ID = "pi_test123";

const PRODUCTS = [
  {
    id: 1,
    name: "MV Burguer",
    price: 2500,
    quantity: 2,
  },
];

function createController({
  serviceError = null,
} = {}) {
  const calls = {
    create: [],
    show: [],
    payment: [],
    finalize: [],
    status: [],
    json: [],
  };

  const checkout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    products: PRODUCTS,
    subtotal: 5000,
    delivery_fee: 500,
    amount: 5500,
    currency: "brl",
    status: "pending",
    payment_intent_id: null,
    idempotency_key: IDEMPOTENCY_KEY,
    cart_fingerprint: "internal_fingerprint",
  };

  const payment = {
    checkoutId: CHECKOUT_ID,
    paymentIntentId: PAYMENT_ID,
    clientSecret: "pi_test123_secret_fake",
    status: "requires_payment_method",
    amount: 5500,
    currency: "brl",
    internalData: "private",
  };

  const order = {
    id: 1,
    status: "Pedido recebido",
    payment_status: "Aprovado",
    payment_intent_id: PAYMENT_ID,
    user: {
      id: USER_ID,
    },
    internalData: "private",
  };

  function checkError() {
    if (serviceError) {
      throw serviceError;
    }
  }

  const checkoutService = {
    async create(data) {
      calls.create.push(data);

      checkError();

      return checkout;
    },

    async findOwnedCheckout(data) {
      calls.show.push(data);

      checkError();

      return checkout;
    },
  };

  const checkoutPaymentService = {
    async createPayment(data) {
      calls.payment.push(data);

      checkError();

      return payment;
    },
  };

  const orderFinalizationService = {
    async finalize(data) {
      calls.finalize.push(data);

      checkError();

      return order;
    },
  };

  const controller = new CheckoutController({
    checkoutService,
    checkoutPaymentService,
    orderFinalizationService,
  });

  const request = {
    userId: USER_ID,

    params: {
      id: CHECKOUT_ID,
    },

    headers: {
      "idempotency-key": IDEMPOTENCY_KEY,
    },

    body: {
      products: PRODUCTS,
      paymentIntentId: PAYMENT_ID,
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

test("01 - Criacao encaminha dados corretos", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.store(request, response);

  assert.deepEqual(calls.create, [
    {
      userId: USER_ID,
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  ]);

  assert.deepEqual(calls.status, [200]);
});

test("02 - Criacao ignora usuario enviado no corpo", async () => {
  const { controller, request, response, calls } =
    createController();

  request.body.userId = OTHER_USER_ID;

  await controller.store(request, response);

  assert.equal(calls.create[0].userId, USER_ID);
});

test("03 - Checkout retorna somente campos permitidos", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.store(request, response);

  assert.deepEqual(calls.json[0], {
    id: CHECKOUT_ID,
    products: PRODUCTS,
    subtotal: 5000,
    deliveryFee: 500,
    amount: 5500,
    currency: "brl",
    status: "pending",
    paymentIntentId: null,
  });
});

test("04 - Consulta utiliza checkout e usuario autenticado", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.show(request, response);

  assert.deepEqual(calls.show, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
  ]);

  assert.deepEqual(calls.status, [200]);
});

test("05 - Consulta nao expoe campos internos", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.show(request, response);

  const result = calls.json[0];

  assert.equal(result.id, CHECKOUT_ID);
  assert.equal(result.amount, 5500);
  assert.equal(result.user_id, undefined);
  assert.equal(result.cart_fingerprint, undefined);
  assert.equal(result.idempotency_key, undefined);
});

test("06 - Pagamento utiliza identidade autenticada", async () => {
  const { controller, request, response, calls } =
    createController();

  request.body.userId = OTHER_USER_ID;
  request.body.amount = 1;

  await controller.payment(request, response);

  assert.deepEqual(calls.payment, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
  ]);
});

test("07 - Pagamento retorna campos necessarios", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.payment(request, response);

  assert.deepEqual(calls.status, [200]);

  assert.deepEqual(calls.json[0], {
    checkoutId: CHECKOUT_ID,
    paymentIntentId: PAYMENT_ID,
    clientSecret: "pi_test123_secret_fake",
    status: "requires_payment_method",
    amount: 5500,
    currency: "brl",
  });
});

test("08 - Finalizacao encaminha identificadores corretos", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.finalize(request, response);

  assert.deepEqual(calls.finalize, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
      expectedPaymentIntentId: PAYMENT_ID,
    },
  ]);
});

test("09 - Finalizacao permite consultar pagamento registrado", async () => {
  const { controller, request, response, calls } =
    createController();

  request.body = undefined;

  await controller.finalize(request, response);

  assert.equal(
    calls.finalize[0].expectedPaymentIntentId,
    null,
  );
});

test("10 - Finalizacao ignora usuario e valores do corpo", async () => {
  const { controller, request, response, calls } =
    createController();

  request.body.userId = OTHER_USER_ID;
  request.body.amount = 1;
  request.body.status = "Aprovado";

  await controller.finalize(request, response);

  assert.deepEqual(calls.finalize[0], {
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
    expectedPaymentIntentId: PAYMENT_ID,
  });
});

test("11 - Finalizacao retorna somente dados permitidos", async () => {
  const { controller, request, response, calls } =
    createController();

  await controller.finalize(request, response);

  assert.deepEqual(calls.status, [200]);

  assert.deepEqual(calls.json[0], {
    id: 1,
    status: "Pedido recebido",
    payment_status: "Aprovado",
    payment_intent_id: PAYMENT_ID,
  });
});

test("12 - Criacao encaminha chave ausente para validacao", async () => {
  const { controller, request, response, calls } =
    createController();

  request.headers = {};

  await controller.store(request, response);

  assert.equal(
    calls.create[0].idempotencyKey,
    undefined,
  );
});

test("13 - Criacao encaminha carrinho ausente para validacao", async () => {
  const { controller, request, response, calls } =
    createController();

  request.body = undefined;

  await controller.store(request, response);

  assert.equal(calls.create[0].products, undefined);
});

const methods = [
  ["store", "create"],
  ["show", "show"],
  ["payment", "payment"],
  ["finalize", "finalize"],
];

for (const [index, [method, callName]] of methods.entries()) {
  test(`${14 + index} - ${method} exige autenticacao`, async () => {
    const { controller, request, response, calls } =
      createController();

    delete request.userId;

    await assert.rejects(
      controller[method](request, response),
      (error) =>
        error instanceof AppError &&
        error.statusCode === 401,
    );

    assert.equal(calls[callName].length, 0);
    assert.equal(calls.status.length, 0);
    assert.equal(calls.json.length, 0);
  });
}

for (const [index, [method]] of methods.entries()) {
  test(`${18 + index} - ${method} preserva erro do servico`, async () => {
    const originalError = new AppError(
      "Conflito de teste.",
      409,
    );

    const { controller, request, response, calls } =
      createController({
        serviceError: originalError,
      });

    await assert.rejects(
      controller[method](request, response),
      (error) => error === originalError,
    );

    assert.equal(calls.status.length, 0);
    assert.equal(calls.json.length, 0);
  });
}

test("22 - Metodos preservam contexto do controller", async () => {
  const { controller, request, response, calls } =
    createController();

  const { store, show, payment, finalize } = controller;

  await store(request, response);
  await show(request, response);
  await payment(request, response);
  await finalize(request, response);

  assert.deepEqual(calls.status, [
    200,
    200,
    200,
    200,
  ]);
});