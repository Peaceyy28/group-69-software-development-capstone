import { systemClock } from '../lib/clock.js';

const DEFAULT_HOLD_MS = 15 * 60 * 1000;

export function createMaintenanceJob({
  repository,
  seatService,
  waitlistService,
  clock = systemClock,
  holdMs = DEFAULT_HOLD_MS,
}) {
  return {
    async run() {
      const now = clock.now();
      const cutoffIso = new Date(now.getTime() - holdMs).toISOString();
      const expiredBookings = await repository.listExpiredPendingBookings(cutoffIso);

      let bookingsExpired = 0;
      for (const booking of expiredBookings) {
        const updated = await repository.transitionBookingStatus(booking.reference, 'pending', {
          status: 'cancelled',
          cancelledAt: now.toISOString(),
        });
        if (!updated) continue;

        bookingsExpired += 1;
        await seatService.releaseSeats(booking.tierId, booking.quantity);
      }

      const offersExpired = waitlistService ? (await waitlistService.expireOffers()).length : 0;
      return { bookingsExpired, offersExpired };
    },
  };
}