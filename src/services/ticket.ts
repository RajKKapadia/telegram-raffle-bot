import { eq, and, gt, lt, sql } from 'drizzle-orm';
import { createId } from '@paralleldrive/cuid2';
import { db, schema } from '../db/index.js';
import { acquireLock, releaseLock } from '../db/redis.js';
import type { Ticket, TicketReservation } from '../db/schema.js';

const { raffles, tickets, ticketReservations } = schema;

export interface CreateReservationInput {
  raffleId: string;
  userId: bigint;
  username?: string;
  firstName: string;
  quantity: number;
}

export interface ReservationResult {
  success: boolean;
  reservation?: TicketReservation;
  error?: string;
}

export interface ConfirmationResult {
  success: boolean;
  tickets?: Ticket[];
  issued?: number;
  refunded?: number;
  error?: string;
  reason?: 'sold_out' | 'raffle_ended' | 'already_processed' | 'not_found';
}

const RESERVATION_TTL_MINUTES = 30;

export async function createReservation(input: CreateReservationInput): Promise<ReservationResult> {
  const lockKey = `reservation:${input.raffleId}:${input.userId}`;
  const lockAcquired = await acquireLock(lockKey, 5000);

  if (!lockAcquired) {
    return { success: false, error: 'Please wait, processing your previous request.' };
  }

  try {
    // Check for existing pending reservation from same user
    const existingReservation = await db.query.ticketReservations.findFirst({
      where: and(
        eq(ticketReservations.raffleId, input.raffleId),
        eq(ticketReservations.userId, input.userId),
        eq(ticketReservations.status, 'pending'),
        gt(ticketReservations.expiresAt, new Date())
      )
    });

    if (existingReservation) {
      return {
        success: false,
        error: 'You already have a pending purchase. Complete it or wait for it to expire.',
        reservation: existingReservation
      };
    }

    // Check raffle status and availability
    const raffle = await db.query.raffles.findFirst({
      where: eq(raffles.id, input.raffleId)
    });

    if (!raffle) {
      return { success: false, error: 'Raffle not found.' };
    }

    if (raffle.status !== 'active') {
      return { success: false, error: 'This raffle is no longer active.' };
    }

    if (raffle.endsAt && raffle.endsAt < new Date()) {
      return { success: false, error: 'This raffle has ended.' };
    }

    const available = raffle.totalTickets - raffle.soldTickets - raffle.reservedTickets;
    if (available < input.quantity) {
      if (available === 0) {
        return { success: false, error: 'This raffle is sold out.' };
      }
      return {
        success: false,
        error: `Only ${available} ticket(s) available. Please reduce your quantity.`
      };
    }

    // Create reservation in transaction
    const expiresAt = new Date(Date.now() + RESERVATION_TTL_MINUTES * 60 * 1000);
    const reservationId = createId();

    const [reservation] = await db.transaction(async (tx) => {
      // Increment reserved count
      await tx.update(raffles)
        .set({
          reservedTickets: sql`reserved_tickets + ${input.quantity}`,
          updatedAt: new Date()
        })
        .where(eq(raffles.id, input.raffleId));

      // Create reservation record
      return tx.insert(ticketReservations).values({
        id: reservationId,
        raffleId: input.raffleId,
        userId: input.userId,
        username: input.username,
        firstName: input.firstName,
        quantity: input.quantity,
        expiresAt,
      }).returning();
    });

    return { success: true, reservation };
  } finally {
    await releaseLock(lockKey);
  }
}

