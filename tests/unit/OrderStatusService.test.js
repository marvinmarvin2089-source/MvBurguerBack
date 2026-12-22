import { test } from 'node:test';
import assert from 'node:assert/strict';

import OrderStatusService from '../../src/app/services/OrderStatusService.js';
import AppError from '../../src/app/errors/AppError.js';

const validStatuses = [
  'Pedido recebido',
  'Em preparação',
  'A caminho',
  'Entregue',
  'Cancelado',
];

function expectError(action, statusCode) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, statusCode);
    return true;
  });
}

test('01 - Todos os status oficiais sao aceitos', () => {
  for (const status of validStatuses) {
    assert.equal(OrderStatusService.isValid(status), true);
    assert.equal(OrderStatusService.validate(status), status);
  }
});

test('02 - Status invalidos sao rejeitados', () => {
  const invalidStatuses = [
    undefined,
    null,
    '',
    ' ',
    123,
    true,
    {},
    [],
    'Status inventado',
    'pedido recebido',
    'Pedido recebido ',
  ];

  for (const status of invalidStatuses) {
    assert.equal(OrderStatusService.isValid(status), false);

    expectError(
      () => OrderStatusService.validate(status),
      400,
    );
  }
});

test('03 - Todos nao e um status de pedido', () => {
  expectError(
    () => OrderStatusService.validate('Todos'),
    400,
  );
});

test('04 - Pedido recebido pode entrar em preparacao', () => {
  assert.equal(
    OrderStatusService.validateTransition(
      'Pedido recebido',
      'Em preparação',
    ),
    'Em preparação',
  );
});

test('05 - Pedido em preparacao pode sair para entrega', () => {
  assert.equal(
    OrderStatusService.validateTransition(
      'Em preparação',
      'A caminho',
    ),
    'A caminho',
  );
});

test('06 - Pedido a caminho pode ser entregue', () => {
  assert.equal(
    OrderStatusService.validateTransition(
      'A caminho',
      'Entregue',
    ),
    'Entregue',
  );
});

test('07 - Pedido recebido pode ser cancelado', () => {
  assert.equal(
    OrderStatusService.validateTransition(
      'Pedido recebido',
      'Cancelado',
    ),
    'Cancelado',
  );
});

test('08 - Pedido em preparacao pode ser cancelado', () => {
  assert.equal(
    OrderStatusService.validateTransition(
      'Em preparação',
      'Cancelado',
    ),
    'Cancelado',
  );
});

test('09 - Pedido nao pode pular etapas', () => {
  expectError(
    () => OrderStatusService.validateTransition(
      'Pedido recebido',
      'Entregue',
    ),
    409,
  );
});

test('10 - Pedido nao pode retornar para etapa anterior', () => {
  expectError(
    () => OrderStatusService.validateTransition(
      'A caminho',
      'Em preparação',
    ),
    409,
  );
});

test('11 - Pedido entregue nao pode mudar de status', () => {
  for (const status of validStatuses) {
    if (status === 'Entregue') continue;

    expectError(
      () => OrderStatusService.validateTransition(
        'Entregue',
        status,
      ),
      409,
    );
  }
});

test('12 - Pedido cancelado nao pode ser reaberto', () => {
  for (const status of validStatuses) {
    if (status === 'Cancelado') continue;

    expectError(
      () => OrderStatusService.validateTransition(
        'Cancelado',
        status,
      ),
      409,
    );
  }
});

test('13 - Pedido a caminho nao pode ser cancelado', () => {
  expectError(
    () => OrderStatusService.validateTransition(
      'A caminho',
      'Cancelado',
    ),
    409,
  );
});

test('14 - Repeticao do mesmo status e permitida', () => {
  for (const status of validStatuses) {
    assert.equal(
      OrderStatusService.validateTransition(status, status),
      status,
    );
  }
});

test('15 - Status antigos exigem revisao', () => {
  const legacyStatuses = [
    'Pagamento aprovado',
    'Pedido Pronto',
    'Em Preparação',
    'Pedido à Caminho',
  ];

  for (const status of legacyStatuses) {
    expectError(
      () => OrderStatusService.validateTransition(
        status,
        'Entregue',
      ),
      409,
    );
  }
});

test('16 - Novo status invalido retorna 400', () => {
  expectError(
    () => OrderStatusService.validateTransition(
      'Pedido recebido',
      'Todos',
    ),
    400,
  );
});

test('17 - Lista de transicoes permitidas esta correta', () => {
  const expected = [
    ['Pedido recebido', ['Em preparação', 'Cancelado']],
    ['Em preparação', ['A caminho', 'Cancelado']],
    ['A caminho', ['Entregue']],
    ['Entregue', []],
    ['Cancelado', []],
  ];

  for (const [status, transitions] of expected) {
    assert.deepEqual(
      OrderStatusService.getAllowedTransitions(status),
      transitions,
    );
  }
});

test('18 - Status atual desconhecido retorna 409', () => {
  expectError(
    () => OrderStatusService.getAllowedTransitions('Desconhecido'),
    409,
  );
});

test('19 - Lista retornada nao altera as regras internas', () => {
  const transitions =
    OrderStatusService.getAllowedTransitions('Pedido recebido');

  transitions.push('Entregue');

  assert.deepEqual(
    OrderStatusService.getAllowedTransitions('Pedido recebido'),
    ['Em preparação', 'Cancelado'],
  );
});

test('20 - Todas as combinacoes de transicao sao verificadas', () => {
  const allowed = {
    'Pedido recebido': ['Em preparação', 'Cancelado'],
    'Em preparação': ['A caminho', 'Cancelado'],
    'A caminho': ['Entregue'],
    'Entregue': [],
    'Cancelado': [],
  };

  for (const current of validStatuses) {
    for (const next of validStatuses) {
      if (current === next || allowed[current].includes(next)) {
        assert.equal(
          OrderStatusService.validateTransition(current, next),
          next,
        );
      } else {
        expectError(
          () => OrderStatusService.validateTransition(current, next),
          409,
        );
      }
    }
  }
});