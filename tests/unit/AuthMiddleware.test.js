import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

import authMiddleware from '../../src/app/middlewares/auth.js';
import adminMiddleware from '../../src/app/middlewares/admin.js';
import authConfig from '../../src/config/auth.js';

import User from '../../src/app/models/User.js';
import AppError from '../../src/app/errors/AppError.js';

import database from '../../src/database/index.js';
import { storageClient } from '../../src/config/storage.js';

const TEST_SECRET = 'chave-ficticia-exclusiva-para-testes';
const USER_ID = '12345678-1234-4234-8234-123456789abc';

function prepare(t) {
  const forbidden = async () => {
    throw new Error('Operacao externa proibida neste teste');
  };

  t.mock.method(database.connection, 'query', forbidden);
  t.mock.method(database.connection, 'transaction', forbidden);
  t.mock.method(storageClient, 'send', forbidden);
  t.mock.method(User, 'findByPk', forbidden);

  const originalSecret = authConfig.secret;

  authConfig.secret = TEST_SECRET;

  t.after(() => {
    authConfig.secret = originalSecret;
  });
}

function createToken(
  payload = {},
  options = { expiresIn: '1h' },
  secret = TEST_SECRET,
) {
  return jwt.sign(
    {
      id: USER_ID,
      name: 'Usuario teste',
      admin: false,
      ...payload,
    },
    secret,
    options,
  );
}

function createRequest(token) {
  return {
    headers: token
      ? { authorization: `Bearer ${token}` }
      : {},
  };
}

function hasStatus(statusCode) {
  return (error) =>
    error instanceof AppError &&
    error.statusCode === statusCode;
}

function forbiddenNext() {
  assert.fail('A requisicao nao deveria prosseguir');
}

function mockUser(t, overrides = {}) {
  t.mock.method(User, 'findByPk', async (id, options) => {
    assert.equal(id, USER_ID);

    assert.deepEqual(
      options.attributes,
      ['id', 'name', 'admin'],
    );

    return {
      id: USER_ID,
      name: 'Usuario atualizado',
      admin: false,
      ...overrides,
    };
  });
}

test('01 - Token ausente retorna 401', async (t) => {
  prepare(t);

  await assert.rejects(
    authMiddleware(
      createRequest(),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('02 - Cabecalhos invalidos retornam 401', async (t) => {
  prepare(t);

  const invalidHeaders = [
    '',
    'Bearer',
    'Bearer ',
    'Basic token',
    'Bearer token extra',
    'Bearer  token',
  ];

  for (const authorization of invalidHeaders) {
    await assert.rejects(
      authMiddleware(
        { headers: { authorization } },
        {},
        forbiddenNext,
      ),
      hasStatus(401),
    );
  }
});

test('03 - Token malformado retorna 401', async (t) => {
  prepare(t);

  await assert.rejects(
    authMiddleware(
      createRequest('token-invalido'),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('04 - Assinatura incorreta retorna 401', async (t) => {
  prepare(t);

  const token = createToken(
    {},
    { expiresIn: '1h' },
    'outra-chave-ficticia',
  );

  await assert.rejects(
    authMiddleware(
      createRequest(token),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('05 - Token expirado retorna 401', async (t) => {
  prepare(t);

  const token = createToken(
    {},
    { expiresIn: -60 },
  );

  await assert.rejects(
    authMiddleware(
      createRequest(token),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('06 - Algoritmo nao permitido retorna 401', async (t) => {
  prepare(t);

  const token = createToken(
    {},
    {
      algorithm: 'HS384',
      expiresIn: '1h',
    },
  );

  await assert.rejects(
    authMiddleware(
      createRequest(token),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('07 - Token sem expiracao retorna 401', async (t) => {
  prepare(t);

  const token = createToken({}, {});

  await assert.rejects(
    authMiddleware(
      createRequest(token),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('08 - Identificadores invalidos retornam 401', async (t) => {
  prepare(t);

  for (const id of [null, 123, '', 'id-invalido']) {
    const token = createToken({ id });

    await assert.rejects(
      authMiddleware(
        createRequest(token),
        {},
        forbiddenNext,
      ),
      hasStatus(401),
    );
  }
});

test('09 - Usuario inexistente retorna 401', async (t) => {
  prepare(t);

  t.mock.method(User, 'findByPk', async () => null);

  await assert.rejects(
    authMiddleware(
      createRequest(createToken()),
      {},
      forbiddenNext,
    ),
    hasStatus(401),
  );
});

test('10 - Cliente autenticado pode prosseguir', async (t) => {
  prepare(t);
  mockUser(t);

  const request = createRequest(createToken());

  let nextCalls = 0;

  await authMiddleware(request, {}, () => {
    nextCalls++;
  });

  assert.equal(nextCalls, 1);
  assert.equal(request.userId, USER_ID);
  assert.equal(request.userAdmin, false);
});

test('11 - Administrador autenticado pode prosseguir', async (t) => {
  prepare(t);
  mockUser(t, { admin: true });

  const request = createRequest(
    createToken({ admin: true }),
  );

  let nextCalls = 0;

  await authMiddleware(request, {}, () => {
    nextCalls++;
  });

  assert.equal(nextCalls, 1);
  assert.equal(request.userAdmin, true);
});

test('12 - Permissao revogada bloqueia acesso administrativo', async (t) => {
  prepare(t);

  mockUser(t, { admin: false });

  const request = createRequest(
    createToken({ admin: true }),
  );

  await authMiddleware(request, {}, () => {});

  assert.equal(request.userAdmin, false);

  assert.throws(
    () => adminMiddleware(request, {}, forbiddenNext),
    hasStatus(403),
  );
});

test('13 - Dados atuais do banco prevalecem sobre o token', async (t) => {
  prepare(t);

  mockUser(t, {
    name: 'Nome atualizado',
    admin: true,
  });

  const request = createRequest(
    createToken({
      name: 'Nome antigo',
      admin: false,
    }),
  );

  await authMiddleware(request, {}, () => {});

  assert.equal(request.userName, 'Nome atualizado');
  assert.equal(request.userAdmin, true);
});

test('14 - Falha no banco nao e mascarada como token invalido', async (t) => {
  prepare(t);

  const originalError = new Error(
    'Banco indisponivel - erro simulado',
  );

  t.mock.method(User, 'findByPk', async () => {
    throw originalError;
  });

  await assert.rejects(
    authMiddleware(
      createRequest(createToken()),
      {},
      forbiddenNext,
    ),
    (error) => error === originalError,
  );
});

test('15 - Somente booleano true concede acesso administrativo', () => {
  let nextCalls = 0;

  adminMiddleware(
    { userAdmin: true },
    {},
    () => {
      nextCalls++;
    },
  );

  assert.equal(nextCalls, 1);
});

test('16 - Permissoes administrativas invalidas retornam 403', () => {
  const invalidPermissions = [
    false,
    undefined,
    null,
    'true',
    'false',
    1,
    0,
    {},
    [],
  ];

  for (const userAdmin of invalidPermissions) {
    assert.throws(
      () => adminMiddleware(
        { userAdmin },
        {},
        forbiddenNext,
      ),
      hasStatus(403),
    );
  }
});

after(async () => {
  await database.connection.close();
  storageClient.destroy();
});
