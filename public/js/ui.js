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
    if (user.role === 'staff') {
      navContainer.appendChild(navLink('staff.html', 'Door Check-In', 'staff'));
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

// Deterministic visual 21x21 QR-style finder matrix built safely via SVG DOM nodes (no innerHTML)
export function renderQrMatrixSvg(payload, sizePx = 128) {
  const ns = 'http://www.w3.org/2000/svg';
  const grid = 21;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('viewBox', `0 0 ${grid} ${grid}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR Pass');
  svg.style.background = '#ffffff';
  svg.style.border = '1px solid #e5e7eb';
  svg.style.borderRadius = '8px';
  svg.style.padding = '6px';

  const isFinderCell = (r, c) => {
    const inBox = (br, bc) => {
      const dr = r - br;
      const dc = c - bc;
      if (dr < 0 || dr > 6 || dc < 0 || dc > 6) return null;
      if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
      if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
      return false;
    };
    return inBox(0, 0) ?? inBox(0, grid - 7) ?? inBox(grid - 7, 0);
  };

  let hash = 2166136261;
  const str = String(payload || '');
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < grid; r += 1) {
    for (let c = 0; c < grid; c += 1) {
      const finder = isFinderCell(r, c);
      let dark;
      if (finder !== null) {
        dark = finder;
      } else {
        const idx = (r * grid + c) % Math.max(1, str.length);
        const bit = (str.charCodeAt(idx) + r * 31 + c * 17 + (hash >>> ((r + c) % 16))) & 1;
        dark = bit === 1;
      }
      if (dark) {
        const rect = document.createElementNS(ns, 'rect');
        rect.setAttribute('x', String(c));
        rect.setAttribute('y', String(r));
        rect.setAttribute('width', '1');
        rect.setAttribute('height', '1');
        rect.setAttribute('fill', '#312e81');
        svg.appendChild(rect);
      }
    }
  }

  return svg;
}
