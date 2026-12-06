import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signTicketToken } from '../src/lib/ticketToken.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createTicketingServer } from '../src/server.js';

function createFakeClock(iso = '2026-06-01T12:00:00.000Z') {
  let current = new Date(iso).getTime();
  return {
    now: () => new Date(current),
    advance(ms) {
      current += ms;
    },
  };
}

describe('Build 9: QR check-in, rate limiting, and security headers', () => {
  const servers = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const { server, repository } = servers.pop();
      await new Promise((resolve) => server.close(resolve));
      repository.close();
    }
  });

  async function startTestServer(options = {}) {
    const repository = createSqliteRepository();
    const clock = options.clock ?? createFakeClock();
    const ticketSecret = options.ticketSecret ?? 'test-ticket-secret-build9';
    const authSecret = options.authSecret ?? 'test-auth-secret-build9';

    const server = createTicketingServer({
      repository,
      clock,
      authSecret,
      ticketSecret,
      ...options,
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push({ server, repository });

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    async function request(method, path, { body, token } = {}) {
      const headers = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (token) headers.authorization = `Bearer ${token}`;

      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return {
        status: res.status,
        headers: res.headers,
        body: text ? JSON.parse(text) : null,
      };
    }

    return { server, repository, clock, ticketSecret, request };
  }

  async function seedPaidBooking(request) {
    const org = await request('POST', '/api/auth/signup', {
      body: { name: 'Org', email: 'org@example.com', password: 'password123', role: 'organizer' },
    });
    const attendee = await request('POST', '/api/auth/signup', {
      body: { name: 'Ada', email: 'ada@example.com', password: 'password123', role: 'attendee' },
    });
    const staff = await request('POST', '/api/auth/signup', {
      body: { name: 'Gate Staff', email: 'staff@example.com', password: 'password123', role: 'staff' },
    });

    const eventRes = await request('POST', '/api/events', {
      token: org.body.token,
      body: {
        title: 'Lagos Tech Fest',
        city: 'Lagos',
        venue: 'Landmark Centre',
        startsAt: '2026-07-15T18:00:00.000Z',
      },
    });
    const event = eventRes.body;

    const tierRes = await request('POST', `/api/events/${event.id}/tiers`, {
      token: org.body.token,
      body: { name: 'General', priceCents: 5000, capacity: 10 },
    });
    const tier = tierRes.body;

    await request('POST', `/api/events/${event.id}/publish`, { token: org.body.token });

    const bookingRes = await request('POST', '/api/bookings', {
      token: attendee.body.token,
      body: { tierId: tier.id, quantity: 1 },
    });
    const pendingBooking = bookingRes.body;

    const paidRes = await request('POST', `/api/bookings/${pendingBooking.reference}/pay`, {
      token: attendee.body.token,
      body: { paymentToken: 'tok_success' },
    });

    return {
      orgToken: org.body.token,
      attendeeToken: attendee.body.token,
      staffToken: staff.body.token,
      event,
      tier,
      pendingBooking,
      paidBooking: paidRes.body,
    };
  }

  it('includes security headers on API responses', async () => {
    const { request } = await startTestServer();
    const res = await request('GET', '/health');

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('x-frame-options'));
  });

  it('issues a signed ticketToken on paid bookings and allows staff check-in once', async () => {
    const { request } = await startTestServer();
    const { attendeeToken, staffToken, event, pendingBooking, paidBooking } = await seedPaidBooking(request);

    // Pending booking should not have a ticketToken; paid booking should.
    assert.equal(pendingBooking.ticketToken, undefined);
    assert.ok(paidBooking.ticketToken);

    // Attendee cannot check in tickets.
    const forbidden = await request('POST', '/api/checkin', {
      token: attendeeToken,
      body: { token: paidBooking.ticketToken, eventId: event.id },
    });
    assert.equal(forbidden.status, 403);

    // Staff checks in the ticket.
    const firstScan = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: paidBooking.ticketToken, eventId: event.id },
    });
    assert.equal(firstScan.status, 200);
    assert.equal(firstScan.body.status, 'checked_in');
    assert.equal(firstScan.body.reference, paidBooking.reference);
    assert.ok(firstScan.body.checkedInAt);

    // Second scan is rejected as a duplicate.
    const secondScan = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: paidBooking.ticketToken, eventId: event.id },
    });
    assert.equal(secondScan.body.error.code, 'DUPLICATE_SCAN');
  });

  it('rejects forged tokens, wrong event, unpaid bookings, and cancelled bookings', async () => {
    const { request, ticketSecret, clock } = await startTestServer();
    const { attendeeToken, staffToken, tier, paidBooking } = await seedPaidBooking(request);

    // Forged / tampered token
    const forged = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: 'not-a-valid-token' },
    });
    assert.equal(forged.body.error.code, 'INVALID');

    // Wrong event
    const wrongEvent = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: paidBooking.ticketToken, eventId: 'evt_different' },
    });
    assert.equal(wrongEvent.body.error.code, 'WRONG_EVENT');

    // Unpaid booking (even if someone had a signed token for it)
    const unpaidRes = await request('POST', '/api/bookings', {
      token: attendeeToken,
      body: { tierId: tier.id, quantity: 1 },
    });
    const unpaidToken = signTicketToken(unpaidRes.body.reference, ticketSecret, () => clock.now().getTime());
    const unpaidScan = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: unpaidToken },
    });
    assert.equal(unpaidScan.body.error.code, 'BOOKING_UNPAID');

    // Cancelled / refunded booking
    await request('POST', `/api/bookings/${paidBooking.reference}/cancel`, {
      token: attendeeToken,
    });
    const cancelledScan = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: paidBooking.ticketToken },
    });
    assert.equal(cancelledScan.body.error.code, 'BOOKING_CANCELLED');
  });

  it('handles concurrent check-ins atomically: exactly 1 succeeds and the rest get DUPLICATE_SCAN', async () => {
    const { request } = await startTestServer();
    const { staffToken, event, paidBooking } = await seedPaidBooking(request);

    const attempts = Array.from({ length: 10 }, () =>
      request('POST', '/api/checkin', {
        token: staffToken,
        body: { token: paidBooking.ticketToken, eventId: event.id },
      }),
    );

    const results = await Promise.all(attempts);
    const successes = results.filter((r) => r.status === 200);
    const duplicates = results.filter((r) => r.body?.error?.code === 'DUPLICATE_SCAN');

    assert.equal(successes.length, 1);
    assert.equal(duplicates.length, 9);
  });

  it('rate limits repeated login and check-in attempts', async () => {
    const clock = createFakeClock();
    const now = () => clock.now().getTime();
    const loginLimiter = createRateLimiter({ maxAttempts: 2, windowMs: 60_000, now });
    const checkinLimiter = createRateLimiter({ maxAttempts: 2, windowMs: 60_000, now });

    const { request } = await startTestServer({ clock, loginLimiter, checkinLimiter });
    const { staffToken } = await seedPaidBooking(request);

    // 2 login attempts allowed, 3rd rate-limited
    await request('POST', '/api/auth/login', { body: { email: 'ada@example.com', password: 'wrong' } });
    await request('POST', '/api/auth/login', { body: { email: 'ada@example.com', password: 'wrong' } });
    const blockedLogin = await request('POST', '/api/auth/login', {
      body: { email: 'ada@example.com', password: 'wrong' },
    });
    assert.equal(blockedLogin.body.error.code, 'RATE_LIMITED');

    // Advancing past the window resets the limit
    clock.advance(61_000);
    const allowedLogin = await request('POST', '/api/auth/login', {
      body: { email: 'ada@example.com', password: 'password123' },
    });
    assert.equal(allowedLogin.status, 200);

    // 2 check-in attempts allowed, 3rd rate-limited
    await request('POST', '/api/checkin', { token: staffToken, body: { token: 'bad' } });
    await request('POST', '/api/checkin', { token: staffToken, body: { token: 'bad' } });
    const blockedCheckin = await request('POST', '/api/checkin', {
      token: staffToken,
      body: { token: 'bad' },
    });
    assert.equal(blockedCheckin.body.error.code, 'RATE_LIMITED');
  });
});