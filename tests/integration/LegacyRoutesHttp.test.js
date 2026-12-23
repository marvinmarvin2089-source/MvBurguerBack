import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import jwt from "jsonwebtoken";

// Configurações fictícias, exclusivas deste processo de teste
Object.assign(process.env, {
  DB_HOST: "127.0.0.1",
  DB_PORT: "1",
  DB_USER: "test",
  DB_PASSWORD: "test",
  DB_NAME: "mv_burguer_test",
  JWT_SECRET: "legacy-routes-local-test-secret",
  STRIPE_SECRET_KEY: "sk_test_fake_local_key",
  STRIPE_WEBHOOK_SECRET: "whsec_fake_local_secret",
  AWS_ENDPOINT_URL_S3: "http://127.0.0.1:1",
  AWS_ACCESS_KEY_ID: "fake-test-key",
  AWS_SECRET_ACCESS_KEY: "fake-test-secret",
  AWS_REGION: "us-east-2",
  NEON_STORAGE_BUCKET: "test-bucket",
});

const { default: app } = await import("../../src/app.js");

const { default: database } = await import("../../src/database/index.js");

const { default: authConfig } = await import("../../src/config/auth.js");

const { default: User } = await import("../../src/app/models/User.js");

const { default: Product } = await import("../../src/app/models/Product.js");

const { default: Category } = await import("../../src/app/models/Category.js");

const { default: Order } = await import("../../src/app/models/Order.js");

const { storageClient } = await import("../../src/config/storage.js");

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const CLIENT_ID = "22222222-2222-4222-8222-222222222222";

const TEST_SECRET = "legacy-routes-local-test-secret";

let server;
let baseUrl;
let blockedOperations = 0;

function blockOperation() {
  blockedOperations += 1;

  throw new Error("Operacao externa proibida durante o teste.");
}

function createToken(userId) {
  return jwt.sign({ id: userId }, TEST_SECRET, {
    algorithm: "HS256",
    expiresIn: "1h",
  });
}

before(async () => {
  authConfig.secret = TEST_SECRET;

  // Bloqueios contra operações reais
  mock.method(database.connection, "query", blockOperation);

  mock.method(database.connection, "transaction", blockOperation);

  mock.method(storageClient, "send", blockOperation);

  mock.method(Product, "destroy", blockOperation);
  mock.method(Category, "destroy", blockOperation);
  mock.method(Order, "create", blockOperation);

  // Catálogo fictício para testes de acesso público
  mock.method(Product, "findAll", async () => [
    {
      id: 1,
      name: "Hamburguer Teste",
      price: 2500,
      category_id: 1,
      offer: true,
      category: {
        id: 1,
        name: "Lanches",
      },
    },
  ]);

  mock.method(Category, "findAll", async () => [
    {
      id: 1,
      name: "Lanches",
    },
  ]);

  // Usuários fictícios
  mock.method(User, "findByPk", async (id) => {
    if (id === ADMIN_ID) {
      return {
        id: ADMIN_ID,
        name: "Administrador Teste",
        admin: true,
      };
    }

    if (id === CLIENT_ID) {
      return {
        id: CLIENT_ID,
        name: "Cliente Teste",
        admin: false,
      };
    }

    return null;
  });

  // Servidor temporário, acessível somente localmente
  server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }
  } finally {
    mock.restoreAll();

    await database.connection.close();

    storageClient.destroy();
  }
});

async function request(path, { method = "GET", token, body } = {}) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }

  return {
    status: response.status,
    body: data,
  };
}

test("01 - Administrador nao pode excluir todos os produtos", async () => {
  const result = await request("/products", {
    method: "DELETE",
    token: createToken(ADMIN_ID),
  });

  assert.equal(result.status, 404);
});

test("02 - Administrador nao pode excluir todas as categorias", async () => {
  const result = await request("/categories", {
    method: "DELETE",
    token: createToken(ADMIN_ID),
  });

  assert.equal(result.status, 404);
});

test("03 - Cliente nao pode excluir todos os produtos", async () => {
  const result = await request("/products", {
    method: "DELETE",
    token: createToken(CLIENT_ID),
  });

  assert.equal(result.status, 404);
});

