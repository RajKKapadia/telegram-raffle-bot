import type { Context } from 'grammy';
import { getActiveRaffles } from '../../services/raffle.js';

export async function listCommand(ctx: Context) {
  const raffles = await getActiveRaffles();

  if (raffles.length === 0) {
    await ctx.reply('No active raffles at the moment. Check back later!');
    return;
  }

  let message = '*Active Raffles*\n\n';

  for (const raffle of raffles) {
    const available = raffle.totalTickets - raffle.soldTickets - raffle.reservedTickets;
    const soldPercent = Math.round((raffle.soldTickets / raffle.totalTickets) * 100);

    message += `*${raffle.title}*\n`;
    if (raffle.prizeDescription) {
      message += `Prize: ${raffle.prizeDescription}\n`;
    }
    message += `ID: \`${raffle.id}\`\n`;
    message += `Price: $${raffle.ticketPrice} | Available: ${available}/${raffle.totalTickets} (${soldPercent}% sold)\n`;
    message += `Winners: ${raffle.winnerCount} | Type: ${raffle.selectionType}\n`;

    if (raffle.endsAt) {
      message += `Ends: ${raffle.endsAt.toLocaleString()}\n`;
    }

    message += `\n/buy ${raffle.id} - Purchase tickets\n`;
    message += `───────────────\n`;
  }

  await ctx.reply(message, { parse_mode: 'Markdown' });
}
