import { DomainError } from './errors.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function calculateRefund({ amountCents, startsAt, now }) {
  const startMs = new Date(startsAt).getTime();
  const nowMs = new Date(now).getTime();
  const msUntilStart = startMs - nowMs;

  if (msUntilStart <= 0) {
    throw new DomainError('EVENT_STARTED', 'Event has already started');
  }

  if (msUntilStart >= 7 * DAY_MS) {
    return { refundCents: Math.floor(amountCents), percent: 100 };
  }

  if (msUntilStart >= 2 * DAY_MS) {
    return { refundCents: Math.floor(amountCents * 0.5), percent: 50 };
  }

  return { refundCents: 0, percent: 0 };
}