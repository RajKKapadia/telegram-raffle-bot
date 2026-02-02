import { z } from 'zod';
import 'dotenv/config';

const configSchema = z.object({
  BOT_TOKEN: z.string().min(1),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().min(1),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  PORT: z.coerce.number().default(3000),
  WEBHOOK_BASE_URL: z.string().url(),
  ADMIN_IDS: z.string().optional().default(''),
});

// Parse admin IDs from comma-separated string
export function getAdminIds(): bigint[] {
  const adminStr = process.env.ADMIN_IDS || '';
  if (!adminStr.trim()) return [];

  return adminStr
    .split(',')
    .map(id => id.trim())
    .filter(id => id.length > 0)
    .map(id => BigInt(id));
}

const parsed = configSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
