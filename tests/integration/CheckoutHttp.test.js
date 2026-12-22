import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import jwt from "jsonwebtoken";

import app from "../../src/app.js";
import database from "../../src/database/index.js";
import authConfig from "../../src/config/auth.js";
import User from "../../src/app/models/User.js";
import AppError from "../../src/app/errors/AppError.js";

import { storageClient } from "../../src/config/storage.js";
import { stripeClient } from "../../src/config/stripe.js";

import {
  checkoutService,
  checkoutPaymentService,
  orderFinalizationService,
} from "../../src/config/paymentServices.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const CHECKOUT_ID = "33333333-3333-4333-8333-333333333333";
const IDEMPOTENCY_KEY = "44444444-4444-4444-8444-444444444444";

const PAYMENT_ID = "pi_test123";
const TEST_SECRET = "checkout-http-local-test-secret";

const PRODUCTS = [{ id: 1, quantity: 2 }];

const CHECKOUT = {
  id: CHECKOUT_ID,
  user_id: USER_ID,
  products: PRODUCTS,
  subtotal: 5000,
  delivery_fee: 500,
  amount: 5500,
  currency: "brl",
  status: "pending",
  payment_intent_id: null,
};

const PAYMENT = {
  paymentIntentId: PAYMENT_ID,
  clientSecret: "pi_test123_secret_fake",
  status: "requires_payment_method",
};

const ORDER = {
  id: 1,
  user: {
    id: USER_ID,
    name: "Cliente Teste",
  },
  products: PRODUCTS,
  status: "Pedido recebido",
  payment_status: "Aprovado",
  payment_intent_id: PAYMENT_ID,
};

let server;
let baseUrl;

const originalSecret = authConfig.secret;

function blockExternalOperation() {
  throw new Error("Operacao externa bloqueada durante o teste.");
}

function createToken({
  userId = USER_ID,
  secret = TEST_SECRET,
  expiresIn = "5m",
} = {}) {
  return jwt.sign(
    { id: userId },
    secret,
    {
      algorithm: "HS256",
      expiresIn,
    },
  );
}

async function request(
  path,
  {
    method = "GET",
    token,
    body,
    headers = {},
  } = {},
) {
  const requestHeaders = { ...headers };

  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: requestHeaders,
    body:
      body === undefined
        ? undefined
        : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });

  return {
    status: response.status,
    body: await response.json(),
  };
}

before(async () => {
  authConfig.secret = TEST_SECRET;

  // Protecao contra operacoes externas.
  mock.method(
    database.connection,
    "query",
    blockExternalOperation,
  );

  mock.method(
    database.connection,
    "transaction",
    blockExternalOperation,
  );

  mock.method(
    storageClient,
    "send",
    blockExternalOperation,
  );

  mock.method(
    stripeClient.paymentIntents,
    "create",
    blockExternalOperation,
  );

  mock.method(
    stripeClient.paymentIntents,
    "retrieve",
    blockExternalOperation,
  );

  mock.method(User, "findByPk", async (id) => {
    if (id !== USER_ID) {
      return null;
    }

    return {
      id: USER_ID,
      name: "Cliente Teste",
      admin: false,
    };
  });

  mock.method(
    checkoutService,
    "create",
    async () => CHECKOUT,
  );

  mock.method(
    checkoutService,
    "findOwnedCheckout",
    async ({ checkoutId, userId }) => {
      if (
        checkoutId !== CHECKOUT_ID ||
        userId !== USER_ID
      ) {
        throw new AppError(
          "Checkout nao encontrado.",
          404,
        );
      }

      return CHECKOUT;
    },
  );

  server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });

        server.closeAllConnections();
      });
    }
  } finally {
    mock.restoreAll();
    authConfig.secret = originalSecret;

    await database.connection.close();
    storageClient.destroy();
  }
});

test("01 - Criacao sem token retorna HTTP 401", async () => {
  const result = await request("/checkouts", {
    method: "POST",
    body: { products: PRODUCTS },
  });

  assert.equal(result.status, 401);
});

test("02 - Consulta sem token retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
  );

  assert.equal(result.status, 401);
});

test("03 - Pagamento sem token retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}/payment`,
    { method: "POST" },
  );

  assert.equal(result.status, 401);
});

test("04 - Finalizacao sem token retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    { method: "POST" },
  );

  assert.equal(result.status, 401);
});

test("05 - Token invalido retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    { token: "token-invalido" },
  );

  assert.equal(result.status, 401);
});

test("06 - Assinatura incorreta retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    {
      token: createToken({
        secret: "segredo-incorreto",
      }),
    },
  );

  assert.equal(result.status, 401);
});

test("07 - Token expirado retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    {
      token: createToken({
        expiresIn: -60,
      }),
    },
  );

  assert.equal(result.status, 401);
});

