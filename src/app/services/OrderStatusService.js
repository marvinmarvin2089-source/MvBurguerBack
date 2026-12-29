import AppError from '../errors/AppError.js';

const TRANSITIONS = new Map([
  ['Pedido recebido', ['Em preparação', 'Cancelado']],
  ['Em preparação', ['A caminho', 'Cancelado']],
  ['A caminho', ['Entregue']],
  ['Entregue', []],
  ['Cancelado', []],
]);

class OrderStatusService {
  isValid(status) {
    return typeof status === 'string' && TRANSITIONS.has(status);
  }

  validate(status) {
    if (!this.isValid(status)) {
      throw new AppError('Status do pedido inválido.', 400);
    }

    return status;
  }

  validateTransition(currentStatus, nextStatus) {
    this.validate(nextStatus);

    if (!this.isValid(currentStatus)) {
      throw new AppError(
        'O pedido possui um status antigo que precisa ser revisado.',
        409,
      );
    }

    if (currentStatus === nextStatus) {
      return nextStatus;
    }

    const allowedTransitions = TRANSITIONS.get(currentStatus);

    if (!allowedTransitions.includes(nextStatus)) {
      throw new AppError(
        'Transição de status do pedido não permitida.',
        409,
      );
    }

    return nextStatus;
  }

  getAllowedTransitions(currentStatus) {
    if (!this.isValid(currentStatus)) {
      throw new AppError('Status atual do pedido inválido.', 409);
    }

    return [...TRANSITIONS.get(currentStatus)];
  }
}

export default new OrderStatusService();