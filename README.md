# Telegram Raffle Bot

A Telegram bot for running raffles with paid ticket purchases via Stripe.

## Features

- Create and manage raffles with customizable ticket prices and quantities
- Secure payment processing through Stripe
- Random or weighted winner selection
- Admin-only raffle management
- Automatic ticket reservation expiration
- Full refund support for cancelled raffles

## Tech Stack

- **Runtime**: Node.js with TypeScript
- **Bot Framework**: grammY
- **Database**: PostgreSQL with Drizzle ORM
- **Cache/Sessions**: Redis
- **Payments**: Stripe
- **Server**: Express (for webhooks)

## Prerequisites

- Node.js 20+
- pnpm
- Docker (for PostgreSQL and Redis)
- Telegram Bot Token (from [@BotFather](https://t.me/BotFather))
- Stripe Account

## Setup

1. Clone the repository and install dependencies:

```bash
pnpm install
```

2. Copy the environment file and configure it:

```bash
cp .env.example .env
```

3. Start the database services:

```bash
docker compose up -d
```

4. Push the database schema:

```bash
pnpm db:push
```

5. Start the bot:

```bash
pnpm dev
```

## Bot Commands

| Command | Description | Access |
|---------|-------------|--------|
| `/start` | Welcome message and bot info | All users |
| `/help` | Show available commands | All users |
| `/list` | View active raffles | All users |
| `/buy` | Purchase raffle tickets | All users |
| `/my` | View your tickets | All users |
| `/create` | Create a new raffle | Admins |
| `/status` | Check raffle status | Admins |
| `/draw` | Draw winners for a raffle | Admins |
| `/cancel` | Cancel a raffle | Admins |

## Scripts

| Script | Description |
|--------|-------------|
| `pnpm dev` | Start development server with hot reload |
| `pnpm build` | Build for production |
| `pnpm start` | Run production build |
| `pnpm db:generate` | Generate database migrations |
| `pnpm db:push` | Push schema to database |
| `pnpm db:studio` | Open Drizzle Studio |

## Environment Variables

| Variable | Description |
|----------|-------------|
| `BOT_TOKEN` | Telegram bot token |
| `ADMIN_IDS` | Comma-separated admin Telegram user IDs |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `STRIPE_SECRET_KEY` | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |
| `PORT` | Server port for webhooks |
| `WEBHOOK_BASE_URL` | Public URL for Stripe webhooks |

## License

MIT
