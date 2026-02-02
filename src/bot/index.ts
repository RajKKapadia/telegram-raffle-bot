import { Bot } from 'grammy';
import { config } from '../config/index.js';
import { createSessionMiddleware, type SessionContext } from './middleware/session.js';
import { adminOnly, isAdmin } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';

// Commands
import { startCommand } from './commands/start.js';
import { helpCommand } from './commands/help.js';
import { listCommand } from './commands/list.js';
import { statusCommand } from './commands/status.js';
import { myCommand } from './commands/my.js';
import { buyCommand } from './commands/buy.js';
import { createCommand, handleCreateRaffleMessage } from './commands/create.js';
import { drawCommand } from './commands/draw.js';
import { cancelCommand } from './commands/cancel.js';

export function createBot(): Bot<SessionContext> {
  const bot = new Bot<SessionContext>(config.BOT_TOKEN);

  // Middleware
  bot.use(errorHandler());
  bot.use(createSessionMiddleware());

  // Public commands
  bot.command('start', startCommand);
  bot.command('help', helpCommand);
  bot.command('list', listCommand);
  bot.command('status', statusCommand);
  bot.command('my', myCommand);
  bot.command('buy', buyCommand);

  // Admin commands
  bot.command('create', adminOnly(), createCommand);
  bot.command('draw', adminOnly(), drawCommand);
  bot.command('cancel', adminOnly(), cancelCommand);

  // Handle messages for create wizard
  bot.on('message:text', async (ctx, next) => {
    // Check if in create wizard
    if (ctx.session.createRaffle) {
      // Verify user is still admin
      const userIsAdmin = await isAdmin(BigInt(ctx.from.id));
      if (!userIsAdmin) {
        ctx.session.createRaffle = undefined;
        await ctx.reply('You no longer have admin access.');
        return;
      }

      const handled = await handleCreateRaffleMessage(ctx);
      if (handled) return;
    }

    await next();
  });

  // Set bot commands for menu
  bot.api.setMyCommands([
    { command: 'start', description: 'Welcome message' },
    { command: 'help', description: 'Show available commands' },
    { command: 'list', description: 'View active raffles' },
    { command: 'buy', description: 'Purchase raffle tickets' },
    { command: 'status', description: 'View raffle details' },
    { command: 'my', description: 'View your tickets' },
  ]).catch(console.error);

  return bot;
}
