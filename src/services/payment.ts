import Stripe from 'stripe';
import { config } from '../config/index.js';
import type { Raffle, TicketReservation } from '../db/schema.js';

export const stripe = new Stripe(config.STRIPE_SECRET_KEY);

export interface CreateCheckoutInput {
  reservation: TicketReservation;
  raffle: Raffle;
  botUsername: string;
}

export async function createCheckoutSession(input: CreateCheckoutInput): Promise<Stripe.Checkout.Session> {
  const { reservation, raffle, botUsername } = input;
  const unitAmount = Math.round(parseFloat(raffle.ticketPrice) * 100);
  const totalAmount = unitAmount * reservation.quantity;

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    line_items: [
      {
        price_data: {
          currency: 'usd',
          product_data: {
            name: `Raffle Ticket: ${raffle.title}`,
            description: `${reservation.quantity} ticket(s) for "${raffle.title}"`,
          },
          unit_amount: unitAmount,
        },
        quantity: reservation.quantity,
      },
    ],
    metadata: {
      reservationId: reservation.id,
      raffleId: raffle.id,
      userId: reservation.userId.toString(),
      quantity: reservation.quantity.toString(),
    },
    success_url: `https://t.me/${botUsername}?start=payment_success_${reservation.id}`,
    cancel_url: `https://t.me/${botUsername}?start=payment_cancel_${reservation.id}`,
    expires_at: Math.floor(reservation.expiresAt.getTime() / 1000),
  });

  return session;
}

export async function createRefund(
  paymentIntentId: string,
  amount?: number
): Promise<Stripe.Refund> {
  const refundParams: Stripe.RefundCreateParams = {
    payment_intent: paymentIntentId,
  };

  if (amount !== undefined) {
    refundParams.amount = Math.round(amount * 100);
  }

  return stripe.refunds.create(refundParams);
}

export async function getPaymentIntent(
  paymentIntentId: string
): Promise<Stripe.PaymentIntent> {
  return stripe.paymentIntents.retrieve(paymentIntentId);
}

export function verifyWebhookSignature(
  payload: string | Buffer,
  signature: string
): Stripe.Event {
  return stripe.webhooks.constructEvent(
    payload,
    signature,
    config.STRIPE_WEBHOOK_SECRET
  );
}
