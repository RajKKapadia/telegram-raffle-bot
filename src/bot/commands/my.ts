import type { Context } from 'grammy';
import { getUserTickets, getUserPendingReservations } from '../../services/ticket.js';
import { getRaffleById } from '../../services/raffle.js';
import { getWinnersByRaffle } from '../../services/winner.js';

export async function myCommand(ctx: Context) {
  if (!ctx.from) {
    await ctx.reply('Could not identify user.');
    return;
  }

  const userId = BigInt(ctx.from.id);
  const tickets = await getUserTickets(userId);
  const pendingReservations = await getUserPendingReservations(userId);

  if (tickets.length === 0 && pendingReservations.length === 0) {
    await ctx.reply('You don\'t have any tickets yet.\n\nUse /list to browse active raffles and /buy to purchase tickets.');
    return;
  }

  let message = '*Your Raffle Activity*\n\n';

  // Group tickets by raffle
  const ticketsByRaffle = new Map<string, typeof tickets>();
  for (const ticket of tickets) {
    const existing = ticketsByRaffle.get(ticket.raffleId) || [];
    existing.push(ticket);
    ticketsByRaffle.set(ticket.raffleId, existing);
  }

  // Show tickets by raffle
  if (ticketsByRaffle.size > 0) {
    message += '*Your Tickets:*\n';

    for (const [raffleId, raffleTickets] of ticketsByRaffle) {
      const raffle = await getRaffleById(raffleId);
      if (!raffle) continue;

      const ticketNumbers = raffleTickets
        .map(t => `#${t.ticketNumber}`)
        .join(', ');

      message += `\n*${raffle.title}*\n`;
      message += `Status: ${raffle.status}\n`;
      message += `Tickets (${raffleTickets.length}): ${ticketNumbers}\n`;

      // Check if user won
      if (raffle.status === 'drawn') {
        const winners = await getWinnersByRaffle(raffleId);
        const userWins = winners.filter(w => w.userId === userId);
        if (userWins.length > 0) {
          message += `🎉 *YOU WON!* 🎉\n`;
        }
      }
    }
  }

  // Show pending reservations
  if (pendingReservations.length > 0) {
    message += '\n*Pending Purchases:*\n';

    for (const reservation of pendingReservations) {
      const raffle = await getRaffleById(reservation.raffleId);
      if (!raffle) continue;

      const expiresIn = Math.max(0, Math.round(
        (reservation.expiresAt.getTime() - Date.now()) / 1000 / 60
      ));

      message += `\n${raffle.title}\n`;
      message += `${reservation.quantity} ticket(s) - Expires in ${expiresIn} min\n`;
    }

    message += '\nComplete your purchase before the reservation expires!';
  }

  await ctx.reply(message, { parse_mode: 'Markdown' });
}
