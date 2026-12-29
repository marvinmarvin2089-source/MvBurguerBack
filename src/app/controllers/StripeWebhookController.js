class StripeWebhookController {
  constructor({ stripeWebhookService }) {
    this.stripeWebhookService = stripeWebhookService;

    this.handle = this.handle.bind(this);
  }

  async handle(request, response) {
    const result = await this.stripeWebhookService.process({
      rawBody: request.body,
      signature: request.headers["stripe-signature"],
    });

    return response.status(200).json(result);
  }
}

export default StripeWebhookController;