test("04 - Cliente nao pode excluir todas as categorias", async () => {
  const result = await request("/categories", {
    method: "DELETE",
    token: createToken(CLIENT_ID),
  });

  assert.equal(result.status, 404);
});

test("05 - Exclusao de produtos sem token retorna 401", async () => {
  const result = await request("/products", {
    method: "DELETE",
  });

  assert.equal(result.status, 401);
});

test("06 - Exclusao de categorias sem token retorna 401", async () => {
  const result = await request("/categories", {
    method: "DELETE",
  });

  assert.equal(result.status, 401);
});

test("07 - Cliente nao pode criar pedido pela rota antiga", async () => {
  const result = await request("/orders", {
    method: "POST",
    token: createToken(CLIENT_ID),
    body: {
      products: [{ id: 1, quantity: 2 }],
    },
  });

  assert.equal(result.status, 503);
});

test("08 - Administrador nao pode criar pedido pela rota antiga", async () => {
  const result = await request("/orders", {
    method: "POST",
    token: createToken(ADMIN_ID),
    body: {
      products: [{ id: 1, quantity: 2 }],
    },
  });

  assert.equal(result.status, 503);
});

test("09 - Criacao antiga de pedido sem token retorna 401", async () => {
  const result = await request("/orders", {
    method: "POST",
    body: {
      products: [{ id: 1, quantity: 2 }],
    },
  });

  assert.equal(result.status, 401);
});

test("10 - Dados manipulados nao desbloqueiam a rota antiga", async () => {
  const result = await request("/orders", {
    method: "POST",
    token: createToken(CLIENT_ID),
    body: {
      userId: ADMIN_ID,
      admin: true,
      payment_status: "Pago",
      status: "Pagamento aprovado",
      paymentIntentId: "pi_fake_test",
      products: [{ id: 1, quantity: 2, price: 1 }],
    },
  });

  assert.equal(result.status, 503);
});

test("Catalogo - Visitante pode consultar produtos", async () => {
  const result = await request("/products");

  assert.equal(result.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].name, "Hamburguer Teste");
});

test("Catalogo - Visitante pode consultar categorias", async () => {
  const result = await request("/categories");

  assert.equal(result.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].name, "Lanches");
});

test("Catalogo - Cliente pode consultar produtos", async () => {
  const result = await request("/products", {
    token: createToken(CLIENT_ID),
  });

  assert.equal(result.status, 200);
});

test("Catalogo - Cliente pode consultar categorias", async () => {
  const result = await request("/categories", {
    token: createToken(CLIENT_ID),
  });

  assert.equal(result.status, 200);
});

for (const resource of ["products", "categories"]) {
  for (const method of ["POST", "PUT"]) {
    const path = method === "PUT" ? `/${resource}/1` : `/${resource}`;

    test(`Seguranca - Visitante ${method} ${path} retorna 401`, async () => {
      const result = await request(path, { method });

      assert.equal(result.status, 401);
    });

    test(`Seguranca - Cliente ${method} ${path} retorna 403`, async () => {
      const result = await request(path, {
        method,
        token: createToken(CLIENT_ID),
      });

      assert.equal(result.status, 403);
    });
  }
}

test("Seguranca - Pedidos sem token retornam 401", async () => {
  const result = await request("/orders");

  assert.equal(result.status, 401);
});

test("Seguranca - Checkout sem token retorna 401", async () => {
  const result = await request("/checkouts", {
    method: "POST",
  });

  assert.equal(result.status, 401);
});

test("11 - Nenhuma operacao externa bloqueada foi acionada", () => {
  assert.equal(blockedOperations, 0);

  assert.equal(Product.destroy.mock.callCount(), 0);
  assert.equal(Category.destroy.mock.callCount(), 0);
  assert.equal(Order.create.mock.callCount(), 0);

  assert.equal(database.connection.query.mock.callCount(), 0);

  assert.equal(database.connection.transaction.mock.callCount(), 0);

  assert.equal(storageClient.send.mock.callCount(), 0);
});

for (const path of ["/stripe/webhook", "/webhooks/stripe"]) {
  test(`Webhook sem assinatura rejeitado antes do JWT em ${path}`, async () => {
    const response = await request(path, { method: "POST", body: {} });
    assert.equal(response.status, 400);
  });
}
