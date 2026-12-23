
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';

const { default: OrderImageService } = await import(
  '../../src/app/services/OrderImageService.js'
);

const { default: StorageService } = await import(
  '../../src/app/services/StorageService.js'
);

const { storageClient } = await import(
  '../../src/config/storage.js'
);

const FILENAME =
  'd920bf8e-8578-4baa-bb6e-7c6acb589863-drink_1.png';

const LEGACY_URL =
  `http://localhost:3001/products-files/${FILENAME}`;

const STORAGE_URL =
  StorageService.getPublicUrl(FILENAME);

test('01 - Recupera imagem antiga do localhost', () => {
  assert.equal(
    OrderImageService.resolveUrl(LEGACY_URL),
    STORAGE_URL,
  );
});

test('02 - Recupera imagem antiga do 127.0.0.1', () => {
  assert.equal(
    OrderImageService.resolveUrl(
      `http://127.0.0.1:3001/products-files/${FILENAME}`,
    ),
    STORAGE_URL,
  );
});

test('03 - Preserva URL valida do armazenamento', () => {
  assert.equal(
    OrderImageService.resolveUrl(STORAGE_URL),
    STORAGE_URL,
  );
});

test('04 - Valores ausentes ou invalidos retornam null', () => {
  for (const value of [
    null,
    undefined,
    '',
    ' ',
    123,
    {},
    [],
    'imagem.png',
  ]) {
    assert.equal(
      OrderImageService.resolveUrl(value),
      null,
    );
  }
});

test('05 - Servidores desconhecidos sao rejeitados', () => {
  const invalidUrls = [
    `https://example.com/${FILENAME}`,
    `http://localhost:3002/products-files/${FILENAME}`,
    `http://localhost.example.com:3001/products-files/${FILENAME}`,
    `https://localhost:3001/products-files/${FILENAME}`,
  ];

  for (const url of invalidUrls) {
    assert.equal(
      OrderImageService.resolveUrl(url),
      null,
    );
  }
});

test('06 - Caminhos desconhecidos sao rejeitados', () => {
  const invalidUrls = [
    `http://localhost:3001/uploads/${FILENAME}`,
    `http://localhost:3001/categories-files/${FILENAME}`,
    `http://localhost:3001/products-files/sub/${FILENAME}`,
  ];

  for (const url of invalidUrls) {
    assert.equal(
      OrderImageService.resolveUrl(url),
      null,
    );
  }
});

test('07 - Credenciais na URL sao rejeitadas', () => {
  assert.equal(
    OrderImageService.resolveUrl(
      `http://user:password@localhost:3001/products-files/${FILENAME}`,
    ),
    null,
  );
});

test('08 - Parametros e fragmentos sao rejeitados', () => {
  for (const url of [
    `${LEGACY_URL}?token=123`,
    `${LEGACY_URL}#imagem`,
    `${STORAGE_URL}?token=123`,
    `${STORAGE_URL}#imagem`,
  ]) {
    assert.equal(
      OrderImageService.resolveUrl(url),
      null,
    );
  }
});

test('09 - Tentativas de manipulacao de caminho sao rejeitadas', () => {
  const invalidNames = [
    '../imagem.png',
    '%2e%2e/imagem.png',
    'pasta%2Fimagem.png',
    'pasta%5Cimagem.png',
    'imagem%00.png',
    'imagem..png',
    '%ZZ.png',
  ];

  for (const filename of invalidNames) {
    assert.equal(
      OrderImageService.resolveUrl(
        `http://localhost:3001/products-files/${filename}`,
      ),
      null,
    );
  }
});

test('10 - Extensoes nao permitidas sao rejeitadas', () => {
  for (const filename of [
    'arquivo.exe',
    'arquivo.svg',
    'arquivo.html',
    'arquivo.js',
    'arquivo.pdf',
  ]) {
    assert.equal(
      OrderImageService.resolveUrl(
        `http://localhost:3001/products-files/${filename}`,
      ),
      null,
    );
  }
});

test('11 - Formatos de imagem permitidos sao aceitos', () => {
  for (const extension of [
    'jpg',
    'jpeg',
    'png',
    'webp',
  ]) {
    const filename = `produto.${extension}`;

    assert.equal(
      OrderImageService.resolveUrl(
        `http://localhost:3001/products-files/${filename}`,
      ),
      StorageService.getPublicUrl(filename),
    );
  }
});

test('12 - Nome com espaco codificado e recuperado', () => {
  assert.equal(
    OrderImageService.resolveUrl(
      'http://localhost:3001/products-files/produto%20teste.png',
    ),
    StorageService.getPublicUrl('produto teste.png'),
  );
});

test('13 - Dados historicos dos produtos sao preservados', () => {
  const products = [
    {
      id: 19,
      name: 'Refrigerantes',
      price: 590,
      category: 'Bebidas',
      quantity: 1,
      url: LEGACY_URL,
    },
  ];

  const result =
    OrderImageService.normalizeProducts(products);

  assert.deepEqual(result, [
    {
      ...products[0],
      url: STORAGE_URL,
    },
  ]);
});

test('14 - Produtos originais nao sao modificados', () => {
  const product = Object.freeze({
    id: 19,
    name: 'Refrigerantes',
    price: 590,
    quantity: 1,
    url: LEGACY_URL,
  });

  const products = Object.freeze([product]);

  const result =
    OrderImageService.normalizeProducts(products);

  assert.notEqual(result, products);
  assert.notEqual(result[0], product);
  assert.equal(product.url, LEGACY_URL);
  assert.equal(result[0].url, STORAGE_URL);
});

test('15 - Imagem invalida nao remove dados do produto', () => {
  const product = {
    id: 19,
    name: 'Refrigerantes',
    price: 590,
    quantity: 2,
    url: 'https://example.com/imagem.png',
  };

  const result =
    OrderImageService.normalizeProducts([product]);

  assert.deepEqual(result[0], {
    ...product,
    url: null,
  });
});

test('16 - Lista vazia permanece vazia', () => {
  assert.deepEqual(
    OrderImageService.normalizeProducts([]),
    [],
  );
});

test('17 - Estruturas inesperadas sao preservadas', () => {
  for (const value of [
    null,
    undefined,
    'invalido',
    123,
    {},
  ]) {
    assert.equal(
      OrderImageService.normalizeProducts(value),
      value,
    );
  }
});

test('18 - Normalizacao repetida produz o mesmo resultado', () => {
  const products = [
    {
      id: 19,
      url: LEGACY_URL,
    },
  ];

  const first =
    OrderImageService.normalizeProducts(products);

  const second =
    OrderImageService.normalizeProducts(first);

  assert.deepEqual(first, second);
});

test('19 - Nenhuma operacao externa de armazenamento e realizada', (t) => {
  const send = t.mock.method(
    storageClient,
    'send',
    async () => {
      throw new Error('Operacao externa proibida');
    },
  );

  OrderImageService.resolveUrl(LEGACY_URL);
  OrderImageService.resolveUrl(STORAGE_URL);

  OrderImageService.normalizeProducts([
    { id: 19, url: LEGACY_URL },
    { id: 22, url: null },
  ]);

  assert.equal(send.mock.callCount(), 0);
});
