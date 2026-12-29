import { test } from 'node:test';
import assert from 'node:assert/strict';

import StorageService from '../../src/app/services/StorageService.js';
import AppError from '../../src/app/errors/AppError.js';
import { storageClient } from '../../src/config/storage.js';

const validPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=',
  'base64',
);

function createFile(buffer, mimetype = 'image/png') {
  return {
    buffer,
    mimetype,
    size: buffer.length,
  };
}

function hasStatus(statusCode) {
  return (error) =>
    error instanceof AppError &&
    error.statusCode === statusCode;
}

test('01 - Imagem PNG valida e aceita', async () => {
  const result = await StorageService.validateImage(
    createFile(validPng),
  );

  assert.equal(result.mime, 'image/png');
  assert.equal(result.ext, 'png');
});

test('02 - Imagem ausente retorna 400', async () => {
  await assert.rejects(
    StorageService.validateImage(undefined),
    hasStatus(400),
  );
});

test('03 - Buffer invalido retorna 400', async () => {
  await assert.rejects(
    StorageService.validateImage({
      buffer: 'conteudo invalido',
      mimetype: 'image/png',
    }),
    hasStatus(400),
  );
});

test('04 - Arquivo vazio retorna 400', async () => {
  await assert.rejects(
    StorageService.validateImage(
      createFile(Buffer.alloc(0)),
    ),
    hasStatus(400),
  );
});

test('05 - Arquivo acima de 5 MiB retorna 413', async () => {
  await assert.rejects(
    StorageService.validateImage(
      createFile(Buffer.alloc(5 * 1024 * 1024 + 1)),
    ),
    hasStatus(413),
  );
});

test('06 - Texto disfarçado de imagem retorna 415', async () => {
  await assert.rejects(
    StorageService.validateImage(
      createFile(Buffer.from('Este arquivo nao e uma imagem.')),
    ),
    hasStatus(415),
  );
});

test('07 - MIME diferente do conteudo retorna 415', async () => {
  await assert.rejects(
    StorageService.validateImage(
      createFile(validPng, 'image/jpeg'),
    ),
    hasStatus(415),
  );
});

test('08 - Arquivo PNG truncado retorna 415', async () => {
  const truncated = validPng.subarray(0, 8);

  await assert.rejects(
    StorageService.validateImage(
      createFile(truncated),
    ),
    hasStatus(415),
  );
});

test('09 - Nome ausente retorna URL nula', () => {
  assert.equal(StorageService.getPublicUrl(null), null);
  assert.equal(StorageService.getPublicUrl(undefined), null);
  assert.equal(StorageService.getPublicUrl(''), null);
});

test('10 - URL publica codifica caracteres especiais', () => {
  const url = StorageService.getPublicUrl('produto teste #1.png');

  assert.ok(
    url.endsWith('/produto%20teste%20%231.png'),
  );
});

test('11 - Exclusoes invalidas nao acessam armazenamento', async (t) => {
  const send = t.mock.method(
    storageClient,
    'send',
    async () => {
      throw new Error('Operacao remota proibida neste teste');
    },
  );

  const invalidNames = [
    undefined,
    null,
    '',
    '../imagem.png',
    'produto.png',
    'ebce3ec1-7e56-4ee2-83cf-1d3811f70eca-burger_5.png',
  ];

  for (const filename of invalidNames) {
    await assert.rejects(
      StorageService.delete(filename),
      /Nome de arquivo inválido para exclusão/,
    );
  }

  assert.equal(send.mock.callCount(), 0);
});

test('12 - Upload invalido nao acessa armazenamento', async (t) => {
  const send = t.mock.method(
    storageClient,
    'send',
    async () => {
      throw new Error('Operacao remota proibida neste teste');
    },
  );

  await assert.rejects(
    StorageService.upload(
      createFile(Buffer.from('Arquivo falso')),
    ),
    hasStatus(415),
  );

  assert.equal(send.mock.callCount(), 0);
});
