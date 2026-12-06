// Organizer dashboard controller (S02, S03, S04 screens + organizer bookings view).

import {
  addTier,
  assignEventStaff,
  createEvent,
  listEventBookings,
  listEventStaff,
  listOrganizerEvents,
  publishEvent,
  unpublishEvent,
  updateEvent,
} from '../api.js';
import { el, formatDate, formatMoney, initAuthNav } from '../ui.js';

const authGate = document.getElementById('org-auth-gate');
const workspace = document.getElementById('org-workspace');
const orgError = document.getElementById('org-error');
const orgStatus = document.getElementById('org-status');
const eventsContainer = document.getElementById('organizer-events-container');

const createEventForm = document.getElementById('create-event-form');
const titleInput = document.getElementById('evt-title');
const cityInput = document.getElementById('evt-city');
const venueInput = document.getElementById('evt-venue');
const categoryInput = document.getElementById('evt-category');
const descriptionInput = document.getElementById('evt-description');
const startsAtInput = document.getElementById('evt-starts-at');
const createEventBtn = document.getElementById('create-event-btn');

function showError(msg) {
  orgError.textContent = msg;
  orgError.style.display = 'block';
  orgStatus.style.display = 'none';
}

function showStatus(msg) {
  orgStatus.textContent = msg;
  orgStatus.style.display = 'block';
  orgError.style.display = 'none';
}

function clearAlerts() {
  orgError.style.display = 'none';
  orgError.textContent = '';
  orgStatus.style.display = 'none';
  orgStatus.textContent = '';
}

function toDatetimeLocalValue(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseLocalDateToIso(localValue) {
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

function renderTiersTable(tiers) {
  if (!tiers || tiers.length === 0) {
    return el(
      'p',
      { className: 'meta-item', style: 'margin: 0.75rem 0;' },
      'No ticket tiers added yet. Add at least one tier before publishing.'
    );
  }

  return el(
    'table',
    { className: 'data-table', 'aria-label': 'Event ticket tiers' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', {}, 'Tier'),
        el('th', {}, 'Price'),
        el('th', {}, 'Sold / Capacity'),
        el('th', {}, 'Seats Left')
      )
    ),
    el(
      'tbody',
      {},
      tiers.map((tier) =>
        el(
          'tr',
          {},
          el('td', {}, tier.name),
          el('td', {}, tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)),
          el('td', {}, `${tier.sold} / ${tier.capacity}`),
          el('td', {}, String(tier.seatsLeft))
        )
      )
    )
  );
}

