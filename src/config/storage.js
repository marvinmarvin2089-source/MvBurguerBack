import 'dotenv/config';
import { S3Client } from '@aws-sdk/client-s3';

const isTestEnvironment = process.env.NODE_ENV === 'test';

const requiredVariables = [
  'AWS_ENDPOINT_URL_S3',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_REGION',
  'NEON_STORAGE_BUCKET',
];

if (!isTestEnvironment) {
  for (const variable of requiredVariables) {
    if (!process.env[variable]?.trim()) {
      throw new Error(
        `Variável de ambiente ausente: ${variable}`,
      );
    }
  }
}

export const storageBucket = isTestEnvironment
  ? 'mv-burguer-test-images'
  : process.env.NEON_STORAGE_BUCKET;

export const storageEndpoint = isTestEnvironment
  ? 'http://127.0.0.1:9000'
  : process.env.AWS_ENDPOINT_URL_S3.replace(/\/+$/, '');

export const storageClient = isTestEnvironment
  ? {
      async send() {
        throw new Error(
          'Operações externas de armazenamento bloqueadas no ambiente de testes.',
        );
      },

      destroy() {},
    }
  : new S3Client({
      endpoint: storageEndpoint,
      region: process.env.AWS_REGION,
      forcePathStyle: true,

      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    });