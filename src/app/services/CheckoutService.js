import { randomUUID, createHash } from "node:crypto";
import AppError from "../errors/AppError.js";
import CartValidationService from "./CartValidationService.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IDEMPOTENCY_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MIN_AMOUNT = 50;
const MAX_AMOUNT = 99999999;

class CheckoutService {
  constructor({ checkoutModel, cartPricingService, database }) {
    this.checkoutModel = checkoutModel;
    this.cartPricingService = cartPricingService;
    this.database = database;
  }

  validateId(value, message) {
    if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
      throw new AppError(message, 400);
    }
  }

  validateIdempotencyKey(key) {
    if (typeof key !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
      throw new AppError("Chave de idempotencia invalida.", 400);
    }

    return key.toLowerCase();
  }

  createCartFingerprint(products) {
    const validatedProducts = CartValidationService.validate(products);

    const normalizedProducts = validatedProducts.sort((a, b) => a.id - b.id);

    return createHash("sha256")
      .update(JSON.stringify(normalizedProducts), "utf8")
      .digest("hex");
  }

  validateExistingCheckout(checkout, fingerprint) {
    if (checkout.cart_fingerprint !== fingerprint) {
      throw new AppError(
        "Chave de idempotencia ja utilizada com outro carrinho.",
        409,
      );
    }

    return checkout;
  }

  validatePricing(pricing) {
    const { products, subtotal, deliveryFee, total, currency } = pricing;

    if (!Array.isArray(products) || products.length === 0) {
      throw new AppError("Carrinho invalido.", 400);
    }

    if (
      !Number.isSafeInteger(subtotal) ||
      subtotal < 0 ||
      !Number.isSafeInteger(deliveryFee) ||
      deliveryFee < 0 ||
      !Number.isSafeInteger(total) ||
      total < MIN_AMOUNT ||
      total > MAX_AMOUNT ||
      total !== subtotal + deliveryFee
    ) {
      throw new AppError("Valores do checkout invalidos.", 400);
    }

    if (currency !== "brl") {
      throw new AppError("Moeda do checkout invalida.", 400);
    }
  }

  async create({ userId, products, idempotencyKey }) {
    this.validateId(userId, "Usuario invalido.");

    const normalizedKey = this.validateIdempotencyKey(idempotencyKey);

    const fingerprint = this.createCartFingerprint(products);

    const where = {
      user_id: userId,
      idempotency_key: normalizedKey,
    };

    try {
      return await this.database.transaction(async (transaction) => {
        const existingCheckout = await this.checkoutModel.findOne({
          where,
          transaction,
        });

        if (existingCheckout) {
          return this.validateExistingCheckout(existingCheckout, fingerprint);
        }

        const pricing = await this.cartPricingService.calculate(products, {
          transaction,
        });

        this.validatePricing(pricing);

        return this.checkoutModel.create(
          {
            id: randomUUID(),
            user_id: userId,
            idempotency_key: normalizedKey,
            cart_fingerprint: fingerprint,
            products: pricing.products,
            subtotal: pricing.subtotal,
            delivery_fee: pricing.deliveryFee,
            amount: pricing.total,
            currency: pricing.currency,
            payment_intent_id: null,
            status: "pending",
          },
          { transaction },
        );
      });
    } catch (error) {
      const constraint = error.original?.constraint ?? error.parent?.constraint;

      if (
        error.name !== "SequelizeUniqueConstraintError" ||
        constraint !== "checkouts_user_idempotency_unique"
      ) {
        throw error;
      }

      const existingCheckout = await this.checkoutModel.findOne({
        where,
      });

      if (!existingCheckout) {
        throw error;
      }

      return this.validateExistingCheckout(existingCheckout, fingerprint);
    }
  }

  async findOwnedCheckout({ checkoutId, userId }) {
    this.validateId(checkoutId, "Checkout invalido.");

    this.validateId(userId, "Usuario invalido.");

    const checkout = await this.checkoutModel.findOne({
      where: {
        id: checkoutId,
        user_id: userId,
      },
    });

    if (!checkout) {
      throw new AppError("Checkout nao encontrado.", 404);
    }

    return checkout;
  }
}

export default CheckoutService;
