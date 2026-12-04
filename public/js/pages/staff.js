// Staff Door Check-In page controller (Builds 9: S14, S15).

import { listStaffEvents, scanQrTicket } from '../api.js';
import { el, formatDate, initAuthNav } from '../ui.js';

const authGate = document.getElementById('staff-auth-gate');
const workspace = document.getElementById('staff-workspace');
const assignedEventsList = document.getElementById('assigned-events-list');
const scanEventSelect = document.getElementById('scan-event-select');
const scanForm = document.getElementById('scan-form');
const qrPayloadInput = document.getElementById('qr-payload-input');
const scanSubmitBtn = document.getElementById('scan-submit-btn');
const scanResultBanner = document.getElementById('scan-result-banner');

async function loadAssignedEvents() {
  assignedEventsList.textContent = '';
  assignedEventsList.appendChild(el('p', { className: 'meta-item' }, 'Loading assigned events...'));

  try {
    const events = await listStaffEvents();
    assignedEventsList.textContent = '';

    // Reset select options
    scanEventSelect.textContent = '';
    scanEventSelect.appendChild(el('option', { value: '' }, 'Any Assigned Event'));

    if (events.length === 0) {
      assignedEventsList.appendChild(
        el('p', { className: 'meta-item' }, 'No events assigned yet. Ask an organizer to assign your staff email to an event.')
      );
      return;
    }

    const list = el('ul', { style: 'list-style: none; display: flex; flex-direction: column; gap: 0.5rem;' });
    for (const evt of events) {
      list.appendChild(
        el(
          'li',
          { className: 'meta-item' },
          el('strong', {}, evt.title),
          ` • ${evt.city} • ${formatDate(evt.startsAt)}`
        )
      );
      scanEventSelect.appendChild(el('option', { value: evt.id }, `${evt.title} (${evt.city})`));
    }
    assignedEventsList.appendChild(list);
  } catch (err) {
    assignedEventsList.textContent = '';
    assignedEventsList.appendChild(
      el('div', { className: 'alert alert-danger' }, err.message || 'Could not load assigned events')
    );
  }
}

scanForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  scanResultBanner.style.display = 'none';
  scanResultBanner.textContent = '';

  const payload = qrPayloadInput.value.trim();
  const selectedEventId = scanEventSelect.value || null;
  scanSubmitBtn.disabled = true;
  scanSubmitBtn.textContent = 'Verifying...';

  try {
    const result = await scanQrTicket(payload, selectedEventId);
    scanResultBanner.className = 'alert alert-success';
    scanResultBanner.appendChild(
      el(
        'div',
        {},
        el('strong', {}, `ADMITTED: Reference ${result.booking.reference}`),
        el(
          'p',
          { className: 'meta-item' },
          `${result.eventTitle || 'Event'} • ${result.tierName || 'Tier'} • Qty: ${result.booking.quantity}`
        )
      )
    );
    scanResultBanner.style.display = 'flex';
    qrPayloadInput.value = '';
  } catch (err) {
    scanResultBanner.className = 'alert alert-danger';
    scanResultBanner.appendChild(
      el(
        'div',
        {},
        el('strong', {}, `REJECTED (${err.code || 'ERROR'}): `),
        err.message || 'Ticket rejected'
      )
    );
    scanResultBanner.style.display = 'flex';
  } finally {
    scanSubmitBtn.disabled = false;
    scanSubmitBtn.textContent = 'Scan & Admit Guest';
  }
});

async function init() {
  const user = await initAuthNav({
    activePage: 'staff',
    onAuthChange: () => init(),
  });

  if (!user) {
    workspace.style.display = 'none';
    authGate.style.display = 'block';
    authGate.textContent = '';
    authGate.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Staff sign in required'),
        el('p', {}, 'Please log in with a door staff account to scan event tickets.'),
        el('a', { href: 'login.html?redirect=staff.html', className: 'btn btn-primary' }, 'Log In as Staff')
      )
    );
    return;
  }

  if (user.role !== 'staff') {
    workspace.style.display = 'none';
    authGate.style.display = 'block';
    authGate.textContent = '';
    authGate.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Door Staff access only'),
        el('p', {}, `You are signed in as "${user.role}". Only assigned staff accounts can scan QR tickets at the door.`),
        el('a', { href: 'index.html', className: 'btn btn-secondary' }, 'Back to Events')
      )
    );
    return;
  }

  authGate.style.display = 'none';
  workspace.style.display = 'block';
  await loadAssignedEvents();
}

init();
