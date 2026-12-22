import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

import UserController from '../../src/app/controllers/UserController.js';
import User from '../../src/app/models/User.js';
import AppError from '../../src/app/errors/AppError.js';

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

function createRequest(overrides = {}) {
  return {
    body: {
      name: 'Cliente teste',
      email: 'cliente@example.com',
      password: 'SenhaTeste123',
      ...overrides,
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

function mockRegistration(t) {
  const createdUsers = [];

  t.mock.method(User, 'findOne', async () => null);

  t.mock.method(User, 'create', async (data) => {
    createdUsers.push(data);
    return { ...data };
  });

  return createdUsers;
}

test('01 - Cadastro normal retorna 201', async (t) => {
  blockExternalOperations(t);

  const createdUsers = mockRegistration(t);
  const response = createResponse();

  await UserController.store(
    createRequest(),
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(createdUsers.length, 1);
  assert.equal(response.body.admin, false);
  assert.ok(response.body.id);
});

test('02 - Cadastro publico nao concede privilegios administrativos', async (t) => {
  blockExternalOperations(t);

  const createdUsers = mockRegistration(t);
  const response = createResponse();

  await UserController.store(
    createRequest({ admin: true }),
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(createdUsers[0].admin, false);
  assert.equal(response.body.admin, false);
});

test('03 - Valores administrativos enviados pelo cliente sao ignorados', async (t) => {
  blockExternalOperations(t);

  const createdUsers = mockRegistration(t);

  const adminValues = [
    true,
    false,
    'true',
    'false',
    1,
    0,
    null,
    { role: 'admin' },
  ];

  for (const admin of adminValues) {
    const response = createResponse();

    await UserController.store(
      createRequest({ admin }),
      response,
    );

    assert.equal(response.statusCode, 201);
    assert.equal(response.body.admin, false);
  }

  assert.equal(createdUsers.length, adminValues.length);

  for (const user of createdUsers) {
    assert.equal(user.admin, false);
  }
});

test('04 - Nomes invalidos impedem cadastro', async (t) => {
  blockExternalOperations(t);

  const invalidNames = [
    undefined,
    '',
    '   ',
    'a'.repeat(256),
  ];

  for (const name of invalidNames) {
    await assert.rejects(
      UserController.store(
        createRequest({ name }),
        createResponse(),
      ),
      { name: 'ValidationError' },
    );
  }
});

test('05 - Emails invalidos impedem cadastro', async (t) => {
  blockExternalOperations(t);

  const invalidEmails = [
    undefined,
    '',
    'email-invalido',
    'cliente@',
  ];

  for (const email of invalidEmails) {
    await assert.rejects(
      UserController.store(
        createRequest({ email }),
        createResponse(),
      ),
      { name: 'ValidationError' },
    );
  }
});

test('06 - Senhas curtas impedem cadastro', async (t) => {
  blockExternalOperations(t);

  for (const password of [undefined, '', '12345']) {
    await assert.rejects(
      UserController.store(
        createRequest({ password }),
        createResponse(),
      ),
      { name: 'ValidationError' },
    );
  }
});

test('07 - Senhas acima de 72 bytes retornam 400', async (t) => {
  blockExternalOperations(t);

  const invalidPasswords = [
    'a'.repeat(73),
    'é'.repeat(37),
  ];

  for (const password of invalidPasswords) {
    assert.ok(Buffer.byteLength(password, 'utf8') > 72);

    await assert.rejects(
      UserController.store(
        createRequest({ password }),
        createResponse(),
      ),
      hasStatus(400),
    );
  }
});

test('08 - Email duplicado retorna 409', async (t) => {
  blockExternalOperations(t);

  t.mock.method(User, 'findOne', async () => ({
    id: 'usuario-existente',
    email: 'cliente@example.com',
  }));

  await assert.rejects(
    UserController.store(
      createRequest(),
      createResponse(),
    ),
    hasStatus(409),
  );
});

test('09 - Nome e email sao normalizados', async (t) => {
  blockExternalOperations(t);

  const createdUsers = mockRegistration(t);
  const response = createResponse();

  await UserController.store(
    createRequest({
      name: '  Cliente teste  ',
      email: '  CLIENTE@EXAMPLE.COM  ',
    }),
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(createdUsers[0].name, 'Cliente teste');
  assert.equal(createdUsers[0].email, 'cliente@example.com');
});

test('10 - Senha e armazenada como hash bcrypt', async (t) => {
  blockExternalOperations(t);

  const createdUsers = mockRegistration(t);
  const password = 'SenhaTeste123';

  await UserController.store(
    createRequest({ password }),
    createResponse(),
  );

  const user = createdUsers[0];

  assert.notEqual(user.password_hash, password);
  assert.ok(!Object.hasOwn(user, 'password'));

  assert.equal(
    await bcrypt.compare(password, user.password_hash),
    true,
  );

  assert.equal(
    await bcrypt.compare('SenhaIncorreta', user.password_hash),
    false,
  );

  assert.equal(bcrypt.getRounds(user.password_hash), 10);
});

test('11 - Resposta nao expoe senha ou campos desconhecidos', async (t) => {
  blockExternalOperations(t);

  const createdUsers = mockRegistration(t);
  const response = createResponse();

  await UserController.store(
    createRequest({
      password_hash: 'hash-forjado',
      role: 'admin',
      campo_extra: 'ignorar',
    }),
    response,
  );

  assert.ok(!Object.hasOwn(response.body, 'password'));
  assert.ok(!Object.hasOwn(response.body, 'password_hash'));
  assert.ok(!Object.hasOwn(response.body, 'role'));
  assert.ok(!Object.hasOwn(response.body, 'campo_extra'));

  assert.ok(!Object.hasOwn(createdUsers[0], 'role'));
  assert.ok(!Object.hasOwn(createdUsers[0], 'campo_extra'));

  assert.notEqual(
    createdUsers[0].password_hash,
    'hash-forjado',
  );

  assert.deepEqual(
    Object.keys(response.body).sort(),
    ['admin', 'email', 'id', 'name'],
  );
});

test('12 - Falha interna no banco nao e mascarada', async (t) => {
  blockExternalOperations(t);

  const originalError = new Error('Falha simulada no banco');

  t.mock.method(User, 'findOne', async () => {
    throw originalError;
  });

  await assert.rejects(
    UserController.store(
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
