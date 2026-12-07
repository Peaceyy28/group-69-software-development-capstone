import { getMe } from './api.js';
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

export function homeForRole(role) {
  if (role === 'organizer') return '/organizer.html';
  if (role === 'staff') return '/checkin.html';
  return '/index.html';
}

export function loginUrl(nextPath = `${window.location.pathname}${window.location.search}`) {
  if (!nextPath || nextPath === '/login.html' || nextPath === '/login') {
    return '/login.html';
  }
  return `/login.html?next=${encodeURIComponent(nextPath)}`;
}

// Renders a consistent top navigation bar using textContent-only DOM nodes.
export function renderNav(container) {
  if (!container) return;
  clear(container);

  const user = getUser();
  const navLinks = [
    el('a', { href: '/index.html', text: 'Events' }),
  ];

  if (user) {
    if (user.role === 'attendee') {
      navLinks.push(el('a', { href: '/tickets.html', text: 'My tickets' }));
    } else if (user.role === 'organizer') {
      navLinks.push(el('a', { href: '/organizer.html', text: 'My events' }));
    } else if (user.role === 'staff') {
      navLinks.push(el('a', { href: '/checkin.html', text: 'Check-In' }));
    }

    navLinks.push(el('a', { href: '/docs', text: 'API docs' }));
    navLinks.push(el('span', { class: 'muted', text: `${user.name || user.email} (${user.role})` }));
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
    navLinks.push(el('a', { href: '/docs', text: 'API docs' }));
    navLinks.push(el('a', { href: loginUrl(), text: 'Log in / Sign up' }));
  }

  container.append(
    el('nav', { class: 'nav-bar', 'aria-label': 'Main navigation' }, navLinks)
  );
}

// Verifies any stored token with /api/auth/me so stale sessions after server restart are cleared.
export async function syncSession(navContainer) {
  renderNav(navContainer);
  if (!getToken()) return null;

  try {
    const freshUser = await getMe();
    const user = freshUser?.user ?? freshUser;
    if (user) {
      saveSession({ user });
      renderNav(navContainer);
    }
    return user;
  } catch (err) {
    if (err.status === 401) {
      clearSession();
      renderNav(navContainer);
    }
    return null;
  }
}
