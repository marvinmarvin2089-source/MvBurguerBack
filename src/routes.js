
// libs externas
import { Router } from 'express';
import multer from 'multer';

// configs
import multerConfig from './config/multer.js';
import { checkoutController } from './config/paymentServices.js';

// middlewares
import adminMiddleware from './app/middlewares/admin.js';
import authMiddleware from './app/middlewares/auth.js';

// controllers
import CategoryController from './app/controllers/CategoryController.js';
import OrderController from './app/controllers/OrderController.js';
import ProductController from './app/controllers/ProductController.js';
import SessionController from './app/controllers/SessionController.js';
import UserController from './app/controllers/UserController.js';

const routes = new Router();

const upload = multer(multerConfig);

// Rotas públicas
routes.post('/users', UserController.store);
routes.post('/sessions', SessionController.store);

routes.get('/products', ProductController.index);
routes.get('/categories', CategoryController.index);

// Rotas protegidas
routes.use(authMiddleware);

// Checkout e pagamentos
routes.post('/checkouts', checkoutController.store);

routes.get('/checkouts/:id', checkoutController.show);

routes.post(
  '/checkouts/:id/payment',
  checkoutController.payment,
);

routes.post(
  '/checkouts/:id/finalize',
  checkoutController.finalize,
);

// Produtos - Administrador
routes.post(
  '/products',
  adminMiddleware,
  upload.single('file'),
  ProductController.store,
);

routes.put(
  '/products/:id',
  adminMiddleware,
  upload.single('file'),
  ProductController.update,
);

// Categorias - Administrador
routes.post(
  '/categories',
  adminMiddleware,
  upload.single('file'),
  CategoryController.store,
);

routes.put(
  '/categories/:id',
  adminMiddleware,
  upload.single('file'),
  CategoryController.update,
);

// Pedidos
routes.post('/orders', OrderController.store);
routes.get('/orders', OrderController.index);
routes.put('/orders/:id', adminMiddleware, OrderController.update);

export default routes;