test("08 - Usuario inexistente retorna HTTP 401", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    {
      token: createToken({
        userId: OTHER_USER_ID,
      }),
    },
  );

  assert.equal(result.status, 401);
});

test("09 - Usuario autenticado consulta checkout", async () => {
  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    { token: createToken() },
  );

  assert.equal(result.status, 200);
});

test("10 - Checkout inexistente retorna HTTP 404", async () => {
  const result = await request(
    `/checkouts/${OTHER_USER_ID}`,
    { token: createToken() },
  );

  assert.equal(result.status, 404);
});

test("11 - Usuario autenticado cria checkout", async () => {
  const result = await request("/checkouts", {
    method: "POST",
    token: createToken(),
    headers: {
      "Idempotency-Key": IDEMPOTENCY_KEY,
    },
    body: {
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  });

  assert.equal(result.status, 200);
});

test("12 - Identidade autenticada prevalece sobre corpo", async (t) => {
  const calls = [];

  t.mock.method(
    checkoutService,
    "create",
    async (data) => {
      calls.push(data);
      return CHECKOUT;
    },
  );

  const result = await request("/checkouts", {
    method: "POST",
    token: createToken(),
    headers: {
      "Idempotency-Key": IDEMPOTENCY_KEY,
    },
    body: {
      userId: OTHER_USER_ID,
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].userId, USER_ID);
  assert.deepEqual(calls[0].products, PRODUCTS);
});

test("13 - Consulta utiliza identidade autenticada", async (t) => {
  const calls = [];

  t.mock.method(
    checkoutService,
    "findOwnedCheckout",
    async (data) => {
      calls.push(data);
      return CHECKOUT;
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    { token: createToken() },
  );

  assert.equal(result.status, 200);

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
  ]);
});

test("14 - Checkout de outro usuario retorna HTTP 404", async (t) => {
  t.mock.method(User, "findByPk", async () => ({
    id: OTHER_USER_ID,
    name: "Outro Cliente",
    admin: false,
  }));

  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    {
      token: createToken({
        userId: OTHER_USER_ID,
      }),
    },
  );

  assert.equal(result.status, 404);
});

test("15 - Conflito de checkout retorna HTTP 409", async (t) => {
  t.mock.method(
    checkoutService,
    "create",
    async () => {
      throw new AppError(
        "Conflito de idempotencia.",
        409,
      );
    },
  );

  const result = await request("/checkouts", {
    method: "POST",
    token: createToken(),
    body: {
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  });

  assert.equal(result.status, 409);
});

test("16 - Falha interna retorna HTTP 500 seguro", async (t) => {
  t.mock.method(
    checkoutService,
    "findOwnedCheckout",
    async () => {
      throw new Error(
        "Informacao interna confidencial de teste",
      );
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}`,
    { token: createToken() },
  );

  assert.equal(result.status, 500);

  assert.deepEqual(result.body, {
    message: "Erro interno do servidor.",
  });

  assert.equal(
    JSON.stringify(result.body).includes("confidencial"),
    false,
  );
});

test("17 - Pagamento autenticado retorna HTTP 200", async (t) => {
  const calls = [];

  t.mock.method(
    checkoutPaymentService,
    "createPayment",
    async (data) => {
      calls.push(data);

      return {
        ...PAYMENT,
        checkoutId: CHECKOUT_ID,
        amount: 5500,
        currency: "brl",
      };
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/payment`,
    {
      method: "POST",
      token: createToken(),
    },
  );

  assert.equal(result.status, 200);

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
  ]);

  assert.deepEqual(result.body, {
    ...PAYMENT,
    checkoutId: CHECKOUT_ID,
    amount: 5500,
    currency: "brl",
  });
});

