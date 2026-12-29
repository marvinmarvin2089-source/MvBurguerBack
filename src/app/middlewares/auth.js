import jwt from 'jsonwebtoken';

import authConfig from '../../config/auth.js';
import User from '../models/User.js';
import AppError from '../errors/AppError.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const authMiddleware = async (request, _response, next) => {
  const authorization = request.headers.authorization;

  if (typeof authorization !== 'string') {
    throw new AppError(
      'Token de autenticacao nao informado.',
      401,
    );
  }

  const match = authorization.match(/^Bearer ([^\s]+)$/i);

  if (!match) {
    throw new AppError(
      'Formato de autenticacao invalido.',
      401,
    );
  }

  const token = match[1];

  let decoded;

  try {
    decoded = jwt.verify(
      token,
      authConfig.secret,
      {
        algorithms: ['HS256'],
      },
    );
  } catch {
    throw new AppError(
      'Token invalido ou expirado.',
      401,
    );
  }

  if (
    !decoded ||
    typeof decoded !== 'object' ||
    typeof decoded.id !== 'string' ||
    !UUID_PATTERN.test(decoded.id) ||
    !Number.isFinite(decoded.exp)
  ) {
    throw new AppError(
      'Token invalido.',
      401,
    );
  }

  const user = await User.findByPk(decoded.id, {
    attributes: ['id', 'name', 'admin'],
  });

  if (!user) {
    throw new AppError(
      'Usuario nao encontrado ou sessao invalida.',
      401,
    );
  }

  request.userId = user.id;
  request.userName = user.name;
  request.userAdmin = user.admin === true;

  return next();
};

export default authMiddleware;
