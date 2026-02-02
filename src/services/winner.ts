import { eq, sql } from 'drizzle-orm';
import { createId } from '@paralleldrive/cuid2';
import { db, schema } from '../db/index.js';
import type { Ticket, Winner, Raffle } from '../db/schema.js';

const { raffles, tickets, winners } = schema;

export interface DrawResult {
  success: boolean;
  winners?: Winner[];
  error?: string;
}

export async function drawWinners(raffleId: string): Promise<DrawResult> {
  const raffle = await db.query.raffles.findFirst({
    where: eq(raffles.id, raffleId)
  });

  if (!raffle) {
    return { success: false, error: 'Raffle not found.' };
  }

  if (raffle.status === 'drawn') {
    const existingWinners = await db.query.winners.findMany({
      where: eq(winners.raffleId, raffleId)
    });
    return { success: true, winners: existingWinners };
  }

  if (raffle.status !== 'active' && raffle.status !== 'closed') {
    return { success: false, error: 'Raffle must be active or closed to draw winners.' };
  }

  const allTickets = await db.query.tickets.findMany({
    where: eq(tickets.raffleId, raffleId)
  });

  if (allTickets.length === 0) {
    return { success: false, error: 'No tickets sold for this raffle.' };
  }

  let selectedWinners: Ticket[];

  if (raffle.selectionType === 'random') {
    selectedWinners = randomDraw(allTickets, raffle.winnerCount);
  } else {
    selectedWinners = weightedDraw(allTickets, raffle.winnerCount);
  }

  // Save winners and update raffle status in transaction
  const savedWinners = await db.transaction(async (tx) => {
    const winnersToInsert = selectedWinners.map(ticket => ({
      id: createId(),
      raffleId: raffle.id,
      ticketId: ticket.id,
      userId: ticket.userId,
      username: ticket.username,
      firstName: ticket.firstName,
    }));

    const insertedWinners = await tx.insert(winners).values(winnersToInsert).returning();

    await tx.update(raffles)
      .set({ status: 'drawn', updatedAt: new Date() })
      .where(eq(raffles.id, raffleId));

    return insertedWinners;
  });

  return { success: true, winners: savedWinners };
}

/**
 * Random draw - each unique user has equal chance regardless of ticket count
 */
function randomDraw(allTickets: Ticket[], count: number): Ticket[] {
  // Get unique users with one representative ticket
  const userTicketMap = new Map<string, Ticket>();
  for (const ticket of allTickets) {
    const userKey = ticket.userId.toString();
    if (!userTicketMap.has(userKey)) {
      userTicketMap.set(userKey, ticket);
    }
  }

  const uniqueUserTickets = Array.from(userTicketMap.values());

  // Fisher-Yates shuffle
  for (let i = uniqueUserTickets.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [uniqueUserTickets[i], uniqueUserTickets[j]] = [uniqueUserTickets[j], uniqueUserTickets[i]];
  }

  return uniqueUserTickets.slice(0, Math.min(count, uniqueUserTickets.length));
}

/**
 * Weighted draw - each ticket is an entry, more tickets = higher chance
 * Same user can win multiple times if they have multiple tickets
 */
function weightedDraw(allTickets: Ticket[], count: number): Ticket[] {
  const winners: Ticket[] = [];
  const remainingTickets = [...allTickets];
  const winnerUserIds = new Set<string>();

  while (winners.length < count && remainingTickets.length > 0) {
    const idx = Math.floor(Math.random() * remainingTickets.length);
    const winningTicket = remainingTickets[idx];
    const userKey = winningTicket.userId.toString();

    // Optional: prevent same user from winning multiple times
    // Comment out these lines to allow multiple wins per user
    if (!winnerUserIds.has(userKey)) {
      winners.push(winningTicket);
      winnerUserIds.add(userKey);
    }

    // Remove this ticket from pool regardless
    remainingTickets.splice(idx, 1);
  }

  return winners;
}

export async function getWinnersByRaffle(raffleId: string): Promise<Winner[]> {
  return db.query.winners.findMany({
    where: eq(winners.raffleId, raffleId),
    orderBy: (winners, { asc }) => [asc(winners.selectedAt)]
  });
}

export async function isUserWinner(userId: bigint, raffleId: string): Promise<boolean> {
  const winner = await db.query.winners.findFirst({
    where: sql`${winners.raffleId} = ${raffleId} AND ${winners.userId} = ${userId}`
  });
  return winner !== undefined;
}
