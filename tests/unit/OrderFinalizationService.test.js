import { test } from "node:test";
import assert from "node:assert/strict";

import OrderFinalizationService from "../../src/app/services/OrderFinalizationService.js";
import AppError from "../../src/app/errors/AppError.js";

import StorageService from "../../src/app/services/StorageService.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";

const PAYMENT_ID = "pi_test123";
const OTHER_PAYMENT_ID = "pi_other456";

const PRODUCTS = [
  {
    id: 1,
    name: "MV Burguer",
    price: 2500,
    quantity: 2,
    category: "Hamburgueres",
    url: StorageService.getPublicUrl("burguer.png"),
  },
];

function createService({
  checkoutOverrides = {},
  currentOverrides = {},
  paymentOverrides = {},
  existingOrder = null,
  missingCurrent = false,
  missingUser = false,
  ownershipError = null,
  paymentError = null,
  transactionError = null,
  createError = null,
  updateError = null,
} = {}) {
  const calls = {
    ownership: [],
    verify: [],
    transaction: 0,
    findCheckout: [],
    findOrder: [],
    findUser: [],
    create: [],
    update: [],
  };

  const transaction = {
    LOCK: {
      UPDATE: "UPDATE",
    },
  };

  const checkout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    products: PRODUCTS,
    amount: 5500,
    currency: "brl",
    payment_intent_id: PAYMENT_ID,
    status: "payment_created",
    ...checkoutOverrides,
  };

  const currentCheckout = {
    ...checkout,
    ...currentOverrides,

    async update(data, options) {
      calls.update.push({ data, options });

      if (updateError) {
        throw updateError;
      }

      Object.assign(this, data);

      return this;
    },
  };

  const payment = {
    paymentIntentId: PAYMENT_ID,
    status: "succeeded",
    amount: 5500,
    currency: "brl",
    ...paymentOverrides,
  };

  const checkoutService = {
    async findOwnedCheckout(data) {
      calls.ownership.push(data);

      if (ownershipError) {
        throw ownershipError;
      }

      if (data.checkoutId !== checkout.id || data.userId !== checkout.user_id) {
        throw new AppError("Checkout nao encontrado.", 404);
      }

      return checkout;
    },
  };

  const checkoutModel = {
    async findOne(options) {
      calls.findCheckout.push(options);

      return missingCurrent ? null : currentCheckout;
    },
  };

  const orderModel = {
    async findOne(options) {
      calls.findOrder.push(options);

      return existingOrder;
    },

    async create(data, options) {
      calls.create.push({ data, options });

      if (createError) {
        throw createError;
      }

      return {
        id: 1,
        ...data,
      };
    },
  };

  const userModel = {
    async findByPk(id, options) {
      calls.findUser.push({ id, options });

      return missingUser
        ? null
        : {
            id: USER_ID,
            name: "Cliente Teste",
          };
    },
  };

  const paymentService = {
    async verifyPayment(id, data) {
      calls.verify.push({ id, data });

      if (paymentError) {
        throw paymentError;
      }

      return payment;
    },
  };

  const database = {
    async transaction(callback) {
      calls.transaction++;

      if (transactionError) {
        throw transactionError;
      }

      return callback(transaction);
    },
  };

  const service = new OrderFinalizationService({
    checkoutService,
    checkoutModel,
    orderModel,
    userModel,
    paymentService,
    database,
  });

  return {
    service,
    calls,
    transaction,
    currentCheckout,
  };
}

function finalize(service, overrides = {}) {
  return service.finalize({
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
    ...overrides,
  });
}

function isAppError(statusCode) {
  return (error) =>
    error instanceof AppError && error.statusCode === statusCode;
}

test("01 - Pagamento confirmado gera pedido corretamente", async () => {
  const { service, calls } = createService();

  const order = await finalize(service);

  assert.equal(order.id, 1);
  assert.equal(order.user.id, USER_ID);
  assert.equal(order.user.name, "Cliente Teste");
  assert.equal(order.status, "Pedido recebido");
  assert.equal(order.payment_status, "Aprovado");
  assert.equal(order.payment_intent_id, PAYMENT_ID);
  assert.deepEqual(order.products, PRODUCTS);
  assert.equal(calls.create.length, 1);
});

