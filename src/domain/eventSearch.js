import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;

function parseDate(value, field) {
  if (typeof value !== 'string'
    || (!DATE_ONLY_PATTERN.test(value) && !ISO_DATE_TIME_PATTERN.test(value))) {
    throw new DomainError('VALIDATION', `${field} must be a valid ISO date`);
  }

  const datePart = value.slice(0, 10);
  const dateTimestamp = Date.parse(`${datePart}T00:00:00.000Z`);
  if (!Number.isFinite(dateTimestamp)
    || new Date(dateTimestamp).toISOString().slice(0, 10) !== datePart) {
    throw new DomainError('VALIDATION', `${field} must be a valid ISO date`);
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new DomainError('VALIDATION', `${field} must be a valid ISO date`);
  }
  return timestamp;
}

function eventPrice(event) {
  if (!Array.isArray(event.tiers) || event.tiers.length === 0) return undefined;
  return Math.min(...event.tiers.map((tier) => tier.priceCents));
}

function eventAvailability(event) {
  if (Number.isFinite(event.seatsLeft)) return event.seatsLeft;
  if (!Array.isArray(event.tiers)) return 0;
  return event.tiers.reduce((total, tier) => {
    const remaining = Number.isFinite(tier.seatsLeft)
      ? tier.seatsLeft
      : tier.capacity - tier.sold;
    return total + remaining;
  }, 0);
}

function compareText(left, right) {
  const first = String(left ?? '');
  const second = String(right ?? '');
  if (first < second) return -1;
  if (first > second) return 1;
  return 0;
}

function compareTitleAndId(left, right) {
  return compareText(left.title, right.title) || compareText(left.id, right.id);
}

export function filterEvents(summaries, {
  q,
  city,
  from,
  to,
  maxPriceCents,
  onlyAvailable,
} = {}) {
  const fromTimestamp = from === undefined ? undefined : parseDate(from, 'from');
  const toDateOnly = typeof to === 'string' && DATE_ONLY_PATTERN.test(to);
  const toTimestamp = to === undefined
    ? undefined
    : parseDate(to, 'to') + (toDateOnly ? 86_400_000 - 1 : 0);

  if (maxPriceCents !== undefined && !Number.isInteger(maxPriceCents)) {
    throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number');
  }

  const query = q === undefined ? undefined : String(q).toLowerCase();
  const requestedCity = city === undefined ? undefined : String(city).toLowerCase();

  return summaries.filter((event) => {
    if (query !== undefined
      && !`${event.title} ${event.venue}`.toLowerCase().includes(query)) return false;
    if (requestedCity !== undefined && event.city.toLowerCase() !== requestedCity) return false;

    const startsAt = Date.parse(event.startsAt);
    if (fromTimestamp !== undefined && startsAt < fromTimestamp) return false;
    if (toTimestamp !== undefined && startsAt > toTimestamp) return false;

    if (maxPriceCents !== undefined) {
      const price = eventPrice(event);
      if (price === undefined || price > maxPriceCents) return false;
    }
    if (onlyAvailable && eventAvailability(event) <= 0) return false;
    return true;
  });
}

export function sortEvents(summaries, sortBy) {
  if (!['date', 'price', 'availability'].includes(sortBy)) {
    throw new DomainError('VALIDATION', `Unknown event sort option: ${sortBy}`);
  }

  const compare = (left, right) => {
    let order = 0;
    if (sortBy === 'date') {
      order = Date.parse(left.startsAt) - Date.parse(right.startsAt);
    } else if (sortBy === 'price') {
      const leftPrice = eventPrice(left);
      const rightPrice = eventPrice(right);
      if (leftPrice === undefined && rightPrice !== undefined) return 1;
      if (leftPrice !== undefined && rightPrice === undefined) return -1;
      if (leftPrice !== undefined && rightPrice !== undefined) order = leftPrice - rightPrice;
    } else {
      order = eventAvailability(right) - eventAvailability(left);
    }
    return order || compareTitleAndId(left, right);
  };

  return mergeSort(summaries, compare);
}

export function searchEvents(summaries, criteria, sortBy) {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
