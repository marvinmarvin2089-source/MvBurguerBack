import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import ProductController from '../../src/app/controllers/ProductController.js';
import Product from '../../src/app/models/Product.js';
import Category from '../../src/app/models/Category.js';
import AppError from '../../src/app/errors/AppError.js';
import ImagePersistenceService from '../../src/app/services/ImagePersistenceService.js';

import database from '../../src/database/index.js';
import { storageClient } from '../../src/config/storage.js';

function createResponse() {
  return {
    statusCode: null,
    body: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(body) {
      this.body = body;
      return this;
    },
  };
}

function hasStatus(statusCode) {
  return (error) =>
    error instanceof AppError &&
    error.statusCode === statusCode;
}

function blockExternalOperations(t) {
  const forbidden = async () => {
    throw new Error('Operacao externa proibida neste teste');
  };

  t.mock.method(database.connection, 'query', forbidden);
  t.mock.method(database.connection, 'transaction', forbidden);
  t.mock.method(storageClient, 'send', forbidden);
}

function createRequest(overrides = {}) {
  return {
    body: {
      name: 'Hamburguer teste',
      price: '2990',
      category_id: '1',
      offer: 'true',
      ...overrides,
    },
    file: {},
  };
}

function mockPersistence(t, filename) {
  const transaction = {};

  t.mock.method(
    ImagePersistenceService.prototype,
    'persist',
    async (file, save) => {
      return save(
        file ? filename : undefined,
        transaction,
      );
    },
  );

  return transaction;
}

test('01 - Nomes invalidos impedem cadastro', async (t) => {
  blockExternalOperations(t);

  for (const name of [undefined, '', '   ', 'a'.repeat(256)]) {
    await assert.rejects(
      ProductController.store(
        createRequest({ name }),
        createResponse(),
      ),
      { name: 'ValidationError' },
    );
  }
});

test('02 - Precos invalidos impedem cadastro', async (t) => {
  blockExternalOperations(t);

  const invalidPrices = [
    undefined,
    '',
    'abc',
    '-100',
    '29.90',
    '2147483648',
  ];

  for (const price of invalidPrices) {
    await assert.rejects(
      ProductController.store(
        createRequest({ price }),
        createResponse(),
      ),
      { name: 'ValidationError' },
    );
  }
});

test('03 - Identificadores de categoria invalidos', async (t) => {
  blockExternalOperations(t);

  const invalidIds = [
    undefined,
    'abc',
    '0',
    '-1',
    '1.5',
    '2147483648',
  ];

  for (const category_id of invalidIds) {
    await assert.rejects(
      ProductController.store(
        createRequest({ category_id }),
        createResponse(),
      ),
      { name: 'ValidationError' },
    );
  }
});

test('04 - Cadastro sem imagem retorna 400', async (t) => {
  blockExternalOperations(t);

  const request = createRequest();
  delete request.file;

  await assert.rejects(
    ProductController.store(request, createResponse()),
    hasStatus(400),
  );
});

test('05 - Categoria inexistente retorna 400', async (t) => {
  blockExternalOperations(t);

  t.mock.method(Category, 'findByPk', async () => null);

  await assert.rejects(
    ProductController.store(
      createRequest(),
      createResponse(),
    ),
    hasStatus(400),
  );
});

test('06 - Cadastro normaliza dados e retorna 201', async (t) => {
  blockExternalOperations(t);

  const filename = 'imagem-teste.png';
  const transaction = mockPersistence(t, filename);

  t.mock.method(Category, 'findByPk', async (id) => {
    assert.equal(id, 1);
    return { id: 1 };
  });

  t.mock.method(Product, 'create', async (data, options) => {
    assert.equal(data.name, 'Hamburguer teste');
    assert.equal(data.price, 2990);
    assert.equal(data.category_id, 1);
    assert.equal(data.offer, true);
    assert.equal(data.path, filename);
    assert.equal(options.transaction, transaction);
    assert.ok(!Object.hasOwn(data, 'campo_extra'));

    return { id: 1, ...data };
  });

  const response = createResponse();

  await ProductController.store(
    createRequest({
      name: '  Hamburguer teste  ',
      campo_extra: 'ignorar',
    }),
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.price, 2990);
  assert.equal(response.body.offer, true);
});

test('07 - Cadastro sem oferta utiliza false', async (t) => {
  blockExternalOperations(t);

  mockPersistence(t, 'imagem-teste.png');

  t.mock.method(Category, 'findByPk', async () => ({
    id: 1,
  }));

  t.mock.method(Product, 'create', async (data) => {
    assert.equal(data.offer, false);
    return { id: 1, ...data };
  });

  const response = createResponse();

  await ProductController.store(
    createRequest({ offer: undefined }),
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.offer, false);
});

