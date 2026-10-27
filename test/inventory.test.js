import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTier,
  bookTickets,
  createEvent,
  createStore,
  listEventSummaries,
  publishEvent,
  seatsLeft,
} from '../src/domain/inventory.js';
import { DomainError } from '../src/domain/errors.js';

function makeEvent(store, overrides = {}) {
  return createEvent(store, {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: '2026-12-05T17:00:00Z',
    organizerId: 'organizer-1',
    ...overrides,
  });
}

test('S02: valid event creation saves a new draft that is absent from the public list', () => {
  const store = createStore();
  const event = makeEvent(store);

  assert.ok(event.id);
  assert.equal(event.status, 'draft');
  assert.equal(store.events.get(event.id), event);
  assert.deepEqual(listEventSummaries(store), []);
});

test('S02: missing title, missing city, and an impossible date are rejected without saving', () => {
  const store = createStore();

  for (const input of [
    { title: '', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    { title: 'Meetup', city: ' ', startsAt: '2026-12-05T17:00:00Z' },
    { title: 'Meetup', city: 'Lagos', startsAt: '2026-02-30T17:00:00Z' },
  ]) {
    assert.throws(
      () => makeEvent(store, input),
      (error) => error instanceof DomainError && error.code === 'VALIDATION',
    );
    assert.equal(store.events.size, 0);
  }
});

test('S03: a tier is saved with zero sold and its full capacity available', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, {
    name: 'General',
    priceCents: 500_000,
    capacity: 100,
  });

  assert.equal(tier.sold, 0);
  assert.equal(seatsLeft(tier), 100);
});

test('S03: a fractional price or capacity below one is rejected with VALIDATION', () => {
  const store = createStore();
  const event = makeEvent(store);

  for (const tier of [
    { name: 'General', priceCents: 1.5, capacity: 100 },
    { name: 'General', priceCents: 500_000, capacity: 0 },
  ]) {
    assert.throws(
      () => addTier(store, event.id, tier),
      (error) => error instanceof DomainError && error.code === 'VALIDATION',
    );
  }
  assert.equal(store.tiers.size, 0);
});

test('S03: adding a tier to an unknown event is rejected with NOT_FOUND', () => {
  const store = createStore();

  assert.throws(
    () => addTier(store, 'missing-event', { name: 'General', priceCents: 100, capacity: 1 }),
    (error) => error instanceof DomainError && error.code === 'NOT_FOUND',
  );
  assert.equal(store.tiers.size, 0);
});

test('S04: publishing an event with a tier makes it visible in public summaries', () => {
  const store = createStore();
  const event = makeEvent(store);
  addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 3 });

  assert.deepEqual(listEventSummaries(store), []);
  const published = publishEvent(store, event.id);
  const [summary] = listEventSummaries(store);

  assert.equal(published.status, 'published');
  assert.equal(summary.id, event.id);
  assert.equal(summary.tiers[0].priceCents, 500_000);
  assert.equal(summary.seatsLeft, 3);
  assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
});

test('S04: an event without ticket tiers cannot be published', () => {
  const store = createStore();
  const event = makeEvent(store);

  assert.throws(
    () => publishEvent(store, event.id),
    (error) => error instanceof DomainError && error.code === 'INVALID_STATE',
  );
  assert.equal(event.status, 'draft');
});

test('S06: booking two of three published seats creates a pending whole-cent booking', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 3 });
  publishEvent(store, event.id);

  const booking = bookTickets(store, tier.id, 'attendee-1', 2);

  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.amountCents, 1_000_000);
  assert.equal(seatsLeft(tier), 1);
});

test('S06: requesting more seats than remain is SOLD_OUT and changes nothing', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 3 });
  bookTickets(store, tier.id, 'attendee-1', 2);
  const bookingCount = store.bookings.size;

  assert.throws(
    () => bookTickets(store, tier.id, 'attendee-2', 2),
    (error) => error instanceof DomainError && error.code === 'SOLD_OUT',
  );
  assert.equal(store.bookings.size, bookingCount);
  assert.equal(tier.sold, 2);
  assert.equal(seatsLeft(tier), 1);
});

test('S06: zero, negative, fractional, and over-limit quantities are VALIDATION errors', () => {
  const store = createStore();
  const event = makeEvent(store);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 100 });

  for (const quantity of [0, -1, 1.5, 11]) {
    assert.throws(
      () => bookTickets(store, tier.id, 'attendee-1', quantity),
      (error) => error instanceof DomainError && error.code === 'VALIDATION',
    );
  }
  assert.equal(tier.sold, 0);
  assert.equal(store.bookings.size, 0);
});