test("18 - Pagamento ignora valores manipulados", async (t) => {
  const calls = [];

  t.mock.method(
    checkoutPaymentService,
    "createPayment",
    async (data) => {
      calls.push(data);

      return {
        ...PAYMENT,
        checkoutId: CHECKOUT_ID,
        amount: 5500,
        currency: "brl",
      };
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/payment`,
    {
      method: "POST",
      token: createToken(),
      body: {
        userId: OTHER_USER_ID,
        checkoutId: OTHER_USER_ID,
        amount: 1,
        currency: "usd",
      },
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.amount, 5500);
  assert.equal(result.body.currency, "brl");

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    },
  ]);
});

test("19 - Pagamento de outro usuario retorna HTTP 404", async (t) => {
  t.mock.method(User, "findByPk", async () => ({
    id: OTHER_USER_ID,
    name: "Outro Cliente",
    admin: false,
  }));

  t.mock.method(
    checkoutPaymentService,
    "createPayment",
    async ({ checkoutId, userId }) => {
      await checkoutService.findOwnedCheckout({
        checkoutId,
        userId,
      });

      assert.fail("Pagamento nao deveria ser autorizado.");
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/payment`,
    {
      method: "POST",
      token: createToken({
        userId: OTHER_USER_ID,
      }),
    },
  );

  assert.equal(result.status, 404);
});

test("20 - Checkout indisponivel retorna HTTP 409", async (t) => {
  t.mock.method(
    checkoutPaymentService,
    "createPayment",
    async () => {
      throw new AppError(
        "Checkout indisponivel para pagamento.",
        409,
      );
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/payment`,
    {
      method: "POST",
      token: createToken(),
    },
  );

  assert.equal(result.status, 409);
});

test("21 - Finalizacao autenticada retorna HTTP 200", async (t) => {
  const calls = [];

  t.mock.method(
    orderFinalizationService,
    "finalize",
    async (data) => {
      calls.push(data);
      return ORDER;
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken(),
      body: {
        paymentIntentId: PAYMENT_ID,
      },
    },
  );

  assert.equal(result.status, 200);

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
      expectedPaymentIntentId: PAYMENT_ID,
    },
  ]);

  assert.deepEqual(result.body, {
    id: ORDER.id,
    status: ORDER.status,
    payment_status: ORDER.payment_status,
    payment_intent_id: ORDER.payment_intent_id,
  });
});

test("22 - Finalizacao ignora dados manipulados", async (t) => {
  const calls = [];

  t.mock.method(
    orderFinalizationService,
    "finalize",
    async (data) => {
      calls.push(data);
      return ORDER;
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken(),
      body: {
        userId: OTHER_USER_ID,
        checkoutId: OTHER_USER_ID,
        amount: 1,
        payment_status: "Aprovado",
        status: "Entregue",
        paymentIntentId: PAYMENT_ID,
      },
    },
  );

  assert.equal(result.status, 200);

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
      expectedPaymentIntentId: PAYMENT_ID,
    },
  ]);

  assert.equal(result.body.status, "Pedido recebido");
});

test("23 - Pagamento nao confirmado retorna HTTP 409", async (t) => {
  t.mock.method(
    orderFinalizationService,
    "finalize",
    async () => {
      throw new AppError(
        "Pagamento ainda nao confirmado.",
        409,
      );
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken(),
      body: {
        paymentIntentId: PAYMENT_ID,
      },
    },
  );

  assert.equal(result.status, 409);
});

test("24 - Identificador divergente retorna HTTP 409", async (t) => {
  t.mock.method(
    orderFinalizationService,
    "finalize",
    async ({ expectedPaymentIntentId }) => {
      assert.equal(
        expectedPaymentIntentId,
        "pi_pagamentoDivergente",
      );

      throw new AppError(
        "Identificador do pagamento divergente.",
        409,
      );
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken(),
      body: {
        paymentIntentId: "pi_pagamentoDivergente",
      },
    },
  );

  assert.equal(result.status, 409);
});

test("25 - Recuperacao utiliza pagamento registrado", async (t) => {
  const calls = [];

  t.mock.method(
    orderFinalizationService,
    "finalize",
    async (data) => {
      calls.push(data);
      return ORDER;
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken(),
    },
  );

  assert.equal(result.status, 200);

  assert.deepEqual(calls, [
    {
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
      expectedPaymentIntentId: null,
    },
  ]);

  assert.equal(
    result.body.payment_intent_id,
    PAYMENT_ID,
  );
});

test("26 - Finalizacao de outro usuario retorna HTTP 404", async (t) => {
  t.mock.method(User, "findByPk", async () => ({
    id: OTHER_USER_ID,
    name: "Outro Cliente",
    admin: false,
  }));

  t.mock.method(
    orderFinalizationService,
    "finalize",
    async ({ checkoutId, userId }) => {
      await checkoutService.findOwnedCheckout({
        checkoutId,
        userId,
      });

      assert.fail("Finalizacao nao deveria ser autorizada.");
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken({
        userId: OTHER_USER_ID,
      }),
    },
  );

  assert.equal(result.status, 404);
});

test("27 - Falha interna de pagamento retorna HTTP 500 seguro", async (t) => {
  t.mock.method(
    checkoutPaymentService,
    "createPayment",
    async () => {
      throw new Error(
        "Credencial confidencial ficticia",
      );
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/payment`,
    {
      method: "POST",
      token: createToken(),
    },
  );

  assert.equal(result.status, 500);

  assert.deepEqual(result.body, {
    message: "Erro interno do servidor.",
  });
});

test("28 - Falha interna de finalizacao retorna HTTP 500 seguro", async (t) => {
  t.mock.method(
    orderFinalizationService,
    "finalize",
    async () => {
      throw new Error(
        "Informacao confidencial ficticia do banco",
      );
    },
  );

  const result = await request(
    `/checkouts/${CHECKOUT_ID}/finalize`,
    {
      method: "POST",
      token: createToken(),
    },
  );

  assert.equal(result.status, 500);

  assert.deepEqual(result.body, {
    message: "Erro interno do servidor.",
  });
});