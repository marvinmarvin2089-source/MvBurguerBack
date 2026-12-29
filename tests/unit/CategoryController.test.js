import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import CategoryController from '../../src/app/controllers/CategoryController.js';
import Category from '../../src/app/models/Category.js';
import Product from '../../src/app/models/Product.js';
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

    send() {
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

test('01 - Nome ausente impede cadastro', async (t) => {
  blockExternalOperations(t);

  await assert.rejects(
    CategoryController.store(
      { body: {} },
      createResponse(),
    ),
    { name: 'ValidationError' },
  );
});

test('02 - Nome contendo apenas espacos e rejeitado', async (t) => {
  blockExternalOperations(t);

  await assert.rejects(
    CategoryController.store(
      { body: { name: '   ' } },
      createResponse(),
    ),
    { name: 'ValidationError' },
  );
});

test('03 - Cadastro sem imagem retorna 400', async (t) => {
  blockExternalOperations(t);

  await assert.rejects(
    CategoryController.store(
      { body: { name: 'Categoria teste' } },
      createResponse(),
    ),
    hasStatus(400),
  );
});

test('04 - Categoria duplicada retorna 409', async (t) => {
  blockExternalOperations(t);

  t.mock.method(Category, 'findOne', async () => ({
    id: 1,
    name: 'Categoria teste',
  }));

  await assert.rejects(
    CategoryController.store(
      {
        body: { name: 'Categoria teste' },
        file: {},
      },
      createResponse(),
    ),
    hasStatus(409),
  );
});

test('05 - Cadastro normaliza nome e retorna 201', async (t) => {
  blockExternalOperations(t);

  const transaction = {};
  const filename = 'imagem-teste.png';

  t.mock.method(Category, 'findOne', async (options) => {
    assert.equal(options.where.name, 'Categoria teste');
    return null;
  });

  t.mock.method(
    ImagePersistenceService.prototype,
    'persist',
    async (file, save) => {
      assert.ok(file);
      return save(filename, transaction);
    },
  );

  t.mock.method(Category, 'create', async (data, options) => {
    assert.equal(data.name, 'Categoria teste');
    assert.equal(data.path, filename);
    assert.equal(options.transaction, transaction);

    return { id: 1, ...data };
  });

  const response = createResponse();

  await CategoryController.store(
    {
      body: { name: '  Categoria teste  ' },
      file: {},
    },
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.name, 'Categoria teste');
});

test('06 - IDs invalidos retornam 400', async (t) => {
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
      CategoryController.update(
        { params: { id }, body: {} },
        createResponse(),
      ),
      hasStatus(400),
    );
  }
});

test('07 - Categoria inexistente retorna 404', async (t) => {
  blockExternalOperations(t);

  t.mock.method(Category, 'findByPk', async () => null);

  await assert.rejects(
    CategoryController.update(
      {
        params: { id: '1' },
        body: { name: 'Novo nome' },
      },
      createResponse(),
    ),
    hasStatus(404),
  );
});

test('08 - Atualizacao com nome duplicado retorna 409', async (t) => {
  blockExternalOperations(t);

  t.mock.method(Category, 'findByPk', async () => ({
    id: 1,
  }));

  t.mock.method(Category, 'findOne', async () => ({
    id: 2,
  }));

  await assert.rejects(
    CategoryController.update(
      {
        params: { id: '1' },
        body: { name: 'Categoria existente' },
      },
      createResponse(),
    ),
    hasStatus(409),
  );
});

test('09 - Atualizacao sem imagem preserva o path', async (t) => {
  blockExternalOperations(t);

  const transaction = {};

  t.mock.method(Category, 'findByPk', async () => ({
    id: 1,
    path: 'imagem-original.png',

    async update(data, options) {
      assert.equal(options.transaction, transaction);
      assert.equal(data.name, 'Novo nome');
      assert.ok(!Object.hasOwn(data, 'path'));

      return {
        id: 1,
        name: data.name,
        path: this.path,
      };
    },
  }));

  t.mock.method(Category, 'findOne', async () => null);

  t.mock.method(
    ImagePersistenceService.prototype,
    'persist',
    async (file, save) => {
      assert.equal(file, undefined);
      return save(undefined, transaction);
    },
  );

  const response = createResponse();

  await CategoryController.update(
    {
      params: { id: '1' },
      body: { name: '  Novo nome  ' },
    },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.path, 'imagem-original.png');
});

test('10 - Categoria com produtos nao pode ser excluida', async (t) => {
  blockExternalOperations(t);

  let destroyCalls = 0;

  t.mock.method(Category, 'findByPk', async () => ({
    id: 1,

    async destroy() {
      destroyCalls++;
    },
  }));

  t.mock.method(Product, 'findOne', async () => ({
    id: 10,
    category_id: 1,
  }));

  await assert.rejects(
    CategoryController.delete(
      { params: { id: '1' } },
      createResponse(),
    ),
    hasStatus(409),
  );

  assert.equal(destroyCalls, 0);
});

test('11 - Listagem de categorias retorna 200', async (t) => {
  blockExternalOperations(t);

  const categories = [
    { id: 1, name: 'Hamburgueres' },
    { id: 2, name: 'Bebidas' },
  ];

  t.mock.method(Category, 'findAll', async () => categories);

  const response = createResponse();

  await CategoryController.index({}, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, categories);
});

test('12 - Falha interna e encaminhada sem ser mascarada', async (t) => {
  blockExternalOperations(t);

  const originalError = new Error('Falha simulada no banco');

  t.mock.method(Category, 'findAll', async () => {
    throw originalError;
  });

  await assert.rejects(
    CategoryController.index({}, createResponse()),
    (error) => error === originalError,
  );
});

after(async () => {
  await database.connection.close();
  storageClient.destroy();
});
