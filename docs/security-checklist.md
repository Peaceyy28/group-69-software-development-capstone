# Security Checklist

* **Ticket Forgery:** Every paid booking receives an HMAC-SHA256 signed token (`src/lib/ticketToken.js`) verified in constant time with `crypto.timingSafeEqual`.
* **Privacy in QR Codes:** Ticket tokens contain only the booking `ref` and `iat` timestamp—no names, emails, or other personal data.
* **Secret Separation:** Login tokens (`AUTH_SECRET`) and ticket QR tokens (`TICKET_SECRET`) use separate environment variables; neither secret is committed to Git.
* **Role-Based Access Control:** `POST /api/checkin` enforces `requireRole(request, 'staff')`, returning `403 FORBIDDEN` to attendees and organizers.
* **Duplicate & Concurrent Scans:** Check-in uses a single atomic `UPDATE ... WHERE reference = ? AND status = 'paid'` so simultaneous scans admit at most one request.
* **HTTP Security Headers:** `src/http/securityHeaders.js` sets `Content-Security-Policy` (no inline scripts), `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
* **Brute-Force Protection:** `src/lib/rateLimit.js` limits repeated requests per IP on `POST /api/auth/login` and `POST /api/checkin` (`429 RATE_LIMITED`).