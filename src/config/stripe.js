import { demoMode } from './mode.js';
import Stripe from 'stripe';

const secretKey = process.env.STRIPE_SECRET_KEY?.trim();

if (!demoMode && !secretKey) {
  throw new Error(
    'Variavel STRIPE_SECRET_KEY ausente.',
  );
}

if (!demoMode && !secretKey.startsWith('sk_test_')) {
  throw new Error(
    'Somente chaves Stripe de teste sao permitidas.',
  );
}

export const stripeClient = demoMode ? null : new Stripe(secretKey, {
  timeout: 10000,
  maxNetworkRetries: 2,
});