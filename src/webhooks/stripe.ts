import type { Request, Response } from 'express';
import type Stripe from 'stripe';
import { createId } from '@paralleldrive/cuid2';
import { verifyWebhookSignature, createRefund } from '../services/payment.js';
import {
  confirmTickets,
  getReservationById,
  expireReservation,
} from '../services/ticket.js';
import { getRaffleById } from '../services/raffle.js';
import { db, schema } from '../db/index.js';
import type { Bot, Context } from 'grammy';

const { refunds } = schema;

export function createStripeWebhookHandler<C extends Context>(bot: Bot<C>) {
  return async (req: Request, res: Response) => {
    const signature = req.headers['stripe-signature'];

    if (!signature || typeof signature !== 'string') {
      console.error('Missing stripe-signature header');
      res.status(400).send('Missing signature');
      return;
    }

    let event: Stripe.Event;

    try {
      event = verifyWebhookSignature(req.body, signature);
    } catch (error) {
      console.error('Webhook signature verification failed:', error);
      res.status(400).send('Invalid signature');
      return;
    }

    console.log(`Received Stripe webhook: ${event.type}`);

    try {
      switch (event.type) {
        case 'checkout.session.completed':
          await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, bot);
          break;

        case 'checkout.session.expired':
          await handleCheckoutExpired(event.data.object as Stripe.Checkout.Session, bot);
          break;

        default:
          console.log(`Unhandled event type: ${event.type}`);
      }

      res.status(200).json({ received: true });
    } catch (error) {
      console.error('Error processing webhook:', error);
      res.status(500).send('Webhook processing error');
    }
  };
}

async function handleCheckoutCompleted<C extends Context>(session: Stripe.Checkout.Session, bot: Bot<C>) {
  const { reservationId, raffleId, userId } = session.metadata || {};

  if (!reservationId || !raffleId || !userId) {
    console.error('Missing metadata in checkout session:', session.id);
    return;
  }

  console.log(`Processing completed checkout for reservation ${reservationId}`);

  const reservation = await getReservationById(reservationId);
  if (!reservation) {
    console.error(`Reservation not found: ${reservationId}`);
    return;
  }

  const raffle = await getRaffleById(raffleId);
  if (!raffle) {
    console.error(`Raffle not found: ${raffleId}`);
    return;
  }

  // Check if raffle is still active
  if (raffle.status !== 'active') {
    console.log(`Raffle ${raffleId} is no longer active (${raffle.status}), issuing refund`);

    if (session.payment_intent && typeof session.payment_intent === 'string') {
      try {
        const refundAmount = parseFloat(raffle.ticketPrice) * reservation.quantity;
        const stripeRefund = await createRefund(session.payment_intent);

        await db.insert(refunds).values({
          id: createId(),
          reservationId: reservation.id,
          userId: reservation.userId,
          amount: refundAmount.toFixed(2),
          reason: 'raffle_ended',
          stripeRefundId: stripeRefund.id,
        });

        await notifyUser(
          bot,
          userId,
          `The raffle "${raffle.title}" has ended before your payment was processed.\n\nYour payment of $${refundAmount.toFixed(2)} has been refunded.`
        );
      } catch (refundError) {
        console.error('Failed to issue refund for ended raffle:', refundError);
      }
    }

    await expireReservation(reservationId);
    return;
  }

  // Confirm tickets
  const result = await confirmTickets(
    reservationId,
    session.id,
    typeof session.payment_intent === 'string' ? session.payment_intent : undefined
  );

  if (result.success && result.tickets) {
    const ticketNumbers = result.tickets.map(t => `#${t.ticketNumber}`).join(', ');

    let message = `*Payment Successful!*\n\n`;
    message += `Raffle: ${raffle.title}\n`;
    message += `Tickets: ${ticketNumbers}\n`;

    if (result.refunded) {
      const refundAmount = parseFloat(raffle.ticketPrice) * result.refunded;
      message += `\n⚠️ ${result.refunded} ticket(s) were unavailable. $${refundAmount.toFixed(2)} has been refunded.`;
    }

    message += `\n\nGood luck! Use /my to view all your tickets.`;

    await notifyUser(bot, userId, message, true);
  } else if (result.reason === 'sold_out') {
    // Full refund for sold out
    if (session.payment_intent && typeof session.payment_intent === 'string') {
      try {
        const refundAmount = parseFloat(raffle.ticketPrice) * reservation.quantity;
        const stripeRefund = await createRefund(session.payment_intent);

        await db.insert(refunds).values({
          id: createId(),
          reservationId: reservation.id,
          userId: reservation.userId,
          amount: refundAmount.toFixed(2),
          reason: 'sold_out',
          stripeRefundId: stripeRefund.id,
        });

        await notifyUser(
          bot,
          userId,
          `Unfortunately, the raffle "${raffle.title}" sold out while your payment was processing.\n\nYour payment of $${refundAmount.toFixed(2)} has been refunded.`
        );
      } catch (refundError) {
        console.error('Failed to issue refund for sold out:', refundError);
      }
    }
  } else if (result.reason === 'already_processed') {
    console.log(`Reservation ${reservationId} was already processed (idempotency)`);
  } else {
    console.error(`Failed to confirm tickets: ${result.error}`);
  }
}

async function handleCheckoutExpired<C extends Context>(session: Stripe.Checkout.Session, bot: Bot<C>) {
  const { reservationId, userId } = session.metadata || {};

  if (!reservationId) {
    console.log('No reservation ID in expired session');
    return;
  }

  console.log(`Checkout expired for reservation ${reservationId}`);

  await expireReservation(reservationId);

  if (userId) {
    await notifyUser(
      bot,
      userId,
      'Your ticket reservation has expired because the payment was not completed in time.\n\nUse /list to browse raffles and try again.'
    );
  }
}

async function notifyUser<C extends Context>(
  bot: Bot<C>,
  userId: string,
  message: string,
  markdown = false
) {
  try {
    await bot.api.sendMessage(userId, message, {
      parse_mode: markdown ? 'Markdown' : undefined,
    });
  } catch (error) {
    console.error(`Failed to notify user ${userId}:`, error);
  }
}
