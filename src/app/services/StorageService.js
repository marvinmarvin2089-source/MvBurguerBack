import {
  HeadObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';

import { fileTypeFromBuffer } from 'file-type';
import { randomUUID } from 'node:crypto';
import { demoStorage, demoUrl } from './DemoImages.js';

import AppError from '../errors/AppError.js';

import {
  storageClient,
  storageBucket,
  storageEndpoint,
} from '../../config/storage.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

class StorageService {
  getPublicUrl(filename) {
    if (demoStorage) return demoUrl(filename);
    if (!filename) {
      return null;
    }

    return `${storageEndpoint}/${storageBucket}/${encodeURIComponent(filename)}`;
  }

  async exists(filename) {
    if (!filename) {
      return false;
    }

    try {
      await storageClient.send(
        new HeadObjectCommand({
          Bucket: storageBucket,
          Key: filename,
        }),
      );

      return true;
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 404) {
        return false;
      }

      throw error;
    }
  }

  async validateImage(file) {
    if (!file || !Buffer.isBuffer(file.buffer)) {
      throw new AppError(
        'Imagem inválida ou não enviada.',
        400,
      );
    }

    if (file.buffer.length === 0) {
      throw new AppError(
        'O arquivo está vazio.',
        400,
      );
    }

    if (file.buffer.length > MAX_FILE_SIZE) {
      throw new AppError(
        'A imagem deve possuir no máximo 5 MB.',
        413,
      );
    }

    let detectedType;

    try {
      detectedType = await fileTypeFromBuffer(file.buffer);
    } catch (error) {
      if (error.name === 'EndOfStreamError') {
        throw new AppError(
          'Arquivo de imagem incompleto ou inválido.',
          415,
        );
      }

      throw error;
    }

    if (
      !detectedType ||
      !ALLOWED_IMAGE_TYPES.has(detectedType.mime)
    ) {
      throw new AppError(
        'O conteúdo do arquivo não é uma imagem permitida.',
        415,
      );
    }

    if (detectedType.mime !== file.mimetype) {
      throw new AppError(
        'O formato declarado não corresponde ao conteúdo.',
        415,
      );
    }

    return detectedType;
  }

  async upload(file) {
    const detectedType = await this.validateImage(file);

    const filename = `${randomUUID()}.${detectedType.ext}`;

    await storageClient.send(
      new PutObjectCommand({
        Bucket: storageBucket,
        Key: filename,
        Body: file.buffer,
        ContentType: detectedType.mime,
        ContentLength: file.buffer.length,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    return filename;
  }

  async delete(filename) {
    const validFilename =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

    if (
      typeof filename !== 'string' ||
      !validFilename.test(filename)
    ) {
      throw new Error(
        'Nome de arquivo inválido para exclusão.',
      );
    }

    await storageClient.send(
      new DeleteObjectCommand({
        Bucket: storageBucket,
        Key: filename,
      }),
    );
  }
}

export default new StorageService();
