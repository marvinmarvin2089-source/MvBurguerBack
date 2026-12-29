import { Sequelize } from 'sequelize';

import Category from '../app/models/Category.js';
import Product from '../app/models/Product.js';
import User from '../app/models/User.js';
import Order from '../app/models/Order.js';
import Checkout from '../app/models/Checkout.js';

const isTestEnvironment = process.env.NODE_ENV === 'test';

const databaseConfig = isTestEnvironment
  ? (await import('../config/database.test.cjs')).default.test
  : (await import('../config/database.cjs')).default;

if (isTestEnvironment) {
  if (
    databaseConfig.host !== '127.0.0.1' ||
    databaseConfig.port !== (process.env.MV_BURGUER_TEST_PORT === '55432' ? 55432 : 5432) ||
    databaseConfig.database !== 'mv_burguer_test' ||
    databaseConfig.username !== 'mv_burguer_test'
  ) {
    throw new Error(
      'Configuracao insegura do banco de testes.',
    );
  }
}

const models = [User, Product, Category, Order, Checkout];

class Database {
  constructor() {
    this.init();
  }

  init() {
    this.connection = new Sequelize(databaseConfig);

    models
      .map((model) => model.init(this.connection))
      .map(
        (model) =>
          model.associate &&
          model.associate(this.connection.models),
      );
  }
}

export default new Database();