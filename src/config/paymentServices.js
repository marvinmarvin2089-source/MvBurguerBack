import 'dotenv/config';

import database from '../database/index.js';
import { stripeClient } from './stripe.js';

import Product from '../app/models/Product.js';
import Category from '../app/models/Category.js';
import Checkout from '../app/models/Checkout.js';
import Order from '../app/models/Order.js';
import User from '../app/models/User.js';

import CartPricingService from '../app/services/CartPricingService.js';
import CheckoutService from '../app/services/CheckoutService.js';
import PaymentService from '../app/services/PaymentService.js';
import CheckoutPaymentService from '../app/services/CheckoutPaymentService.js';
import OrderFinalizationService from '../app/services/OrderFinalizationService.js';
import StripeWebhookService from '../app/services/StripeWebhookService.js';

import StripeWebhookController from '../app/controllers/StripeWebhookController.js';

import CheckoutController from '../app/controllers/CheckoutController.js';

const cartPricingService = new CartPricingService({
  productModel: Product,
  categoryModel: Category,
});

const checkoutService = new CheckoutService({
  checkoutModel: Checkout,
  cartPricingService,
  database: database.connection,
});

const paymentService = new PaymentService({
  stripe: stripeClient,
});

const checkoutPaymentService = new CheckoutPaymentService({
  checkoutService,
  checkoutModel: Checkout,
  paymentService,
  database: database.connection,
});

const orderFinalizationService = new OrderFinalizationService({
  checkoutService,
  checkoutModel: Checkout,
  orderModel: Order,
  userModel: User,
  paymentService,
  database: database.connection,
});

const stripeWebhookService = new StripeWebhookService({
  stripe: stripeClient,
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET?.trim(),
  orderFinalizationService,
});

const stripeWebhookController = new StripeWebhookController({
  stripeWebhookService,
});

const checkoutController = new CheckoutController({
  checkoutService,
  checkoutPaymentService,
  orderFinalizationService,
});

export {
  cartPricingService,
  checkoutService,
  paymentService,
  checkoutPaymentService,
  orderFinalizationService,
  stripeWebhookService,
  stripeWebhookController,
  checkoutController,
};