import { test } from "node:test";
import assert from "node:assert/strict";

import CartPricingService from "../../src/app/services/CartPricingService.js";
import AppError from "../../src/app/errors/AppError.js";
import StorageService from "../../src/app/services/StorageService.js";

const IMAGE_FILENAME = "hamburguer.png";

const STORAGE_URL = StorageService.getPublicUrl(IMAGE_FILENAME);

const LEGACY_URL = `http://localhost:3001/products-files/${IMAGE_FILENAME}`;

function createProduct(overrides = {}) {
  return {
    id: 1,
    name: "Hamburguer Teste",
    price: 2500,
    url: STORAGE_URL,
    category: {
      name: "Hamburgueres",
    },
    ...overrides,
  };
}

function createService(products = [], databaseError = null) {
  const calls = [];
  const categoryModel = {};

  const productModel = {
    async findAll(options) {
      calls.push(options);

      if (databaseError) {
        throw databaseError;
      }

      return products;
    },
  };

  const service = new CartPricingService({
    productModel,
    categoryModel,
  });

  return {
    service,
    calls,
    categoryModel,
  };
}

test("01 - Calcula corretamente subtotal e total", async () => {
  const { service } = createService([
    createProduct(),
    createProduct({
      id: 2,
      name: "Refrigerante",
      price: 800,
    }),
  ]);

  const result = await service.calculate([
    { id: 1, quantity: 2 },
    { id: 2, quantity: 1 },
  ]);

  assert.equal(result.subtotal, 5800);
  assert.equal(result.deliveryFee, 500);
  assert.equal(result.total, 6300);
});

test("02 - Utiliza preco do banco e ignora preco do cliente", async () => {
  const { service } = createService([createProduct()]);

  const result = await service.calculate([{ id: 1, quantity: 2, price: 1 }]);

  assert.equal(result.products[0].price, 2500);
  assert.equal(result.subtotal, 5000);
  assert.equal(result.total, 5500);
});

test("03 - Carrinho vazio nao consulta o banco", async () => {
  const { service, calls } = createService();

  await assert.rejects(() => service.calculate([]), AppError);

  assert.equal(calls.length, 0);
});

test("04 - Quantidade invalida nao consulta o banco", async () => {
  const { service, calls } = createService();

  await assert.rejects(
    () => service.calculate([{ id: 1, quantity: -2 }]),
    AppError,
  );

  assert.equal(calls.length, 0);
});

test("05 - Produtos duplicados nao consultam o banco", async () => {
  const { service, calls } = createService();

  await assert.rejects(
    () =>
      service.calculate([
        { id: 1, quantity: 1 },
        { id: 1, quantity: 2 },
      ]),
    AppError,
  );

  assert.equal(calls.length, 0);
});

test("06 - Produto inexistente retorna erro 400", async () => {
  const { service } = createService();

  await assert.rejects(
    () => service.calculate([{ id: 1, quantity: 1 }]),
    (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 400);
      return true;
    },
  );
});

test("07 - Produto ausente em carrinho parcial e rejeitado", async () => {
  const { service } = createService([createProduct()]);

  await assert.rejects(
    () =>
      service.calculate([
        { id: 1, quantity: 1 },
        { id: 2, quantity: 1 },
      ]),
    AppError,
  );
});

test("08 - Consulta utiliza os identificadores corretos", async () => {
  const { service, calls, categoryModel } = createService([
    createProduct(),
    createProduct({ id: 2 }),
  ]);

  await service.calculate([
    { id: 1, quantity: 1 },
    { id: 2, quantity: 1 },
  ]);

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].where.id, [1, 2]);
  assert.equal(calls[0].include.model, categoryModel);
  assert.equal(calls[0].include.as, "category");
});

test("09 - Transacao e encaminhada para consulta", async () => {
  const { service, calls } = createService([createProduct()]);
  const transaction = { id: "transacao-teste" };

  await service.calculate([{ id: 1, quantity: 1 }], { transaction });

  assert.equal(calls[0].transaction, transaction);
});

test("10 - Ordem original do carrinho e preservada", async () => {
  const { service } = createService([
    createProduct({ id: 2 }),
    createProduct({ id: 1 }),
  ]);

  const result = await service.calculate([
    { id: 1, quantity: 1 },
    { id: 2, quantity: 2 },
  ]);

  assert.deepEqual(
    result.products.map((product) => product.id),
    [1, 2],
  );
});

test("11 - Produto sem categoria possui valor alternativo", async () => {
  const { service } = createService([createProduct({ category: null })]);

  const result = await service.calculate([{ id: 1, quantity: 1 }]);

  assert.equal(result.products[0].category, "Sem categoria");
});

test("12 - Precos invalidos no banco sao rejeitados", async () => {
  const invalidPrices = [
    -1,
    1.5,
    "2500",
    null,
    undefined,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ];

  for (const price of invalidPrices) {
    const { service } = createService([createProduct({ price })]);

    await assert.rejects(
      () => service.calculate([{ id: 1, quantity: 1 }]),
      /Preço inválido/,
    );
  }
});

