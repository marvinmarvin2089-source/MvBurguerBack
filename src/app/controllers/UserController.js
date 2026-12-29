import bcrypt from 'bcryptjs';
import { v4 } from 'uuid';
import * as Yup from 'yup';

import User from '../models/User.js';
import AppError from '../errors/AppError.js';

class UserController {
  async store(request, response) {
    const schema = Yup.object({
      name: Yup.string()
        .trim()
        .min(1)
        .max(255)
        .required(),

      email: Yup.string()
        .trim()
        .lowercase()
        .email()
        .max(255)
        .required(),

      password: Yup.string()
        .min(6)
        .required(),
    }).required();

    const { name, email, password } = await schema.validate(
      request.body,
      {
        abortEarly: false,
        stripUnknown: true,
      },
    );

    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new AppError(
        'A senha excede o limite permitido.',
        400,
      );
    }

    const existingUser = await User.findOne({
      where: { email },
    });

    if (existingUser) {
      throw new AppError(
        'Este e-mail já está cadastrado.',
        409,
      );
    }

    const password_hash = await bcrypt.hash(password, 10);

    const user = await User.create({
      id: v4(),
      name,
      email,
      password_hash,
      admin: false,
    });

    return response.status(201).json({
      id: user.id,
      name: user.name,
      email: user.email,
      admin: user.admin,
    });
  }
}

export default new UserController();
