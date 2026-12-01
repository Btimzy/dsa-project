// Client session state manager for Build 7.
// Persists the JWT bearer token and sanitized user object in localStorage in browsers,
// with an in-memory fallback when imported in Node.js test environments.

const TOKEN_KEY = 'ticketa_auth_token';
const USER_KEY = 'ticketa_auth_user';

let memoryToken = null;
let memoryUser = null;

function hasLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage !== undefined && window.localStorage !== null;
  } catch {
    return false;
  }
}

export function getToken() {
  if (hasLocalStorage()) {
    return window.localStorage.getItem(TOKEN_KEY) || null;
  }
  return memoryToken;
}

export function getSessionUser() {
  if (hasLocalStorage()) {
    const raw = window.localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return memoryUser ? { ...memoryUser } : null;
}

export function setSession(token, user) {
  if (hasLocalStorage()) {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
    if (user) {
      window.localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(USER_KEY);
    }
  }
  memoryToken = token || null;
  memoryUser = user ? { ...user } : null;
}

export function clearSession() {
  setSession(null, null);
}

export function isLoggedIn() {
  return Boolean(getToken() && getSessionUser());
}
