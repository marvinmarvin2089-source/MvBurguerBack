import * as Yup from "yup";

import Category from "../models/Category.js";
import Product from "../models/Product.js";

import AppError from "../errors/AppError.js";
import StorageService from "../services/StorageService.js";
import ImagePersistenceService from "../services/ImagePersistenceService.js";

import database from "../../database/index.js";

const imagePersistence = new ImagePersistenceService({
  storage: StorageService,
  database: database.connection,
});

function validateId(value) {
  const id = Number(value);

  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(id) ||
    id > 2147483647
  ) {
    throw new AppError("ID da categoria inválido.", 400);
  }

  return id;
}

class CategoryController {
  async store(request, response) {
    const schema = Yup.object({
      name: Yup.string().trim().required(),
    }).required();

    const { name } = await schema.validate(request.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (!request.file) {
      throw new AppError("Imagem é obrigatória.", 400);
    }

    const existingCategory = await Category.findOne({
      where: { name },
    });

    if (existingCategory) {
      throw new AppError("Categoria já existe.", 409);
    }

    const newCategory = await imagePersistence.persist(
      request.file,
      async (filename, transaction) => {
        return Category.create(
          {
            name,
            path: filename,
          },
          { transaction },
        );
      },
    );

    return response.status(201).json(newCategory);
  }

  async update(request, response) {
    const id = validateId(request.params.id);

    const schema = Yup.object({
      name: Yup.string().trim().min(1).optional(),
    }).required();

    const { name } = await schema.validate(request.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    const category = await Category.findByPk(id);

    if (!category) {
      throw new AppError("Categoria não encontrada.", 404);
    }

    if (name !== undefined) {
      const existingCategory = await Category.findOne({
        where: { name },
      });

      if (existingCategory && existingCategory.id !== id) {
        throw new AppError("Categoria já existe.", 409);
      }
    }

    const updatedCategory = await imagePersistence.persist(
      request.file,
      async (path, transaction) => {
        return category.update(
          {
            ...(name !== undefined && { name }),
            ...(path && { path }),
          },
          { transaction },
        );
      },
    );

    return response.status(200).json(updatedCategory);
  }

  async index(_request, response) {
    const categories = await Category.findAll();

    return response.status(200).json(categories);
  }

  async delete(request, response) {
    const id = validateId(request.params.id);

    const category = await Category.findByPk(id);

    if (!category) {
      throw new AppError("Categoria não encontrada.", 404);
    }

    const hasProducts = await Product.findOne({
      where: { category_id: id },
    });

    if (hasProducts) {
      throw new AppError(
        "Não é possível deletar categoria com produtos.",
        409,
      );
    }

    await category.destroy();

    return response.status(204).send();
  }
}

export default new CategoryController();
