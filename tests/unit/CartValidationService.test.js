import { test } from 'node:test';
import assert from 'node:assert/strict';

import CartValidationService from '../../src/app/services/CartValidationService.js';
import AppError from '../../src/app/errors/AppError.js';

function expectInvalid(products) {
  assert.throws(
    () => CartValidationService.validate(products),
    (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 400);
      return true;
    },
  );
}

test('01 - Carrinho valido e aceito', () => {
  const products = [
    { id: 1, quantity: 2 },
    { id: 2, quantity: 3 },
  ];

  assert.deepEqual(
    CartValidationService.validate(products),
    products,
  );
});

test('02 - Carrinho vazio e rejeitado', () => {
  expectInvalid([]);
});

test('03 - Carrinho ausente ou invalido e rejeitado', () => {
  for (const value of [undefined, null, {}, 'produto', 123]) {
    expectInvalid(value);
  }
});

test('04 - Mais de 50 produtos sao rejeitados', () => {
  const products = Array.from(
    { length: 51 },
    (_, index) => ({
      id: index + 1,
      quantity: 1,
    }),
  );

  expectInvalid(products);
});

test('05 - Limite de 50 produtos e aceito', () => {
  const products = Array.from(
    { length: 50 },
    (_, index) => ({
      id: index + 1,
      quantity: 1,
    }),
  );

  assert.equal(
    CartValidationService.validate(products).length,
    50,
  );
});

test('06 - Estruturas de produto invalidas sao rejeitadas', () => {
  for (const value of [null, undefined, [], 'produto', 123]) {
    expectInvalid([value]);
  }
});

test('07 - Identificadores invalidos sao rejeitados', () => {
  const invalidIds = [
    undefined,
    null,
    0,
    -1,
    1.5,
    '1',
    true,
    NaN,
    Infinity,
    2147483648,
  ];

  for (const id of invalidIds) {
    expectInvalid([{ id, quantity: 1 }]);
  }
});

test('08 - Identificador maximo permitido e aceito', () => {
  const products = [
    { id: 2147483647, quantity: 1 },
  ];

  assert.deepEqual(
    CartValidationService.validate(products),
    products,
  );
});

test('09 - Quantidades invalidas sao rejeitadas', () => {
  const invalidQuantities = [
    undefined,
    null,
    0,
    -1,
    1.5,
    '2',
    true,
    NaN,
    Infinity,
    100,
  ];

  for (const quantity of invalidQuantities) {
    expectInvalid([{ id: 1, quantity }]);
  }
});

test('10 - Quantidade maxima de 99 unidades e aceita', () => {
  const products = [{ id: 1, quantity: 99 }];

  assert.deepEqual(
    CartValidationService.validate(products),
    products,
  );
});

test('11 - Produtos duplicados sao rejeitados', () => {
  expectInvalid([
    { id: 1, quantity: 2 },
    { id: 1, quantity: 3 },
  ]);
});

test('12 - Preco enviado pelo cliente e ignorado', () => {
  const result = CartValidationService.validate([
    {
      id: 1,
      quantity: 2,
      price: 1,
    },
  ]);

  assert.deepEqual(result, [
    { id: 1, quantity: 2 },
  ]);
});

test('13 - Campos adicionais sao descartados', () => {
  const result = CartValidationService.validate([
    {
      id: 1,
      quantity: 2,
      admin: true,
      discount: 100,
      payment_status: 'Pago',
    },
  ]);

  assert.deepEqual(result, [
    { id: 1, quantity: 2 },
  ]);
});

test('14 - Validacao nao modifica o carrinho original', () => {
  const product = Object.freeze({
    id: 1,
    quantity: 2,
    price: 2500,
  });

  const products = Object.freeze([product]);

  const result = CartValidationService.validate(products);

  assert.notEqual(result, products);
  assert.notEqual(result[0], product);
  assert.equal(product.price, 2500);
});

test('15 - Ordem original dos produtos e preservada', () => {
  const products = [
    { id: 3, quantity: 1 },
    { id: 1, quantity: 2 },
    { id: 2, quantity: 4 },
  ];

  assert.deepEqual(
    CartValidationService.validate(products),
    products,
  );
});