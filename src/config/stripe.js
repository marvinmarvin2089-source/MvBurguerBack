import 'dotenv/config';
import Stripe from 'stripe';

const secretKey = process.env.STRIPE_SECRET_KEY?.trim();

if (!secretKey) {
  throw new Error(
    'Variavel STRIPE_SECRET_KEY ausente.',
  );
}

if (!secretKey.startsWith('sk_test_')) {
  throw new Error(
    'Somente chaves Stripe de teste sao permitidas.',
  );
}

export const stripeClient = new Stripe(secretKey, {
  timeout: 10000,
  maxNetworkRetries: 2,
});