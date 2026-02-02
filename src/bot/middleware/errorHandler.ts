import type { Context, NextFunction } from 'grammy';

export function errorHandler() {
  return async (ctx: Context, next: NextFunction) => {
    try {
      await next();
    } catch (error) {
      console.error('Bot error:', error);

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      try {
        await ctx.reply(`An error occurred: ${errorMessage}`);
      } catch (replyError) {
        console.error('Failed to send error message:', replyError);
      }
    }
  };
}
