import { login, signup } from '../api.js';
import { homeForRole, saveSession, syncSession } from '../session.js';

const navEl = document.getElementById('nav');
const headingEl = document.getElementById('auth-heading');
const statusEl = document.getElementById('status');
const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const loginForm = document.getElementById('login-form');
const loginBtn = document.getElementById('login-btn');
const signupForm = document.getElementById('signup-form');
const signupBtn = document.getElementById('signup-btn');

const params = new URLSearchParams(window.location.search);

function safeNextUrl() {
  const next = params.get('next');
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null;
  return next;
}

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = isError ? 'error' : 'muted';
}

function setMode(mode) {
  const isSignup = mode === 'signup';
  headingEl.textContent = isSignup ? 'Create an account' : 'Log in';
  document.title = `${isSignup ? 'Sign up' : 'Log in'} · Event Ticketing`;

  tabLogin.classList.toggle('active', !isSignup);
  tabLogin.setAttribute('aria-selected', String(!isSignup));
  tabSignup.classList.toggle('active', isSignup);
  tabSignup.setAttribute('aria-selected', String(isSignup));

  loginForm.hidden = isSignup;
  signupForm.hidden = !isSignup;
  showStatus('');
}

function redirectAfterAuth(user) {
  const next = safeNextUrl();
  if (user?.role === 'attendee' && next) {
    window.location.href = next;
    return;
  }
  window.location.href = homeForRole(user?.role);
}

tabLogin.addEventListener('click', () => setMode('login'));
tabSignup.addEventListener('click', () => setMode('signup'));

if (params.get('mode') === 'signup') {
  setMode('signup');
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');

  if (!email || !password) {
    showStatus('Please enter both your email and password.', true);
    return;
  }

  loginBtn.disabled = true;
  showStatus('Logging in...');

  try {
    const result = await login({ email, password });
    saveSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    showStatus(err.message || 'Login failed', true);
    loginBtn.disabled = false;
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(signupForm);
  const name = String(data.get('name') || '').trim();
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');
  const role = String(data.get('role') || 'attendee');

  if (!name || !email) {
    showStatus('Please fill in your name and email.', true);
    return;
  }
  if (password.length < 8) {
    showStatus('Password must be at least 8 characters.', true);
    return;
  }

  signupBtn.disabled = true;
  showStatus('Creating account...');

  try {
    const result = await signup({ name, email, password, role });
    saveSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    showStatus(err.message || 'Sign up failed', true);
    signupBtn.disabled = false;
  }
});

// If already signed in with a valid token, skip login and route to role home.
const existingUser = await syncSession(navEl);
if (existingUser) {
  redirectAfterAuth(existingUser);
}
