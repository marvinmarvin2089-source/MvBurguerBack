import AppError from "../errors/AppError.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAYMENT_INTENT_PATTERN = /^pi_[a-zA-Z0-9]+$/;

const MIN_AMOUNT = 50;
const MAX_AMOUNT = 99999999;
const CURRENCY = "brl";

class PaymentService {
  constructor({ stripe }) {
    this.stripe = stripe;
  }

  validateCheckout({ checkoutId, userId, amount }) {
    if (typeof checkoutId !== "string" || !UUID_PATTERN.test(checkoutId)) {
      throw new AppError("Checkout invalido.", 400);
    }

    if (typeof userId !== "string" || !UUID_PATTERN.test(userId)) {
      throw new AppError("Usuario invalido.", 400);
    }

    if (
      !Number.isSafeInteger(amount) ||
      amount < MIN_AMOUNT ||
      amount > MAX_AMOUNT
    ) {
      throw new AppError("Valor do pagamento invalido.", 400);
    }
  }

  validatePaymentIntentId(paymentIntentId) {
    if (
      typeof paymentIntentId !== "string" ||
      !PAYMENT_INTENT_PATTERN.test(paymentIntentId)
    ) {
      throw new AppError("Identificador de pagamento invalido.", 400);
    }
  }

  validatePayment(payment, checkout) {
    if (payment.livemode !== false) {
      throw new AppError("Ambiente de pagamento nao permitido.", 409);
    }

    if (
      payment.metadata?.checkoutId !== checkout.checkoutId ||
      payment.metadata?.userId !== checkout.userId
    ) {
      throw new AppError("Pagamento nao pertence ao checkout informado.", 409);
    }

    if (payment.amount !== checkout.amount || payment.currency !== CURRENCY) {
      throw new AppError("Valor ou moeda do pagamento divergente.", 409);
    }
  }

  async createPaymentIntent(checkout) {
    this.validateCheckout(checkout);

    const { checkoutId, userId, amount } = checkout;

    const payment = await this.stripe.paymentIntents.create(
  {
    amount,
    currency: CURRENCY,
    metadata: {
      checkoutId,
      userId,
    },
  },
  {
    idempotencyKey: `mv-burguer-checkout-${checkoutId}`,
  },
);
    this.validatePayment(payment, checkout);

    return {
      paymentIntentId: payment.id,
      clientSecret: payment.client_secret,
      status: payment.status,
    };
  }

  async retrievePaymentIntent(paymentIntentId, checkout) {
    this.validateCheckout(checkout);
    this.validatePaymentIntentId(paymentIntentId);

    const payment = await this.stripe.paymentIntents.retrieve(paymentIntentId);

    if (payment.id !== paymentIntentId) {
      throw new AppError("Identificador de pagamento divergente.", 409);
    }

    this.validatePayment(payment, checkout);

    if (payment.status === "canceled") {
      throw new AppError("Pagamento cancelado.", 409);
    }

    return {
      paymentIntentId: payment.id,
      clientSecret: payment.client_secret,
      status: payment.status,
    };
  }

  async verifyPayment(paymentIntentId, checkout) {
    this.validateCheckout(checkout);
    this.validatePaymentIntentId(paymentIntentId);

    const payment = await this.stripe.paymentIntents.retrieve(paymentIntentId);

    if (payment.id !== paymentIntentId) {
      throw new AppError("Identificador de pagamento divergente.", 409);
    }

    this.validatePayment(payment, checkout);

    if (payment.status !== "succeeded") {
      throw new AppError("Pagamento ainda nao confirmado.", 409);
    }

    if (payment.amount_received !== checkout.amount) {
      throw new AppError("Valor recebido divergente.", 409);
    }

    return {
      paymentIntentId: payment.id,
      status: payment.status,
      amount: payment.amount_received,
      currency: payment.currency,
    };
  }
}

export default PaymentService;
