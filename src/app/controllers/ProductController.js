import * as Yup from "yup";

import Product from "../models/Product.js";
import Category from "../models/Category.js";

import AppError from "../errors/AppError.js";
import StorageService from "../services/StorageService.js";
import ImagePersistenceService from "../services/ImagePersistenceService.js";

import database from "../../database/index.js";

const MAX_INTEGER = 2147483647;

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
    id > MAX_INTEGER
  ) {
    throw new AppError("ID do produto inválido.", 400);
  }

  return id;
}

const nameSchema = Yup.string()
  .trim()
  .min(1)
  .max(255);

const priceSchema = Yup.number()
  .typeError("O preço precisa ser um número.")
  .integer()
  .min(0)
  .max(MAX_INTEGER);

const categorySchema = Yup.number()
  .typeError("category_id precisa ser um número.")
  .integer()
  .min(1)
  .max(MAX_INTEGER);

class ProductController {
  async store(request, response) {
    const schema = Yup.object({
      name: nameSchema.required(),
      price: priceSchema.required(),
      category_id: categorySchema.required(),
      offer: Yup.boolean().default(false),
    }).required();

    const {
      name,
      price,
      category_id,
      offer,
    } = await schema.validate(request.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (!request.file) {
      throw new AppError("Imagem é obrigatória.", 400);
    }

    const categoryExists = await Category.findByPk(category_id);

    if (!categoryExists) {
      throw new AppError("Categoria não existe.", 400);
    }

    const newProduct = await imagePersistence.persist(
      request.file,
      async (filename, transaction) => {
        return Product.create(
          {
            name,
            price,
            category_id,
            path: filename,
            offer,
          },
          { transaction },
        );
      },
    );

    return response.status(201).json(newProduct);
  }

  async update(request, response) {
    const id = validateId(request.params.id);

    const schema = Yup.object({
      name: nameSchema.optional(),
      price: priceSchema.optional(),
      category_id: categorySchema.optional(),
      offer: Yup.boolean().optional(),
    }).required();

    const {
      name,
      price,
      category_id,
      offer,
    } = await schema.validate(request.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    const product = await Product.findByPk(id);

    if (!product) {
      throw new AppError("Produto não encontrado.", 404);
    }

    if (category_id !== undefined) {
      const categoryExists = await Category.findByPk(category_id);

      if (!categoryExists) {
        throw new AppError("Categoria não existe.", 400);
      }
    }

    const updatedProduct = await imagePersistence.persist(
      request.file,
      async (path, transaction) => {
        return product.update(
          {
            ...(name !== undefined && { name }),
            ...(price !== undefined && { price }),
            ...(category_id !== undefined && { category_id }),
            ...(path && { path }),
            ...(offer !== undefined && { offer }),
          },
          { transaction },
        );
      },
    );

    return response.status(200).json(updatedProduct);
  }

  async index(_request, response) {
    const products = await Product.findAll({
      include: {
        model: Category,
        as: "category",
        attributes: ["id", "name"],
      },
    });

    return response.status(200).json(products);
  }
}

export default new ProductController();
