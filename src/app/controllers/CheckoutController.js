import AppError from "../errors/AppError.js";

class CheckoutController {
  constructor({
    checkoutService,
    checkoutPaymentService,
    orderFinalizationService,
  }) {
    this.checkoutService = checkoutService;
    this.checkoutPaymentService = checkoutPaymentService;
    this.orderFinalizationService = orderFinalizationService;

    this.store = this.store.bind(this);
    this.show = this.show.bind(this);
    this.payment = this.payment.bind(this);
    this.finalize = this.finalize.bind(this);
  }

  getUserId(request) {
    if (
      typeof request.userId !== "string" ||
      !request.userId
    ) {
      throw new AppError("Usuario nao autenticado.", 401);
    }

    return request.userId;
  }

  serializeCheckout(checkout) {
    return {
      id: checkout.id,
      products: checkout.products,
      subtotal: checkout.subtotal,
      deliveryFee: checkout.delivery_fee,
      amount: checkout.amount,
      currency: checkout.currency,
      status: checkout.status,
      paymentIntentId: checkout.payment_intent_id,
    };
  }

  async store(request, response) {
    const userId = this.getUserId(request);

    const checkout = await this.checkoutService.create({
      userId,
      products: request.body?.products,
      idempotencyKey: request.headers["idempotency-key"],
    });

    return response.status(200).json(
      this.serializeCheckout(checkout),
    );
  }

  async show(request, response) {
    const userId = this.getUserId(request);

    const checkout = await this.checkoutService.findOwnedCheckout({
      checkoutId: request.params.id,
      userId,
    });

    return response.status(200).json(
      this.serializeCheckout(checkout),
    );
  }

  async payment(request, response) {
    const userId = this.getUserId(request);

    const payment = await this.checkoutPaymentService.createPayment({
      checkoutId: request.params.id,
      userId,
    });

    return response.status(200).json({
      checkoutId: payment.checkoutId,
      paymentIntentId: payment.paymentIntentId,
      clientSecret: payment.clientSecret,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
    });
  }

  async finalize(request, response) {
    const userId = this.getUserId(request);

    const order = await this.orderFinalizationService.finalize({
      checkoutId: request.params.id,
      userId,
      expectedPaymentIntentId:
        request.body?.paymentIntentId ?? null,
    });

    return response.status(200).json({
      id: order.id,
      status: order.status,
      payment_status: order.payment_status,
      payment_intent_id: order.payment_intent_id,
    });
  }
}

export default CheckoutController;