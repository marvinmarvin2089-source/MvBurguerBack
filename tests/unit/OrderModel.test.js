import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Sequelize } from 'sequelize';

import Order from '../../src/app/models/Order.js';

const sequelize = new Sequelize(
  'mv_burguer_test',
  'test_user',
  'test_password',
  {
    dialect: 'postgres',
    host: '127.0.0.1',
    port: 5432,
    logging: false,
  },
);

// Impede consultas reais durante os testes.
sequelize.query = async () => {
  throw new Error('Consultas ao banco nao sao permitidas neste teste.');
};

Order.init(sequelize);

const validOrder = () => ({
  user: {
    id: 'usuario-teste',
    name: 'Cliente Teste',
  },
  products: [
    {
      id: 1,
      name: 'Hamburguer Teste',
      price: 2500,
      quantity: 2,
    },
  ],
  status: 'Pedido recebido',
});

after(async () => {
  await sequelize.close();
});

test('01 - Modelo utiliza a tabela orders', () => {
  assert.equal(Order.getTableName(), 'orders');
});

test('02 - Identificador e chave primaria inteira', () => {
  const id = Order.rawAttributes.id;

  assert.equal(id.type.key, 'INTEGER');
  assert.equal(id.primaryKey, true);
  assert.equal(id.autoIncrement, true);
});

test('03 - Campos user e products utilizam JSON', () => {
  assert.equal(Order.rawAttributes.user.type.key, 'JSON');
  assert.equal(Order.rawAttributes.products.type.key, 'JSON');
});

test('04 - Campos obrigatorios nao permitem valores nulos', () => {
  const attributes = Order.rawAttributes;

  for (const field of [
    'user',
    'products',
    'status',
    'payment_status',
  ]) {
    assert.equal(attributes[field].allowNull, false);
  }
});

test('05 - Identificador de pagamento permite valores nulos', async () => {
  const order = Order.build({
    ...validOrder(),
    payment_intent_id: null,
  });

  await order.validate();

  assert.equal(order.payment_intent_id, null);
});

test('06 - Identificador de pagamento declara unicidade', () => {
  const attribute = Order.rawAttributes.payment_intent_id;

  assert.equal(attribute.type.key, 'STRING');
  assert.equal(attribute.unique, true);
});

test('07 - Status de pagamento padrao e Pendente', () => {
  const order = Order.build(validOrder());

  assert.equal(order.payment_status, 'Pendente');
});

test('08 - Timestamps utilizam colunas snake_case', () => {
  const attributes = Order.rawAttributes;

  assert.equal(Order.options.timestamps, true);
  assert.equal(attributes.createdAt.field, 'created_at');
  assert.equal(attributes.updatedAt.field, 'updated_at');
});

test('09 - Campos de pagamento possuem mapeamento correto', () => {
  const attributes = Order.rawAttributes;

  assert.equal(
    attributes.payment_intent_id.field,
    'payment_intent_id',
  );

  assert.equal(
    attributes.payment_status.field,
    'payment_status',
  );
});

test('10 - Pedido valido passa pela validacao do modelo', async () => {
  const order = Order.build(validOrder());

  await order.validate();
});

test('11 - Campos obrigatorios ausentes impedem validacao', async () => {
  for (const field of [
    'user',
    'products',
    'status',
    'payment_status',
  ]) {
    const order = Order.build({
      ...validOrder(),
      [field]: null,
    });

    await assert.rejects(
      () => order.validate(),
      (error) => {
        assert.equal(error.name, 'SequelizeValidationError');

        assert.ok(
          error.errors.some((item) => item.path === field),
        );

        return true;
      },
    );
  }
});

test('12 - Serializacao preserva campos esperados pelo frontend', () => {
  const data = validOrder();

  const order = Order.build({
    ...data,
    payment_intent_id: 'pi_teste_123',
    payment_status: 'Pendente',
  });

  const json = order.toJSON();

  assert.deepEqual(json.user, data.user);
  assert.deepEqual(json.products, data.products);
  assert.equal(json.status, data.status);
  assert.equal(json.payment_intent_id, 'pi_teste_123');
  assert.equal(json.payment_status, 'Pendente');
});