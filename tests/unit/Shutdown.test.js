import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createShutdown } from '../../src/config/shutdown.js';

function createScenario({
  httpError,
  databaseError,
  holdHttp = false,
  holdDatabase = false,
  timeoutMs = 1000,
} = {}) {
  const calls = [];
  const exitCodes = [];
  const logs = [];

  let finishHttp;
  let finishDatabase;

  const server = {
    close(callback) {
      calls.push('http');

      if (holdHttp) {
        finishHttp = callback;
        return;
      }

      callback(httpError);
    },
  };

  const database = {
    async close() {
      calls.push('database');

      if (databaseError) {
        throw databaseError;
      }

      if (holdDatabase) {
        await new Promise((resolve) => {
          finishDatabase = resolve;
        });
      }
    },
  };

  const logger = {
    info(...args) {
      logs.push(args);
    },

    error(...args) {
      logs.push(args);
    },
  };

  const shutdown = createShutdown({
    server,
    database,
    logger,
    timeoutMs,
    exit(code) {
      exitCodes.push(code);
    },
  });

  return {
    shutdown,
    calls,
    exitCodes,
    logs,
    finishHttp: () => finishHttp(),
    finishDatabase: () => finishDatabase(),
  };
}

test('01 - Encerramento normal retorna codigo 0', async () => {
  const scenario = createScenario();

  await scenario.shutdown('SIGTERM');

  assert.deepEqual(scenario.exitCodes, [0]);
});

test('02 - HTTP encerra antes do PostgreSQL', async () => {
  const scenario = createScenario();

  await scenario.shutdown();

  assert.deepEqual(scenario.calls, [
    'http',
    'database',
  ]);
});

test('03 - Aguarda requisicoes HTTP pendentes', async () => {
  const scenario = createScenario({
    holdHttp: true,
  });

  const pending = scenario.shutdown();

  await Promise.resolve();

  assert.deepEqual(scenario.calls, ['http']);
  assert.deepEqual(scenario.exitCodes, []);

  scenario.finishHttp();

  await pending;

  assert.deepEqual(scenario.calls, [
    'http',
    'database',
  ]);

  assert.deepEqual(scenario.exitCodes, [0]);
});

test('04 - Aguarda encerramento do PostgreSQL', async () => {
  const scenario = createScenario({
    holdDatabase: true,
  });

  const pending = scenario.shutdown();

  await new Promise(setImmediate);

  assert.deepEqual(scenario.calls, [
    'http',
    'database',
  ]);

  assert.deepEqual(scenario.exitCodes, []);

  scenario.finishDatabase();

  await pending;

  assert.deepEqual(scenario.exitCodes, [0]);
});

test('05 - Falha HTTP retorna codigo 1', async () => {
  const scenario = createScenario({
    httpError: new Error('Falha HTTP'),
  });

  await scenario.shutdown();

  assert.deepEqual(scenario.exitCodes, [1]);
  assert.deepEqual(scenario.calls, ['http']);
});

test('06 - Falha PostgreSQL retorna codigo 1', async () => {
  const scenario = createScenario({
    databaseError: new Error('Falha PostgreSQL'),
  });

  await scenario.shutdown();

  assert.deepEqual(scenario.exitCodes, [1]);
});

test('07 - Timeout solicita encerramento forcado', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const scenario = createScenario({
    holdHttp: true,
    timeoutMs: 100,
  });

  const pending = scenario.shutdown();

  await Promise.resolve();

  t.mock.timers.tick(100);

  assert.deepEqual(scenario.exitCodes, [1]);
  assert.deepEqual(scenario.calls, ['http']);

  // Libera a operacao simulada para finalizar o teste.
  scenario.finishHttp();

  await pending;
});

test('08 - Sinais simultaneos compartilham encerramento', async () => {
  const scenario = createScenario();

  const first = scenario.shutdown('SIGTERM');
  const second = scenario.shutdown('SIGINT');

  assert.equal(first, second);

  await Promise.all([first, second]);

  assert.deepEqual(scenario.calls, [
    'http',
    'database',
  ]);

  assert.deepEqual(scenario.exitCodes, [0]);
});

test('09 - Encerramento repetido nao duplica operacoes', async () => {
  const scenario = createScenario();

  await scenario.shutdown();
  await scenario.shutdown();
  await scenario.shutdown();

  assert.deepEqual(scenario.calls, [
    'http',
    'database',
  ]);

  assert.deepEqual(scenario.exitCodes, [0]);
});

test('10 - Logs nao expoem mensagem sensivel do erro', async () => {
  const sensitive = 'senha-ficticia-confidencial';

  const scenario = createScenario({
    databaseError: new Error(sensitive),
  });

  await scenario.shutdown();

  const output = JSON.stringify(scenario.logs);

  assert.equal(output.includes(sensitive), false);
  assert.deepEqual(scenario.exitCodes, [1]);
});

test('11 - Timeout e cancelado apos sucesso', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const scenario = createScenario({
    timeoutMs: 100,
  });

  await scenario.shutdown();

  t.mock.timers.tick(1000);

  assert.deepEqual(scenario.exitCodes, [0]);
});

test('12 - Timeout e cancelado apos falha', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const scenario = createScenario({
    timeoutMs: 100,
    databaseError: new Error('Falha simulada'),
  });

  await scenario.shutdown();

  t.mock.timers.tick(1000);

  assert.deepEqual(scenario.exitCodes, [1]);
});

test('13 - Timeout HTTP impede fechamento posterior do banco', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const scenario = createScenario({
    holdHttp: true,
    timeoutMs: 100,
  });

  const pending = scenario.shutdown('SIGTERM');

  await Promise.resolve();

  t.mock.timers.tick(100);

  assert.deepEqual(scenario.exitCodes, [1]);

  scenario.finishHttp();

  await pending;

  assert.deepEqual(scenario.calls, ['http']);
  assert.deepEqual(scenario.exitCodes, [1]);
});

test('14 - Timeout no banco impede saida posterior com sucesso', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const scenario = createScenario({
    holdDatabase: true,
    timeoutMs: 100,
  });

  const pending = scenario.shutdown('SIGTERM');

  await new Promise(setImmediate);

  assert.deepEqual(scenario.calls, [
    'http',
    'database',
  ]);

  t.mock.timers.tick(100);

  assert.deepEqual(scenario.exitCodes, [1]);

  scenario.finishDatabase();

  await pending;

  assert.deepEqual(scenario.exitCodes, [1]);
});

test('15 - Novo sinal apos timeout nao duplica encerramento', async (t) => {
  t.mock.timers.enable({
    apis: ['setTimeout'],
  });

  const scenario = createScenario({
    holdHttp: true,
    timeoutMs: 100,
  });

  const first = scenario.shutdown('SIGTERM');

  await Promise.resolve();

  t.mock.timers.tick(100);

  const second = scenario.shutdown('SIGINT');

  assert.equal(first, second);

  scenario.finishHttp();

  await Promise.all([first, second]);

  assert.deepEqual(scenario.calls, ['http']);
  assert.deepEqual(scenario.exitCodes, [1]);
});