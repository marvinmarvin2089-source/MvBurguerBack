import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createHealthHandler } from '../../src/config/health.js';

function createResponse() {
  return {
    statusCode: null,
    body: null,
    headers: {},

    set(name, value) {
      this.headers[name] = value;
      return this;
    },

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

test('01 - PostgreSQL disponivel retorna HTTP 200', async () => {
  const handler = createHealthHandler({
    database: {
      authenticate: async () => {},
    },
  });

  const response = createResponse();

  await handler({}, response);

  assert.equal(response.statusCode, 200);

  assert.deepEqual(response.body, {
    status: 'ok',
    database: 'connected',
  });
});

test('02 - PostgreSQL indisponivel retorna HTTP 503', async () => {
  const handler = createHealthHandler({
    database: {
      authenticate: async () => {
        throw new Error('Falha simulada');
      },
    },
  });

  const response = createResponse();

  await handler({}, response);

  assert.equal(response.statusCode, 503);

  assert.deepEqual(response.body, {
    status: 'unavailable',
    database: 'unavailable',
  });
});

test('03 - Resposta nao expoe dados sensiveis', async () => {
  const sensitive = 'senha-ficticia-do-banco';

  const handler = createHealthHandler({
    database: {
      authenticate: async () => {
        throw new Error(sensitive);
      },
    },
  });

  const response = createResponse();

  await handler({}, response);

  assert.equal(response.statusCode, 503);

  assert.equal(
    JSON.stringify(response.body).includes(sensitive),
    false,
  );
});

test('04 - Timeout retorna HTTP 503', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const handler = createHealthHandler({
    database: {
      authenticate: () => new Promise(() => {}),
    },
    timeoutMs: 100,
  });

  const response = createResponse();

  const pending = handler({}, response);

  t.mock.timers.tick(100);

  await pending;

  assert.equal(response.statusCode, 503);
});

test('05 - Recuperacao apos falha do banco', async () => {
  let available = false;

  const handler = createHealthHandler({
    database: {
      authenticate: async () => {
        if (!available) {
          throw new Error('Banco indisponivel');
        }
      },
    },
  });

  const first = createResponse();

  await handler({}, first);

  assert.equal(first.statusCode, 503);

  available = true;

  const second = createResponse();

  await handler({}, second);

  assert.equal(second.statusCode, 200);
});

test('06 - Requisicoes simultaneas compartilham consulta', async () => {
  let calls = 0;
  let finish;

  const connection = new Promise((resolve) => {
    finish = resolve;
  });

  const handler = createHealthHandler({
    database: {
      authenticate: () => {
        calls += 1;
        return connection;
      },
    },
  });

  const responses = Array.from(
    { length: 10 },
    () => createResponse(),
  );

  const requests = responses.map((response) =>
    handler({}, response),
  );

  await Promise.resolve();

  assert.equal(calls, 1);

  finish();

  await Promise.all(requests);

  for (const response of responses) {
    assert.equal(response.statusCode, 200);
  }

  assert.equal(calls, 1);
});

test('07 - Nova consulta apos verificacao concluida', async () => {
  let calls = 0;

  const handler = createHealthHandler({
    database: {
      authenticate: async () => {
        calls += 1;
      },
    },
  });

  await handler({}, createResponse());
  await handler({}, createResponse());

  assert.equal(calls, 2);
});

test('08 - Resposta de sucesso desativa cache', async () => {
  const handler = createHealthHandler({
    database: {
      authenticate: async () => {},
    },
  });

  const response = createResponse();

  await handler({}, response);

  assert.equal(
    response.headers['Cache-Control'],
    'no-store',
  );
});

test('09 - Resposta de falha desativa cache', async () => {
  const handler = createHealthHandler({
    database: {
      authenticate: async () => {
        throw new Error('Falha simulada');
      },
    },
  });

  const response = createResponse();

  await handler({}, response);

  assert.equal(response.statusCode, 503);

  assert.equal(
    response.headers['Cache-Control'],
    'no-store',
  );
});

test('10 - Recuperacao apos timeout e conclusao da consulta', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  let finish;
  let calls = 0;

  const connection = new Promise((resolve) => {
    finish = resolve;
  });

  const handler = createHealthHandler({
    database: {
      authenticate: () => {
        calls += 1;

        return calls === 1
          ? connection
          : Promise.resolve();
      },
    },
    timeoutMs: 100,
  });

  const first = createResponse();

  const pending = handler({}, first);

  await Promise.resolve();

  t.mock.timers.tick(100);

  await pending;

  assert.equal(first.statusCode, 503);

  finish();

  // Aguarda a limpeza da consulta compartilhada.
  await new Promise((resolve) => setImmediate(resolve));

  const second = createResponse();

  await handler({}, second);

  assert.equal(second.statusCode, 200);
  assert.equal(calls, 2);
});