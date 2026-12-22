import AppError from '../errors/AppError.js';

const MAX_CART_ITEMS = 50;
const MAX_QUANTITY = 99;
const MAX_PRODUCT_ID = 2147483647;

class CartValidationService {
  validate(products) {
    if (!Array.isArray(products) || products.length === 0) {
      throw new AppError(
        'O carrinho deve possuir pelo menos um produto.',
        400,
      );
    }

    if (products.length > MAX_CART_ITEMS) {
      throw new AppError(
        `O carrinho permite no máximo ${MAX_CART_ITEMS} produtos distintos.`,
        400,
      );
    }

    const productIds = new Set();
    const validatedProducts = [];

    for (const product of products) {
      if (
        !product ||
        typeof product !== 'object' ||
        Array.isArray(product)
      ) {
        throw new AppError('Produto inválido no carrinho.', 400);
      }

      const { id, quantity } = product;

      if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        id > MAX_PRODUCT_ID
      ) {
        throw new AppError(
          'Identificador de produto inválido.',
          400,
        );
      }

      if (
        !Number.isSafeInteger(quantity) ||
        quantity < 1 ||
        quantity > MAX_QUANTITY
      ) {
        throw new AppError(
          `A quantidade deve ser um número inteiro entre 1 e ${MAX_QUANTITY}.`,
          400,
        );
      }

      if (productIds.has(id)) {
        throw new AppError(
          'O carrinho contém produtos duplicados.',
          400,
        );
      }

      productIds.add(id);

      validatedProducts.push({
        id,
        quantity,
      });
    }

    return validatedProducts;
  }
}

export default new CartValidationService();