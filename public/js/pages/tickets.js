import {
  acceptWaitlistOffer,
  cancelBooking,
  listMyBookings,
  listMyWaitlist,
  pay,
  previewRefund,
} from '../api.js';
import { loginUrl, syncSession } from '../session.js';
import { clear, el, formatCountdown, formatDate, formatMoney } from '../ui.js';
import { qrToDataUrl } from '../qr.js';

const navEl = document.getElementById('nav');
const statusEl = document.getElementById('status');
const bookingsEl = document.getElementById('bookings-list');
const waitlistEl = document.getElementById('waitlist-list');
let offerTimer = null;

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'error' : 'muted';
}

function statusBadge(status) {
  const map = {
    paid: 'badge-paid',
    checked_in: 'badge-paid',
    pending: 'badge-pending',
    offered: 'badge-paid',
    waiting: 'badge-pending',
    cancelled: 'badge-cancelled',
    refunded: 'badge-cancelled',
    expired: 'badge-cancelled',
  };
  return el('span', { class: `badge ${map[status] || 'badge-cancelled'}`, text: status });
}

function renderPendingPayment(booking) {
  const select = el('select', { name: 'card' }, [
    el('option', { value: 'tok_success', text: 'Test card that works' }),
    el('option', { value: 'tok_declined', text: 'Test card that is declined' }),
  ]);
  const payBtn = el('button', { type: 'submit', class: 'primary', text: `Pay ${formatMoney(booking.amountCents)}` });
  const msgEl = el('p', { role: 'alert', class: 'error', text: '' });

  const form = el('form', {
    class: 'pay-form',
    onsubmit: async (e) => {
      e.preventDefault();
      msgEl.textContent = '';
      payBtn.disabled = true;
      try {
        await pay(booking.reference, select.value);
        showStatus(`Booking ${booking.reference} paid!`);
        await loadAll();
      } catch (err) {
        msgEl.textContent =
          err.code === 'PAYMENT_DECLINED' ? 'Your card was declined. Try again.' : (err.message || 'Payment failed');
        payBtn.disabled = false;
      }
    },
  }, [
    el('div', { class: 'field' }, [
      el('label', { text: 'Complete payment' }),
      select,
    ]),
    payBtn,
    msgEl,
  ]);

  return form;
}

function renderCancelSection(booking) {
  const wrapper = el('div', { class: 'tier-form' });
  const cancelBtn = el('button', {
    type: 'button',
    class: 'secondary',
    text: 'Cancel booking',
    onclick: async () => {
      cancelBtn.disabled = true;
      clear(wrapper);
      try {
        const preview = await previewRefund(booking.reference);
        const promptText =
          booking.status === 'pending'
            ? 'This booking is unpaid. Cancel and release seats?'
            : preview.refundCents > 0
              ? `Cancelling now gives a ${preview.percent}% refund (${formatMoney(preview.refundCents)}).`
              : 'Event is less than 2 days away: 0% refund applies, but seats will be released.';

        const confirmBtn = el('button', {
          type: 'button',
          class: 'primary',
          text: 'Confirm cancel',
          onclick: async () => {
            confirmBtn.disabled = true;
            try {
              await cancelBooking(booking.reference);
              showStatus(`Booking ${booking.reference} cancelled.`);
              await loadAll();
            } catch (err) {
              showStatus(err.message || 'Could not cancel booking', true);
              confirmBtn.disabled = false;
            }
          },
        });

        const keepBtn = el('button', {
          type: 'button',
          class: 'secondary',
          text: 'Keep booking',
          onclick: () => {
            clear(wrapper);
            cancelBtn.disabled = false;
            wrapper.append(cancelBtn);
          },
        });

        wrapper.append(el('p', { class: 'meta', text: promptText }), confirmBtn, keepBtn);
      } catch (err) {
        showStatus(err.message || 'Could not check refund policy', true);
        cancelBtn.disabled = false;
        wrapper.append(cancelBtn);
      }
    },
  });

  wrapper.append(cancelBtn);
  return wrapper;
}

