import { session } from 'grammy';
import type { Context, SessionFlavor } from 'grammy';
import { redis } from '../../db/redis.js';

export interface SessionData {
  // Raffle creation wizard state
  createRaffle?: {
    step: 'title' | 'description' | 'prize' | 'price' | 'tickets' | 'winners' | 'type' | 'endDate' | 'confirm';
    title?: string;
    description?: string;
    prizeDescription?: string;
    ticketPrice?: string;
    totalTickets?: number;
    winnerCount?: number;
    selectionType?: 'random' | 'weighted';
    endsAt?: string; // ISO string - JSON doesn't preserve Date objects
  };
}

export type SessionContext = Context & SessionFlavor<SessionData>;

export function createSessionMiddleware() {
  return session<SessionData, SessionContext>({
    initial: (): SessionData => ({}),
    getSessionKey: (ctx) => ctx.from?.id.toString(),
    storage: {
      read: async (key: string) => {
        const data = await redis.get(`session:${key}`);
        return data ? JSON.parse(data) : undefined;
      },
      write: async (key: string, value: SessionData) => {
        await redis.setex(`session:${key}`, 86400, JSON.stringify(value)); // 24h TTL
      },
      delete: async (key: string) => {
        await redis.del(`session:${key}`);
      },
    },
  });
}
