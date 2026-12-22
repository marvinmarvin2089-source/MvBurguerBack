import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';

import { createCorsMiddleware } from '../../src/config/cors.js';

const FRONTEND_URL =
  'https://mv-burguer-backend-front.vercel.app';

const LOCALHOST = 'http://localhost:5173';
const LOCAL_IP = 'http://127.0.0.1:5173';
const UNKNOWN_ORIGIN = 'https://site-desconhecido.example';

const servers = [];

let developmentUrl;
let productionUrl;

async function startServer(environment) {
  const app = express();

  app.use(
    createCorsMiddleware({
      frontendUrl: FRONTEND_URL,
      environment,
    }),
  );

  app.get('/test', (_request, response) => {
    return response.json({ ok: true });
  });

  app.post('/webhook-test', (_request, response) => {
    return response.sendStatus(200);
  });

  const server = app.listen(0, '127.0.0.1');

  servers.push(server);

  await once(server, 'listening');

  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  developmentUrl = await startServer('development');
  productionUrl = await startServer('production');
});

after(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        }),
    ),
  );
});

async function checkOrigin(baseUrl, origin, expected) {
  const response = await fetch(`${baseUrl}/test`, {
    headers: {
      Origin: origin,
    },
  });

  assert.equal(response.status, 200);

  assert.equal(
    response.headers.get('access-control-allow-origin'),
    expected,
  );

  await response.json();
}

test('01 - Vercel autorizada em desenvolvimento', async () => {
  await checkOrigin(
    developmentUrl,
    FRONTEND_URL,
    FRONTEND_URL,
  );
});

test('02 - Vercel autorizada em producao', async () => {
  await checkOrigin(
    productionUrl,
    FRONTEND_URL,
    FRONTEND_URL,
  );
});

test('03 - Localhost autorizado em desenvolvimento', async () => {
  await checkOrigin(
    developmentUrl,
    LOCALHOST,
    LOCALHOST,
  );
});

test('04 - IP local autorizado em desenvolvimento', async () => {
  await checkOrigin(
    developmentUrl,
    LOCAL_IP,
    LOCAL_IP,
  );
});

test('05 - Localhost nao autorizado em producao', async () => {
  await checkOrigin(
    productionUrl,
    LOCALHOST,
    null,
  );
});

test('06 - IP local nao autorizado em producao', async () => {
  await checkOrigin(
    productionUrl,
    LOCAL_IP,
    null,
  );
});

test('07 - Origem desconhecida sem autorizacao em desenvolvimento', async () => {
  await checkOrigin(
    developmentUrl,
    UNKNOWN_ORIGIN,
    null,
  );
});

test('08 - Origem desconhecida sem autorizacao em producao', async () => {
  await checkOrigin(
    productionUrl,
    UNKNOWN_ORIGIN,
    null,
  );
});

test('09 - Dominio semelhante nao recebe autorizacao', async () => {
  await checkOrigin(
    productionUrl,
    `${FRONTEND_URL}.example`,
    null,
  );
});

test('10 - Preflight autorizado aceita Authorization', async () => {
  const response = await fetch(`${productionUrl}/test`, {
    method: 'OPTIONS',
    headers: {
      Origin: FRONTEND_URL,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization',
    },
  });

  assert.equal(response.status, 204);

  assert.equal(
    response.headers.get('access-control-allow-origin'),
    FRONTEND_URL,
  );

  assert.match(
    response.headers.get('access-control-allow-headers') ?? '',
    /authorization/i,
  );
});

test('11 - Preflight desconhecido nao recebe autorizacao', async () => {
  const response = await fetch(`${productionUrl}/test`, {
    method: 'OPTIONS',
    headers: {
      Origin: UNKNOWN_ORIGIN,
      'Access-Control-Request-Method': 'GET',
    },
  });

  assert.equal(
    response.headers.get('access-control-allow-origin'),
    null,
  );

  await response.text();
});

test('12 - Requisicao sem Origin continua funcionando', async () => {
  const response = await fetch(`${productionUrl}/test`);

  assert.equal(response.status, 200);

  assert.deepEqual(await response.json(), {
    ok: true,
  });
});

test('13 - Webhook simulado funciona sem Origin', async () => {
  const response = await fetch(
    `${productionUrl}/webhook-test`,
    {
      method: 'POST',
    },
  );

  assert.equal(response.status, 200);

  await response.text();
});