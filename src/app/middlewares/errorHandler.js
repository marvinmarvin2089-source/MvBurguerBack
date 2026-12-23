import multer from "multer";
import AppError from "../errors/AppError.js";

function errorHandler(error, _request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  if (error instanceof AppError) {
    const status = error.statusCode;

    if (Number.isInteger(status) && status >= 400 && status < 500) {
      return response.status(status).json({
        message: error.message,
      });
    }
  }

  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return response.status(413).json({
        message: "A imagem deve possuir no máximo 5 MB.",
      });
    }

    return response.status(400).json({
      message: "Envio de arquivo inválido.",
    });
  }

  if (error.name === "ValidationError") {
    return response.status(400).json({
      message: "Dados inválidos.",
    });
  }

  if (error.name === "SequelizeUniqueConstraintError") {
    return response.status(409).json({
      message: "Já existe um registro com esses dados.",
    });
  }

  if (error.name === "SequelizeForeignKeyConstraintError") {
    return response.status(409).json({
      message: "A operação viola um vínculo entre registros.",
    });
  }

  if (error.type === "entity.parse.failed") {
    return response.status(400).json({
      message: "JSON inválido.",
    });
  }

  console.error("[API] Falha interna.", {
    name: error.name,
  });

  return response.status(500).json({
    message: "Erro interno do servidor.",
  });
}

export default errorHandler;
