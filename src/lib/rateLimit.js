import { DomainError } from '../domain/errors.js';
export function createRateLimiter({ maxAttempts = 20, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();

  return {
    check(ip = 'unknown') {
      const currentTime = now();
      const cutoff = currentTime - windowMs;
      const timestamps = (buckets.get(ip) || []).filter((t) => t > cutoff);

      if (timestamps.length >= maxAttempts) {
        throw new DomainError('RATE_LIMITED', 'Too many requests. Please try again later.');
      }

      timestamps.push(currentTime);
      buckets.set(ip, timestamps);
    },
    reset() {
      buckets.clear();
    },
  };
}