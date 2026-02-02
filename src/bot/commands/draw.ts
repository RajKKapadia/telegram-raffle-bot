import { eq, sql } from 'drizzle-orm';
import type { Context } from 'grammy';
import { getRaffleById } from '../../services/raffle.js';
import { drawWinners } from '../../services/winner.js';
import { db, schema } from '../../db/index.js';

const { tickets } = schema;

export async function drawCommand(ctx: Context) {
  if (!ctx.from) {
    await ctx.reply('Could not identify user.');
    return;
  }

  const args = ctx.match?.toString().trim();

  if (!args) {
    await ctx.reply('Usage: /draw <raffle_id>\n\nExample: /draw abc123');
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
    await ctx.reply('Only the raffle creator can draw winners.');
    return;
  }

  if (raffle.status === 'cancelled') {
    await ctx.reply('This raffle was cancelled.');
    return;
  }

  if (raffle.status === 'drawn') {
    await ctx.reply('Winners have already been drawn for this raffle. Use /status to view them.');
    return;
  }

  // Draw winners
  await ctx.reply('Drawing winners...');

  const result = await drawWinners(raffleId);

  if (!result.success || !result.winners) {
    await ctx.reply(result.error || 'Failed to draw winners.');
    return;
  }

  // Build winner announcement message
  let winnerAnnouncement = `*Raffle Results: "${raffle.title}"*\n\n`;
  if (raffle.prizeDescription) {
    winnerAnnouncement += `*Prize:* ${raffle.prizeDescription}\n\n`;
  }
  winnerAnnouncement += `*Winners:*\n`;

  const winnerUserIds = new Set<string>();
  result.winners.forEach((winner, index) => {
    const displayName = winner.username
      ? `@${winner.username}`
      : winner.firstName;
    winnerAnnouncement += `${index + 1}. ${displayName}\n`;
    winnerUserIds.add(winner.userId.toString());
  });

  winnerAnnouncement += `\nCongratulations to the winners!`;

  // Get all unique ticket holders
  const allTicketHolders = await db
    .selectDistinct({ userId: tickets.userId })
    .from(tickets)
    .where(eq(tickets.raffleId, raffleId));

  let notifiedCount = 0;
  let failedCount = 0;

  // Notify all participants
  for (const holder of allTicketHolders) {
    const isWinner = winnerUserIds.has(holder.userId.toString());

    try {
      if (isWinner) {
        // Winner gets a special message
        await ctx.api.sendMessage(
          holder.userId.toString(),
          `🎉 *Congratulations!* 🎉\n\nYou won the raffle "${raffle.title}"!${raffle.prizeDescription ? `\n\n*Prize:* ${raffle.prizeDescription}` : ''}\n\nThe raffle creator will contact you with prize details.`,
          { parse_mode: 'Markdown' }
        );
      } else {
        // Non-winner gets the results announcement
        await ctx.api.sendMessage(
          holder.userId.toString(),
          `📢 *Raffle Concluded*\n\nThe raffle "${raffle.title}" has ended.\n\n${winnerAnnouncement}\n\nThank you for participating! Better luck next time.`,
          { parse_mode: 'Markdown' }
        );
      }
      notifiedCount++;
    } catch (error) {
      console.error(`Failed to notify user ${holder.userId}:`, error);
      failedCount++;
    }
  }

  let adminMessage = `*Winners for "${raffle.title}"*\n\n`;
  result.winners.forEach((winner, index) => {
    const displayName = winner.username
      ? `@${winner.username}`
      : winner.firstName;
    adminMessage += `${index + 1}. ${displayName}\n`;
  });
  adminMessage += `\n✅ Notified ${notifiedCount} participant(s)`;
  if (failedCount > 0) {
    adminMessage += `\n⚠️ Failed to notify ${failedCount} participant(s)`;
  }

  await ctx.reply(adminMessage, { parse_mode: 'Markdown' });
}
