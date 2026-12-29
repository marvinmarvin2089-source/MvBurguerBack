const { createHash } = require('node:crypto');

// Only fingerprints of approved endpoints, never passwords or tokens.
const digest = value => createHash('sha256').update(value || '').digest('hex');
function validateMode(env) {
  const db = digest(env.DB_HOST) === 'bd686d22580c8df60576d808aa098350bcdeceef3481d04458325497e6415f9d';
  const storage = digest(env.AWS_ENDPOINT_URL_S3?.replace(/\/+$/, '')) === '6f4cb9e8ce8da94ed40bf7b1cba1882ecb48ed6d019ebdd10e03be18c43f6a9b';
  const bucket = env.NEON_STORAGE_BUCKET === 'mv-burguer-demo-images';
  if (env.DEMO_MODE === 'true') {
    if (env.CHECKOUT_ENABLED !== 'false' || env.NODE_ENV !== 'production' ||
        env.STRIPE_SECRET_KEY || env.STRIPE_WEBHOOK_SECRET ||
        !db || !storage || !bucket || env.AWS_REGION !== 'us-east-2' ||
        env.DB_USER !== 'mv_demo_api' || env.DB_NAME !== 'neondb' ||
        env.DB_PORT !== '5432' || env.DATABASE_URL ||
        !env.DB_PASSWORD?.trim() || !env.AWS_ACCESS_KEY_ID?.trim() ||
        !env.AWS_SECRET_ACCESS_KEY?.trim() || !env.JWT_SECRET?.trim()) {
      throw new Error('Configuração incompatível com a demonstração isolada.');
    }
    return true;
  }
  if (db || storage || bucket || env.DB_USER === 'mv_demo_api' ||
      (env.DEMO_MODE !== undefined && env.DEMO_MODE !== 'false') ||
      (env.CHECKOUT_ENABLED !== undefined && env.CHECKOUT_ENABLED !== 'true')) {
    throw new Error('Modo de demonstração ausente ou inválido.');
  }
  return false;
}

module.exports = { validateMode };
