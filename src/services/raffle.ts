import { eq, and, sql } from 'drizzle-orm';
import { createId } from '@paralleldrive/cuid2';
import { db, schema } from '../db/index.js';
import type { Raffle, NewRaffle } from '../db/schema.js';

const { raffles, tickets, ticketReservations, winners } = schema;

export interface CreateRaffleInput {
  title: string;
  description?: string;
  prizeDescription?: string;
  creatorId: bigint;
  ticketPrice: string;
  totalTickets: number;
  winnerCount: number;
  selectionType: 'random' | 'weighted';
  endsAt?: Date;
}

export async function createRaffle(input: CreateRaffleInput): Promise<Raffle> {
  const id = createId();
  const [raffle] = await db.insert(raffles).values({
    id,
    ...input,
  }).returning();
  return raffle;
}

export async function getRaffleById(id: string): Promise<Raffle | null> {
  const raffle = await db.query.raffles.findFirst({
    where: eq(raffles.id, id),
  });
  return raffle ?? null;
}

export async function getActiveRaffles(): Promise<Raffle[]> {
  return db.query.raffles.findMany({
    where: eq(raffles.status, 'active'),
    orderBy: (raffles, { desc }) => [desc(raffles.createdAt)],
  });
}

export async function getRafflesByCreator(creatorId: bigint): Promise<Raffle[]> {
  return db.query.raffles.findMany({
    where: eq(raffles.creatorId, creatorId),
    orderBy: (raffles, { desc }) => [desc(raffles.createdAt)],
  });
}

export async function updateRaffleStatus(
  id: string,
  status: 'active' | 'closed' | 'drawn' | 'cancelled'
): Promise<Raffle | null> {
  const [updated] = await db.update(raffles)
    .set({ status, updatedAt: new Date() })
    .where(eq(raffles.id, id))
    .returning();
  return updated ?? null;
}

export async function closeRaffle(id: string): Promise<Raffle | null> {
  return updateRaffleStatus(id, 'closed');
}

export async function getAvailableTickets(raffleId: string): Promise<number> {
  const raffle = await getRaffleById(raffleId);
  if (!raffle) return 0;
  return raffle.totalTickets - raffle.soldTickets - raffle.reservedTickets;
}

export async function getRaffleStats(raffleId: string) {
  const raffle = await getRaffleById(raffleId);
  if (!raffle) return null;

  const ticketCount = await db.select({ count: sql<number>`count(*)` })
    .from(tickets)
    .where(eq(tickets.raffleId, raffleId));

  const uniqueParticipants = await db.select({ count: sql<number>`count(distinct user_id)` })
    .from(tickets)
    .where(eq(tickets.raffleId, raffleId));

  const pendingReservations = await db.select({
    count: sql<number>`count(*)`,
    quantity: sql<number>`coalesce(sum(quantity), 0)`
  })
    .from(ticketReservations)
    .where(and(
      eq(ticketReservations.raffleId, raffleId),
      eq(ticketReservations.status, 'pending')
    ));

  return {
    raffle,
    soldTickets: raffle.soldTickets,
    reservedTickets: raffle.reservedTickets,
    availableTickets: raffle.totalTickets - raffle.soldTickets - raffle.reservedTickets,
    totalTickets: raffle.totalTickets,
    uniqueParticipants: uniqueParticipants[0]?.count ?? 0,
    pendingReservations: pendingReservations[0]?.count ?? 0,
  };
}

export async function getRaffleWinners(raffleId: string) {
  return db.query.winners.findMany({
    where: eq(winners.raffleId, raffleId),
    orderBy: (winners, { asc }) => [asc(winners.selectedAt)],
  });
}
