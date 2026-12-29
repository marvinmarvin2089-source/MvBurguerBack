import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import * as Yup from 'yup';

import authConfig from '../../config/auth.js';
import User from '../models/User.js';
import AppError from '../errors/AppError.js';

const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  'senha-ficticia-sem-acesso',
  10,
);

function invalidCredentials() {
  return new AppError(
    'E-mail ou senha incorretos.',
    401,
  );
}

class SessionController {
  async store(request, response) {
    const schema = Yup.object({
      email: Yup.string()
        .email()
        .max(255)
        .required(),

      password: Yup.string()
        .required(),
    }).required();

    const isValid = await schema.isValid(
      request.body,
      {
        abortEarly: false,
        strict: true,
      },
    );

    if (!isValid) {
      throw invalidCredentials();
    }

    const { email, password } = request.body;

    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw invalidCredentials();
    }

    const existingUser = await User.findOne({
      where: { email },
      attributes: [
        'id',
        'name',
        'email',
        'admin',
        'password_hash',
      ],
    });

    const passwordHash =
      existingUser?.password_hash ||
      DUMMY_PASSWORD_HASH;

    const isPasswordCorrect = await bcrypt.compare(
      password,
      passwordHash,
    );

    if (!existingUser?.password_hash || !isPasswordCorrect) {
      throw invalidCredentials();
    }

    const admin = existingUser.admin === true;

    const token = jwt.sign(
      {
        id: existingUser.id,
        admin,
        name: existingUser.name,
      },
      authConfig.secret,
      {
        algorithm: 'HS256',
        expiresIn: authConfig.expiresIn,
      },
    );

    return response.status(200).json({
      id: existingUser.id,
      name: existingUser.name,
      email: existingUser.email,
      admin,
      token,
    });
  }
}

export default new SessionController();
