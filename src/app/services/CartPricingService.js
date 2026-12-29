import AppError from '../errors/AppError.js';
import CartValidationService from './CartValidationService.js';
import OrderImageService from './OrderImageService.js';

const DELIVERY_FEE = 500;

class CartPricingService {
  constructor({ productModel, categoryModel }) {
    this.productModel = productModel;
    this.categoryModel = categoryModel;
  }

  async calculate(products, { transaction } = {}) {
    const validatedProducts =
      CartValidationService.validate(products);

    const productIds = validatedProducts.map(
      (product) => product.id,
    );

    const foundProducts = await this.productModel.findAll({
      where: {
        id: productIds,
      },
      include: {
        model: this.categoryModel,
        as: 'category',
        attributes: ['name'],
      },
      transaction,
    });

    const productsById = new Map(
      foundProducts.map((product) => [product.id, product]),
    );

    let subtotal = 0;

    const items = validatedProducts.map(({ id, quantity }) => {
      const product = productsById.get(id);

      if (!product) {
        throw new AppError(
          'Um ou mais produtos não existem.',
          400,
        );
      }

      if (
        !Number.isSafeInteger(product.price) ||
        product.price < 0
      ) {
        throw new Error('Preço inválido no banco de dados.');
      }

      const itemSubtotal = product.price * quantity;

      if (!Number.isSafeInteger(itemSubtotal)) {
        throw new Error('Subtotal do produto inválido.');
      }

      subtotal += itemSubtotal;

      if (!Number.isSafeInteger(subtotal)) {
        throw new Error('Subtotal do carrinho inválido.');
      }

      return {
        id: product.id,
        name: product.name,
        price: product.price,
        url: OrderImageService.resolveUrl(product.url),
        category: product.category?.name ?? 'Sem categoria',
        quantity,
      };
    });

    const total = subtotal + DELIVERY_FEE;

    if (!Number.isSafeInteger(total)) {
      throw new Error('Valor total inválido.');
    }

    return {
      products: items,
      subtotal,
      deliveryFee: DELIVERY_FEE,
      total,
      currency: 'brl',
    };
  }
}

export default CartPricingService;