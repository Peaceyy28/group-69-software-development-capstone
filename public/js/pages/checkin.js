import { listEvents, checkIn } from '../api.js';
import { loginUrl, syncSession } from '../session.js';
import { el, clear, formatDate } from '../ui.js';

const navEl = document.getElementById('nav');
const statusEl = document.getElementById('status');
const formEl = document.getElementById('checkin-form');
const eventSelect = document.getElementById('event-select');
const tokenInput = document.getElementById('ticket-token');
const resultEl = document.getElementById('result');

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'error' : 'muted';
}

async function init() {
  const user = await syncSession(navEl);
  if (!user || user.role !== 'staff') {
    showStatus('Staff login required to scan tickets.', true);
    formEl.hidden = true;
    resultEl.append(el('a', { href: loginUrl(), text: 'Go to Log in' }));
    return;
  }

  try {
    const data = await listEvents();
    const events = Array.isArray(data) ? data : (data.events || data.items || []);
    clear(eventSelect);
    for (const ev of events) {
      eventSelect.append(el('option', { value: ev.id, text: `${ev.title} (${ev.city})` }));
    }
    showStatus('Ready to scan.');
  } catch (err) {
    showStatus(err.message || 'Could not load events', true);
  }
}

formEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  clear(resultEl);

  const eventId = eventSelect.value;
  const token = tokenInput.value.trim();
  if (!eventId || !token) return;

  showStatus('Checking ticket...');
  try {
    const res = await checkIn({ eventId, token });
    const booking = res.booking || res;
    showStatus('Admitted!', false);
    resultEl.append(
      el('article', { class: 'card' }, [
        el('h2', { text: `Checked in: ${booking.reference}` }),
        el('p', { text: `Quantity: ${booking.quantity}` }),
        booking.checkedInAt && el('p', { text: `Time: ${formatDate(booking.checkedInAt)}` }),
      ])
    );
    tokenInput.value = '';
  } catch (err) {
    showStatus(`${err.code || 'REJECTED'}: ${err.message}`, true);
  }
});

init();
