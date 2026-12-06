import { login, signup } from '../api.js';
import { renderNav, saveSession } from '../session.js';

renderNav(document.getElementById('nav'));

const statusEl = document.getElementById('status');
const loginForm = document.getElementById('login-form');
const loginBtn = document.getElementById('login-btn');
const signupForm = document.getElementById('signup-form');
const signupBtn = document.getElementById('signup-btn');

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'error' : 'muted';
}

function redirectAfterAuth(user) {
  if (user?.role === 'organizer') {
    window.location.href = '/organizer.html';
  } else {
    window.location.href = '/index.html';
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  loginBtn.disabled = true;
  showStatus('Logging in...');

  try {
    const result = await login({
      email: String(data.get('email') || '').trim(),
      password: String(data.get('password') || ''),
    });
    saveSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    showStatus(err.message || 'Login failed', true);
  } finally {
    loginBtn.disabled = false;
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(signupForm);
  signupBtn.disabled = true;
  showStatus('Creating account...');

  try {
    const result = await signup({
      name: String(data.get('name') || '').trim(),
      email: String(data.get('email') || '').trim(),
      password: String(data.get('password') || ''),
      role: String(data.get('role') || 'attendee'),
    });
    saveSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    showStatus(err.message || 'Sign up failed', true);
  } finally {
    signupBtn.disabled = false;
  }
});