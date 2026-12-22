import Sequelize, { Model } from 'sequelize';

class Order extends Model {
  static init(sequelize) {
    super.init(
      {
        user: {
          type: Sequelize.JSON,
          allowNull: false,
        },

        products: {
          type: Sequelize.JSON,
          allowNull: false,
        },

        status: {
          type: Sequelize.STRING,
          allowNull: false,
        },

        payment_intent_id: {
          type: Sequelize.STRING,
          allowNull: true,
          unique: true,
        },

        payment_status: {
          type: Sequelize.STRING,
          allowNull: false,
          defaultValue: 'Pendente',
        },
      },
      {
        sequelize,
        tableName: 'orders',
        timestamps: true,
        underscored: true,
      },
    );

    return this;
  }
}

export default Order;