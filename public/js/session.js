import { el, clear } from './ui.js';

const TOKEN_KEY = 'ticketing_token';
const USER_KEY = 'ticketing_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveSession({ token, user }) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

// Renders a consistent top navigation bar using textContent-only DOM nodes
export function renderNav(container) {
  if (!container) return;
  clear(container);

  const user = getUser();
  const navLinks = [
    el('a', { href: '/index.html', text: 'Events' }),
  ];

 if (user) {
    navLinks.push(el('a', { href: '/tickets.html', text: 'My tickets' }));
    if (user.role === 'organizer' || user.role === 'staff') {
      navLinks.push(el('a', { href: '/organizer.html', text: 'Organizer' }));
    }
    if (user.role === 'staff') {
      navLinks.push(el('a', { href: '/checkin.html', text: 'Check-In' }));
    }
    navLinks.push(el('span', { class: 'muted', text: `${user.email} (${user.role})` }));
      navLinks.push(
      el('button', {
        type: 'button',
        class: 'secondary',
        text: 'Log out',
        onclick: () => {
          clearSession();
          window.location.href = '/index.html';
        },
      })
    );
  } else {
    navLinks.push(el('a', { href: '/login.html', text: 'Log in / Sign up' }));
  }

  container.append(
    el('nav', { class: 'nav-bar', 'aria-label': 'Main navigation' }, navLinks)
  );
}