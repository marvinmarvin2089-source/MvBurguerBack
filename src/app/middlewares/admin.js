import AppError from '../errors/AppError.js';

const adminMiddleware = (request, _response, next) => {
  if (request.userAdmin !== true) {
    throw new AppError(
      'Acesso negado: apenas administradores.',
      403,
    );
  }

  return next();
};

export default adminMiddleware;
