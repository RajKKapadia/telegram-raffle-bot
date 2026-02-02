import type { Context } from 'grammy';
import { getRaffleStats, getRaffleWinners } from '../../services/raffle.js';

export async function statusCommand(ctx: Context) {
  const args = ctx.match?.toString().trim();

  if (!args) {
    await ctx.reply('Usage: /status <raffle_id>\n\nExample: /status abc123');
    return;
  }

  const raffleId = args;
  const stats = await getRaffleStats(raffleId);

  if (!stats) {
    await ctx.reply('Raffle not found. Use /list to see active raffles.');
    return;
  }

  const { raffle } = stats;

  let message = `
*${raffle.title}*
${raffle.description ? `\n${raffle.description}\n` : ''}${raffle.prizeDescription ? `\n*Prize:* ${raffle.prizeDescription}\n` : ''}
*Status:* ${raffle.status.toUpperCase()}
*Price:* $${raffle.ticketPrice} per ticket

*Tickets:*
• Sold: ${stats.soldTickets}
• Reserved: ${stats.reservedTickets}
• Available: ${stats.availableTickets}
• Total: ${stats.totalTickets}

*Participants:* ${stats.uniqueParticipants} unique users
*Pending Checkouts:* ${stats.pendingReservations}

*Winners:* ${raffle.winnerCount}
*Selection:* ${raffle.selectionType === 'weighted' ? 'Weighted (more tickets = higher chance)' : 'Random (equal chance per user)'}
${raffle.endsAt ? `\n*Ends:* ${raffle.endsAt.toLocaleString()}` : ''}
  `.trim();

  // Show winners if drawn
  if (raffle.status === 'drawn') {
    const winners = await getRaffleWinners(raffleId);
    if (winners.length > 0) {
      message += '\n\n*Winners:*\n';
      winners.forEach((winner, index) => {
        const displayName = winner.username
          ? `@${winner.username}`
          : winner.firstName;
        message += `${index + 1}. ${displayName}\n`;
      });
    }
  }

  if (raffle.status === 'active') {
    message += `\n\n/buy ${raffleId} - Purchase tickets`;
  }

  await ctx.reply(message, { parse_mode: 'Markdown' });
}
