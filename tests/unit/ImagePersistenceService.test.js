import { test } from 'node:test';
import assert from 'node:assert/strict';
import ImagePersistenceService from '../../src/app/services/ImagePersistenceService.js';

const filename = '2004d98a-4ac7-425b-b843-42f557d386f6.png';
const file = { mimetype: 'image/png' };

function setup(failures = []) {
  const calls = [];
  const logs = [];
  const error = new Error('Falha simulada');

  function record(action) {
    calls.push(action);

    if (failures.includes(action)) {
      throw error;
    }
  }

  const transaction = {
    async commit() {
      record('commit');
    },

    async rollback() {
      record('rollback');
    },
  };

  const storage = {
    async upload() {
      record('upload');
      return filename;
    },

    async delete(key) {
      assert.equal(key, filename);
      record('delete');
    },
  };

  const database = {
    async transaction() {
      record('transaction');
      return transaction;
    },
  };

  const logger = {
    error(message) {
      logs.push(message);
    },

    warn(message) {
      logs.push(message);
    },
  };

  const service = new ImagePersistenceService({
    storage,
    database,
    logger,
  });

  async function save(key, tx) {
    assert.equal(tx, transaction);
    record('save');
    return { id: 1, path: key };
  }

  return { service, save, calls, logs, error };
}

test('01 - Upload e gravacao bem-sucedidos', async () => {
  const { service, save, calls } = setup();

  const result = await service.persist(file, save);

  assert.equal(result.path, filename);
  assert.deepEqual(calls, [
    'upload', 'transaction', 'save', 'commit'
  ]);
});

test('02 - Falha no upload impede gravacao', async () => {
  const { service, save, calls, error } = setup(['upload']);

  await assert.rejects(
    service.persist(file, save),
    (err) => err === error
  );

  assert.deepEqual(calls, ['upload']);
});

test('03 - Falha ao iniciar transacao compensa upload', async () => {
  const { service, save, calls, error } = setup(['transaction']);

  await assert.rejects(
    service.persist(file, save),
    (err) => err === error
  );

  assert.deepEqual(calls, [
    'upload', 'transaction', 'delete'
  ]);
});

test('04 - Falha na gravacao executa rollback e compensacao', async () => {
  const { service, save, calls, error } = setup(['save']);

  await assert.rejects(
    service.persist(file, save),
    (err) => err === error
  );

  assert.deepEqual(calls, [
    'upload', 'transaction', 'save', 'rollback', 'delete'
  ]);
});

test('05 - Falha no rollback preserva imagem', async () => {
  const { service, save, calls, logs, error } =
    setup(['save', 'rollback']);

  await assert.rejects(
    service.persist(file, save),
    (err) => err === error
  );

  assert.deepEqual(calls, [
    'upload', 'transaction', 'save', 'rollback'
  ]);

  assert.equal(logs.length, 2);
});

test('06 - Falha no commit preserva imagem', async () => {
  const { service, save, calls, logs, error } =
    setup(['commit']);

  await assert.rejects(
    service.persist(file, save),
    (err) => err === error
  );

  assert.deepEqual(calls, [
    'upload', 'transaction', 'save', 'commit'
  ]);

  assert.equal(logs.length, 1);
});

test('07 - Falha na compensacao preserva erro original', async () => {
  const { service, save, calls, logs, error } =
    setup(['save', 'delete']);

  await assert.rejects(
    service.persist(file, save),
    (err) => err === error
  );

  assert.deepEqual(calls, [
    'upload', 'transaction', 'save', 'rollback', 'delete'
  ]);

  assert.equal(logs.length, 1);
});

test('08 - Atualizacao sem nova imagem', async () => {
  const { service, save, calls } = setup();

  const result = await service.persist(null, save);

  assert.equal(result.path, undefined);

  assert.deepEqual(calls, [
    'transaction', 'save', 'commit'
  ]);
});

test('09 - Falha sem nova imagem nao executa exclusao', async () => {
  const { service, save, calls, error } = setup(['save']);

  await assert.rejects(
    service.persist(null, save),
    (err) => err === error
  );

  assert.deepEqual(calls, [
    'transaction', 'save', 'rollback'
  ]);
});
