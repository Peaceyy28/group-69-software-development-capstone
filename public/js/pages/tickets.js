import { listMyBookings, cancelBooking } from '../api.js';
import { getUser, renderNav } from '../session.js';
import { el, clear, formatMoney } from '../ui.js';

renderNav(document.getElementById('nav'));

const statusEl = document.getElementById('status');
const listEl = document.getElementById('bookings-list');

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'error' : 'muted';
}

async function loadBookings() {
  clear(listEl);

  if (!getUser()) {
    showStatus('Please log in to view your tickets.');
    listEl.append(el('a', { href: '/login.html', text: 'Go to Log in' }));
    return;
  }

  showStatus('Loading your bookings...');
  try {
    const data = await listMyBookings();
    const bookings = Array.isArray(data) ? data : (data.bookings || []);

    if (bookings.length === 0) {
      showStatus('You have no bookings yet.');
      listEl.append(el('a', { href: '/index.html', text: 'Browse events' }));
      return;
    }

    showStatus(`${bookings.length} booking(s) found.`);
    for (const booking of bookings) {
      const canCancel = booking.status === 'pending' || booking.status === 'paid';
      const card = el('article', { class: 'card' }, [
        el('h2', { text: `Reference: ${booking.reference}` }),
        el('p', { text: `Status: ${booking.status}` }),
        el('p', { text: `Quantity: ${booking.quantity} · Total: ${formatMoney(booking.amountCents)}` }),
        canCancel && el('button', {
          type: 'button',
          class: 'secondary',
          text: 'Cancel booking',
          onclick: async (e) => {
            e.target.disabled = true;
            try {
              await cancelBooking(booking.reference);
              await loadBookings();
            } catch (err) {
              showStatus(err.message || 'Could not cancel booking', true);
              e.target.disabled = false;
            }
          },
        }),
      ]);
      listEl.append(card);
    }
  } catch (err) {
    showStatus(err.message || 'Failed to load bookings', true);
  }
}

loadBookings();