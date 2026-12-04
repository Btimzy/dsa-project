// Login and Sign Up page controller.

import { login, signup } from '../api.js';
import { initAuthNav } from '../ui.js';

const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const authError = document.getElementById('auth-error');
const authStatus = document.getElementById('auth-status');

const loginEmail = document.getElementById('login-email');
const loginPassword = document.getElementById('login-password');
const loginSubmitBtn = document.getElementById('login-submit-btn');

const signupEmail = document.getElementById('signup-email');
const signupPassword = document.getElementById('signup-password');
const signupRole = document.getElementById('signup-role');
const signupSubmitBtn = document.getElementById('signup-submit-btn');

function showError(message) {
  authError.textContent = message;
  authError.style.display = 'block';
  authStatus.style.display = 'none';
}

function showStatus(message) {
  authStatus.textContent = message;
  authStatus.style.display = 'block';
  authError.style.display = 'none';
}

function clearAlerts() {
  authError.style.display = 'none';
  authError.textContent = '';
  authStatus.style.display = 'none';
  authStatus.textContent = '';
}

function setMode(mode) {
  clearAlerts();
  const isSignup = mode === 'signup';
  tabLogin.classList.toggle('active', !isSignup);
  tabSignup.classList.toggle('active', isSignup);
  tabLogin.setAttribute('aria-selected', String(!isSignup));
  tabSignup.setAttribute('aria-selected', String(isSignup));
  loginForm.style.display = isSignup ? 'none' : 'flex';
  signupForm.style.display = isSignup ? 'flex' : 'none';
}

function getSafeRedirectUrl(user) {
  const params = new URLSearchParams(window.location.search);
  const rawRedirect = params.get('redirect');
  if (rawRedirect && /^[a-zA-Z0-9._-]+\.html(\?.*)?$/.test(rawRedirect)) {
    return rawRedirect;
  }
  if (user.role === 'organizer') {
    return 'organizer.html';
  }
  if (user.role === 'staff') {
    return 'staff.html';
  }
  if (user.role === 'attendee') {
    return 'tickets.html';
  }
  return 'index.html';
}

tabLogin?.addEventListener('click', () => setMode('login'));
tabSignup?.addEventListener('click', () => setMode('signup'));

loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAlerts();

  loginSubmitBtn.disabled = true;
  loginSubmitBtn.textContent = 'Logging in...';

  try {
    const result = await login({
      email: loginEmail.value.trim(),
      password: loginPassword.value,
    });
    showStatus('Signed in! Redirecting...');
    window.location.href = getSafeRedirectUrl(result.user);
  } catch (err) {
    showError(err.message || 'Login failed');
    loginSubmitBtn.disabled = false;
    loginSubmitBtn.textContent = 'Log In';
  }
});

signupForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAlerts();

  if (signupPassword.value.length < 8) {
    showError('Password must be at least 8 characters long');
    return;
  }

  signupSubmitBtn.disabled = true;
  signupSubmitBtn.textContent = 'Creating account...';

  try {
    const result = await signup({
      email: signupEmail.value.trim(),
      password: signupPassword.value,
      role: signupRole.value,
    });
    showStatus('Account created! Redirecting...');
    window.location.href = getSafeRedirectUrl(result.user);
  } catch (err) {
    showError(err.message || 'Sign up failed');
    signupSubmitBtn.disabled = false;
    signupSubmitBtn.textContent = 'Create Account';
  }
});

async function init() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'signup') {
    setMode('signup');
  }
  await initAuthNav({ activePage: 'login' });
}

init();