function renderBookings(bookings) {
  clear(bookingsEl);
  if (bookings.length === 0) {
    bookingsEl.append(
      el('p', { class: 'muted', text: 'You have no bookings yet. ' }),
      el('a', { href: '/index.html', text: 'Browse events' }),
    );
    return;
  }

  for (const booking of bookings) {
    const canCancel = booking.status === 'pending' || booking.status === 'paid';
    const qrBlock = booking.ticketToken
      ? el('div', { class: 'qr-block' }, [
          el('img', {
            src: qrToDataUrl(booking.ticketToken),
            alt: `QR code for booking ${booking.reference}`,
            width: 180,
            height: 180,
          }),
          el('p', { class: 'muted', text: booking.ticketToken }),
          el('button', {
            type: 'button',
            class: 'secondary',
            text: 'Copy ticket code',
            onclick: async () => {
              await navigator.clipboard.writeText(booking.ticketToken);
              showStatus(`Copied ticket code for ${booking.reference}`);
            },
          }),
        ])
      : null;

    const card = el('article', { class: 'card' }, [
      el('h3', { text: `${booking.event?.title || 'Event'} · ${booking.reference}` }),
      booking.event && el('p', { class: 'meta', text: `${booking.event.city} · ${formatDate(booking.event.startsAt)}` }),
      el('p', { class: 'meta', text: `${booking.tierName || 'Ticket'} × ${booking.quantity} · ${formatMoney(booking.amountCents)}` }),
      el('p', {}, [statusBadge(booking.status)]),
      booking.status === 'refunded' && booking.refundCents > 0
        && el('p', { class: 'success', text: `Refunded: ${formatMoney(booking.refundCents)}` }),
      qrBlock,
      booking.status === 'pending' && renderPendingPayment(booking),
      canCancel && renderCancelSection(booking),
    ]);

    bookingsEl.append(card);
  }
}

function renderWaitlist(entries) {
  clearInterval(offerTimer);
  clear(waitlistEl);

  if (entries.length === 0) {
    waitlistEl.append(el('p', { class: 'muted', text: 'You are not on any waitlists.' }));
    return;
  }

  const countdownNodes = [];

  for (const entry of entries) {
    const isOffered = entry.status === 'offered';
    const countdownEl = isOffered && entry.offerExpiresAt
      ? el('p', { class: 'countdown', role: 'timer', text: '' })
      : null;

    if (countdownEl) {
      countdownNodes.push({ node: countdownEl, expiresAt: new Date(entry.offerExpiresAt).getTime() });
    }

    const acceptBtn = isOffered
      ? el('button', {
          type: 'button',
          class: 'primary',
          text: 'Accept offer & book',
          onclick: async () => {
            acceptBtn.disabled = true;
            try {
              const booking = await acceptWaitlistOffer(entry.id);
              showStatus(`Offer accepted! Complete payment for ${booking.reference} below.`);
              await loadAll();
            } catch (err) {
              showStatus(err.message || 'Could not accept offer', true);
              acceptBtn.disabled = false;
            }
          },
        })
      : null;

    waitlistEl.append(
      el('article', { class: 'card' }, [
        el('h3', { text: `${entry.event?.title || 'Event'} — ${entry.tierName || 'Tier'}` }),
        entry.event && el('p', { class: 'meta', text: `${entry.event.city} · ${formatDate(entry.event.startsAt)}` }),
        el('p', { class: 'meta', text: `Quantity: ${entry.quantity}` }),
        el('p', {}, [statusBadge(entry.status)]),
        countdownEl,
        acceptBtn,
      ])
    );
  }

  if (countdownNodes.length > 0) {
    const updateTimers = () => {
      const now = Date.now();
      for (const item of countdownNodes) {
        const seconds = Math.ceil((item.expiresAt - now) / 1000);
        item.node.textContent = seconds > 0
          ? `Offer expires in ${formatCountdown(seconds)}`
          : 'Offer expired.';
      }
    };
    updateTimers();
    offerTimer = setInterval(updateTimers, 1000);
  }
}

async function loadAll() {
  const user = await syncSession(navEl);
  if (!user) {
    clear(bookingsEl);
    clear(waitlistEl);
    showStatus('Please log in as an attendee to view your tickets.');
    bookingsEl.append(el('a', { href: loginUrl(), text: 'Go to Log in' }));
    return;
  }

  if (user.role !== 'attendee') {
    clear(bookingsEl);
    clear(waitlistEl);
    showStatus(`Signed in as ${user.role}. Only attendee accounts have tickets.`, true);
    return;
  }

  showStatus('Loading your tickets and waitlists...');
  try {
    const [bookingsData, waitlistData] = await Promise.all([
      listMyBookings(),
      listMyWaitlist(),
    ]);
    const bookings = Array.isArray(bookingsData) ? bookingsData : (bookingsData.bookings || []);
    const entries = Array.isArray(waitlistData) ? waitlistData : (waitlistData.entries || []);

    showStatus(`${bookings.length} booking(s) · ${entries.length} waitlist entry(ies).`);
    renderBookings(bookings);
    renderWaitlist(entries);
  } catch (err) {
    showStatus(err.message || 'Failed to load tickets', true);
  }
}

loadAll();
