import { test } from "node:test";
import assert from "node:assert/strict";

import CheckoutService from "../../src/app/services/CheckoutService.js";
import AppError from "../../src/app/errors/AppError.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CHECKOUT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const IDEMPOTENCY_KEY = "44444444-4444-4444-8444-444444444444";
const OTHER_IDEMPOTENCY_KEY = "55555555-5555-4555-8555-555555555555";

const PRODUCTS = [{ id: 1, quantity: 2 }];

function createPricing(overrides = {}) {
  return {
    products: [
      {
        id: 1,
        name: "MV Burguer",
        price: 2500,
        quantity: 2,
        category: "Hamburgueres",
        url: "https://example.com/burguer.png",
      },
    ],
    subtotal: 5000,
    deliveryFee: 500,
    total: 5500,
    currency: "brl",
    ...overrides,
  };
}

function createService({
  pricing = createPricing(),
  pricingError = null,
  createError = null,
  transactionError = null,
  findError = null,
  existingCheckout = null,
} = {}) {
  const transaction = { id: "transaction-test" };

  const calls = {
    transaction: 0,
    calculate: [],
    create: [],
    findOne: [],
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

  const cartPricingService = {
    async calculate(products, options) {
      calls.calculate.push({ products, options });

      if (pricingError) {
        throw pricingError;
      }

      return pricing;
    },
  };

  const checkoutModel = {
    async create(data, options) {
      calls.create.push({ data, options });

      if (createError) {
        throw createError;
      }

      return data;
    },

    async findOne(options) {
      calls.findOne.push(options);

      if (findError) {
        throw findError;
      }

      if (
        existingCheckout &&
        Object.entries(options.where).every(
          ([key, value]) => existingCheckout[key] === value,
        )
      ) {
        return existingCheckout;
      }

      return null;
    },
  };

  const service = new CheckoutService({
    checkoutModel,
    cartPricingService,
    database,
  });

  return {
    service,
    calls,
    transaction,
  };
}

function isAppError(statusCode) {
  return (error) =>
    error instanceof AppError && error.statusCode === statusCode;
}

test("01 - Checkout valido e registrado corretamente", async () => {
  const { service, calls } = createService();

  const checkout = await service.create({
    idempotencyKey: IDEMPOTENCY_KEY,
    userId: USER_ID,
    products: PRODUCTS,
  });

  assert.match(
    checkout.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );

  assert.equal(checkout.user_id, USER_ID);
  assert.equal(checkout.subtotal, 5000);
  assert.equal(checkout.delivery_fee, 500);
  assert.equal(checkout.amount, 5500);
  assert.equal(checkout.currency, "brl");
  assert.equal(checkout.status, "pending");
  assert.equal(checkout.payment_intent_id, null);

  assert.deepEqual(checkout.products, createPricing().products);

  assert.equal(calls.create.length, 1);
});

test("02 - Usuario invalido impede a criacao", async () => {
  const { service, calls } = createService();

  for (const userId of [null, undefined, "", "invalido", 123]) {
    await assert.rejects(
      service.create({
        idempotencyKey: IDEMPOTENCY_KEY,
        userId,
        products: PRODUCTS,
      }),
      isAppError(400),
    );
  }

  assert.equal(calls.transaction, 0);
  assert.equal(calls.calculate.length, 0);
  assert.equal(calls.create.length, 0);
});

test("03 - Carrinho vazio e rejeitado", async () => {
  const { service, calls } = createService({
    pricing: createPricing({ products: [] }),
  });

  await assert.rejects(
    service.create({
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: USER_ID,
      products: PRODUCTS,
    }),
    isAppError(400),
  );

  assert.equal(calls.create.length, 0);
});

test("04 - Produtos em formato invalido sao rejeitados", async () => {
  const { service, calls } = createService({
    pricing: createPricing({ products: null }),
  });

  await assert.rejects(
    service.create({
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: USER_ID,
      products: PRODUCTS,
    }),
    isAppError(400),
  );

  assert.equal(calls.create.length, 0);
});

const invalidPricingCases = [
  ["05 - Subtotal negativo e rejeitado", { subtotal: -100, total: 400 }],
  [
    "06 - Taxa de entrega negativa e rejeitada",
    { deliveryFee: -500, total: 4500 },
  ],
  ["07 - Subtotal fracionado e rejeitado", { subtotal: 5000.5, total: 5500.5 }],
  [
    "08 - Taxa de entrega fracionada e rejeitada",
    { deliveryFee: 500.5, total: 5500.5 },
  ],
  ["09 - Total fracionado e rejeitado", { total: 5500.5 }],
  ["10 - Total divergente e rejeitado", { total: 100 }],
  [
    "11 - Total abaixo do limite e rejeitado",
    { subtotal: 0, deliveryFee: 49, total: 49 },
  ],
  [
    "12 - Total acima do limite e rejeitado",
    {
      subtotal: 99999500,
      deliveryFee: 500,
      total: 100000000,
    },
  ],
  ["13 - Moeda diferente de BRL e rejeitada", { currency: "usd" }],
  ["14 - Valores numericos invalidos sao rejeitados", { subtotal: NaN }],
  ["15 - Valores em formato de texto sao rejeitados", { total: "5500" }],
];

for (const [name, overrides] of invalidPricingCases) {
  test(name, async () => {
    const { service, calls } = createService({
      pricing: createPricing(overrides),
    });

    await assert.rejects(
      service.create({
        idempotencyKey: IDEMPOTENCY_KEY,
        userId: USER_ID,
        products: PRODUCTS,
      }),
      isAppError(400),
    );

    assert.equal(calls.create.length, 0);
  });
}

test("16 - Limites monetarios configurados sao aceitos", async () => {
  for (const total of [50, 99999999]) {
    const { service } = createService({
      pricing: createPricing({
        subtotal: total,
        deliveryFee: 0,
        total,
      }),
    });

    const checkout = await service.create({
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: USER_ID,
      products: PRODUCTS,
    });

    assert.equal(checkout.amount, total);
  }
});

test("17 - Calculo e persistencia compartilham a transacao", async () => {
  const { service, calls, transaction } = createService();

  await service.create({
    idempotencyKey: IDEMPOTENCY_KEY,
    userId: USER_ID,
    products: PRODUCTS,
  });

  assert.equal(calls.transaction, 1);
  assert.equal(calls.calculate.length, 1);
  assert.equal(calls.create.length, 1);

  assert.equal(calls.calculate[0].options.transaction, transaction);

  assert.equal(calls.create[0].options.transaction, transaction);

  assert.deepEqual(calls.calculate[0].products, PRODUCTS);
});

test("18 - Falha no calculo impede a persistencia", async () => {
  const originalError = new Error("Falha no calculo");

  const { service, calls } = createService({
    pricingError: originalError,
  });

  await assert.rejects(
    service.create({
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: USER_ID,
      products: PRODUCTS,
    }),
    (error) => error === originalError,
  );

  assert.equal(calls.create.length, 0);
});

test("19 - Falha na persistencia preserva o erro original", async () => {
  const originalError = new Error("Falha na persistencia");

  const { service, calls } = createService({
    createError: originalError,
  });

  await assert.rejects(
    service.create({
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: USER_ID,
      products: PRODUCTS,
    }),
    (error) => error === originalError,
  );

  assert.equal(calls.create.length, 1);
});

test("20 - Falha ao iniciar transacao impede operacoes", async () => {
  const originalError = new Error("Falha na transacao");

  const { service, calls } = createService({
    transactionError: originalError,
  });

  await assert.rejects(
    service.create({
      idempotencyKey: IDEMPOTENCY_KEY,
      userId: USER_ID,
      products: PRODUCTS,
    }),
    (error) => error === originalError,
  );

  assert.equal(calls.calculate.length, 0);
  assert.equal(calls.create.length, 0);
});

test("21 - Criacoes independentes geram UUIDs diferentes", async () => {
  const { service } = createService();

  const first = await service.create({
    idempotencyKey: IDEMPOTENCY_KEY,
    userId: USER_ID,
    products: PRODUCTS,
  });

  const second = await service.create({
    idempotencyKey: IDEMPOTENCY_KEY,
    userId: USER_ID,
    products: PRODUCTS,
  });

  assert.notEqual(first.id, second.id);
});

test("22 - Valores enviados pelo cliente nao substituem o calculo", async () => {
  const { service } = createService();

  const checkout = await service.create({
    idempotencyKey: IDEMPOTENCY_KEY,
    userId: USER_ID,
    products: PRODUCTS,
    amount: 1,
    subtotal: 1,
    delivery_fee: 0,
    currency: "usd",
    status: "completed",
    payment_intent_id: "pi_ficticio",
  });

  assert.equal(checkout.amount, 5500);
  assert.equal(checkout.subtotal, 5000);
  assert.equal(checkout.delivery_fee, 500);
  assert.equal(checkout.currency, "brl");
  assert.equal(checkout.status, "pending");
  assert.equal(checkout.payment_intent_id, null);
});

test("23 - Proprietario pode consultar seu checkout", async () => {
  const existingCheckout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    amount: 5500,
    status: "pending",
  };

  const { service, calls } = createService({
    existingCheckout,
  });

  const checkout = await service.findOwnedCheckout({
    checkoutId: CHECKOUT_ID,
    userId: USER_ID,
  });

  assert.equal(checkout, existingCheckout);

  assert.deepEqual(calls.findOne[0], {
    where: {
      id: CHECKOUT_ID,
      user_id: USER_ID,
    },
  });
});