function renderOrganizerEventCard(evt) {
  const isPublished = evt.status === 'published';
  const card = el('article', { className: 'organizer-event-card', id: `org-event-${evt.id}` });
  const cardError = el('div', {
    className: 'alert alert-danger',
    style: 'display: none; margin-top: 0.75rem;',
    role: 'alert',
  });

  const showCardError = (msg) => {
    cardError.textContent = msg;
    cardError.style.display = 'block';
  };

  // Top Header
  const header = el(
    'div',
    { className: 'event-card-header' },
    el(
      'div',
      {},
      el('h3', { className: 'event-title' }, evt.title),
      el(
        'p',
        { className: 'meta-item' },
        `${evt.city}${evt.venue ? ` • ${evt.venue}` : ''} • ${formatDate(evt.startsAt)}`
      )
    ),
    el(
      'span',
      { className: `badge ${isPublished ? 'badge-available' : 'badge-warning'}` },
      evt.status.toUpperCase()
    )
  );

  // Action Controls Row
  const publishBtn = el('button', {
    type: 'button',
    className: `btn btn-sm ${isPublished ? 'btn-secondary' : 'btn-primary'}`,
    onclick: async () => {
      cardError.style.display = 'none';
      publishBtn.disabled = true;
      publishBtn.textContent = isPublished ? 'Unpublishing...' : 'Publishing...';
      try {
        if (isPublished) {
          await unpublishEvent(evt.id);
          showStatus(`"${evt.title}" moved back to draft.`);
        } else {
          await publishEvent(evt.id);
          showStatus(`"${evt.title}" is now published!`);
        }
        await loadEvents();
      } catch (err) {
        showCardError(err.message || 'Could not update publish state');
        publishBtn.disabled = false;
        publishBtn.textContent = isPublished ? 'Unpublish' : 'Publish Event';
      }
    },
  }, isPublished ? 'Unpublish' : 'Publish Event');

  const editPanel = el('div', { className: 'subpanel', style: 'display: none;' });
  const editToggleBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onclick: () => {
      editPanel.style.display = editPanel.style.display === 'none' ? 'block' : 'none';
    },
  }, 'Edit Details');

  const bookingsPanel = el('div', { className: 'subpanel', style: 'display: none;' });
  const bookingsToggleBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onclick: async () => {
      if (bookingsPanel.style.display === 'block') {
        bookingsPanel.style.display = 'none';
        return;
      }
      bookingsPanel.style.display = 'block';
      bookingsPanel.textContent = '';
      bookingsPanel.appendChild(el('p', { className: 'meta-item' }, 'Loading event bookings...'));
      try {
        const bookings = await listEventBookings(evt.id);
        bookingsPanel.textContent = '';
        if (bookings.length === 0) {
          bookingsPanel.appendChild(el('p', { className: 'meta-item' }, 'No bookings for this event yet.'));
          return;
        }
        bookingsPanel.appendChild(
          el(
            'table',
            { className: 'data-table', 'aria-label': `Bookings for ${evt.title}` },
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', {}, 'Reference'),
                el('th', {}, 'Attendee'),
                el('th', {}, 'Tier'),
                el('th', {}, 'Qty'),
                el('th', {}, 'Total'),
                el('th', {}, 'Status')
              )
            ),
            el(
              'tbody',
              {},
              bookings.map((b) =>
                el(
                  'tr',
                  {},
                  el('td', { style: 'font-family: monospace;' }, b.reference),
                  el('td', {}, b.attendeeEmail || b.userId),
                  el('td', {}, b.tierName),
                  el('td', {}, String(b.quantity)),
                  el('td', {}, formatMoney(b.amountCents)),
                  el('td', {}, b.status.toUpperCase())
                )
              )
            )
          )
        );
      } catch (err) {
        bookingsPanel.textContent = '';
        bookingsPanel.appendChild(
          el('div', { className: 'alert alert-danger' }, err.message || 'Failed to load bookings')
        );
      }
    },
  }, 'View Bookings');

  const staffPanel = el('div', { className: 'subpanel', style: 'display: none;' });
  const renderStaffPanel = async () => {
    staffPanel.textContent = '';
    staffPanel.appendChild(el('p', { className: 'meta-item' }, 'Loading assigned door staff...'));
    try {
      const assigned = await listEventStaff(evt.id);
      staffPanel.textContent = '';

      const staffEmailId = `staff-email-${evt.id}`;
      const staffEmailInput = el('input', {
        type: 'email',
        id: staffEmailId,
        className: 'form-input',
        placeholder: 'staff.door@example.com',
        required: true,
      });
      const assignBtn = el('button', { type: 'submit', className: 'btn btn-primary btn-sm' }, 'Assign Staff');

      const assignForm = el(
        'form',
        {
          className: 'tier-add-form',
          onsubmit: async (e) => {
            e.preventDefault();
            cardError.style.display = 'none';
            assignBtn.disabled = true;
            assignBtn.textContent = 'Assigning...';
            try {
              await assignEventStaff(evt.id, { email: staffEmailInput.value.trim() });
              showStatus(`Assigned ${staffEmailInput.value.trim()} to "${evt.title}".`);
              await renderStaffPanel();
            } catch (err) {
              showCardError(err.message || 'Could not assign staff');
              assignBtn.disabled = false;
              assignBtn.textContent = 'Assign Staff';
            }
          },
        },
        el('div', { className: 'form-group' }, el('label', { htmlFor: staffEmailId }, 'Staff Account Email'), staffEmailInput),
        el('div', { className: 'filter-actions' }, assignBtn)
      );

      staffPanel.appendChild(el('h4', { style: 'margin-bottom: 0.5rem; font-size: 0.95rem;' }, 'Assigned Door Staff'));
      if (assigned.length === 0) {
        staffPanel.appendChild(el('p', { className: 'meta-item', style: 'margin-bottom: 0.75rem;' }, 'No door staff assigned yet.'));
      } else {
        const list = el('ul', { style: 'margin-bottom: 0.85rem; padding-left: 1.25rem;' });
        for (const member of assigned) {
          list.appendChild(el('li', { className: 'meta-item' }, member.email || member.staffUserId));
        }
        staffPanel.appendChild(list);
      }
      staffPanel.appendChild(assignForm);
    } catch (err) {
      staffPanel.textContent = '';
      staffPanel.appendChild(el('div', { className: 'alert alert-danger' }, err.message || 'Failed to load staff'));
    }
  };

  const staffToggleBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onclick: async () => {
      if (staffPanel.style.display === 'block') {
        staffPanel.style.display = 'none';
        return;
      }
      staffPanel.style.display = 'block';
      await renderStaffPanel();
    },
  }, 'Door Staff');

  const publicLink = isPublished
    ? el('a', { href: `event.html?id=${encodeURIComponent(evt.id)}`, className: 'btn btn-secondary btn-sm' }, 'Open Public Page')
    : null;

  const actionsBar = el(
    'div',
    { className: 'action-row', style: 'margin: 0.75rem 0;' },
    publishBtn,
    editToggleBtn,
    bookingsToggleBtn,
    staffToggleBtn,
    publicLink
  );

  // Edit Event Form (S02)
  const editTitleId = `edit-title-${evt.id}`;
  const editCityId = `edit-city-${evt.id}`;
  const editVenueId = `edit-venue-${evt.id}`;
  const editDateId = `edit-date-${evt.id}`;

  const editTitleInput = el('input', { type: 'text', id: editTitleId, className: 'form-input', value: evt.title, required: true });
  const editCityInput = el('input', { type: 'text', id: editCityId, className: 'form-input', value: evt.city, required: true });
  const editVenueInput = el('input', { type: 'text', id: editVenueId, className: 'form-input', value: evt.venue || '' });
  const editDateInput = el('input', { type: 'datetime-local', id: editDateId, className: 'form-input', value: toDatetimeLocalValue(evt.startsAt), required: true });
  const saveEditBtn = el('button', { type: 'submit', className: 'btn btn-primary btn-sm' }, 'Save Changes');

  const editForm = el(
    'form',
    {
      className: 'filters-grid',
      onsubmit: async (e) => {
        e.preventDefault();
        cardError.style.display = 'none';
        const startsAtIso = parseLocalDateToIso(editDateInput.value);
        if (!startsAtIso) {
          showCardError('Please enter a valid date and time.');
          return;
        }
        saveEditBtn.disabled = true;
        saveEditBtn.textContent = 'Saving...';
        try {
          await updateEvent(evt.id, {
            title: editTitleInput.value.trim(),
            city: editCityInput.value.trim(),
            venue: editVenueInput.value.trim(),
            startsAt: startsAtIso,
          });
          showStatus(`Updated "${editTitleInput.value.trim()}".`);
          await loadEvents();
        } catch (err) {
          showCardError(err.message || 'Could not update event');
          saveEditBtn.disabled = false;
          saveEditBtn.textContent = 'Save Changes';
        }
      },
    },
    el('div', { className: 'form-group' }, el('label', { htmlFor: editTitleId }, 'Title'), editTitleInput),
    el('div', { className: 'form-group' }, el('label', { htmlFor: editCityId }, 'City'), editCityInput),
    el('div', { className: 'form-group' }, el('label', { htmlFor: editVenueId }, 'Venue'), editVenueInput),
    el('div', { className: 'form-group' }, el('label', { htmlFor: editDateId }, 'Date & Time'), editDateInput),
    el('div', { className: 'filter-actions' }, saveEditBtn)
  );
  editPanel.appendChild(editForm);

  // Add Tier Form (S03)
  const tierNameId = `tier-name-${evt.id}`;
  const tierPriceId = `tier-price-${evt.id}`;
  const tierCapId = `tier-cap-${evt.id}`;

  const tierNameInput = el('input', { type: 'text', id: tierNameId, className: 'form-input', placeholder: 'e.g. General Admission', required: true });
  const tierPriceInput = el('input', { type: 'number', id: tierPriceId, className: 'form-input', min: '0', step: '100', placeholder: 'e.g. 5000', required: true });
  const tierCapInput = el('input', { type: 'number', id: tierCapId, className: 'form-input', min: '1', step: '1', placeholder: 'e.g. 100', required: true });
  const addTierBtn = el('button', { type: 'submit', className: 'btn btn-secondary btn-sm' }, 'Add Tier');

  const addTierForm = el(
    'form',
    {
      className: 'tier-add-form',
      onsubmit: async (e) => {
        e.preventDefault();
        cardError.style.display = 'none';
        const priceNaira = Number(tierPriceInput.value);
        const capacity = Number(tierCapInput.value);
        if (!Number.isFinite(priceNaira) || priceNaira < 0) {
          showCardError('Price must be a valid non-negative amount.');
          return;
        }
        const priceCents = Math.round(priceNaira * 100);
        addTierBtn.disabled = true;
        addTierBtn.textContent = 'Adding...';

        try {
          await addTier(evt.id, {
            name: tierNameInput.value.trim(),
            priceCents,
            capacity,
          });
          showStatus(`Added tier "${tierNameInput.value.trim()}" to "${evt.title}".`);
          await loadEvents();
        } catch (err) {
          showCardError(err.message || 'Could not add ticket tier');
          addTierBtn.disabled = false;
          addTierBtn.textContent = 'Add Tier';
        }
      },
    },
    el('div', { className: 'form-group' }, el('label', { htmlFor: tierNameId }, 'Tier Name'), tierNameInput),
    el('div', { className: 'form-group' }, el('label', { htmlFor: tierPriceId }, 'Price (₦)'), tierPriceInput),
    el('div', { className: 'form-group' }, el('label', { htmlFor: tierCapId }, 'Capacity'), tierCapInput),
    el('div', { className: 'filter-actions' }, addTierBtn)
  );

  card.appendChild(header);
  card.appendChild(actionsBar);
  card.appendChild(cardError);
  card.appendChild(editPanel);
  card.appendChild(renderTiersTable(evt.tiers));
  card.appendChild(el('h4', { style: 'margin: 1rem 0 0.5rem; font-size: 0.95rem;' }, 'Add Ticket Tier'));
  card.appendChild(addTierForm);
  card.appendChild(bookingsPanel);
  card.appendChild(staffPanel);

  return card;
}

