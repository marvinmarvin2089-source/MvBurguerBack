"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "checkouts",
        {
          id: {
            type: Sequelize.UUID,
            primaryKey: true,
            allowNull: false,
          },

          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "users",
              key: "id",
            },
            onUpdate: "CASCADE",
            onDelete: "RESTRICT",
          },

          idempotency_key: {
            type: Sequelize.UUID,
            allowNull: false,
          },

          cart_fingerprint: {
            type: Sequelize.STRING(64),
            allowNull: false,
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
          },

          created_at: {
            type: Sequelize.DATE,
            allowNull: false,
          },

          updated_at: {
            type: Sequelize.DATE,
            allowNull: false,
          },
        },
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
          ALTER TABLE checkouts

        ADD CONSTRAINT checkouts_user_idempotency_unique
        UNIQUE (user_id, idempotency_key),

        ADD CONSTRAINT checkouts_valid_fingerprint
        CHECK (cart_fingerprint ~ '^[0-9a-f]{64}$'),

          ADD CONSTRAINT checkouts_valid_amounts
          CHECK (
            subtotal >= 0
            AND delivery_fee >= 0
            AND amount BETWEEN 50 AND 99999999
            AND amount::bigint =
                subtotal::bigint + delivery_fee::bigint
          ),

          ADD CONSTRAINT checkouts_valid_currency
          CHECK (currency = 'brl'),

          ADD CONSTRAINT checkouts_valid_products
          CHECK (
            CASE
              WHEN jsonb_typeof(products) = 'array'
              THEN jsonb_array_length(products) > 0
              ELSE false
            END
          ),

          ADD CONSTRAINT checkouts_valid_status
          CHECK (
            status IN (
              'pending',
              'payment_created',
              'completed',
              'cancelled'
            )
          ),

          ADD CONSTRAINT checkouts_payment_required
          CHECK (
            status NOT IN ('payment_created', 'completed')
            OR payment_intent_id IS NOT NULL
          );
          `,
        { transaction },
      );

      await queryInterface.addIndex("checkouts", ["user_id", "created_at"], {
        name: "checkouts_user_created_at_idx",
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("checkouts", {
        transaction,
      });
    });
  },
};
