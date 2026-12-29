
import { Sequelize } from 'sequelize';

import Order from '../models/Order.js';
import AppError from '../errors/AppError.js';
import OrderStatusService from '../services/OrderStatusService.js';
import OrderImageService from '../services/OrderImageService.js';

class OrderController {
  async store(_request, response) {
    return response.status(503).json({
      message: 'A criação de pedidos está temporariamente indisponível.',
    });
  }

  async index(request, response) {
    const { userId, userAdmin } = request;

    if (typeof userId !== 'string' || !userId) {
      throw new AppError('Usuário não autenticado.', 401);
    }

    const options = {
      order: [['createdAt', 'DESC']],
    };

    if (userAdmin !== true) {
      options.where = Sequelize.where(
        Sequelize.json('user.id'),
        userId,
      );
    }

    const orders = await Order.findAll(options);

    const normalizedOrders = orders.map((order) => {
      const data =
        typeof order.toJSON === 'function'
          ? order.toJSON()
          : order;

      if (!Array.isArray(data.products)) {
        return data;
      }

      return {
        ...data,
        products: OrderImageService.normalizeProducts(
          data.products,
        ),
      };
    });

    return response.status(200).json(normalizedOrders);
  }

  async update(request, response) {
    if (request.userAdmin !== true) {
      throw new AppError(
        'Acesso negado: apenas administradores.',
        403,
      );
    }

    const rawId = request.params.id;

    if (
      typeof rawId !== 'string' ||
      !/^[1-9]\d*$/.test(rawId)
    ) {
      throw new AppError(
        'Identificador do pedido inválido.',
        400,
      );
    }

    const id = Number(rawId);

    if (
      !Number.isSafeInteger(id) ||
      id > 2147483647
    ) {
      throw new AppError(
        'Identificador do pedido inválido.',
        400,
      );
    }

    const status = OrderStatusService.validate(
      request.body?.status,
    );

    await Order.sequelize.transaction(async (transaction) => {
      const order = await Order.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!order) {
        throw new AppError(
          'Pedido não encontrado.',
          404,
        );
      }

      OrderStatusService.validateTransition(
        order.status,
        status,
      );

      if (order.status !== status) {
        await order.update(
          { status },
          { transaction },
        );
      }
    });

    return response.status(200).json({
      message: 'Status do pedido atualizado com sucesso.',
    });
  }
}

export default new OrderController();
