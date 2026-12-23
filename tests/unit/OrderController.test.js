import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Sequelize } from 'sequelize';

import Order from '../../src/app/models/Order.js';
import OrderController from '../../src/app/controllers/OrderController.js';
import AppError from '../../src/app/errors/AppError.js';

const sequelize = new Sequelize(
  'mv_burguer_test',
  'test_user',
  'test_password',
  {
    dialect: 'postgres',
    host: '127.0.0.1',
    port: 5432,
    logging: false,
  },
);

// Impede consultas reais durante os testes.
sequelize.query = async () => {
  throw new Error('Consultas reais nao sao permitidas.');
};

sequelize.transaction = async () => {
  throw new Error('Transacoes reais nao sao permitidas.');
};

Order.init(sequelize);

const USER_ID = '11111111-1111-4111-8111-111111111111';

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

function createRequest(overrides = {}) {
  return {
    userId: USER_ID,
    userName: 'Cliente Teste',
    userAdmin: false,
    params: { id: '1' },
    body: { status: 'Em preparação' },
    ...overrides,
  };
}

async function expectError(action, statusCode) {
  await assert.rejects(action, (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, statusCode);
    return true;
  });
}

function mockTransaction(t) {
  const transaction = {
    LOCK: {
      UPDATE: 'UPDATE',
    },
  };

  const transactionMock = t.mock.method(
    sequelize,
    'transaction',
    async (callback) => callback(transaction),
  );

  return { transaction, transactionMock };
}

after(async () => {
  await sequelize.close();
});

test('01 - Criacao de pedidos permanece bloqueada', async (t) => {
  const createMock = t.mock.method(Order, 'create', async () => {
    throw new Error('Pedido nao deveria ser criado.');
  });

  const response = createResponse();

  await OrderController.store(createRequest(), response);

  assert.equal(response.statusCode, 503);
  assert.equal(createMock.mock.callCount(), 0);
});

test('02 - Usuario nao autenticado retorna 401', async () => {
  await expectError(
    () => OrderController.index(
      createRequest({ userId: undefined }),
      createResponse(),
    ),
    401,
  );
});

test('03 - Cliente consulta somente seus pedidos', async (t) => {
  const orders = [{ id: 1 }];

  const findMock = t.mock.method(
    Order,
    'findAll',
    async () => orders,
  );

  const response = createResponse();

  await OrderController.index(createRequest(), response);

  const options = findMock.mock.calls[0].arguments[0];

  assert.deepEqual(
    options.where,
    Sequelize.where(
      Sequelize.json('user.id'),
      USER_ID,
    ),
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, orders);
});

test('04 - Administrador consulta todos os pedidos', async (t) => {
  const findMock = t.mock.method(
    Order,
    'findAll',
    async () => [],
  );

  const response = createResponse();

  await OrderController.index(
    createRequest({ userAdmin: true }),
    response,
  );

  const options = findMock.mock.calls[0].arguments[0];

  assert.equal(options.where, undefined);
  assert.equal(response.statusCode, 200);
});

test('05 - Permissao administrativa exige booleano true', async (t) => {
  const findMock = t.mock.method(
    Order,
    'findAll',
    async () => [],
  );

  await OrderController.index(
    createRequest({ userAdmin: 'true' }),
    createResponse(),
  );

  const options = findMock.mock.calls[0].arguments[0];

  assert.ok(options.where);
});

test('06 - Pedidos sao ordenados do mais recente', async (t) => {
  const findMock = t.mock.method(
    Order,
    'findAll',
    async () => [],
  );

  await OrderController.index(
    createRequest(),
    createResponse(),
  );

  const options = findMock.mock.calls[0].arguments[0];

  assert.deepEqual(
    options.order,
    [['createdAt', 'DESC']],
  );
});

test('07 - Cliente nao pode atualizar status', async () => {
  await expectError(
    () => OrderController.update(
      createRequest(),
      createResponse(),
    ),
    403,
  );
});

