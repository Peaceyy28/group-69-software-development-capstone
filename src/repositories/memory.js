// Build 4: a repository that keeps everything in memory.
// It only reads and writes. Every rule lives in the services.
// Build 5 adds src/repositories/sqlite.js with the same async methods. The
// server uses SQLite; this one stays for fast tests and comparison.
//
// Records are copied in and out, so a caller can never change stored data by
// editing an object it was handed. That is how a real database behaves too.

const copy = (record) => (record === undefined ? undefined : structuredClone(record));

export function createMemoryRepository() {
  const users = new Map();
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const waitlist = new Map();

  return {
    async insertUser(user) {
      if ([...users.values()].some((existing) => existing.email === user.email)) {
        throw new Error('UNIQUE constraint failed: users.email');
      }
      users.set(user.id, copy(user));
      return copy(user);
    },
    async findUserByEmail(email) {
      return copy([...users.values()].find((user) => user.email === email));
    },
    async findUserById(id) {
      return copy(users.get(id));
    },

    async insertEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async findEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },
    async listEventsByOrganizer(organizerId) {
      return [...events.values()].filter((event) => event.organizerId === organizerId).map(copy);
    },

    async insertTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async findTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold < quantity) return false;
      tier.sold -= quantity;
      return true;
    },

    async insertBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async findBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async listBookingsForUser(userId) {
      return [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map(copy);
    },
    async listExpiredPendingBookings(cutoffIso) {
      return [...bookings.values()]
        .filter((b) => b.status === 'pending' && b.createdAt <= cutoffIso)
        .map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async transitionBookingStatus(reference, expectedStatus, updates) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) return null;
      const updated = { ...booking, ...updates };
      bookings.set(reference, updated);
      return copy(updated);
    },

    async insertWaitlistEntry(entry) {
      waitlist.set(entry.id, copy(entry));
      return copy(entry);
    },
    async findWaitlistEntry(id) {
      return copy(waitlist.get(id));
    },
    async findActiveWaitlistEntry(tierId, userId) {
      return copy(
        [...waitlist.values()].find(
          (e) => e.tierId === tierId && e.userId === userId && (e.status === 'waiting' || e.status === 'offered'),
        ),
      );
    },
    async nextWaitingEntry(tierId) {
      return copy([...waitlist.values()].find((e) => e.tierId === tierId && e.status === 'waiting'));
    },
    async listWaitlistForUser(userId) {
      return [...waitlist.values()].filter((e) => e.userId === userId).reverse().map(copy);
    },
    async listWaitlistForTier(tierId) {
      return [...waitlist.values()].filter((e) => e.tierId === tierId).map(copy);
    },
    async listExpiredOffers(nowIso) {
      return [...waitlist.values()]
        .filter((e) => e.status === 'offered' && e.offerExpiresAt <= nowIso)
        .map(copy);
    },
    async transitionWaitlistStatus(id, expectedStatus, updates) {
      const entry = waitlist.get(id);
      if (!entry || entry.status !== expectedStatus) return null;
      const updated = { ...entry, ...updates };
      waitlist.set(id, updated);
      return copy(updated);
    },

    close() {},
  };
}