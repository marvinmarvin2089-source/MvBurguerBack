import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Sequelize from "sequelize";
import Stripe from "stripe";

import User from "../../src/app/models/User.js";
import Checkout from "../../src/app/models/Checkout.js";
import Order from "../../src/app/models/Order.js";

import CheckoutService from "../../src/app/services/CheckoutService.js";
import OrderFinalizationService from "../../src/app/services/OrderFinalizationService.js";
import StripeWebhookService from "../../src/app/services/StripeWebhookService.js";

let database;

before(async () => {
  assert.equal(process.env.NODE_ENV, "test", "Ambiente de testes obrigatorio.");

  const { default: config } =
    await import("../../src/config/database.test.cjs");

  assert.equal(config.test.host, "127.0.0.1");
  assert.equal(config.test.port, (process.env.MV_BURGUER_TEST_PORT === '55432' ? 55432 : 5432));
  assert.equal(config.test.database, "mv_burguer_test");
  assert.equal(config.test.username, "mv_burguer_test");

  database = new Sequelize(config.test);

  await database.authenticate();

  const [rows] = await database.query(`
    SELECT
      current_database() AS banco,
      current_user AS usuario,
      host(inet_server_addr()) AS servidor,
      inet_server_port() AS porta
  `);

  assert.equal(rows[0].banco, "mv_burguer_test");
  assert.equal(rows[0].usuario, "mv_burguer_test");
  assert.equal(rows[0].servidor, "127.0.0.1");
  assert.equal(rows[0].porta, (process.env.MV_BURGUER_TEST_PORT === '55432' ? 55432 : 5432));

  User.init(database);
  Checkout.init(database);
  Order.init(database);

  Checkout.associate(database.models);
});

after(async () => {
  if (database) {
    await database.close();
  }
});

test("01 - Ambiente PostgreSQL de testes isolado", async () => {
  assert.ok(database);
  assert.equal(User.sequelize, database);
  assert.equal(Checkout.sequelize, database);
  assert.equal(Order.sequelize, database);
});

test("02 - Finalizacoes simultaneas geram apenas um pedido", async () => {
  const userId = randomUUID();
  const checkoutId = randomUUID();
  const paymentIntentId = `pi_test_${randomUUID().replaceAll("-", "")}`;

  const products = [
    {
      id: 1,
      name: "Hamburguer de teste",
      price: 2500,
      quantity: 2,
      category: "Teste",
      url: null,
    },
  ];

  try {
    await User.create({
      id: userId,
      name: "Cliente de teste",
      email: `${userId}@example.test`,
      password_hash: "hash-ficticio",
      admin: false,
    });

    await Checkout.create({
      id: checkoutId,
      user_id: userId,
      idempotency_key: randomUUID(),
      cart_fingerprint: "a".repeat(64),
      products,
      subtotal: 5000,
      delivery_fee: 500,
      amount: 5500,
      currency: "brl",
      payment_intent_id: paymentIntentId,
      status: "payment_created",
    });

    const checkoutService = new CheckoutService({
      checkoutModel: Checkout,
      cartPricingService: null,
      database,
    });

    let verificationCount = 0;
    let releaseBarrier;

    const barrier = new Promise((resolve) => {
      releaseBarrier = resolve;
    });

    const simultaneousRequests = 10;

    const paymentService = {
      async verifyPayment() {
        verificationCount++;

        if (verificationCount === simultaneousRequests) {
          releaseBarrier();
        }

        let timeoutId;

        try {
          await Promise.race([
            barrier,
            new Promise((_, reject) => {
              timeoutId = setTimeout(() => {
                reject(
                  new Error(
                    "Tempo limite da barreira de concorrencia excedido.",
                  ),
                );
              }, 10000);
            }),
          ]);
        } finally {
          clearTimeout(timeoutId);
        }

        return {
          paymentIntentId,
          amount: 5500,
          currency: "brl",
        };
      },
    };

    const service = new OrderFinalizationService({
      checkoutService,
      checkoutModel: Checkout,
      orderModel: Order,
      userModel: User,
      paymentService,
      database,
    });

    const results = await Promise.allSettled(
      Array.from({ length: simultaneousRequests }, () =>
        service.finalize({
          checkoutId,
          userId,
          expectedPaymentIntentId: paymentIntentId,
        }),
      ),
    );

    assert.equal(verificationCount, simultaneousRequests);

    for (const result of results) {
      assert.equal(result.status, "fulfilled", result.reason?.message);
    }

    const orderIds = new Set(results.map((result) => result.value.id));

    assert.equal(orderIds.size, 1);

    const orderCount = await Order.count({
      where: {
        payment_intent_id: paymentIntentId,
      },
    });

    assert.equal(orderCount, 1);

    const checkout = await Checkout.findByPk(checkoutId);

    assert.equal(checkout.status, "completed");

    const order = await Order.findOne({
      where: {
        payment_intent_id: paymentIntentId,
      },
    });

    assert.equal(order.user.id, userId);
    assert.equal(order.payment_status, "Aprovado");
    assert.equal(order.status, "Pedido recebido");
    assert.deepEqual(order.products, products);

    console.log("OK - 10 finalizacoes simultaneas");
    console.log("OK - Apenas um pedido criado");
    console.log("OK - Checkout concluido");
    console.log("OK - Nenhum pedido duplicado");
  } finally {
    await Order.destroy({
      where: {
        payment_intent_id: paymentIntentId,
      },
    });

    await Checkout.destroy({
      where: {
        id: checkoutId,
      },
    });

    await User.destroy({
      where: {
        id: userId,
      },
    });
  }
});

