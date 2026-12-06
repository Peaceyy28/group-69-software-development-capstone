import { DomainError } from '../domain/errors.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({ repository, ticketSecret, clock }) {
  return {
    async checkIn({ token, eventId } = {}) {
      const payload = verifyTicketToken(token, ticketSecret);
      if (!payload) {
        throw new DomainError('INVALID', 'Ticket QR code is invalid or forged.');
      }

      const booking = await repository.findBookingByReference(payload.ref);
      if (!booking) {
        throw new DomainError('INVALID', 'Ticket not found.');
      }

      if (eventId && booking.eventId !== eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event.');
      }

      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('BOOKING_CANCELLED', `Ticket cannot be used because the booking is ${booking.status}.`);
      }

      if (booking.status === 'pending') {
        throw new DomainError('BOOKING_UNPAID', 'Ticket has not been paid yet.');
      }

      if (booking.status === 'checked_in') {
        throw new DomainError('DUPLICATE_SCAN', `Ticket was already checked in at ${booking.checkedInAt}.`);
      }

      const checkedInAt = clock.now().toISOString();
      const updated = await repository.checkInBookingAtomic(booking.reference, checkedInAt);

      if (!updated) {
        const latest = await repository.findBookingByReference(booking.reference);
        if (latest && latest.status === 'checked_in') {
          throw new DomainError('DUPLICATE_SCAN', `Ticket was already checked in at ${latest.checkedInAt}.`);
        }
        throw new DomainError('INVALID', 'Ticket could not be checked in.');
      }

      return {
        status: 'checked_in',
        reference: updated.reference,
        eventId: updated.eventId,
        tierId: updated.tierId,
        quantity: updated.quantity,
        checkedInAt: updated.checkedInAt,
      };
    },
  };
}