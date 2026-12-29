import AppError from "../errors/AppError.js";

const PAYMENT_CREATION_WINDOW_MS = 60 * 60 * 1000;

class CheckoutPaymentService {
  constructor({ checkoutService, checkoutModel, paymentService, database }) {
    this.checkoutService = checkoutService;
    this.checkoutModel = checkoutModel;
    this.paymentService = paymentService;
    this.database = database;
  }

  validateStatus(checkout) {
    if (!["pending", "payment_created"].includes(checkout.status)) {
      throw new AppError("Checkout indisponivel para pagamento.", 409);
    }
  }

  async createPayment({ checkoutId, userId }) {
    const checkout = await this.checkoutService.findOwnedCheckout({
      checkoutId,
      userId,
    });

    this.validateStatus(checkout);

    const paymentData = {
      checkoutId: checkout.id,
      userId: checkout.user_id,
      amount: checkout.amount,
    };

    if (checkout.payment_intent_id) {
      const payment = await this.paymentService.retrievePaymentIntent(
        checkout.payment_intent_id,
        paymentData,
      );

      return {
        checkoutId: checkout.id,
        paymentIntentId: payment.paymentIntentId,
        clientSecret: payment.clientSecret,
        status: payment.status,
        amount: checkout.amount,
        currency: checkout.currency,
      };
    }

    const createdAt = new Date(checkout.createdAt).getTime();
    const age = Date.now() - createdAt;

    if (!Number.isFinite(age) || age < 0 || age >= PAYMENT_CREATION_WINDOW_MS) {
      throw new AppError(
        "Checkout expirado. Pagamento requer verificacao.",
        409,
      );
    }

    const payment = await this.paymentService.createPaymentIntent(paymentData);

    this.paymentService.validatePaymentIntentId(payment.paymentIntentId);

    if (!payment.clientSecret) {
      throw new Error("Resposta de pagamento incompleta.");
    }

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

      this.validateStatus(currentCheckout);

      if (
        currentCheckout.amount !== paymentData.amount ||
        currentCheckout.currency !== "brl"
      ) {
        throw new AppError("Dados do checkout divergentes.", 409);
      }

      if (
        currentCheckout.payment_intent_id &&
        currentCheckout.payment_intent_id !== payment.paymentIntentId
      ) {
        throw new AppError("Checkout possui outro pagamento.", 409);
      }

      if (!currentCheckout.payment_intent_id) {
        await currentCheckout.update(
          {
            payment_intent_id: payment.paymentIntentId,
            status: "payment_created",
          },
          { transaction },
        );
      }

      return {
        checkoutId: currentCheckout.id,
        paymentIntentId: payment.paymentIntentId,
        clientSecret: payment.clientSecret,
        status: payment.status,
        amount: currentCheckout.amount,
        currency: currentCheckout.currency,
      };
    });
  }
}

export default CheckoutPaymentService;