test("13 - Subtotal individual inseguro e rejeitado", async () => {
  const { service } = createService([
    createProduct({ price: Number.MAX_SAFE_INTEGER }),
  ]);

  await assert.rejects(
    () => service.calculate([{ id: 1, quantity: 2 }]),
    /Subtotal do produto inválido/,
  );
});

test("14 - Subtotal acumulado inseguro e rejeitado", async () => {
  const { service } = createService([
    createProduct({ price: Number.MAX_SAFE_INTEGER }),
    createProduct({ id: 2, price: 1 }),
  ]);

  await assert.rejects(
    () =>
      service.calculate([
        { id: 1, quantity: 1 },
        { id: 2, quantity: 1 },
      ]),
    /Subtotal do carrinho inválido/,
  );
});

test("15 - Total inseguro apos taxa de entrega e rejeitado", async () => {
  const { service } = createService([
    createProduct({ price: Number.MAX_SAFE_INTEGER }),
  ]);

  await assert.rejects(
    () => service.calculate([{ id: 1, quantity: 1 }]),
    /Valor total inválido/,
  );
});

test("16 - Falha no banco preserva o erro original", async () => {
  const databaseError = new Error("Falha simulada");
  const { service } = createService([], databaseError);

  await assert.rejects(
    () => service.calculate([{ id: 1, quantity: 1 }]),
    (error) => error === databaseError,
  );
});

test("17 - Moeda utilizada e BRL", async () => {
  const { service } = createService([createProduct()]);

  const result = await service.calculate([{ id: 1, quantity: 1 }]);

  assert.equal(result.currency, "brl");
});

test("18 - Dados do pedido utilizam informacoes do servidor", async () => {
  const product = createProduct();
  const { service } = createService([product]);

  const result = await service.calculate([
    {
      id: 1,
      quantity: 2,
      name: "Nome manipulado",
      price: 1,
      url: "imagem-manipulada",
      category: "Categoria manipulada",
    },
  ]);

  assert.deepEqual(result.products[0], {
    id: 1,
    name: product.name,
    price: product.price,
    url: product.url,
    category: product.category.name,
    quantity: 2,
  });
});

test("19 - Imagem valida do armazenamento e preservada", async () => {
  const { service } = createService([createProduct({ url: STORAGE_URL })]);

  const result = await service.calculate([{ id: 1, quantity: 1 }]);

  assert.equal(result.products[0].url, STORAGE_URL);
});

test("20 - Imagem antiga do localhost e normalizada", async () => {
  const { service } = createService([createProduct({ url: LEGACY_URL })]);

  const result = await service.calculate([{ id: 1, quantity: 1 }]);

  assert.equal(result.products[0].url, STORAGE_URL);
});

test("21 - Imagem antiga do 127.0.0.1 e normalizada", async () => {
  const { service } = createService([
    createProduct({
      url: `http://127.0.0.1:3001/products-files/${IMAGE_FILENAME}`,
    }),
  ]);

  const result = await service.calculate([{ id: 1, quantity: 1 }]);

  assert.equal(result.products[0].url, STORAGE_URL);
});

test("22 - Imagens inseguras nao sao armazenadas no checkout", async () => {
  const invalidUrls = [
    "https://example.invalid/hamburguer.png",
    "javascript:alert(1)",
    "http://localhost:3001/products-files/../secret.png",
    "http://localhost:3001/products-files/arquivo.exe",
    `${STORAGE_URL}?token=123`,
  ];

  for (const url of invalidUrls) {
    const { service } = createService([createProduct({ url })]);

    const result = await service.calculate([{ id: 1, quantity: 1 }]);

    assert.equal(result.products[0].url, null);
  }
});

test("23 - Imagem ausente nao impede uma compra valida", async () => {
  for (const url of [null, undefined, ""]) {
    const { service } = createService([createProduct({ url })]);

    const result = await service.calculate([{ id: 1, quantity: 2 }]);

    assert.equal(result.products[0].url, null);
    assert.equal(result.products[0].quantity, 2);
    assert.equal(result.subtotal, 5000);
    assert.equal(result.deliveryFee, 500);
    assert.equal(result.total, 5500);
  }
});

test("24 - Normalizacao preserva os dados originais e valores", async () => {
  const product = createProduct({
    url: LEGACY_URL,
  });

  const originalProduct = structuredClone(product);

  const { service } = createService([product]);

  const result = await service.calculate([{ id: 1, quantity: 2 }]);

  assert.deepEqual(product, originalProduct);

  assert.deepEqual(result.products[0], {
    id: 1,
    name: product.name,
    price: 2500,
    url: STORAGE_URL,
    category: product.category.name,
    quantity: 2,
  });

  assert.equal(result.subtotal, 5000);
  assert.equal(result.deliveryFee, 500);
  assert.equal(result.total, 5500);
  assert.equal(result.currency, "brl");
});
