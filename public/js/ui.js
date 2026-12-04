// DOM helper utilities, currency/date/countdown formatters, and shared navigation UI.
// Uses textContent exclusively to guarantee security against XSS.

import { getCurrentUser, logout } from './api.js';
import { getSessionUser } from './session.js';

export function el(tag, props = {}, ...children) {
  const element = document.createElement(tag);

  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null) {
      continue;
    }

    if (key.startsWith('on') && typeof value === 'function') {
      const eventName = key.slice(2).toLowerCase();
      element.addEventListener(eventName, value);
    } else if (key === 'className' || key === 'class') {
      element.className = value;
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [dataKey, dataVal] of Object.entries(value)) {
        element.dataset[dataKey] = dataVal;
      }
    } else if (key === 'disabled' || key === 'checked' || key === 'selected') {
      if (value) {
        element.setAttribute(key, '');
        element[key] = true;
      } else {
        element.removeAttribute(key);
        element[key] = false;
      }
    } else if (key in element && typeof element[key] !== 'object' && typeof value !== 'function') {
      element[key] = value;
    } else {
      element.setAttribute(key, value);
    }
  }

  const flattened = children.flat(Infinity);
  for (const child of flattened) {
    if (child === undefined || child === null || child === false) {
      continue;
    }
    if (typeof child === 'string' || typeof child === 'number') {
      element.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      element.appendChild(child);
    }
  }

  return element;
}

// Formats whole cents (kobo) as ₦2,500 (250000 -> ₦2,500)
export function formatMoney(amountCents) {
  if (amountCents === null || amountCents === undefined || !Number.isFinite(amountCents)) {
    return 'Free / Not specified';
  }
  const naira = amountCents / 100;
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(naira);
}

// Formats ISO date into human-readable representation
export function formatDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

// Derives remaining seconds strictly from a server-provided ISO deadline timestamp
export function secondsRemainingUntil(expiresAtIso, nowMs = Date.now()) {
  if (!expiresAtIso) return 0;
  const targetMs = new Date(expiresAtIso).getTime();
  if (Number.isNaN(targetMs)) return 0;
  return Math.max(0, Math.floor((targetMs - nowMs) / 1000));
}

export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function drawNavLinks(navContainer, user, activePage, onAuthChange) {
  if (!navContainer) return;
  navContainer.textContent = '';

  const navLink = (href, label, pageKey) =>
    el(
      'a',
      {
        href,
        className: `nav-link${activePage === pageKey ? ' active' : ''}`,
      },
      label
    );

  navContainer.appendChild(navLink('index.html', 'Explore Events', 'home'));

  if (user) {
    if (user.role === 'organizer') {
      navContainer.appendChild(navLink('organizer.html', 'Organizer Dashboard', 'organizer'));
    }
    if (user.role === 'attendee' || user.role === 'organizer') {
      navContainer.appendChild(navLink('tickets.html', 'My Tickets', 'tickets'));
    }

    const userChip = el(
      'div',
      { className: 'nav-user-chip' },
      el('span', { className: 'badge badge-role' }, user.role),
      el('span', { className: 'nav-user-email' }, user.email)
    );
    navContainer.appendChild(userChip);

    const logoutBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        onclick: () => {
          logout();
          drawNavLinks(navContainer, null, activePage, onAuthChange);
          if (typeof onAuthChange === 'function') {
            onAuthChange(null);
          } else {
            window.location.href = 'index.html';
          }
        },
      },
      'Log Out'
    );
    navContainer.appendChild(logoutBtn);
  } else {
    navContainer.appendChild(navLink('login.html', 'Log In', 'login'));
    navContainer.appendChild(
      el(
        'a',
        {
          href: 'login.html?mode=signup',
          className: 'btn btn-accent btn-sm',
        },
        'Sign Up'
      )
    );
  }
}

export async function initAuthNav({ activePage = '', onAuthChange = null } = {}) {
  const navContainer = document.getElementById('nav-links');
  const cached = getSessionUser();
  drawNavLinks(navContainer, cached, activePage, onAuthChange);

  try {
    const verified = await getCurrentUser();
    drawNavLinks(navContainer, verified, activePage, onAuthChange);
    return verified;
  } catch {
    return cached;
  }
}
