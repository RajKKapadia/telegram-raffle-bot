import { createBot } from './bot/index.js';
import { startServer } from './server.js';
import { startCleanupJob } from './jobs/cleanup.js';
import { redis } from './db/redis.js';
import { syncAdminsWithEnv } from './bot/middleware/auth.js';

async function main() {
  console.log('Starting Telegram Raffle Bot...');

  // Sync admins table with environment variable (env is source of truth)
  await syncAdminsWithEnv();

  // Create bot instance
  const bot = createBot();

  // Start Express server for webhooks
  startServer(bot);

  // Start cleanup job for expired reservations
  const cleanupInterval = startCleanupJob();

  // Start bot
  bot.start({
    onStart: (botInfo) => {
      console.log(`Bot @${botInfo.username} is running!`);
    },
  });

  // Graceful shutdown
  const shutdown = async () => {
    console.log('Shutting down...');

    clearInterval(cleanupInterval);
    await bot.stop();
    await redis.quit();

    console.log('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