test("24 - Checkout de outro usuario nao e retornado", async () => {
  const { service } = createService({
    existingCheckout: {
      id: CHECKOUT_ID,
      user_id: OTHER_USER_ID,
    },
  });

  await assert.rejects(
    service.findOwnedCheckout({
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    }),
    isAppError(404),
  );
});

test("25 - Checkout inexistente retorna 404", async () => {
  const { service } = createService();

  await assert.rejects(
    service.findOwnedCheckout({
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    }),
    isAppError(404),
  );
});

test("26 - Identificador de checkout invalido impede consulta", async () => {
  const { service, calls } = createService();

  await assert.rejects(
    service.findOwnedCheckout({
      checkoutId: "invalido",
      userId: USER_ID,
    }),
    isAppError(400),
  );

  assert.equal(calls.findOne.length, 0);
});

test("27 - Identificador de usuario invalido impede consulta", async () => {
  const { service, calls } = createService();

  await assert.rejects(
    service.findOwnedCheckout({
      checkoutId: CHECKOUT_ID,
      userId: "invalido",
    }),
    isAppError(400),
  );

  assert.equal(calls.findOne.length, 0);
});

test("28 - Falha na consulta preserva o erro original", async () => {
  const originalError = new Error("Falha na consulta");

  const { service } = createService({
    findError: originalError,
  });

  await assert.rejects(
    service.findOwnedCheckout({
      checkoutId: CHECKOUT_ID,
      userId: USER_ID,
    }),
    (error) => error === originalError,
  );
});

