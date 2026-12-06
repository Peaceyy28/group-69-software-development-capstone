import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { requireActor } from './eventService.js';

const DEFAULT_OFFER_MS = 15 * 60 * 1000; // 15 minutes

export function createWaitlistService({
  repository,
  seatService,
  clock = systemClock,
  offerMs = DEFAULT_OFFER_MS,
}) {
  const now = () => clock.now();

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  async function offerNext(tierId) {
    const offered = [];
    while (true) {
      const next = await repository.nextWaitingEntry(tierId);
      if (!next) break;

      // Actually hold the seats for this waitlist person.
      const reserved = await repository.reserveSeats(tierId, next.quantity);
      if (!reserved) break;

      const offeredAt = now();
      const offerExpiresAt = new Date(offeredAt.getTime() + offerMs);
      const updated = await repository.transitionWaitlistStatus(next.id, 'waiting', {
        status: 'offered',
        offeredAt: offeredAt.toISOString(),
        offerExpiresAt: offerExpiresAt.toISOString(),
      });

      if (!updated) {
        // Another caller already transitioned this entry; give the seats back.
        await repository.releaseSeats(tierId, next.quantity);
        continue;
      }
      offered.push(updated);
    }
    return offered;
  }

  if (seatService) {
    seatService.setOnSeatsFreed(offerNext);
  }

  return {
    offerNext,

    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const tierId = requireText(input.tierId, 'tierId');
      const quantity = input.quantity === undefined ? 1 : requireQuantity(input.quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for waitlist');
      }

      if (tier.capacity - tier.sold > 0) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are still available for this tier');
      }

      const existing = await repository.findActiveWaitlistEntry(tierId, userId);
      if (existing) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
      }

      return repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: now().toISOString(),
      });
    },

    async listMine(actorId) {
      const entries = await repository.listWaitlistForUser(requireActor(actorId));
      return Promise.all(
        entries.map(async (entry) => {
          const tier = await repository.findTier(entry.tierId);
          const event = tier ? await repository.findEvent(tier.eventId) : null;
          return {
            ...entry,
            tierName: tier?.name,
            priceCents: tier?.priceCents,
            event: event && { id: event.id, title: event.title, city: event.city, startsAt: event.startsAt },
          };
        }),
      );
    },

    async acceptOffer(actorId, entryId) {
      const userId = requireActor(actorId);
      const entry = await repository.findWaitlistEntry(entryId);
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
      if (entry.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person offered this seat can accept it');
      }

      if (entry.status === 'expired') {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'This waitlist entry does not have an active offer');
      }
      if (new Date(entry.offerExpiresAt).getTime() <= now().getTime()) {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      const accepted = await repository.transitionWaitlistStatus(entry.id, 'offered', {
        status: 'accepted',
      });
      if (!accepted) {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');
      }

      const tier = await repository.findTier(entry.tierId);
      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: tier.eventId,
        tierId: entry.tierId,
        quantity: entry.quantity,
        amountCents: tier.priceCents * entry.quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      const saved = await repository.insertBooking(booking);
      const { id, userId: _u, chargeId, ...visible } = saved;
      return visible;
    },

    async expireOffers() {
      const expiredEntries = await repository.listExpiredOffers(now().toISOString());
      const processed = [];

      for (const entry of expiredEntries) {
        const transitioned = await repository.transitionWaitlistStatus(entry.id, 'offered', {
          status: 'expired',
        });
        if (!transitioned) continue;

        processed.push(transitioned);
        // Release the held seats and immediately offer them to the next waiting person.
        await seatService.releaseSeats(entry.tierId, entry.quantity);
      }
      return processed;
    },
  };
}