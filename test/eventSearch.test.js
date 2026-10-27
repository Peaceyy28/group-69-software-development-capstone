import test from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';
import { DomainError } from '../src/domain/errors.js';

function event(id, title, city, startsAt, prices = [], seats = 0, venue = '') {
  return {
    id,
    title,
    city,
    venue,
    startsAt,
    tiers: prices.map((priceCents, index) => ({
      id: `${id}-tier-${index}`,
      name: `Tier ${index}`,
      priceCents,
      capacity: seats,
      sold: 0,
      seatsLeft: seats,
    })),
    seatsLeft: seats * prices.length,
  };
}

const sampleEvents = [
  event('lagos', 'Lagos Tech Meetup', 'Lagos', '2026-12-05T17:00:00Z', [500_000], 3, 'Yaba Hub'),
  event('abuja', 'Abuja Jazz Night', 'Abuja', '2026-12-06T20:00:00Z', [300_000], 5, 'City Hall'),
  event('lagos-cheap', 'Lagos Art Fair', 'Lagos', '2026-12-05T10:00:00Z', [200_000, 100_000], 2, 'Island Gallery'),
  event('free-tierless', 'Open Garden', 'Lagos', '2026-12-07T10:00:00Z'),
];

test('S05: query matches title or venue without case sensitivity', () => {
  assert.deepEqual(
    filterEvents(sampleEvents, { q: 'JAZZ' }).map((item) => item.id),
    ['abuja'],
  );
  assert.deepEqual(
    filterEvents(sampleEvents, { q: 'YABA' }).map((item) => item.id),
    ['lagos'],
  );
});

test('S05: city matching is exact apart from letter case', () => {
  assert.deepEqual(
    filterEvents(sampleEvents, { city: 'lagos' }).map((item) => item.id),
    ['lagos', 'lagos-cheap', 'free-tierless'],
  );
});

test('S05: max price uses the cheapest tier, omits tierless events, and price sort is cheapest first', () => {
  const results = searchEvents(sampleEvents, { maxPriceCents: 250_000 }, 'price');

  assert.deepEqual(results.map((item) => item.id), ['lagos-cheap']);
});

test('S05: date sort puts earlier events first and same-day events in title order', () => {
  const results = sortEvents(sampleEvents, 'date');

  assert.deepEqual(results.map((item) => item.id), [
    'lagos-cheap',
    'lagos',
    'abuja',
    'free-tierless',
  ]);
});

test('S05: an inclusive date-only upper bound includes an event later that day', () => {
  assert.deepEqual(
    filterEvents(sampleEvents, { to: '2026-12-05' }).map((item) => item.id),
    ['lagos', 'lagos-cheap'],
  );
});

test('S05: from bounds are inclusive', () => {
  assert.deepEqual(
    filterEvents(sampleEvents, { from: '2026-12-05T17:00:00Z' }).map((item) => item.id),
    ['lagos', 'abuja', 'free-tierless'],
  );
});

test('S05: onlyAvailable removes events with no seats left', () => {
  const soldOut = event('sold-out', 'Sold Out', 'Lagos', '2026-12-08T10:00:00Z', [100], 0);
  assert.deepEqual(
    filterEvents([...sampleEvents, soldOut], { onlyAvailable: true }).map((item) => item.id),
    ['lagos', 'abuja', 'lagos-cheap'],
  );
});

test('S05: availability sort puts the most remaining seats first', () => {
  assert.deepEqual(
    sortEvents(sampleEvents, 'availability').map((item) => item.id),
    ['abuja', 'lagos-cheap', 'lagos', 'free-tierless'],
  );
});

test('S05: invalid from and to dates are VALIDATION errors', () => {
  for (const criteria of [{ from: 'not-a-date' }, { to: '2026-02-30' }]) {
    assert.throws(
      () => filterEvents(sampleEvents, criteria),
      (error) => error instanceof DomainError && error.code === 'VALIDATION',
    );
  }
});

test('S05: a non-whole max price is a VALIDATION error', () => {
  assert.throws(
    () => filterEvents(sampleEvents, { maxPriceCents: 10.5 }),
    (error) => error instanceof DomainError && error.code === 'VALIDATION',
  );
});

test('S05: an unknown sort option is a VALIDATION error', () => {
  assert.throws(
    () => sortEvents(sampleEvents, 'popularity'),
    (error) => error instanceof DomainError && error.code === 'VALIDATION',
  );
});

test('S05: filtering and sorting leave the original list and its elements unchanged', () => {
  const original = sampleEvents.slice();
  const originalOrder = sampleEvents.map((item) => item.id);

  filterEvents(sampleEvents, { city: 'lagos' });
  sortEvents(sampleEvents, 'price');

  assert.deepEqual(sampleEvents, original);
  assert.deepEqual(sampleEvents.map((item) => item.id), originalOrder);
});

test('S05: filtering and sorting an empty list returns an empty list', () => {
  assert.deepEqual(filterEvents([], { q: 'anything' }), []);
  assert.deepEqual(sortEvents([], 'date'), []);
  assert.deepEqual(searchEvents([], {}, 'price'), []);
});
