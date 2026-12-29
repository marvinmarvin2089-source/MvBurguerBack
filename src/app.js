import express from 'express';
import { demoStorage, redirectDemoImage } from './app/services/DemoImages.js';

import { createCorsMiddleware } from './config/cors.js';
import { createHealthHandler } from './config/health.js';
import fileRoutesConfig from './config/fileRoutes.cjs';
import { stripeWebhookController } from './config/paymentServices.js';

import database from './database/index.js';
import routes from './routes.js';
import errorHandler from './app/middlewares/errorHandler.js';

const app = express();

// Controle das origens autorizadas
app.use(createCorsMiddleware());

// Monitoramento da disponibilidade da API
app.get(
  '/healthz',
  createHealthHandler({
    database: database.connection,
  }),
);

// Webhook do Stripe: precisa receber o corpo bruto
app.post(
  ['/webhooks/stripe', '/stripe/webhook'],
  express.raw({
    type: 'application/json',
    limit: '1mb',
  }),
  stripeWebhookController.handle,
);

// Middlewares para as demais rotas
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Compatibilidade com arquivos antigos
if (demoStorage) {
  app.get('/demo-images/:key', redirectDemoImage);
} else {
  app.use('/products-files', fileRoutesConfig);
  app.use('/category-files', fileRoutesConfig);
}

// Rotas da aplicação
app.use(routes);

// Tratamento centralizado de erros
app.use(errorHandler);

export default app;
