import type { Context } from 'grammy';
import { getReservationById } from '../../services/ticket.js';
import { getRaffleById } from '../../services/raffle.js';
import { isAdmin } from '../middleware/auth.js';

export async function startCommand(ctx: Context) {
  const payload = ctx.match?.toString();

  // Handle deep link payloads
  if (payload) {
    if (payload.startsWith('payment_success_')) {
      const reservationId = payload.replace('payment_success_', '');
      return handlePaymentSuccess(ctx, reservationId);
    }

    if (payload.startsWith('payment_cancel_')) {
      const reservationId = payload.replace('payment_cancel_', '');
      return handlePaymentCancel(ctx, reservationId);
    }

    if (payload.startsWith('raffle_')) {
      const raffleId = payload.replace('raffle_', '');
      return handleRaffleLink(ctx, raffleId);
    }
  }

  // Check if user is admin
  const userId = ctx.from?.id;
  const userIsAdmin = userId ? await isAdmin(BigInt(userId)) : false;

  // Default welcome message
  let welcomeMessage = `
*Welcome to Raffle Bot!*

I help you participate in exciting raffles with real prizes.

*Commands:*
/list - View active raffles
/buy <id> [qty] - Purchase tickets
/status <id> - View raffle details
/my - View your tickets
/help - See all commands
  `.trim();

  if (userIsAdmin) {
    welcomeMessage += `

*Admin Commands:*
/create - Create a new raffle
/draw <id> - Draw winners
/cancel <id> - Cancel a raffle`;
  }

  welcomeMessage += `

Get started by viewing active raffles with /list!`;

  await ctx.reply(welcomeMessage, { parse_mode: 'Markdown' });
}

async function handlePaymentSuccess(ctx: Context, reservationId: string) {
  const reservation = await getReservationById(reservationId);

  if (!reservation) {
    await ctx.reply('Payment confirmation received. Your tickets will be assigned shortly.');
    return;
  }

  if (reservation.status === 'confirmed') {
    const raffle = await getRaffleById(reservation.raffleId);
    await ctx.reply(
      `Payment confirmed! Your ${reservation.quantity} ticket(s) for "${raffle?.title}" have been assigned.\n\nUse /my to see your tickets.`
    );
  } else if (reservation.status === 'pending') {
    await ctx.reply('Payment received! Processing your tickets...');
  } else {
    await ctx.reply('Your reservation has been processed. Use /my to check your tickets.');
  }
}

async function handlePaymentCancel(ctx: Context, reservationId: string) {
  await ctx.reply(
    'Payment cancelled. Your ticket reservation will expire automatically.\n\nUse /list to browse raffles or try again with /buy.'
  );
}

async function handleRaffleLink(ctx: Context, raffleId: string) {
  const raffle = await getRaffleById(raffleId);

  if (!raffle) {
    await ctx.reply('Raffle not found.');
    return;
  }

  const available = raffle.totalTickets - raffle.soldTickets - raffle.reservedTickets;

  const message = `
*${raffle.title}*
${raffle.description ? `\n${raffle.description}\n` : ''}${raffle.prizeDescription ? `\n*Prize:* ${raffle.prizeDescription}\n` : ''}
*Price:* $${raffle.ticketPrice} per ticket
*Available:* ${available} / ${raffle.totalTickets} tickets
*Winners:* ${raffle.winnerCount}
*Type:* ${raffle.selectionType === 'weighted' ? 'Weighted (more tickets = higher chance)' : 'Random (equal chance per user)'}
*Status:* ${raffle.status}
${raffle.endsAt ? `*Ends:* ${raffle.endsAt.toLocaleString()}` : ''}

To purchase tickets: /buy ${raffle.id} [quantity]
  `.trim();

  await ctx.reply(message, { parse_mode: 'Markdown' });
}