test("29 - Chave de idempotencia ausente ou invalida", async () => {
  const { service, calls } = createService();

  for (const key of [undefined, null, "", "invalida", 123]) {
    await assert.rejects(
      service.create({
        userId: USER_ID,
        products: PRODUCTS,
        idempotencyKey: key,
      }),
      isAppError(400),
    );
  }

  assert.equal(calls.transaction, 0);
  assert.equal(calls.create.length, 0);
});

test("30 - Fingerprint independe da ordem dos produtos", () => {
  const { service } = createService();

  const first = service.createCartFingerprint([
    { id: 1, quantity: 2 },
    { id: 2, quantity: 3 },
  ]);

  const second = service.createCartFingerprint([
    { id: 2, quantity: 3 },
    { id: 1, quantity: 2 },
  ]);

  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
});

test("31 - Alteracao de quantidade modifica o fingerprint", () => {
  const { service } = createService();

  const first = service.createCartFingerprint([{ id: 1, quantity: 2 }]);

  const second = service.createCartFingerprint([{ id: 1, quantity: 3 }]);

  assert.notEqual(first, second);
});

test("32 - Chave de idempotencia e normalizada", async () => {
  const { service, calls } = createService();

  await service.create({
    userId: USER_ID,
    products: PRODUCTS,
    idempotencyKey: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  });

  assert.equal(
    calls.create[0].data.idempotency_key,
    "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  );
});

test("33 - Mesmo fingerprint retorna checkout existente", () => {
  const { service } = createService();

  const fingerprint = service.createCartFingerprint(PRODUCTS);

  const checkout = {
    id: CHECKOUT_ID,
    cart_fingerprint: fingerprint,
  };

  assert.equal(
    service.validateExistingCheckout(checkout, fingerprint),
    checkout,
  );
});

test("34 - Carrinho diferente com mesma chave retorna 409", () => {
  const { service } = createService();

  const checkout = {
    id: CHECKOUT_ID,
    cart_fingerprint: service.createCartFingerprint(PRODUCTS),
  };

  const differentFingerprint = service.createCartFingerprint([
    { id: 1, quantity: 5 },
  ]);

  assert.throws(
    () => service.validateExistingCheckout(checkout, differentFingerprint),
    isAppError(409),
  );
});

test("35 - Requisicao repetida reutiliza checkout existente", async () => {
  const initial = createService();

  const existingCheckout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    idempotency_key: IDEMPOTENCY_KEY,
    cart_fingerprint:
      initial.service.createCartFingerprint(PRODUCTS),
    amount: 5500,
    status: "pending",
  };

  const { service, calls } = createService({
    existingCheckout,
  });

  const checkout = await service.create({
    userId: USER_ID,
    products: PRODUCTS,
    idempotencyKey: IDEMPOTENCY_KEY,
  });

  assert.equal(checkout, existingCheckout);
  assert.equal(calls.create.length, 0);
  assert.equal(calls.calculate.length, 0);
});