test("03 - Cliente e webhooks simultaneos geram apenas um pedido", async () => {
  const userId = randomUUID();
  const checkoutId = randomUUID();
  const paymentIntentId = `pi_test_${randomUUID().replaceAll("-", "")}`;

  const stripe = new Stripe("sk_test_local_fake_key");
  const webhookSecret = "whsec_local_concurrency_test_secret";

  const products = [
    {
      id: 1,
      name: "Hamburguer de teste",
      price: 2500,
      quantity: 2,
      category: "Teste",
      url: null,
    },
  ];

  try {
    await User.create({
      id: userId,
      name: "Cliente de teste",
      email: `${userId}@example.test`,
      password_hash: "hash-ficticio",
      admin: false,
    });

    await Checkout.create({
      id: checkoutId,
      user_id: userId,
      idempotency_key: randomUUID(),
      cart_fingerprint: "b".repeat(64),
      products,
      subtotal: 5000,
      delivery_fee: 500,
      amount: 5500,
      currency: "brl",
      payment_intent_id: paymentIntentId,
      status: "payment_created",
    });

    const checkoutService = new CheckoutService({
      checkoutModel: Checkout,
      cartPricingService: null,
      database,
    });

    const simultaneousRequests = 10;

    let verificationCount = 0;
    let releaseBarrier;

    const barrier = new Promise((resolve) => {
      releaseBarrier = resolve;
    });

    const paymentService = {
      async verifyPayment(id, context) {
        assert.equal(id, paymentIntentId);
        assert.equal(context.checkoutId, checkoutId);
        assert.equal(context.userId, userId);
        assert.equal(context.amount, 5500);

        verificationCount++;

        if (verificationCount === simultaneousRequests) {
          releaseBarrier();
        }

        let timeoutId;

        try {
          await Promise.race([
            barrier,
            new Promise((_, reject) => {
              timeoutId = setTimeout(() => {
                reject(
                  new Error("Tempo limite da barreira excedido."),
                );
              }, 10000);
            }),
          ]);
        } finally {
          clearTimeout(timeoutId);
        }

        return {
          paymentIntentId,
          amount: 5500,
          currency: "brl",
        };
      },
    };

    const orderFinalizationService = new OrderFinalizationService({
      checkoutService,
      checkoutModel: Checkout,
      orderModel: Order,
      userModel: User,
      paymentService,
      database,
    });

    const stripeWebhookService = new StripeWebhookService({
      stripe,
      webhookSecret,
      orderFinalizationService,
    });

    const event = {
      id: `evt_test_${randomUUID().replaceAll("-", "")}`,
      object: "event",
      type: "payment_intent.succeeded",
      livemode: false,

      data: {
        object: {
          id: paymentIntentId,
          object: "payment_intent",
          status: "succeeded",
          amount: 5500,
          amount_received: 5500,
          currency: "brl",

          metadata: {
            checkoutId,
            userId,
          },
        },
      },
    };

    const payload = JSON.stringify(event);

    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: webhookSecret,
      timestamp: Math.floor(Date.now() / 1000),
    });

    const clientRequests = Array.from(
      { length: 5 },
      () =>
        orderFinalizationService.finalize({
          checkoutId,
          userId,
          expectedPaymentIntentId: paymentIntentId,
        }),
    );

    const webhookRequests = Array.from(
      { length: 5 },
      () =>
        stripeWebhookService.process({
          rawBody: Buffer.from(payload),
          signature,
        }),
    );

    const results = await Promise.allSettled([
      ...clientRequests,
      ...webhookRequests,
    ]);

    assert.equal(verificationCount, simultaneousRequests);

    for (const result of results) {
      assert.equal(
        result.status,
        "fulfilled",
        result.reason?.message,
      );
    }

    const clientResults = results.slice(0, 5);
    const webhookResults = results.slice(5);

    const orderIds = new Set(
      clientResults.map((result) => result.value.id),
    );

    assert.equal(orderIds.size, 1);

    for (const result of webhookResults) {
      assert.deepEqual(result.value, {
        received: true,
        processed: true,
      });
    }

    const orderCount = await Order.count({
      where: {
        payment_intent_id: paymentIntentId,
      },
    });

    assert.equal(orderCount, 1);

    const checkout = await Checkout.findByPk(checkoutId);

    assert.equal(checkout.status, "completed");

    const order = await Order.findOne({
      where: {
        payment_intent_id: paymentIntentId,
      },
    });

    assert.equal(order.id, clientResults[0].value.id);
    assert.equal(order.user.id, userId);
    assert.equal(order.payment_status, "Aprovado");
    assert.equal(order.status, "Pedido recebido");
    assert.deepEqual(order.products, products);

    console.log("OK - 5 finalizacoes pelo cliente");
    console.log("OK - 5 webhooks assinados simultaneos");
    console.log("OK - Reenvios do mesmo evento processados");
    console.log("OK - Apenas um pedido criado");
    console.log("OK - Nenhum pedido duplicado");
  } finally {
    await Order.destroy({
      where: {
        payment_intent_id: paymentIntentId,
      },
    });

    await Checkout.destroy({
      where: {
        id: checkoutId,
      },
    });

    await User.destroy({
      where: {
        id: userId,
      },
    });
  }
});