async function loadEvents() {
  eventsContainer.textContent = '';
  eventsContainer.appendChild(el('div', { className: 'empty-state' }, el('p', {}, 'Loading your events...')));

  try {
    const events = await listOrganizerEvents();
    eventsContainer.textContent = '';

    if (events.length === 0) {
      eventsContainer.appendChild(
        el(
          'div',
          { className: 'empty-state' },
          el('h3', {}, 'No events created yet'),
          el('p', {}, 'Use the form above to create your first draft event.')
        )
      );
      return;
    }

    for (const evt of events) {
      eventsContainer.appendChild(renderOrganizerEventCard(evt));
    }
  } catch (err) {
    eventsContainer.textContent = '';
    showError(err.message || 'Failed to load organizer events');
  }
}

createEventForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAlerts();

  const startsAtIso = parseLocalDateToIso(startsAtInput.value);
  if (!startsAtIso) {
    showError('Please choose a valid event date and time.');
    return;
  }

  createEventBtn.disabled = true;
  createEventBtn.textContent = 'Creating...';

  try {
    const created = await createEvent({
      title: titleInput.value.trim(),
      city: cityInput.value.trim(),
      venue: venueInput.value.trim(),
      category: categoryInput?.value || '',
      description: descriptionInput?.value.trim() || '',
      startsAt: startsAtIso,
    });
    titleInput.value = '';
    cityInput.value = '';
    venueInput.value = '';
    if (categoryInput) categoryInput.value = '';
    if (descriptionInput) descriptionInput.value = '';
    startsAtInput.value = '';
    showStatus(`Created draft event "${created.title}". Add ticket tiers and publish when ready!`);
    await loadEvents();
  } catch (err) {
    showError(err.message || 'Failed to create event');
  } finally {
    createEventBtn.disabled = false;
    createEventBtn.textContent = 'Create Draft Event';
  }
});

async function init() {
  clearAlerts();
  const user = await initAuthNav({
    activePage: 'organizer',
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
        el('h3', {}, 'Organizer sign in required'),
        el('p', {}, 'Please log in or sign up with an organizer account to create and publish events.'),
        el('a', { href: 'login.html?redirect=organizer.html', className: 'btn btn-primary' }, 'Log In as Organizer')
      )
    );
    return;
  }

  if (user.role !== 'organizer') {
    workspace.style.display = 'none';
    authGate.style.display = 'block';
    authGate.textContent = '';
    authGate.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Organizer access only'),
        el('p', {}, `You are signed in as "${user.role}". Only organizer accounts can manage events.`),
        el('a', { href: 'index.html', className: 'btn btn-secondary' }, 'Back to Events')
      )
    );
    return;
  }

  authGate.style.display = 'none';
  workspace.style.display = 'block';
  await loadEvents();
}

init();
