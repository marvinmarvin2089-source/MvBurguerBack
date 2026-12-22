import cors from 'cors';

export function createCorsMiddleware({
  frontendUrl = process.env.FRONTEND_URL,
  environment = process.env.NODE_ENV,
} = {}) {
  const allowedOrigins = new Set();

  if (frontendUrl?.trim()) {
    allowedOrigins.add(frontendUrl.trim());
  }

  if (environment !== 'production') {
    allowedOrigins.add('http://localhost:5173');
    allowedOrigins.add('http://127.0.0.1:5173');
  }

  return cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
  });
}