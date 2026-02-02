import express, { type Express } from 'express';
import type { Bot, Context } from 'grammy';
import { config } from './config/index.js';
import { createStripeWebhookHandler } from './webhooks/stripe.js';

export function createServer<C extends Context>(bot: Bot<C>): Express {
  const app = express();

  // Health check endpoint
  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // Stripe webhook endpoint - needs raw body
  app.post(
    '/webhooks/stripe',
    express.raw({ type: 'application/json' }),
    createStripeWebhookHandler(bot)
  );

  // JSON parsing for other routes
  app.use(express.json());

  return app;
}

export function startServer<C extends Context>(bot: Bot<C>): Express {
  const app = createServer(bot);

  app.listen(config.PORT, () => {
    console.log(`Server listening on port ${config.PORT}`);
    console.log(`Stripe webhook URL: ${config.WEBHOOK_BASE_URL}/webhooks/stripe`);
  });

  return app;
}
