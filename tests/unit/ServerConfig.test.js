import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createServerConfig } from '../../src/config/server.js';

test('01 - Desenvolvimento utiliza endereco local', () => {
  const config = createServerConfig({
    environment: 'development',
    port: '3001',
  });

  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 3001);
});

test('02 - Producao aceita conexoes externas', () => {
  const config = createServerConfig({
    environment: 'production',
    port: '10000',
  });

  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 10000);
});

test('03 - Ambiente de testes permanece local', () => {
  const config = createServerConfig({
    environment: 'test',
    port: '9000',
  });

  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 3001);
});

test('04 - Porta padrao quando nao informada', () => {
  const config = createServerConfig({
    environment: 'development',
    port: null,
  });

  assert.equal(config.port, 3001);
});

test('05 - Ambiente desconhecido e rejeitado', () => {
  assert.throws(
    () => createServerConfig({
      environment: 'invalid',
      port: '3001',
    }),
    /Ambiente de execucao invalido/,
  );
});

const invalidPorts = [
  '0',
  '-1',
  '65536',
  '3001.5',
  'abc',
  '',
  ' ',
];

for (const port of invalidPorts) {
  test(`Porta invalida rejeitada: ${JSON.stringify(port)}`, () => {
    assert.throws(
      () => createServerConfig({
        environment: 'production',
        port,
      }),
      /Porta do servidor invalida/,
    );
  });
}

test('13 - Menor porta valida aceita', () => {
  const config = createServerConfig({
    environment: 'production',
    port: '1',
  });

  assert.equal(config.port, 1);
});

test('14 - Maior porta valida aceita', () => {
  const config = createServerConfig({
    environment: 'production',
    port: '65535',
  });

  assert.equal(config.port, 65535);
});