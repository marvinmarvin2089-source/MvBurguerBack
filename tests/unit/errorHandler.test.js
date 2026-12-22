import { test } from 'node:test';
import assert from 'node:assert/strict';
import multer from 'multer';
import AppError from '../../src/app/errors/AppError.js';
import errorHandler from '../../src/app/middlewares/errorHandler.js';

function simulateError(error, headersSent = false) {
  const result = {
    status: null,
    body: null,
    nextError: null,
  };

  const response = {
    headersSent,

    status(code) {
      result.status = code;
      return this;
    },

    json(body) {
      result.body = body;
      return this;
    },
  };

  const next = (err) => {
    result.nextError = err;
  };

  errorHandler(error, {}, response, next);

  return result;
}

test('01 - AppError retorna status 400', () => {
  const result = simulateError(
    new AppError('Dados invalidos'),
  );

  assert.equal(result.status, 400);
  assert.equal(result.body.message, 'Dados invalidos');
});

test('02 - Registro nao encontrado retorna 404', () => {
  const result = simulateError(
    new AppError('Produto nao encontrado', 404),
  );

  assert.equal(result.status, 404);
});

test('03 - Formato de imagem invalido retorna 415', () => {
  const result = simulateError(
    new AppError('Formato nao permitido', 415),
  );

  assert.equal(result.status, 415);
});

test('04 - Imagem acima do limite retorna 413', () => {
  const result = simulateError(
    new multer.MulterError('LIMIT_FILE_SIZE'),
  );

  assert.equal(result.status, 413);
});

test('05 - Campo de arquivo inesperado retorna 400', () => {
  const result = simulateError(
    new multer.MulterError('LIMIT_UNEXPECTED_FILE'),
  );

  assert.equal(result.status, 400);
});

test('06 - Erro de validacao retorna 400', () => {
  const error = new Error('Detalhes da validacao');
  error.name = 'ValidationError';

  const result = simulateError(error);

  assert.equal(result.status, 400);
});

test('07 - Registro duplicado retorna 409', () => {
  const error = new Error('Detalhes internos');
  error.name = 'SequelizeUniqueConstraintError';

  const result = simulateError(error);

  assert.equal(result.status, 409);
});

test('08 - Violacao de chave estrangeira retorna 409', () => {
  const error = new Error('Detalhes internos');
  error.name = 'SequelizeForeignKeyConstraintError';

  const result = simulateError(error);

  assert.equal(result.status, 409);
});

test('09 - JSON invalido retorna 400', () => {
  const error = new SyntaxError('JSON malformado');
  error.type = 'entity.parse.failed';

  const result = simulateError(error);

  assert.equal(result.status, 400);
});

test('10 - Erro interno nao expoe informacoes sensiveis', () => {
  const error = new Error(
    'password=SENHA_FICTICIA; SELECT * FROM users;',
  );

  const result = simulateError(error);

  assert.equal(result.status, 500);

  assert.deepEqual(result.body, {
    message: 'Erro interno do servidor.',
  });

  const body = JSON.stringify(result.body);

  assert.ok(!body.includes('SENHA_FICTICIA'));
  assert.ok(!body.includes('SELECT'));
  assert.ok(!body.includes('stack'));
});

test('11 - Resposta iniciada encaminha erro ao Express', () => {
  const error = new Error('Falha inesperada');

  const result = simulateError(error, true);

  assert.equal(result.nextError, error);
  assert.equal(result.status, null);
  assert.equal(result.body, null);
});

test('12 - Status HTTP invalido retorna 500 seguro', () => {
  const result = simulateError(
    new AppError('Detalhes internos', 999),
  );

  assert.equal(result.status, 500);

  assert.deepEqual(result.body, {
    message: 'Erro interno do servidor.',
  });
});
