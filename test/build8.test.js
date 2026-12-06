import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createFakeClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createTicketingServer } from '../src/server.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

describe('refundPolicy', () => {
  const startsAt = '2026-07-15T12:00:00.000Z';

  it('gives 100% refund at or above 7 days before start', () => {
    const exact7Days = new Date(new Date(startsAt).getTime() - 7 * DAY_MS);
    assert.deepEqual(calculateRefund({ amountCents: 5000, startsAt, now: exact7Days }), {
      refundCents: 5000,
      percent: 100,
    });
  });

  it('gives 50% refund (floored) between 2 days and 7 days before start', () => {
    const exact2Days = new Date(new Date(startsAt).getTime() - 2 * DAY_MS);
    assert.deepEqual(calculateRefund({ amountCents: 5001, startsAt, now: exact2Days }), {
      refundCents: 2500,
      percent: 50,
    });
  });

  it('gives 0% refund under 2 days before start', () => {
    const oneDayBefore = new Date(new Date(startsAt).getTime() - DAY_MS);
    assert.deepEqual(calculateRefund({ amountCents: 5000, startsAt, now: oneDayBefore }), {
      refundCents: 0,
      percent: 0,
    });
  });

  it('throws EVENT_STARTED at or after event start', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 5000, startsAt, now: new Date(startsAt) }),
      (err) => err.code === 'EVENT_STARTED',
    );
  });
});

describe('Build 8: refunds, expiry, and waitlist', () => {
  let server;
  let baseUrl;
  let clock;
  let paymentGateway;

  async function startTestServer(initialTime = '2026-07-01T12:00:00.000Z') {
    clock = createFakeClock(initialTime);
    paymentGateway = createMockPaymentGateway();
    server = createTicketingServer({ clock, paymentGateway, authSecret: 'test-secret-that-is-at-least-32-characters-long' });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  }

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  async function api(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  async function signup(name, email, role) {
    const res = await api('POST', '/api/auth/signup', {
      body: { name, email, password: 'Password123!', role },
    });
    assert.equal(res.status, 201);
    return res.body.token;
  }

  async function setupEvent(orgToken, { capacity = 1, priceCents = 5000, startsAt = '2026-07-15T12:00:00.000Z' } = {}) {
    const ev = await api('POST', '/api/events', {
      token: orgToken,
      body: { title: 'Abuja Tech Fest', city: 'Abuja', venue: 'ICC', startsAt },
    });
    const tier = await api('POST', `/api/events/${ev.body.id}/tiers`, {
      token: orgToken,
      body: { name: 'Standard', priceCents, capacity },
    });
    await api('POST', `/api/events/${ev.body.id}/publish`, { token: orgToken });
    return { event: ev.body, tier: tier.body };
  }

  it('previews and executes a 50% refund, and prevents double-refund on concurrent cancel', async () => {
    // Event starts in 4 days -> 50% tier
    await startTestServer('2026-07-11T12:00:00.000Z');
    const org = await signup('Org', 'org@example.com', 'organizer');
    const ada = await signup('Ada', 'ada@example.com', 'attendee');
    const { tier } = await setupEvent(org, { capacity: 2, priceCents: 5000 });

    const booking = (await api('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;
    await api('POST', `/api/bookings/${booking.reference}/pay`, {
      token: ada,
      body: { paymentToken: 'tok_success' },
    });

    const preview = await api('GET', `/api/bookings/${booking.reference}/refund-preview`, { token: ada });
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.body, { refundCents: 2500, percent: 50 });

    const [first, second] = await Promise.all([
      api('POST', `/api/bookings/${booking.reference}/cancel`, { token: ada }),
      api('POST', `/api/bookings/${booking.reference}/cancel`, { token: ada }),
    ]);

    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    assert.equal(paymentGateway.refundCount, 1);

    const winner = first.status === 200 ? first.body : second.body;
    assert.equal(winner.status, 'refunded');
    assert.equal(winner.refundCents, 2500);
  });

  it('expires unpaid bookings after 15 minutes and blocks late payment', async () => {
    await startTestServer('2026-07-01T12:00:00.000Z');
    const org = await signup('Org', 'org2@example.com', 'organizer');
    const ada = await signup('Ada', 'ada2@example.com', 'attendee');
    const { event, tier } = await setupEvent(org, { capacity: 1 });

    const booking = (await api('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;

    // Advance 16 minutes
    clock.advance(16 * 60 * 1000);
    const summary = await server.maintenanceJob.run();
    assert.equal(summary.bookingsExpired, 1);

    const latePay = await api('POST', `/api/bookings/${booking.reference}/pay`, {
      token: ada,
      body: { paymentToken: 'tok_success' },
    });
    assert.equal(latePay.status, 409);
    assert.equal(latePay.body.error.code, 'BOOKING_EXPIRED');

    const ev = await api('GET', `/api/events/${event.id}`);
    assert.equal(ev.body.tiers[0].seatsLeft, 1);
  });

  it('offers freed seats in FIFO order, expires unaccepted offers, and lets the next person accept', async () => {
    await startTestServer('2026-07-01T12:00:00.000Z');
    const org = await signup('Org', 'org3@example.com', 'organizer');
    const ada = await signup('Ada', 'ada3@example.com', 'attendee');
    const bayo = await signup('Bayo', 'bayo3@example.com', 'attendee');
    const chidi = await signup('Chidi', 'chidi3@example.com', 'attendee');
    const { tier } = await setupEvent(org, { capacity: 1 });

    // Ada takes the only seat
    const adaBooking = (await api('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;

    // Bayo joins first, then Chidi
    const bayoEntry = (await api('POST', '/api/waitlist', { token: bayo, body: { tierId: tier.id, quantity: 1 } })).body;
    clock.advance(1000);
    const chidiEntry = (await api('POST', '/api/waitlist', { token: chidi, body: { tierId: tier.id, quantity: 1 } })).body;

    // Ada cancels -> Bayo gets the offer
    await api('POST', `/api/bookings/${adaBooking.reference}/cancel`, { token: ada });
    const bayoList = (await api('GET', '/api/waitlist', { token: bayo })).body.entries;
    assert.equal(bayoList[0].status, 'offered');

    // 16 minutes pass -> Bayo's offer expires and passes to Chidi
    clock.advance(16 * 60 * 1000);
    const summary = await server.maintenanceJob.run();
    assert.equal(summary.offersExpired, 1);

    const bayoLateAccept = await api('POST', `/api/waitlist/${bayoEntry.id}/accept`, { token: bayo });
    assert.equal(bayoLateAccept.status, 409);
    assert.equal(bayoLateAccept.body.error.code, 'OFFER_EXPIRED');

    // Chidi accepts and gets a pending booking
    const chidiAccept = await api('POST', `/api/waitlist/${chidiEntry.id}/accept`, { token: chidi });
    assert.equal(chidiAccept.status, 201);
    assert.equal(chidiAccept.body.status, 'pending');
  });
});