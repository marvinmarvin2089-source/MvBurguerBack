import { test } from "node:test";
import assert from "node:assert/strict";

import CheckoutPaymentService from "../../src/app/services/CheckoutPaymentService.js";
import AppError from "../../src/app/errors/AppError.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const PAYMENT_ID = "pi_test123";
const OTHER_PAYMENT_ID = "pi_other456";

function createService({
  checkoutOverrides = {},
  currentOverrides = {},
  paymentOverrides = {},
  ownershipError = null,
  paymentError = null,
  retrieveError = null,
  transactionError = null,
  updateError = null,
  missingCurrent = false,
} = {}) {
  const calls = {
    ownership: [],
    create: [],
    retrieve: [],
    transaction: 0,
    findOne: [],
    update: [],
    validate: [],
  };

  const transaction = {
    LOCK: {
      UPDATE: "UPDATE",
    },
  };

  const checkout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    amount: 5500,
    currency: "brl",
    status: "pending",
    payment_intent_id: null,
    createdAt: new Date(),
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
    clientSecret: "pi_test123_secret_ficticio",
    status: "requires_payment_method",
    ...paymentOverrides,
  };

  const checkoutService = {
    async findOwnedCheckout(data) {
      calls.ownership.push(data);

      if (ownershipError) {
        throw ownershipError;
      }

      return checkout;
    },
  };

  const checkoutModel = {
    async findOne(options) {
      calls.findOne.push(options);

      return missingCurrent ? null : currentCheckout;
    },
  };

  const paymentService = {
    async createPaymentIntent(data) {
      calls.create.push(data);

      if (paymentError) {
        throw paymentError;
      }

      return payment;
    },

    async retrievePaymentIntent(id, data) {
      calls.retrieve.push({ id, data });

      if (retrieveError) {
        throw retrieveError;
      }

      return payment;
    },

    validatePaymentIntentId(id) {
      calls.validate.push(id);

      if (
        typeof id !== "string" ||
        !/^pi_[a-zA-Z0-9]+$/.test(id)
      ) {
        throw new AppError("Pagamento invalido.", 400);
      }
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

  const service = new CheckoutPaymentService({
    checkoutService,
    checkoutModel,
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

function execute(service) {
  return service.createPayment({
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
  });
}

function isAppError(statusCode) {
  return (error) =>
    error instanceof AppError &&
    error.statusCode === statusCode;
}

test("01 - Primeiro pagamento e criado corretamente", async () => {
  const { service, calls } = createService();

  const result = await execute(service);

  assert.equal(result.checkoutId, CHECKOUT_ID);
  assert.equal(result.paymentIntentId, PAYMENT_ID);
  assert.equal(result.amount, 5500);
  assert.equal(result.currency, "brl");
  assert.equal(calls.create.length, 1);
  assert.equal(calls.update.length, 1);
});

test("02 - Stripe recebe dados do checkout", async () => {
  const { service, calls } = createService();

  await execute(service);

  assert.deepEqual(calls.create[0], {
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
    amount: 5500,
  });
});

test("03 - Pagamento e registrado na transacao", async () => {
  const { service, calls, transaction } = createService();

  await execute(service);

  assert.deepEqual(calls.update[0], {
    data: {
      payment_intent_id: PAYMENT_ID,
      status: "payment_created",
    },
    options: {
      transaction,
    },
  });
});

test("04 - Consulta utiliza Row Level Lock", async () => {
  const { service, calls, transaction } = createService();

  await execute(service);

  assert.deepEqual(calls.findOne[0], {
    where: {
      id: CHECKOUT_ID,
      user_id: USER_ID,
    },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
});

test("05 - Pagamento existente e recuperado", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      payment_intent_id: PAYMENT_ID,
      status: "payment_created",
    },
  });

  const result = await execute(service);

  assert.equal(result.paymentIntentId, PAYMENT_ID);
  assert.equal(calls.retrieve.length, 1);
  assert.equal(calls.retrieve[0].id, PAYMENT_ID);
  assert.equal(calls.create.length, 0);
  assert.equal(calls.update.length, 0);
});

test("06 - Checkout de outro usuario impede pagamento", async () => {
  const { service, calls } = createService({
    ownershipError: new AppError("Nao encontrado.", 404),
  });

  await assert.rejects(execute(service), isAppError(404));

  assert.equal(calls.create.length, 0);
  assert.equal(calls.retrieve.length, 0);
});

test("07 - Checkout concluido impede pagamento", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      status: "completed",
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("08 - Checkout cancelado impede pagamento", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      status: "cancelled",
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("09 - Checkout expirado impede novo pagamento", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      createdAt: new Date(Date.now() - 7200000),
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("10 - Data invalida impede pagamento", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      createdAt: "data-invalida",
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("11 - Data futura impede pagamento", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      createdAt: new Date(Date.now() + 3600000),
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.create.length, 0);
});

test("12 - Pagamento registrado pode ser recuperado apos expiracao", async () => {
  const { service, calls } = createService({
    checkoutOverrides: {
      createdAt: new Date(Date.now() - 7200000),
      payment_intent_id: PAYMENT_ID,
      status: "payment_created",
    },
  });

  await execute(service);

  assert.equal(calls.retrieve.length, 1);
  assert.equal(calls.create.length, 0);
});

test("13 - Falha no Stripe preserva erro original", async () => {
  const error = new Error("Falha simulada no Stripe");

  const { service, calls } = createService({
    paymentError: error,
  });

  await assert.rejects(
    execute(service),
    (received) => received === error,
  );

  assert.equal(calls.transaction, 0);
});

test("14 - Identificador invalido impede persistencia", async () => {
  const { service, calls } = createService({
    paymentOverrides: {
      paymentIntentId: "invalido",
    },
  });

  await assert.rejects(execute(service), isAppError(400));

  assert.equal(calls.transaction, 0);
});

test("15 - Resposta sem client secret impede persistencia", async () => {
  const { service, calls } = createService({
    paymentOverrides: {
      clientSecret: null,
    },
  });

  await assert.rejects(
    execute(service),
    /Resposta de pagamento incompleta/,
  );

  assert.equal(calls.transaction, 0);
});

test("16 - Checkout desaparecido impede registro", async () => {
  const { service, calls } = createService({
    missingCurrent: true,
  });

  await assert.rejects(execute(service), isAppError(404));

  assert.equal(calls.update.length, 0);
});

test("17 - Mudanca simultanea de status impede registro", async () => {
  const { service, calls } = createService({
    currentOverrides: {
      status: "completed",
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.update.length, 0);
});

test("18 - Valor divergente impede registro", async () => {
  const { service, calls } = createService({
    currentOverrides: {
      amount: 9999,
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.update.length, 0);
});

test("19 - Moeda divergente impede registro", async () => {
  const { service, calls } = createService({
    currentOverrides: {
      currency: "usd",
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.update.length, 0);
});

test("20 - Pagamento divergente nao pode substituir existente", async () => {
  const { service, calls } = createService({
    currentOverrides: {
      payment_intent_id: OTHER_PAYMENT_ID,
      status: "payment_created",
    },
  });

  await assert.rejects(execute(service), isAppError(409));

  assert.equal(calls.update.length, 0);
});

test("21 - Mesmo pagamento registrado simultaneamente e reutilizado", async () => {
  const { service, calls } = createService({
    currentOverrides: {
      payment_intent_id: PAYMENT_ID,
      status: "payment_created",
    },
  });

  const result = await execute(service);

  assert.equal(result.paymentIntentId, PAYMENT_ID);
  assert.equal(calls.update.length, 0);
});

test("22 - Falha na transacao preserva erro original", async () => {
  const error = new Error("Falha simulada na transacao");

  const { service, calls } = createService({
    transactionError: error,
  });

  await assert.rejects(
    execute(service),
    (received) => received === error,
  );

  assert.equal(calls.update.length, 0);
});

test("23 - Falha na persistencia preserva erro original", async () => {
  const error = new Error("Falha simulada no banco");

  const { service } = createService({
    updateError: error,
  });

  await assert.rejects(
    execute(service),
    (received) => received === error,
  );
});

test("24 - Falha na recuperacao nao cria outro pagamento", async () => {
  const error = new Error("Falha simulada na recuperacao");

  const { service, calls } = createService({
    checkoutOverrides: {
      payment_intent_id: PAYMENT_ID,
      status: "payment_created",
    },
    retrieveError: error,
  });

  await assert.rejects(
    execute(service),
    (received) => received === error,
  );

  assert.equal(calls.retrieve.length, 1);
  assert.equal(calls.create.length, 0);
});