test('08 - IDs de produto invalidos retornam 400', async (t) => {
  blockExternalOperations(t);

  const invalidIds = [
    'abc',
    '0',
    '-1',
    '1.5',
    '1e3',
    '2147483648',
  ];

  for (const id of invalidIds) {
    await assert.rejects(
      ProductController.update(
        { params: { id }, body: {} },
        createResponse(),
      ),
      hasStatus(400),
    );
  }
});

test('09 - Produto inexistente retorna 404', async (t) => {
  blockExternalOperations(t);

  t.mock.method(Product, 'findByPk', async () => null);

  await assert.rejects(
    ProductController.update(
      {
        params: { id: '1' },
        body: { name: 'Novo nome' },
      },
      createResponse(),
    ),
    hasStatus(404),
  );
});

test('10 - Atualizacao com categoria inexistente retorna 400', async (t) => {
  blockExternalOperations(t);

  t.mock.method(Product, 'findByPk', async () => ({
    id: 1,
  }));

  t.mock.method(Category, 'findByPk', async () => null);

  await assert.rejects(
    ProductController.update(
      {
        params: { id: '1' },
        body: { category_id: '99' },
      },
      createResponse(),
    ),
    hasStatus(400),
  );
});

test('11 - Oferta pode ser desativada corretamente', async (t) => {
  blockExternalOperations(t);

  const transaction = mockPersistence(t);

  t.mock.method(Product, 'findByPk', async () => ({
    id: 1,
    offer: true,

    async update(data, options) {
      assert.equal(data.offer, false);
      assert.equal(options.transaction, transaction);

      return { id: 1, ...data };
    },
  }));

  const response = createResponse();

  await ProductController.update(
    {
      params: { id: '1' },
      body: { offer: 'false' },
    },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.offer, false);
});

test('12 - Atualizacao parcial preserva imagem e oferta', async (t) => {
  blockExternalOperations(t);

  const transaction = mockPersistence(t);

  t.mock.method(Product, 'findByPk', async () => ({
    id: 1,
    path: 'imagem-original.png',
    offer: true,

    async update(data, options) {
      assert.equal(data.price, 0);
      assert.ok(!Object.hasOwn(data, 'path'));
      assert.ok(!Object.hasOwn(data, 'offer'));
      assert.ok(!Object.hasOwn(data, 'category_id'));
      assert.equal(options.transaction, transaction);

      return {
        id: 1,
        path: this.path,
        offer: this.offer,
        ...data,
      };
    },
  }));

  const response = createResponse();

  await ProductController.update(
    {
      params: { id: '1' },
      body: { price: '0' },
    },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.price, 0);
  assert.equal(response.body.path, 'imagem-original.png');
  assert.equal(response.body.offer, true);
});

test('13 - Atualizacao com imagem utiliza novo path', async (t) => {
  blockExternalOperations(t);

  const filename = 'nova-imagem.png';
  const transaction = mockPersistence(t, filename);

  t.mock.method(Product, 'findByPk', async () => ({
    id: 1,
    path: 'imagem-original.png',

    async update(data, options) {
      assert.equal(data.path, filename);
      assert.equal(options.transaction, transaction);

      return { id: 1, ...data };
    },
  }));

  const response = createResponse();

  await ProductController.update(
    {
      params: { id: '1' },
      body: {},
      file: {},
    },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.path, filename);
});

test('14 - Listagem inclui dados da categoria', async (t) => {
  blockExternalOperations(t);

  const products = [
    {
      id: 1,
      name: 'Hamburguer teste',
      price: 2990,
      offer: true,
      category: {
        id: 1,
        name: 'Hamburgueres',
      },
    },
  ];

  t.mock.method(Product, 'findAll', async (options) => {
    assert.equal(options.include.model, Category);
    assert.equal(options.include.as, 'category');
    assert.deepEqual(
      options.include.attributes,
      ['id', 'name'],
    );

    return products;
  });

  const response = createResponse();

  await ProductController.index({}, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, products);
});

test('15 - Falha interna no cadastro nao e mascarada', async (t) => {
  blockExternalOperations(t);

  const originalError = new Error('Falha simulada no banco');

  t.mock.method(Category, 'findByPk', async () => {
    throw originalError;
  });

  await assert.rejects(
    ProductController.store(
      createRequest(),
      createResponse(),
    ),
    (error) => error === originalError,
  );
});

after(async () => {
  await database.connection.close();
  storageClient.destroy();
});