export async function confirmTickets(
  reservationId: string,
  stripeSessionId: string,
  stripePaymentIntentId?: string
): Promise<ConfirmationResult> {
  const lockKey = `confirm:${reservationId}`;
  const lockAcquired = await acquireLock(lockKey, 10000);

  if (!lockAcquired) {
    return { success: false, error: 'Processing in progress.' };
  }

  try {
    // Get reservation
    const reservation = await db.query.ticketReservations.findFirst({
      where: eq(ticketReservations.id, reservationId)
    });

    if (!reservation) {
      return { success: false, error: 'Reservation not found.', reason: 'not_found' };
    }

    // Check if already processed (idempotency)
    if (reservation.status === 'confirmed') {
      const existingTickets = await db.query.tickets.findMany({
        where: and(
          eq(tickets.raffleId, reservation.raffleId),
          eq(tickets.userId, reservation.userId)
        )
      });
      return { success: true, tickets: existingTickets, issued: existingTickets.length };
    }

    if (reservation.status !== 'pending') {
      return {
        success: false,
        error: 'Reservation already processed.',
        reason: 'already_processed'
      };
    }

    // Check raffle status
    const raffle = await db.query.raffles.findFirst({
      where: eq(raffles.id, reservation.raffleId)
    });

    if (!raffle) {
      return { success: false, error: 'Raffle not found.', reason: 'not_found' };
    }

    if (raffle.status !== 'active') {
      // Raffle ended - need refund
      await db.update(ticketReservations)
        .set({
          status: 'refunded',
          stripeSessionId,
          stripePaymentIntentId,
          processedAt: new Date()
        })
        .where(eq(ticketReservations.id, reservationId));

      await db.update(raffles)
        .set({
          reservedTickets: sql`reserved_tickets - ${reservation.quantity}`,
          updatedAt: new Date()
        })
        .where(eq(raffles.id, reservation.raffleId));

      return { success: false, reason: 'raffle_ended' };
    }

    // Check available tickets (might have sold out while payment was processing)
    const available = raffle.totalTickets - raffle.soldTickets;

    if (available === 0) {
      // Full refund needed
      await db.update(ticketReservations)
        .set({
          status: 'refunded',
          stripeSessionId,
          stripePaymentIntentId,
          processedAt: new Date()
        })
        .where(eq(ticketReservations.id, reservationId));

      await db.update(raffles)
        .set({
          reservedTickets: sql`reserved_tickets - ${reservation.quantity}`,
          updatedAt: new Date()
        })
        .where(eq(raffles.id, reservation.raffleId));

      return { success: false, reason: 'sold_out', refunded: reservation.quantity };
    }

    // Determine how many tickets to issue
    const ticketsToIssue = Math.min(available, reservation.quantity);
    const ticketsToRefund = reservation.quantity - ticketsToIssue;

    // Assign tickets in transaction
    const issuedTickets = await db.transaction(async (tx) => {
      // Update sold and reserved counts atomically
      const [updatedRaffle] = await tx.update(raffles)
        .set({
          soldTickets: sql`sold_tickets + ${ticketsToIssue}`,
          reservedTickets: sql`reserved_tickets - ${reservation.quantity}`,
          updatedAt: new Date()
        })
        .where(eq(raffles.id, reservation.raffleId))
        .returning({ soldTickets: raffles.soldTickets });

      // Calculate ticket numbers
      const startNumber = updatedRaffle.soldTickets - ticketsToIssue + 1;

      // Create ticket records
      const ticketsToInsert = [];
      for (let i = 0; i < ticketsToIssue; i++) {
        ticketsToInsert.push({
          id: createId(),
          raffleId: reservation.raffleId,
          userId: reservation.userId,
          username: reservation.username,
          firstName: reservation.firstName,
          ticketNumber: startNumber + i,
        });
      }

      const insertedTickets = await tx.insert(tickets).values(ticketsToInsert).returning();

      // Update reservation status
      await tx.update(ticketReservations)
        .set({
          status: ticketsToRefund > 0 ? 'refunded' : 'confirmed',
          stripeSessionId,
          stripePaymentIntentId,
          processedAt: new Date()
        })
        .where(eq(ticketReservations.id, reservationId));

      return insertedTickets;
    });

    return {
      success: true,
      tickets: issuedTickets,
      issued: ticketsToIssue,
      refunded: ticketsToRefund > 0 ? ticketsToRefund : undefined
    };
  } finally {
    await releaseLock(lockKey);
  }
}

export async function getUserTickets(userId: bigint, raffleId?: string): Promise<Ticket[]> {
  if (raffleId) {
    return db.query.tickets.findMany({
      where: and(
        eq(tickets.userId, userId),
        eq(tickets.raffleId, raffleId)
      ),
      orderBy: (tickets, { asc }) => [asc(tickets.ticketNumber)]
    });
  }

  return db.query.tickets.findMany({
    where: eq(tickets.userId, userId),
    orderBy: (tickets, { desc }) => [desc(tickets.purchasedAt)]
  });
}

export async function getUserPendingReservations(userId: bigint): Promise<TicketReservation[]> {
  return db.query.ticketReservations.findMany({
    where: and(
      eq(ticketReservations.userId, userId),
      eq(ticketReservations.status, 'pending'),
      gt(ticketReservations.expiresAt, new Date())
    )
  });
}

export async function getReservationByStripeSession(sessionId: string): Promise<TicketReservation | null> {
  const reservation = await db.query.ticketReservations.findFirst({
    where: eq(ticketReservations.stripeSessionId, sessionId)
  });
  return reservation ?? null;
}

export async function getReservationById(id: string): Promise<TicketReservation | null> {
  const reservation = await db.query.ticketReservations.findFirst({
    where: eq(ticketReservations.id, id)
  });
  return reservation ?? null;
}

export async function updateReservationStripeSession(
  reservationId: string,
  stripeSessionId: string
): Promise<void> {
  await db.update(ticketReservations)
    .set({ stripeSessionId })
    .where(eq(ticketReservations.id, reservationId));
}

export async function expireReservation(reservationId: string): Promise<void> {
  const reservation = await getReservationById(reservationId);
  if (!reservation || reservation.status !== 'pending') return;

  await db.transaction(async (tx) => {
    await tx.update(raffles)
      .set({
        reservedTickets: sql`reserved_tickets - ${reservation.quantity}`,
        updatedAt: new Date()
      })
      .where(eq(raffles.id, reservation.raffleId));

    await tx.update(ticketReservations)
      .set({ status: 'expired', processedAt: new Date() })
      .where(eq(ticketReservations.id, reservationId));
  });
}