test('08 - Identificadores invalidos retornam 400', async () => {
  const invalidIds = [
    undefined,
    null,
    '',
    '0',
    '-1',
    '1.5',
    'abc',
    '01',
    '2147483648',
    '99999999999999999999',
  ];

  for (const id of invalidIds) {
    await expectError(
      () => OrderController.update(
        createRequest({
          userAdmin: true,
          params: { id },
        }),
        createResponse(),
      ),
      400,
    );
  }
});

test('09 - Status invalidos retornam 400', async () => {
  const invalidStatuses = [
    undefined,
    null,
    '',
    'Todos',
    'Status inventado',
    123,
  ];

  for (const status of invalidStatuses) {
    await expectError(
      () => OrderController.update(
        createRequest({
          userAdmin: true,
          body: { status },
        }),
        createResponse(),
      ),
      400,
    );
  }
});

test('10 - Pedido inexistente retorna 404', async (t) => {
  mockTransaction(t);

  t.mock.method(Order, 'findByPk', async () => null);

  await expectError(
    () => OrderController.update(
      createRequest({ userAdmin: true }),
      createResponse(),
    ),
    404,
  );
});

test('11 - Atualizacao utiliza transacao e bloqueio de linha', async (t) => {
  const { transaction, transactionMock } = mockTransaction(t);

  const order = {
    status: 'Pedido recebido',
    async update() {},
  };

  const updateMock = t.mock.method(order, 'update');

  const findMock = t.mock.method(
    Order,
    'findByPk',
    async () => order,
  );

  const response = createResponse();

  await OrderController.update(
    createRequest({ userAdmin: true }),
    response,
  );

  assert.equal(transactionMock.mock.callCount(), 1);

  assert.deepEqual(
    findMock.mock.calls[0].arguments,
    [
      1,
      {
        transaction,
        lock: transaction.LOCK.UPDATE,
      },
    ],
  );

  assert.deepEqual(
    updateMock.mock.calls[0].arguments,
    [
      { status: 'Em preparação' },
      { transaction },
    ],
  );

  assert.equal(response.statusCode, 200);
});

test('12 - Transicao invalida impede atualizacao', async (t) => {
  mockTransaction(t);

  const order = {
    status: 'Entregue',
    async update() {},
  };

  const updateMock = t.mock.method(order, 'update');

  t.mock.method(Order, 'findByPk', async () => order);

  await expectError(
    () => OrderController.update(
      createRequest({ userAdmin: true }),
      createResponse(),
    ),
    409,
  );

  assert.equal(updateMock.mock.callCount(), 0);
});

test('13 - Repeticao do mesmo status nao grava novamente', async (t) => {
  mockTransaction(t);

  const order = {
    status: 'Em preparação',
    async update() {},
  };

  const updateMock = t.mock.method(order, 'update');

  t.mock.method(Order, 'findByPk', async () => order);

  const response = createResponse();

  await OrderController.update(
    createRequest({ userAdmin: true }),
    response,
  );

  assert.equal(updateMock.mock.callCount(), 0);
  assert.equal(response.statusCode, 200);
});

test('14 - Status antigo exige revisao', async (t) => {
  mockTransaction(t);

  const order = {
    status: 'Pedido Pronto',
    async update() {},
  };

  const updateMock = t.mock.method(order, 'update');

  t.mock.method(Order, 'findByPk', async () => order);

  await expectError(
    () => OrderController.update(
      createRequest({ userAdmin: true }),
      createResponse(),
    ),
    409,
  );

  assert.equal(updateMock.mock.callCount(), 0);
});

test('15 - Falha na listagem preserva erro original', async (t) => {
  const originalError = new Error('Falha simulada.');

  t.mock.method(Order, 'findAll', async () => {
    throw originalError;
  });

  await assert.rejects(
    () => OrderController.index(
      createRequest(),
      createResponse(),
    ),
    (error) => error === originalError,
  );
});