test("02 - Checkout de outro usuario impede finalizacao", async () => {
  const { service, calls } = createService();

  await assert.rejects(
    finalize(service, { userId: OTHER_USER_ID }),
    isAppError(404),
  );

  assert.equal(calls.verify.length, 0);
  assert.equal(calls.create.length, 0);
});

test("03 - Checkout pendente impede finalizacao", async () => {
  const { service, calls } = createService({
    checkoutOverrides: { status: "pending" },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.verify.length, 0);
});

test("04 - Checkout cancelado impede finalizacao", async () => {
  const { service, calls } = createService({
    checkoutOverrides: { status: "cancelled" },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.verify.length, 0);
});

test("05 - Checkout sem pagamento impede finalizacao", async () => {
  const { service, calls } = createService({
    checkoutOverrides: { payment_intent_id: null },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.verify.length, 0);
});

test("06 - Verificacao recebe dados armazenados no checkout", async () => {
  const { service, calls } = createService();

  await finalize(service);

  assert.deepEqual(calls.verify, [
    {
      id: PAYMENT_ID,
      data: {
        checkoutId: CHECKOUT_ID,
        userId: USER_ID,
        amount: 5500,
      },
    },
  ]);
});

test("07 - Pagamento nao confirmado impede criacao", async () => {
  const { service, calls } = createService({
    paymentError: new AppError("Pagamento pendente.", 409),
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.transaction, 0);
  assert.equal(calls.create.length, 0);
});

test("08 - Falha na verificacao preserva erro original", async () => {
  const error = new Error("Falha simulada no Stripe");

  const { service, calls } = createService({
    paymentError: error,
  });

  await assert.rejects(finalize(service), (received) => received === error);

  assert.equal(calls.transaction, 0);
});

test("09 - Consulta utiliza Row Level Lock", async () => {
  const { service, calls, transaction } = createService();

  await finalize(service);

  assert.deepEqual(calls.findCheckout[0].where, {
    id: CHECKOUT_ID,
    user_id: USER_ID,
  });

  assert.equal(calls.findCheckout[0].transaction, transaction);
  assert.equal(calls.findCheckout[0].lock, transaction.LOCK.UPDATE);
});

test("10 - Checkout desaparecido impede criacao", async () => {
  const { service, calls } = createService({
    missingCurrent: true,
  });

  await assert.rejects(finalize(service), isAppError(404));

  assert.equal(calls.create.length, 0);
});

test("11 - Identificador divergente impede criacao", async () => {
  const { service, calls } = createService({
    paymentOverrides: {
      paymentIntentId: OTHER_PAYMENT_ID,
    },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("12 - Valor divergente impede criacao", async () => {
  const { service, calls } = createService({
    paymentOverrides: { amount: 100 },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("13 - Moeda divergente impede criacao", async () => {
  const { service, calls } = createService({
    paymentOverrides: { currency: "usd" },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("14 - Mudanca simultanea de status impede criacao", async () => {
  const { service, calls } = createService({
    currentOverrides: { status: "cancelled" },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("15 - Pedido existente e reutilizado", async () => {
  const existingOrder = {
    id: 10,
    user: { id: USER_ID },
    payment_intent_id: PAYMENT_ID,
  };

  const { service, calls } = createService({
    checkoutOverrides: { status: "completed" },
    existingOrder,
  });

  const order = await finalize(service);

  assert.equal(order, existingOrder);
  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("16 - Pedido existente de outro usuario e rejeitado", async () => {
  const { service, calls } = createService({
    checkoutOverrides: { status: "completed" },
    existingOrder: {
      id: 10,
      user: { id: OTHER_USER_ID },
    },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("17 - Pedido existente com checkout incompleto exige verificacao", async () => {
  const { service, calls } = createService({
    existingOrder: {
      id: 10,
      user: { id: USER_ID },
    },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("18 - Checkout concluido sem pedido exige verificacao", async () => {
  const { service, calls } = createService({
    checkoutOverrides: { status: "completed" },
  });

  await assert.rejects(finalize(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("19 - Usuario inexistente impede criacao", async () => {
  const { service, calls } = createService({
    missingUser: true,
  });

  await assert.rejects(finalize(service), isAppError(404));

  assert.equal(calls.create.length, 0);
});

test("20 - Pedido e checkout compartilham a mesma transacao", async () => {
  const { service, calls, transaction } = createService();

  await finalize(service);

  assert.equal(calls.findOrder[0].transaction, transaction);
  assert.equal(calls.findUser[0].options.transaction, transaction);
  assert.equal(calls.create[0].options.transaction, transaction);
  assert.equal(calls.update[0].options.transaction, transaction);
});

test("21 - Checkout recebe status completed", async () => {
  const { service, calls, currentCheckout } = createService();

  await finalize(service);

  assert.deepEqual(calls.update[0].data, {
    status: "completed",
  });

  assert.equal(currentCheckout.status, "completed");
});

test("22 - Falha na criacao impede atualizacao do checkout", async () => {
  const error = new Error("Falha simulada na criacao");

  const { service, calls } = createService({
    createError: error,
  });

  await assert.rejects(finalize(service), (received) => received === error);

  assert.equal(calls.update.length, 0);
});

test("23 - Falha na atualizacao preserva erro original", async () => {
  const error = new Error("Falha simulada na atualizacao");

  const { service, calls } = createService({
    updateError: error,
  });

  await assert.rejects(finalize(service), (received) => received === error);

  assert.equal(calls.create.length, 1);
  assert.equal(calls.update.length, 1);
});

test("24 - Falha na transacao impede persistencia", async () => {
  const error = new Error("Falha simulada na transacao");

  const { service, calls } = createService({
    transactionError: error,
  });

  await assert.rejects(finalize(service), (received) => received === error);

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("25 - Pagamento confirmado ainda nao registrado e recuperado", async () => {
  const { service, calls, currentCheckout } = createService({
    checkoutOverrides: {
      status: "pending",
      payment_intent_id: null,
    },
  });

  const order = await finalize(service, {
    expectedPaymentIntentId: PAYMENT_ID,
  });

  assert.equal(order.payment_intent_id, PAYMENT_ID);
  assert.equal(order.payment_status, "Aprovado");
  assert.equal(currentCheckout.payment_intent_id, PAYMENT_ID);
  assert.equal(currentCheckout.status, "completed");
  assert.equal(calls.create.length, 1);
  assert.equal(calls.update.length, 1);
});

test("26 - Identificador informado divergente impede finalizacao", async () => {
  const { service, calls } = createService();

  await assert.rejects(
    finalize(service, {
      expectedPaymentIntentId: OTHER_PAYMENT_ID,
    }),
    isAppError(409),
  );

  assert.equal(calls.verify.length, 0);
  assert.equal(calls.create.length, 0);
});

test("27 - Checkout cancelado nao permite recuperar pagamento", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      status: "cancelled",
      payment_intent_id: null,
    },
  });

  await assert.rejects(
    finalize(service, {
      expectedPaymentIntentId: PAYMENT_ID,
    }),
    isAppError(409),
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("28 - Falha na verificacao impede recuperacao", async () => {
  const originalError = new Error("Falha de comunicacao");

  const { service, calls } = createService({
    checkoutOverrides: {
      status: "pending",
      payment_intent_id: null,
    },
    paymentError: originalError,
  });

  await assert.rejects(
    finalize(service, {
      expectedPaymentIntentId: PAYMENT_ID,
    }),
    (error) => error === originalError,
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("29 - Outro pagamento registrado durante recuperacao impede finalizacao", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      status: "pending",
      payment_intent_id: null,
    },
    currentOverrides: {
      status: "payment_created",
      payment_intent_id: OTHER_PAYMENT_ID,
    },
  });

  await assert.rejects(
    finalize(service, {
      expectedPaymentIntentId: PAYMENT_ID,
    }),
    isAppError(409),
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("30 - Mesmo pagamento registrado durante recuperacao permite finalizar", async () => {
  const { service, calls, currentCheckout } = createService({
    checkoutOverrides: {
      status: "pending",
      payment_intent_id: null,
    },
    currentOverrides: {
      status: "payment_created",
      payment_intent_id: PAYMENT_ID,
    },
  });

  const order = await finalize(service, {
    expectedPaymentIntentId: PAYMENT_ID,
  });

  assert.equal(order.payment_intent_id, PAYMENT_ID);
  assert.equal(currentCheckout.status, "completed");
  assert.equal(calls.create.length, 1);
});

test("31 - Recuperacao e criacao do pedido compartilham transacao", async () => {
  const { service, calls, transaction } = createService({
    checkoutOverrides: {
      status: "pending",
      payment_intent_id: null,
    },
  });

  await finalize(service, {
    expectedPaymentIntentId: PAYMENT_ID,
  });

  assert.equal(calls.findCheckout[0].transaction, transaction);
  assert.equal(calls.findCheckout[0].lock, transaction.LOCK.UPDATE);
  assert.equal(calls.create[0].options.transaction, transaction);
  assert.equal(calls.update[0].options.transaction, transaction);

  assert.deepEqual(calls.update[0].data, {
    payment_intent_id: PAYMENT_ID,
    status: "completed",
  });
});

test("32 - Cancelamento durante recuperacao impede criacao do pedido", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      status: "pending",
      payment_intent_id: null,
    },
    currentOverrides: {
      status: "cancelled",
    },
  });

  await assert.rejects(
    finalize(service, {
      expectedPaymentIntentId: PAYMENT_ID,
    }),
    isAppError(409),
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("33 - Finalizacao recupera imagem antiga do localhost", async () => {
  const products = [
    {
      ...PRODUCTS[0],
      url: "http://localhost:3001/products-files/burguer.png",
    },
  ];

  const { service, calls } = createService({
    currentOverrides: { products },
  });

  const order = await finalize(service);

  assert.equal(
    order.products[0].url,
    StorageService.getPublicUrl("burguer.png"),
  );

  assert.equal(calls.create.length, 1);
  assert.equal(calls.update.length, 1);
});

test("34 - Finalizacao recupera imagem antiga do 127.0.0.1", async () => {
  const products = [
    {
      ...PRODUCTS[0],
      url: "http://127.0.0.1:3001/products-files/burguer.png",
    },
  ];

  const { service } = createService({
    currentOverrides: { products },
  });

  const order = await finalize(service);

  assert.equal(
    order.products[0].url,
    StorageService.getPublicUrl("burguer.png"),
  );
});

test("35 - Finalizacao preserva imagem valida do armazenamento", async () => {
  const { service } = createService();

  const order = await finalize(service);

  assert.deepEqual(order.products, PRODUCTS);
});

test("36 - Imagem insegura nao impede finalizacao de pagamento valido", async () => {
  const products = [
    {
      ...PRODUCTS[0],
      url: "https://example.invalid/burguer.png",
    },
  ];

  const { service, calls, currentCheckout } = createService({
    currentOverrides: { products },
  });

  const order = await finalize(service);

  assert.equal(order.products[0].url, null);
  assert.equal(order.payment_status, "Aprovado");
  assert.equal(currentCheckout.status, "completed");
  assert.equal(calls.create.length, 1);
});

test("37 - Imagem ausente nao impede finalizacao do pedido", async () => {
  for (const url of [null, undefined, ""]) {
    const products = [
      {
        ...PRODUCTS[0],
        url,
      },
    ];

    const { service, calls } = createService({
      currentOverrides: { products },
    });

    const order = await finalize(service);

    assert.equal(order.products[0].url, null);
    assert.equal(order.payment_status, "Aprovado");
    assert.equal(calls.create.length, 1);
  }
});

test("38 - Normalizacao preserva dados financeiros e checkout original", async () => {
  const products = [
    {
      ...PRODUCTS[0],
      url: "http://localhost:3001/products-files/burguer.png",
    },
  ];

  const originalProducts = structuredClone(products);

  const { service, calls, currentCheckout } = createService({
    currentOverrides: { products },
  });

  const order = await finalize(service);

  assert.deepEqual(order.products, [
    {
      ...originalProducts[0],
      url: StorageService.getPublicUrl("burguer.png"),
    },
  ]);

  assert.deepEqual(products, originalProducts);
  assert.deepEqual(currentCheckout.products, originalProducts);

  assert.equal(currentCheckout.amount, 5500);
  assert.equal(currentCheckout.currency, "brl");

  assert.equal(calls.verify[0].data.amount, 5500);

  assert.deepEqual(calls.update[0].data, {
    status: "completed",
  });

  assert.equal(calls.create.length, 1);
});
