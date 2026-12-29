'use strict';

if (process.env.NODE_ENV !== 'test') {
  throw new Error(
    'Esta configuracao so pode ser utilizada no ambiente de testes.',
  );
}

const password = process.env.MV_BURGUER_TEST_DB_PASSWORD;

if (typeof password !== 'string' || !password.trim()) {
  throw new Error(
    'A senha do banco de testes nao foi informada.',
  );
}

module.exports = {
  test: {
    dialect: 'postgres',
    host: '127.0.0.1',
    port: (process.env.MV_BURGUER_TEST_PORT === '55432' ? 55432 : 5432),
    username: 'mv_burguer_test',
    password,
    database: 'mv_burguer_test',

    dialectOptions: {
      ssl: false,
    },

    logging: false,

    define: {
      timestamps: true,
      underscored: true,
      underscoredAll: true,
    },

    pool: {
      max: 10,
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
  },
};