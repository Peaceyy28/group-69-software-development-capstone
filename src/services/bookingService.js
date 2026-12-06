// Booking rules for the API: book, pay (mock), cancel.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

const DEFAULT_HOLD_MS = 15 * 60 * 1000; // 15 minutes

function toPublicBooking(booking, ticketSecret, now) {
  const { id, userId, chargeId, ...visible } = booking;
  if (ticketSecret && (booking.status === 'paid' || booking.status === 'checked_in')) {
    visible.ticketToken = signTicketToken(booking.reference, ticketSecret, () => now().getTime());
  }
  return visible;
}

export function createBookingService({
  repository,
  paymentGateway,
  seatService,
  clock = systemClock,
  now = () => clock.now(),
  holdMs = DEFAULT_HOLD_MS,
  ticketSecret,
}) {
  const formatBooking = (booking) => toPublicBooking(booking, ticketSecret, now);
  const releaseSeats = (tierId, quantity) =>
    seatService ? seatService.releaseSeats(tierId, quantity) : repository.releaseSeats(tierId, quantity);

  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  return {
    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      if (!(await repository.reserveSeats(tierId, quantity))) {
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      try {
        return formatBooking(await repository.insertBooking(booking));
      } catch (error) {
        await releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(
        bookings.map(async (booking) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(booking.eventId),
            repository.findTier(booking.tierId),
          ]);
          return {
            ...formatBooking(booking),
            event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
            tierName: tier?.name,
          };
        }),
      );
    },

    async getBooking(actorId, reference) {
      return formatBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async previewRefund(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (booking.status === 'pending') {
        return { refundCents: 0, percent: 0 };
      }
      assertTransition(booking.status, 'cancelled');
      const event = await repository.findEvent(booking.eventId);
      return calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: now(),
      });
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      const isExpiredHold =
        !booking.paidAt &&
        (booking.status === 'pending' || booking.status === 'cancelled') &&
        now().getTime() - new Date(booking.createdAt).getTime() >= holdMs;

      if (isExpiredHold) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }

      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = await repository.transitionBookingStatus(booking.reference, 'pending', {
        status: 'paid',
        chargeId: charge.chargeId,
        paidAt: now().toISOString(),
      });
      if (!paid) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking is no longer pending');
      }
      return formatBooking(paid);
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      const cancelledAt = now().toISOString();

      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');
        const updated = await repository.transitionBookingStatus(booking.reference, 'pending', {
          status: 'cancelled',
          cancelledAt,
        });
        if (!updated) {
          throw new DomainError('INVALID_TRANSITION', 'Booking is already cancelled');
        }
        await releaseSeats(booking.tierId, booking.quantity);
        return formatBooking(updated);
      }

      if (booking.status === 'paid') {
        const event = await repository.findEvent(booking.eventId);
        const { refundCents } = calculateRefund({
          amountCents: booking.amountCents,
          startsAt: event.startsAt,
          now: now(),
        });

        const nextStatus = refundCents > 0 ? 'refunded' : 'cancelled';
        assertTransition(booking.status, nextStatus);

        // Compare-and-set: only one caller can win the transition from 'paid'.
        const transitioned = await repository.transitionBookingStatus(booking.reference, 'paid', {
          status: nextStatus,
          cancelledAt,
          refundCents,
        });
        if (!transitioned) {
          throw new DomainError('INVALID_TRANSITION', 'Booking has already been cancelled or refunded');
        }

        let finalBooking = transitioned;
        if (refundCents > 0) {
          const refund = await paymentGateway.refund({
            chargeId: booking.chargeId,
            amountCents: refundCents,
            idempotencyKey: `refund:${booking.reference}`,
          });
          finalBooking = await repository.updateBooking({
            ...transitioned,
            refundId: refund.refundId,
          });
        }

        // Release seats exactly once (and offer them to the waitlist).
        await releaseSeats(booking.tierId, booking.quantity);
        return formatBooking(finalBooking);
      }

      assertTransition(booking.status, 'cancelled');
    },
  };
}