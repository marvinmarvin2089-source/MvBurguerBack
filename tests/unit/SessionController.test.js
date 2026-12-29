import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import SessionController from '../../src/app/controllers/SessionController.js';
import User from '../../src/app/models/User.js';
import AppError from '../../src/app/errors/AppError.js';
import authConfig from '../../src/config/auth.js';

import database from '../../src/database/index.js';
import { storageClient } from '../../src/config/storage.js';

const TEST_SECRET = 'chave-ficticia-para-testes-de-login';
const USER_ID = '12345678-1234-4234-8234-123456789abc';
const PASSWORD = 'SenhaTeste123';

const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 10);

function prepare(t) {
  const forbidden = async () => {
    throw new Error('Operacao externa proibida neste teste');
  };

  t.mock.method(database.connection, 'query', forbidden);
  t.mock.method(database.connection, 'transaction', forbidden);
  t.mock.method(storageClient, 'send', forbidden);
  t.mock.method(User, 'findOne', forbidden);

  const originalSecret = authConfig.secret;
  const originalExpiresIn = authConfig.expiresIn;

  authConfig.secret = TEST_SECRET;
  authConfig.expiresIn = '1h';

  t.after(() => {
    authConfig.secret = originalSecret;
    authConfig.expiresIn = originalExpiresIn;
  });
}

function createRequest(overrides = {}) {
  return {
    body: {
      email: 'cliente@example.com',
      password: PASSWORD,
      ...overrides,
    },
  };
}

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

function mockUser(t, overrides = {}) {
  t.mock.method(User, 'findOne', async (options) => {
    assert.equal(
      options.where.email,
      'cliente@example.com',
    );

    assert.deepEqual(
      options.attributes,
      ['id', 'name', 'email', 'admin', 'password_hash'],
    );

    return {
      id: USER_ID,
      name: 'Cliente teste',
      email: 'cliente@example.com',
      admin: false,
      password_hash: PASSWORD_HASH,
      ...overrides,
    };
  });
}

function invalidCredentials(error) {
  return (
    error instanceof AppError &&
    error.statusCode === 401 &&
    error.message === 'E-mail ou senha incorretos.'
  );
}

test('01 - Emails invalidos retornam 401', async (t) => {
  prepare(t);

  for (const email of [
    undefined,
    '',
    'email-invalido',
    123,
  ]) {
    await assert.rejects(
      SessionController.store(
        createRequest({ email }),
        createResponse(),
      ),
      invalidCredentials,
    );
  }
});

test('02 - Senhas ausentes ou invalidas retornam 401', async (t) => {
  prepare(t);

  for (const password of [
    undefined,
    '',
    null,
    123456,
  ]) {
    await assert.rejects(
      SessionController.store(
        createRequest({ password }),
        createResponse(),
      ),
      invalidCredentials,
    );
  }
});

test('03 - Senhas acima de 72 bytes retornam 401', async (t) => {
  prepare(t);

  for (const password of [
    'a'.repeat(73),
    'é'.repeat(37),
  ]) {
    await assert.rejects(
      SessionController.store(
        createRequest({ password }),
        createResponse(),
      ),
      invalidCredentials,
    );
  }
});

test('04 - Usuario inexistente retorna erro generico', async (t) => {
  prepare(t);

  t.mock.method(User, 'findOne', async () => null);

  await assert.rejects(
    SessionController.store(
      createRequest(),
      createResponse(),
    ),
    invalidCredentials,
  );
});

test('05 - Senha incorreta retorna o mesmo erro generico', async (t) => {
  prepare(t);
  mockUser(t);

  await assert.rejects(
    SessionController.store(
      createRequest({
        password: 'SenhaIncorreta',
      }),
      createResponse(),
    ),
    invalidCredentials,
  );
});

test('06 - Usuario inexistente executa comparacao bcrypt', async (t) => {
  prepare(t);

  t.mock.method(User, 'findOne', async () => null);

  const originalCompare = bcrypt.compare;
  let compareCalls = 0;

  t.mock.method(bcrypt, 'compare', async (...args) => {
    compareCalls++;
    return originalCompare(...args);
  });

  await assert.rejects(
    SessionController.store(
      createRequest(),
      createResponse(),
    ),
    invalidCredentials,
  );

  assert.equal(compareCalls, 1);
});

test('07 - Cliente autenticado recebe token valido', async (t) => {
  prepare(t);
  mockUser(t);

  const response = createResponse();

  await SessionController.store(
    createRequest(),
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.admin, false);

  const decoded = jwt.verify(
    response.body.token,
    TEST_SECRET,
    { algorithms: ['HS256'] },
  );

  assert.equal(decoded.id, USER_ID);
  assert.equal(decoded.admin, false);
  assert.equal(decoded.name, 'Cliente teste');
});

test('08 - Administrador autenticado recebe permissao correta', async (t) => {
  prepare(t);
  mockUser(t, { admin: true });

  const response = createResponse();

  await SessionController.store(
    createRequest(),
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.admin, true);

  const decoded = jwt.verify(
    response.body.token,
    TEST_SECRET,
    { algorithms: ['HS256'] },
  );

  assert.equal(decoded.admin, true);
});

test('09 - Permissao administrativa nao booleana e rejeitada', async (t) => {
  prepare(t);
  mockUser(t, { admin: 'true' });

  const response = createResponse();

  await SessionController.store(
    createRequest(),
    response,
  );

  assert.equal(response.body.admin, false);

  const decoded = jwt.verify(
    response.body.token,
    TEST_SECRET,
    { algorithms: ['HS256'] },
  );

  assert.equal(decoded.admin, false);
});

test('10 - Token possui expiracao e nao expoe senha', async (t) => {
  prepare(t);
  mockUser(t);

  const response = createResponse();

  await SessionController.store(
    createRequest(),
    response,
  );

  const decoded = jwt.verify(
    response.body.token,
    TEST_SECRET,
    { algorithms: ['HS256'] },
  );

  assert.equal(decoded.exp - decoded.iat, 3600);

  assert.ok(!Object.hasOwn(decoded, 'password'));
  assert.ok(!Object.hasOwn(decoded, 'password_hash'));

  assert.deepEqual(
    Object.keys(response.body).sort(),
    ['admin', 'email', 'id', 'name', 'token'],
  );
});

test('11 - Usuario sem hash nao consegue autenticar', async (t) => {
  prepare(t);
  mockUser(t, { password_hash: null });

  await assert.rejects(
    SessionController.store(
      createRequest({
        password: 'senha-ficticia-sem-acesso',
      }),
      createResponse(),
    ),
    invalidCredentials,
  );
});

test('12 - Falha interna no banco nao e mascarada', async (t) => {
  prepare(t);

  const originalError = new Error(
    'Falha simulada no banco',
  );

  t.mock.method(User, 'findOne', async () => {
    throw originalError;
  });

  await assert.rejects(
    SessionController.store(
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
