import Sequelize, { Model } from "sequelize";

class Checkout extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: Sequelize.UUID,
          primaryKey: true,
          allowNull: false,
        },

        user_id: {
          type: Sequelize.UUID,
          allowNull: false,
        },

        idempotency_key: {
          type: Sequelize.UUID,
          allowNull: false,
          validate: {
            isUUID: 4,
          },
        },

        cart_fingerprint: {
          type: Sequelize.STRING(64),
          allowNull: false,
          validate: {
            is: /^[0-9a-f]{64}$/,
          },
        },

        products: {
          type: Sequelize.JSONB,
          allowNull: false,
        },

        subtotal: {
          type: Sequelize.INTEGER,
          allowNull: false,
        },

        delivery_fee: {
          type: Sequelize.INTEGER,
          allowNull: false,
        },

        amount: {
          type: Sequelize.INTEGER,
          allowNull: false,
        },

        currency: {
          type: Sequelize.STRING(3),
          allowNull: false,
          defaultValue: "brl",
        },

        payment_intent_id: {
          type: Sequelize.STRING,
          allowNull: true,
          unique: true,
        },

        status: {
          type: Sequelize.STRING(30),
          allowNull: false,
          defaultValue: "pending",
          validate: {
            isIn: [["pending", "payment_created", "completed", "cancelled"]],
          },
        },
      },
      {
        sequelize,
        tableName: "checkouts",
        timestamps: true,
        underscored: true,
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.User, {
      foreignKey: "user_id",
      as: "user",
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    });
  }
}

export default Checkout;
