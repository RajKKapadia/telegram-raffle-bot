import type { Context } from 'grammy';
import { getRaffleById } from '../../services/raffle.js';
import { createReservation, updateReservationStripeSession } from '../../services/ticket.js';
import { createCheckoutSession } from '../../services/payment.js';

export async function buyCommand(ctx: Context) {
  if (!ctx.from) {
    await ctx.reply('Could not identify user.');
    return;
  }

  const args = ctx.match?.toString().trim().split(/\s+/);

  if (!args || args.length === 0 || !args[0]) {
    await ctx.reply('Usage: /buy <raffle_id> [quantity]\n\nExamples:\n/buy abc123 - Buy 1 ticket\n/buy abc123 3 - Buy 3 tickets');
    return;
  }

  const raffleId = args[0];
  const quantity = args[1] ? parseInt(args[1], 10) : 1;

  if (isNaN(quantity) || quantity < 1) {
    await ctx.reply('Quantity must be a positive number.');
    return;
  }

  if (quantity > 100) {
    await ctx.reply('Maximum 100 tickets per purchase.');
    return;
  }

  const raffle = await getRaffleById(raffleId);

  if (!raffle) {
    await ctx.reply('Raffle not found. Use /list to see active raffles.');
    return;
  }

  if (raffle.status !== 'active') {
    await ctx.reply(`This raffle is ${raffle.status}. You cannot purchase tickets.`);
    return;
  }

  if (raffle.endsAt && raffle.endsAt < new Date()) {
    await ctx.reply('This raffle has ended. You cannot purchase tickets.');
    return;
  }

  const userId = BigInt(ctx.from.id);
  const username = ctx.from.username;
  const firstName = ctx.from.first_name;

  // Create reservation
  const reservationResult = await createReservation({
    raffleId,
    userId,
    username,
    firstName,
    quantity,
  });

  if (!reservationResult.success || !reservationResult.reservation) {
    await ctx.reply(reservationResult.error || 'Failed to create reservation.');
    return;
  }

  const reservation = reservationResult.reservation;

  // Create Stripe checkout session
  try {
    const botInfo = await ctx.api.getMe();

    const session = await createCheckoutSession({
      reservation,
      raffle,
      botUsername: botInfo.username,
    });

    // Update reservation with Stripe session ID
    await updateReservationStripeSession(reservation.id, session.id);

    const totalPrice = (parseFloat(raffle.ticketPrice) * quantity).toFixed(2);
    const expiresIn = Math.round((reservation.expiresAt.getTime() - Date.now()) / 1000 / 60);

    const message = `
*Purchase: ${raffle.title}*

Tickets: ${quantity}
Price: $${raffle.ticketPrice} × ${quantity} = *$${totalPrice}*

Your tickets are reserved for ${expiresIn} minutes.

[Click here to complete payment](${session.url})

After payment, return here to see your ticket numbers.
    `.trim();

    await ctx.reply(message, {
      parse_mode: 'Markdown',
      link_preview_options: { is_disabled: true }
    });
  } catch (error) {
    console.error('Failed to create checkout session:', error);
    await ctx.reply('Failed to create payment link. Please try again later.');
  }
}
