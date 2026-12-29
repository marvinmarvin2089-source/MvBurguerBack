import multer from 'multer';
import AppError from '../app/errors/AppError.js';

const allowedMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const multerConfig = {
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 10,
    parts: 12,
  },

  fileFilter: (_request, file, callback) => {
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return callback(
        new AppError('Formato de imagem não permitido.', 415),
      );
    }

    return callback(null, true);
  },
};

export default multerConfig;
