import { createHmac, timingSafeEqual } from 'node:crypto';

function base64UrlEncode(str) {
  return Buffer.from(str, 'utf8').toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

function requireSecret(secret) {
  if (!secret || typeof secret !== 'string' || secret.trim().length === 0) {
    throw new Error('TICKET_SECRET is required and must be a non-empty string.');
  }
}

export function signTicketToken(reference, secret, now = () => Date.now()) {
  requireSecret(secret);
  const payload = JSON.stringify({
    ref: String(reference),
    iat: Math.floor(now() / 1000),
  });
  const encodedPayload = base64UrlEncode(payload);
  const signature = createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyTicketToken(token, secret) {
  requireSecret(secret);
  if (typeof token !== 'string') return null;

  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = createHmac('sha256', secret).update(encodedPayload).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload));
    if (!parsed || typeof parsed.ref !== 'string' || typeof parsed.iat !== 'number') {
      return null;
    }
    return { ref: parsed.ref, iat: parsed.iat };
  } catch {
    return null;
  }
}