import AppError from "../errors/AppError.js";
import OrderImageService from "./OrderImageService.js";

class OrderFinalizationService {
  constructor({
    checkoutService,
    checkoutModel,
    orderModel,
    userModel,
    paymentService,
    database,
  }) {
    this.checkoutService = checkoutService;
    this.checkoutModel = checkoutModel;
    this.orderModel = orderModel;
    this.userModel = userModel;
    this.paymentService = paymentService;
    this.database = database;
  }

  async finalize({ checkoutId, userId, expectedPaymentIntentId = null }) {
    const checkout = await this.checkoutService.findOwnedCheckout({
      checkoutId,
      userId,
    });

    const recoveringPayment =
      checkout.status === "pending" &&
      !checkout.payment_intent_id &&
      expectedPaymentIntentId !== null;

    if (
      !recoveringPayment &&
      (!["payment_created", "completed"].includes(checkout.status) ||
        !checkout.payment_intent_id)
    ) {
      throw new AppError("Checkout indisponivel para finalizacao.", 409);
    }

    const paymentIntentId =
      checkout.payment_intent_id ?? expectedPaymentIntentId;

    if (
      expectedPaymentIntentId !== null &&
      expectedPaymentIntentId !== paymentIntentId
    ) {
      throw new AppError("Identificador do pagamento divergente.", 409);
    }

    const payment = await this.paymentService.verifyPayment(paymentIntentId, {
      checkoutId: checkout.id,
      userId: checkout.user_id,
      amount: checkout.amount,
    });

    return this.database.transaction(async (transaction) => {
      const currentCheckout = await this.checkoutModel.findOne({
        where: {
          id: checkoutId,
          user_id: userId,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!currentCheckout) {
        throw new AppError("Checkout nao encontrado.", 404);
      }

      const canRecoverPayment =
        recoveringPayment &&
        currentCheckout.status === "pending" &&
        !currentCheckout.payment_intent_id;

      if (
        (!canRecoverPayment &&
          currentCheckout.payment_intent_id !== payment.paymentIntentId) ||
        currentCheckout.amount !== payment.amount ||
        currentCheckout.currency !== payment.currency
      ) {
        throw new AppError("Dados do pagamento divergentes.", 409);
      }

      if (
        !canRecoverPayment &&
        !["payment_created", "completed"].includes(currentCheckout.status)
      ) {
        throw new AppError("Checkout indisponivel para finalizacao.", 409);
      }

      const existingOrder = await this.orderModel.findOne({
        where: {
          payment_intent_id: payment.paymentIntentId,
        },
        transaction,
      });

      if (existingOrder) {
        if (
          existingOrder.user?.id !== currentCheckout.user_id ||
          currentCheckout.status !== "completed"
        ) {
          throw new AppError("Pedido existente requer verificacao.", 409);
        }

        return existingOrder;
      }

      if (currentCheckout.status === "completed") {
        throw new AppError(
          "Checkout concluido sem pedido correspondente.",
          409,
        );
      }

      const user = await this.userModel.findByPk(currentCheckout.user_id, {
        attributes: ["id", "name"],
        transaction,
      });

      if (!user) {
        throw new AppError("Usuario nao encontrado.", 404);
      }

      const order = await this.orderModel.create(
        {
          user: {
            id: user.id,
            name: user.name,
          },
          products: OrderImageService.normalizeProducts(
            currentCheckout.products,
          ),
          status: "Pedido recebido",
          payment_intent_id: payment.paymentIntentId,
          payment_status: "Aprovado",
        },
        { transaction },
      );

      await currentCheckout.update(
        {
          ...(canRecoverPayment
            ? { payment_intent_id: payment.paymentIntentId }
            : {}),
          status: "completed",
        },
        { transaction },
      );

      return order;
    });
  }
}

export default OrderFinalizationService;