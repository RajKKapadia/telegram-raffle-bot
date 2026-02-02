import { pgTable, text, bigint, integer, timestamp, pgEnum, decimal, index } from 'drizzle-orm/pg-core';

export const raffleStatusEnum = pgEnum('raffle_status', ['active', 'closed', 'drawn', 'cancelled']);
export const selectionTypeEnum = pgEnum('selection_type', ['random', 'weighted']);
export const reservationStatusEnum = pgEnum('reservation_status', ['pending', 'confirmed', 'expired', 'refunded']);

export const raffles = pgTable('raffles', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  prizeDescription: text('prize_description'),
  creatorId: bigint('creator_id', { mode: 'bigint' }).notNull(),
  ticketPrice: decimal('ticket_price', { precision: 10, scale: 2 }).notNull(),
  totalTickets: integer('total_tickets').notNull(),
  soldTickets: integer('sold_tickets').default(0).notNull(),
  reservedTickets: integer('reserved_tickets').default(0).notNull(),
  winnerCount: integer('winner_count').default(1).notNull(),
  selectionType: selectionTypeEnum('selection_type').default('random').notNull(),
  status: raffleStatusEnum('status').default('active').notNull(),
  endsAt: timestamp('ends_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  statusIdx: index('raffles_status_idx').on(table.status),
  creatorIdx: index('raffles_creator_idx').on(table.creatorId),
}));

export const tickets = pgTable('tickets', {
  id: text('id').primaryKey(),
  raffleId: text('raffle_id').references(() => raffles.id).notNull(),
  userId: bigint('user_id', { mode: 'bigint' }).notNull(),
  username: text('username'),
  firstName: text('first_name').notNull(),
  ticketNumber: integer('ticket_number').notNull(),
  purchasedAt: timestamp('purchased_at').defaultNow().notNull(),
}, (table) => ({
  raffleIdx: index('tickets_raffle_idx').on(table.raffleId),
  userIdx: index('tickets_user_idx').on(table.userId),
  raffleTicketIdx: index('tickets_raffle_ticket_idx').on(table.raffleId, table.ticketNumber),
}));

export const ticketReservations = pgTable('ticket_reservations', {
  id: text('id').primaryKey(),
  raffleId: text('raffle_id').references(() => raffles.id).notNull(),
  userId: bigint('user_id', { mode: 'bigint' }).notNull(),
  username: text('username'),
  firstName: text('first_name').notNull(),
  quantity: integer('quantity').notNull(),
  stripeSessionId: text('stripe_session_id').unique(),
  stripePaymentIntentId: text('stripe_payment_intent_id'),
  status: reservationStatusEnum('status').default('pending').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  processedAt: timestamp('processed_at'),
}, (table) => ({
  raffleIdx: index('reservations_raffle_idx').on(table.raffleId),
  userIdx: index('reservations_user_idx').on(table.userId),
  statusIdx: index('reservations_status_idx').on(table.status),
  expiresIdx: index('reservations_expires_idx').on(table.expiresAt),
  stripeSessionIdx: index('reservations_stripe_session_idx').on(table.stripeSessionId),
}));

export const winners = pgTable('winners', {
  id: text('id').primaryKey(),
  raffleId: text('raffle_id').references(() => raffles.id).notNull(),
  ticketId: text('ticket_id').references(() => tickets.id).notNull(),
  userId: bigint('user_id', { mode: 'bigint' }).notNull(),
  username: text('username'),
  firstName: text('first_name').notNull(),
  selectedAt: timestamp('selected_at').defaultNow().notNull(),
}, (table) => ({
  raffleIdx: index('winners_raffle_idx').on(table.raffleId),
}));

export const admins = pgTable('admins', {
  id: text('id').primaryKey(),
  userId: bigint('user_id', { mode: 'bigint' }).unique().notNull(),
  addedAt: timestamp('added_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: text('id').primaryKey(),
  reservationId: text('reservation_id').references(() => ticketReservations.id).notNull(),
  userId: bigint('user_id', { mode: 'bigint' }).notNull(),
  amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
  reason: text('reason').notNull(),
  stripeRefundId: text('stripe_refund_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  reservationIdx: index('refunds_reservation_idx').on(table.reservationId),
  userIdx: index('refunds_user_idx').on(table.userId),
}));

// Type exports
export type Raffle = typeof raffles.$inferSelect;
export type NewRaffle = typeof raffles.$inferInsert;
export type Ticket = typeof tickets.$inferSelect;
export type NewTicket = typeof tickets.$inferInsert;
export type TicketReservation = typeof ticketReservations.$inferSelect;
export type NewTicketReservation = typeof ticketReservations.$inferInsert;
export type Winner = typeof winners.$inferSelect;
export type NewWinner = typeof winners.$inferInsert;
export type Admin = typeof admins.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