test("36 - Mesma chave com carrinho diferente retorna 409", async () => {
  const initial = createService();

  const existingCheckout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    idempotency_key: IDEMPOTENCY_KEY,
    cart_fingerprint:
      initial.service.createCartFingerprint(PRODUCTS),
  };

  const { service, calls } = createService({
    existingCheckout,
  });

  await assert.rejects(
    service.create({
      userId: USER_ID,
      products: [{ id: 1, quantity: 5 }],
      idempotencyKey: IDEMPOTENCY_KEY,
    }),
    isAppError(409),
  );

  assert.equal(calls.create.length, 0);
  assert.equal(calls.calculate.length, 0);
});

test("37 - Usuarios diferentes podem utilizar a mesma chave", async () => {
  const initial = createService();

  const existingCheckout = {
    id: CHECKOUT_ID,
    user_id: OTHER_USER_ID,
    idempotency_key: IDEMPOTENCY_KEY,
    cart_fingerprint:
      initial.service.createCartFingerprint(PRODUCTS),
  };

  const { service, calls } = createService({
    existingCheckout,
  });

  const checkout = await service.create({
    userId: USER_ID,
    products: PRODUCTS,
    idempotencyKey: IDEMPOTENCY_KEY,
  });

  assert.notEqual(checkout.id, CHECKOUT_ID);
  assert.equal(checkout.user_id, USER_ID);
  assert.equal(calls.create.length, 1);
});

test("38 - Nova chave permite uma nova compra", async () => {
  const initial = createService();

  const existingCheckout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    idempotency_key: IDEMPOTENCY_KEY,
    cart_fingerprint:
      initial.service.createCartFingerprint(PRODUCTS),
  };

  const { service, calls } = createService({
    existingCheckout,
  });

  const checkout = await service.create({
    userId: USER_ID,
    products: PRODUCTS,
    idempotencyKey: OTHER_IDEMPOTENCY_KEY,
  });

  assert.notEqual(checkout.id, CHECKOUT_ID);
  assert.equal(
    checkout.idempotency_key,
    OTHER_IDEMPOTENCY_KEY,
  );
  assert.equal(calls.create.length, 1);
});

function createConflictService({
  differentCart = false,
  missingCheckout = false,
  constraint = "checkouts_user_idempotency_unique",
} = {}) {
  const { service } = createService();

  const existingCheckout = {
    id: CHECKOUT_ID,
    user_id: USER_ID,
    idempotency_key: IDEMPOTENCY_KEY,
    cart_fingerprint: service.createCartFingerprint(
      differentCart
        ? [{ id: 1, quantity: 5 }]
        : PRODUCTS,
    ),
  };

  const conflictError = Object.assign(
    new Error("Conflito de unicidade simulado"),
    {
      name: "SequelizeUniqueConstraintError",
      original: { constraint },
    },
  );

  const calls = [];

  service.checkoutModel.findOne = async (options) => {
    calls.push(options);

    if (options.transaction || missingCheckout) {
      return null;
    }

    return existingCheckout;
  };

  service.checkoutModel.create = async () => {
    throw conflictError;
  };

  return {
    service,
    existingCheckout,
    conflictError,
    calls,
  };
}

test("39 - Conflito de unicidade recupera checkout existente", async () => {
  const { service, existingCheckout, calls } =
    createConflictService();

  const checkout = await service.create({
    userId: USER_ID,
    products: PRODUCTS,
    idempotencyKey: IDEMPOTENCY_KEY,
  });

  assert.equal(checkout, existingCheckout);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].transaction);
  assert.equal(calls[1].transaction, undefined);

  assert.deepEqual(calls[1].where, {
    user_id: USER_ID,
    idempotency_key: IDEMPOTENCY_KEY,
  });
});

test("40 - Conflito com carrinho diferente retorna 409", async () => {
  const { service } = createConflictService({
    differentCart: true,
  });

  await assert.rejects(
    service.create({
      userId: USER_ID,
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    }),
    isAppError(409),
  );
});

test("41 - Checkout nao localizado preserva erro original", async () => {
  const { service, conflictError } =
    createConflictService({
      missingCheckout: true,
    });

  await assert.rejects(
    service.create({
      userId: USER_ID,
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    }),
    (error) => error === conflictError,
  );
});

test("42 - Outra constraint nao aciona recuperacao", async () => {
  const { service, conflictError, calls } =
    createConflictService({
      constraint: "checkouts_pkey",
    });

  await assert.rejects(
    service.create({
      userId: USER_ID,
      products: PRODUCTS,
      idempotencyKey: IDEMPOTENCY_KEY,
    }),
    (error) => error === conflictError,
  );

  assert.equal(calls.length, 1);
});