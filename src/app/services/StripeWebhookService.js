import AppError from "../errors/AppError.js";

class StripeWebhookService {
  constructor({ stripe, webhookSecret, orderFinalizationService }) {
    this.stripe = stripe;
    this.webhookSecret = webhookSecret;
    this.orderFinalizationService = orderFinalizationService;
  }

  async process({ rawBody, signature }) {
    if (!this.webhookSecret) {
      throw new Error("Webhook do Stripe nao configurado.");
    }

    if (
      !Buffer.isBuffer(rawBody) ||
      typeof signature !== "string" ||
      !signature
    ) {
      throw new AppError("Webhook invalido.", 400);
    }

    let event;

    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.webhookSecret,
      );
    } catch {
      throw new AppError("Assinatura do webhook invalida.", 400);
    }

    if (event.livemode !== false) {
      throw new AppError(
        "Ambiente de pagamento nao permitido.",
        409,
      );
    }

    if (event.type !== "payment_intent.succeeded") {
      return {
        received: true,
        processed: false,
      };
    }

    const payment = event.data.object;

    const checkoutId = payment.metadata?.checkoutId;
    const userId = payment.metadata?.userId;

    if (!checkoutId || !userId) {
      return {
        received: true,
        processed: false,
      };
    }

    await this.orderFinalizationService.finalize({
      checkoutId,
      userId,
      expectedPaymentIntentId: payment.id,
    });

    return {
      received: true,
      processed: true,
    };
  }
}

export default StripeWebhookService;