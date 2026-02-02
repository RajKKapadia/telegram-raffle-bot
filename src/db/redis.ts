import Redis from 'ioredis';
import { config } from '../config/index.js';

export const redis = new Redis.default(config.REDIS_URL);

redis.on('error', (err: Error) => {
  console.error('Redis connection error:', err);
});

redis.on('connect', () => {
  console.log('Connected to Redis');
});

// Session storage helpers
export async function getSession<T>(key: string): Promise<T | null> {
  const data = await redis.get(key);
  return data ? JSON.parse(data) : null;
}

export async function setSession<T>(key: string, data: T, ttlSeconds = 3600): Promise<void> {
  await redis.setex(key, ttlSeconds, JSON.stringify(data));
}

export async function deleteSession(key: string): Promise<void> {
  await redis.del(key);
}

// Distributed lock helpers
export async function acquireLock(key: string, ttlMs = 10000): Promise<boolean> {
  const result = await redis.set(`lock:${key}`, '1', 'PX', ttlMs, 'NX');
  return result === 'OK';
}

export async function releaseLock(key: string): Promise<void> {
  await redis.del(`lock:${key}`);
}
