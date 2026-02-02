import { lt, eq, and, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';

const { raffles, ticketReservations } = schema;

export async function cleanupExpiredReservations(): Promise<number> {
  const expired = await db.query.ticketReservations.findMany({
    where: and(
      eq(ticketReservations.status, 'pending'),
      lt(ticketReservations.expiresAt, new Date())
    )
  });

  let cleaned = 0;

  for (const reservation of expired) {
    try {
      await db.transaction(async (tx) => {
        // Release the reserved tickets back to pool
        await tx.update(raffles)
          .set({
            reservedTickets: sql`reserved_tickets - ${reservation.quantity}`,
            updatedAt: new Date()
          })
          .where(eq(raffles.id, reservation.raffleId));

        // Mark reservation as expired
        await tx.update(ticketReservations)
          .set({ status: 'expired', processedAt: new Date() })
          .where(eq(ticketReservations.id, reservation.id));
      });

      cleaned++;
      console.log(`Expired reservation ${reservation.id} cleaned up`);
    } catch (error) {
      console.error(`Failed to cleanup reservation ${reservation.id}:`, error);
    }
  }

  return cleaned;
}

export function startCleanupJob(intervalMs = 5 * 60 * 1000): NodeJS.Timeout {
  console.log('Starting expired reservation cleanup job...');

  // Run immediately on start
  cleanupExpiredReservations().then(count => {
    if (count > 0) {
      console.log(`Initial cleanup: ${count} expired reservations cleaned`);
    }
  });

  // Then run on interval
  return setInterval(async () => {
    const count = await cleanupExpiredReservations();
    if (count > 0) {
      console.log(`Cleanup job: ${count} expired reservations cleaned`);
    }
  }, intervalMs);
}
