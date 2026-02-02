import type { Context } from 'grammy';
import { isAdmin } from '../middleware/auth.js';

export async function helpCommand(ctx: Context) {
  const userId = ctx.from?.id;
  const userIsAdmin = userId ? await isAdmin(BigInt(userId)) : false;

  let message = `
*Raffle Bot Commands*

*For Everyone:*
/start - Welcome message
/help - Show this help
/list - View all active raffles
/buy <id> [qty] - Purchase raffle tickets
/status <id> - View raffle details
/my - View your tickets and wins
  `.trim();

  if (userIsAdmin) {
    message += `

*Admin Commands:*
/create - Create a new raffle
/draw <id> - Draw winners for a raffle
/cancel <id> - Cancel a raffle (refunds all)
    `.trim();
  }

  await ctx.reply(message, { parse_mode: 'Markdown' });
}