test('16 - Falha na atualizacao preserva erro original', async (t) => {
  mockTransaction(t);

  const originalError = new Error('Falha simulada.');

  const order = {
    status: 'Pedido recebido',

    async update() {
      throw originalError;
    },
  };

  t.mock.method(Order, 'findByPk', async () => order);

  await assert.rejects(
    () => OrderController.update(
      createRequest({ userAdmin: true }),
      createResponse(),
    ),
    (error) => error === originalError,
  );
});


test('17 - Listagem recupera imagens de pedidos antigos', async (t) => {
  const { default: StorageService } = await import(
    '../../src/app/services/StorageService.js'
  );

  const filename =
    'd920bf8e-8578-4baa-bb6e-7c6acb589863-drink_1.png';

  const legacyUrl =
    `http://localhost:3001/products-files/${filename}`;

  const originalOrder = {
    id: 23,
    status: 'Pedido recebido',
    products: [
      {
        id: 19,
        name: 'Refrigerantes',
        price: 590,
        quantity: 1,
        category: 'Bebidas',
        url: legacyUrl,
      },
    ],
  };

  t.mock.method(Order, 'findAll', async () => [
    originalOrder,
  ]);

  const request = createRequest({
    userAdmin: true,
  });

  const response = createResponse();

  await OrderController.index(request, response);

  assert.deepEqual(response.body, [
    {
      ...originalOrder,
      products: [
        {
          ...originalOrder.products[0],
          url: StorageService.getPublicUrl(filename),
        },
      ],
    },
  ]);

  assert.equal(
    originalOrder.products[0].url,
    legacyUrl,
  );
});

test('18 - Listagem preserva imagens atuais do armazenamento', async (t) => {
  const { default: StorageService } = await import(
    '../../src/app/services/StorageService.js'
  );

  const originalOrder = {
    id: 24,
    products: [
      {
        id: 19,
        name: 'Refrigerantes',
        price: 590,
        quantity: 2,
        url: StorageService.getPublicUrl('produto.png'),
      },
    ],
  };

  t.mock.method(Order, 'findAll', async () => [
    originalOrder,
  ]);

  const response = createResponse();

  await OrderController.index(
    createRequest({ userAdmin: true }),
    response,
  );

  assert.deepEqual(response.body, [originalOrder]);
});

test('19 - Imagem invalida nao impede listagem do pedido', async (t) => {
  const originalOrder = {
    id: 25,
    products: [
      {
        id: 19,
        name: 'Refrigerantes',
        price: 590,
        quantity: 1,
        url: 'https://example.com/imagem.png',
      },
    ],
  };

  t.mock.method(Order, 'findAll', async () => [
    originalOrder,
  ]);

  const response = createResponse();

  await OrderController.index(
    createRequest({ userAdmin: true }),
    response,
  );

  assert.deepEqual(response.body, [
    {
      ...originalOrder,
      products: [
        {
          ...originalOrder.products[0],
          url: null,
        },
      ],
    },
  ]);
});

test('20 - Listagem normaliza instancia do Sequelize', async (t) => {
  const { default: StorageService } = await import(
    '../../src/app/services/StorageService.js'
  );

  const originalOrder = {
    id: 26,
    products: [
      {
        id: 19,
        price: 590,
        quantity: 1,
        url: 'http://localhost:3001/products-files/produto.png',
      },
    ],
  };

  t.mock.method(Order, 'findAll', async () => [
    {
      toJSON() {
        return originalOrder;
      },
    },
  ]);

  const response = createResponse();

  await OrderController.index(
    createRequest({ userAdmin: true }),
    response,
  );

  assert.deepEqual(response.body, [
    {
      ...originalOrder,
      products: [
        {
          ...originalOrder.products[0],
          url: StorageService.getPublicUrl('produto.png'),
        },
      ],
    },
  ]);
});
