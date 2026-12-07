import {
  addTier,
  createEvent,
  listMyEvents,
  publishEvent,
  unpublishEvent,
} from '../api.js';
import { loginUrl, syncSession } from '../session.js';
import { clear, el, formatDate, formatMoney } from '../ui.js';

const navEl = document.getElementById('nav');
const statusEl = document.getElementById('status');
const createSection = document.getElementById('create-event-section');
const myEventsSection = document.getElementById('my-events-section');
const eventsEl = document.getElementById('events-list');
const createForm = document.getElementById('create-event-form');
const createBtn = document.getElementById('create-event-btn');

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'error' : 'muted';
}

function buildTierForm(eventId) {
  const nameId = `tier-name-${eventId}`;
  const priceId = `tier-price-${eventId}`;
  const capId = `tier-cap-${eventId}`;

  const nameInput = el('input', { id: nameId, name: 'name', type: 'text', required: true });
  const priceInput = el('input', {
    id: priceId,
    name: 'priceNaira',
    type: 'number',
    min: '0',
    step: '0.01',
    required: true,
  });
  const capInput = el('input', {
    id: capId,
    name: 'capacity',
    type: 'number',
    min: '1',
    step: '1',
    required: true,
  });
  const submitBtn = el('button', { type: 'submit', class: 'secondary', text: 'Add tier' });

  return el('form', {
    class: 'tier-form',
    onsubmit: async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      showStatus('Adding ticket tier...');
      try {
        const priceCents = Math.round(Number(priceInput.value) * 100);
        const capacity = Number.parseInt(capInput.value, 10);
        await addTier(eventId, {
          name: nameInput.value.trim(),
          priceCents,
          capacity,
        });
        showStatus('Ticket tier added.');
        await loadEvents();
      } catch (err) {
        showStatus(err.message || 'Could not add tier', true);
      } finally {
        submitBtn.disabled = false;
      }
    },
  }, [
    el('h4', { text: 'Add ticket tier' }),
    el('div', { class: 'field' }, [el('label', { for: nameId, text: 'Tier name' }), nameInput]),
    el('div', { class: 'field' }, [el('label', { for: priceId, text: 'Price (₦)' }), priceInput]),
    el('div', { class: 'field' }, [el('label', { for: capId, text: 'Capacity' }), capInput]),
    submitBtn,
  ]);
}

function buildEventCard(event) {
  const isPublished = event.status === 'published';
  const tiers = event.tiers || [];

  const tierList = tiers.length
    ? el('ul', {}, tiers.map((t) =>
        el('li', {
          text: `${t.name} — ${formatMoney(t.priceCents)} (${t.seatsLeft ?? (t.capacity - (t.sold || 0))} / ${t.capacity} left)`,
        })
      ))
    : el('p', { class: 'muted', text: 'No ticket tiers yet. Add at least one tier before publishing.' });

  const toggleBtn = el('button', {
    type: 'button',
    class: isPublished ? 'secondary' : 'primary',
    text: isPublished ? 'Unpublish' : 'Publish',
    onclick: async () => {
      toggleBtn.disabled = true;
      showStatus(isPublished ? 'Unpublishing event...' : 'Publishing event...');
      try {
        if (isPublished) {
          await unpublishEvent(event.id);
          showStatus('Event unpublished.');
        } else {
          await publishEvent(event.id);
          showStatus('Event published.');
        }
        await loadEvents();
      } catch (err) {
        showStatus(err.message || 'Action failed', true);
        toggleBtn.disabled = false;
      }
    },
  });

  return el('article', { class: 'card' }, [
    el('h3', { text: `${event.title} (${event.status})` }),
    el('p', { class: 'muted', text: `${event.city} · ${event.venue} · ${formatDate(event.startsAt)}` }),
    isPublished && el('p', {}, [
      el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: 'View public event page' }),
    ]),
    el('div', {}, [toggleBtn]),
    el('h4', { text: 'Ticket tiers' }),
    tierList,
    buildTierForm(event.id),
  ]);
}

async function loadEvents() {
  clear(eventsEl);
  const user = await syncSession(navEl);

  if (!user) {
    createSection.hidden = true;
    myEventsSection.hidden = true;
    showStatus('Please log in as an organizer to manage events.');
    statusEl.append(' ', el('a', { href: loginUrl(), text: 'Go to Log in' }));
    return;
  }

  if (user.role !== 'organizer') {
    createSection.hidden = true;
    myEventsSection.hidden = true;
    showStatus(`Signed in as ${user.role}. Organizer access is required to manage events.`, true);
    return;
  }

  createSection.hidden = false;
  myEventsSection.hidden = false;
  showStatus('Loading your events...');

  try {
    const data = await listMyEvents();
    const events = Array.isArray(data) ? data : (data.events || []);

    if (events.length === 0) {
      showStatus('You have not created any events yet.');
      return;
    }

    showStatus(`${events.length} event(s) loaded.`);
    for (const event of events) {
      eventsEl.append(buildEventCard(event));
    }
  } catch (err) {
    showStatus(err.message || 'Failed to load events', true);
  }
}

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = new FormData(createForm);
  const rawDate = String(data.get('startsAt') || '');
  createBtn.disabled = true;
  showStatus('Creating event...');

  try {
    await createEvent({
      title: String(data.get('title') || '').trim(),
      city: String(data.get('city') || '').trim(),
      venue: String(data.get('venue') || '').trim(),
      startsAt: new Date(rawDate).toISOString(),
    });
    createForm.reset();
    showStatus('Event created. Add a ticket tier and publish it when ready.');
    await loadEvents();
  } catch (err) {
    showStatus(err.message || 'Could not create event', true);
  } finally {
    createBtn.disabled = false;
  }
});

loadEvents();
