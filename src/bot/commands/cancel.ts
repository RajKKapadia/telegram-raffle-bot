import type { Context } from 'grammy';
import { eq, and, sql } from 'drizzle-orm';
import { getRaffleById, updateRaffleStatus } from '../../services/raffle.js';
import { createRefund } from '../../services/payment.js';
import { db, schema } from '../../db/index.js';
import { createId } from '@paralleldrive/cuid2';

const { ticketReservations, refunds, tickets } = schema;

export async function cancelCommand(ctx: Context) {
  if (!ctx.from) {
    await ctx.reply('Could not identify user.');
    return;
  }

  const args = ctx.match?.toString().trim();

  if (!args) {
    await ctx.reply('Usage: /cancel <raffle_id>\n\nExample: /cancel abc123');
    return;
  }

  const raffleId = args;
  const raffle = await getRaffleById(raffleId);

  if (!raffle) {
    await ctx.reply('Raffle not found.');
    return;
  }

  // Check if user is the creator
  const userId = BigInt(ctx.from.id);
  if (raffle.creatorId !== userId) {
    await ctx.reply('Only the raffle creator can cancel a raffle.');
    return;
  }

  if (raffle.status === 'cancelled') {
    await ctx.reply('This raffle is already cancelled.');
    return;
  }

  if (raffle.status === 'drawn') {
    await ctx.reply('Cannot cancel a raffle after winners have been drawn.');
    return;
  }

  await ctx.reply('Cancelling raffle and processing refunds...');

  try {
    // Get all confirmed reservations that need refunds
    const confirmedReservations = await db.query.ticketReservations.findMany({
      where: and(
        eq(ticketReservations.raffleId, raffleId),
        eq(ticketReservations.status, 'confirmed')
      )
    });

    let refundCount = 0;
    let refundTotal = 0;
    const failedRefunds: string[] = [];
    const refundedUserIds = new Set<string>();

    // Process refunds for each confirmed reservation
    for (const reservation of confirmedReservations) {
      if (!reservation.stripePaymentIntentId) continue;

      const refundAmount = parseFloat(raffle.ticketPrice) * reservation.quantity;

      try {
        const stripeRefund = await createRefund(reservation.stripePaymentIntentId);

        // Record the refund
        await db.insert(refunds).values({
          id: createId(),
          reservationId: reservation.id,
          userId: reservation.userId,
          amount: refundAmount.toFixed(2),
          reason: 'raffle_cancelled',
          stripeRefundId: stripeRefund.id,
        });

        // Update reservation status
        await db.update(ticketReservations)
          .set({ status: 'refunded', processedAt: new Date() })
          .where(eq(ticketReservations.id, reservation.id));

        refundCount++;
        refundTotal += refundAmount;
        refundedUserIds.add(reservation.userId.toString());
      } catch (refundError) {
        console.error(`Failed to refund reservation ${reservation.id}:`, refundError);
        failedRefunds.push(reservation.id);
      }
    }

    // Mark pending reservations as expired (they won't be charged)
    const pendingReservations = await db.query.ticketReservations.findMany({
      where: and(
        eq(ticketReservations.raffleId, raffleId),
        eq(ticketReservations.status, 'pending')
      )
    });

    const pendingUserIds = new Set<string>();
    for (const reservation of pendingReservations) {
      await db.update(ticketReservations)
        .set({ status: 'expired', processedAt: new Date() })
        .where(eq(ticketReservations.id, reservation.id));
      pendingUserIds.add(reservation.userId.toString());
    }

    // Get all unique ticket holders to notify
    const allTicketHolders = await db
      .select({
        userId: tickets.userId,
        ticketCount: sql<number>`count(*)`.as('ticket_count'),
      })
      .from(tickets)
      .where(eq(tickets.raffleId, raffleId))
      .groupBy(tickets.userId);

    let notifiedCount = 0;
    let failedNotifications = 0;

    // Notify all ticket holders
    for (const holder of allTicketHolders) {
      const holderIdStr = holder.userId.toString();
      const ticketCount = holder.ticketCount;
      const refundAmount = parseFloat(raffle.ticketPrice) * ticketCount;

      try {
        await ctx.api.sendMessage(
          holderIdStr,
          `📢 *Raffle Cancelled*\n\nThe raffle "${raffle.title}" has been cancelled by the organizer.\n\n*Your tickets:* ${ticketCount}\n*Refund amount:* $${refundAmount.toFixed(2)}\n\nYour refund has been processed and will be returned to your original payment method.`,
          { parse_mode: 'Markdown' }
        );
        notifiedCount++;
      } catch (notifyError) {
        console.error(`Failed to notify user ${holder.userId}:`, notifyError);
        failedNotifications++;
      }
    }

    // Notify users with pending checkouts (who don't have tickets yet)
    for (const reservation of pendingReservations) {
      const pendingUserIdStr = reservation.userId.toString();
      // Skip if already notified as ticket holder
      if (allTicketHolders.some(h => h.userId.toString() === pendingUserIdStr)) continue;

      try {
        await ctx.api.sendMessage(
          pendingUserIdStr,
          `📢 *Raffle Cancelled*\n\nThe raffle "${raffle.title}" has been cancelled.\n\nYour pending ticket reservation has been released. No payment was processed.`,
          { parse_mode: 'Markdown' }
        );
        notifiedCount++;
      } catch (notifyError) {
        console.error(`Failed to notify pending user ${reservation.userId}:`, notifyError);
        failedNotifications++;
      }
    }

    // Update raffle status
    await updateRaffleStatus(raffleId, 'cancelled');

    let message = `*Raffle Cancelled*\n\n"${raffle.title}" has been cancelled.\n`;
    message += `\n*Refunds:*`;
    message += `\n• Processed: ${refundCount}`;
    message += `\n• Total amount: $${refundTotal.toFixed(2)}`;
    if (failedRefunds.length > 0) {
      message += `\n• Failed: ${failedRefunds.length} (require manual processing)`;
    }
    message += `\n\n*Notifications:*`;
    message += `\n• Sent: ${notifiedCount}`;
    message += `\n• Pending reservations released: ${pendingReservations.length}`;
    if (failedNotifications > 0) {
      message += `\n• Failed: ${failedNotifications}`;
    }

    await ctx.reply(message, { parse_mode: 'Markdown' });
  } catch (error) {
    console.error('Failed to cancel raffle:', error);
    await ctx.reply('An error occurred while cancelling the raffle. Please try again.');
  }
}
