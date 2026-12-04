// Home page script: handles browsing, filtering, and sorting events from the live API.
// Uses ui.el exclusively for DOM construction (no innerHTML).

import { listEvents } from '../api.js';
import { el, formatDate, formatMoney, initAuthNav } from '../ui.js';

const searchInput = document.getElementById('search-input');
const cityFilter = document.getElementById('city-filter');
const maxPriceInput = document.getElementById('max-price-input');
const sortSelect = document.getElementById('sort-select');
const onlyAvailableToggle = document.getElementById('only-available-toggle');
const resetBtn = document.getElementById('reset-filters-btn');
const container = document.getElementById('events-container');

function syncCityOptions(events) {
  if (!cityFilter) return;
  const current = cityFilter.value;
  const known = new Set(Array.from(cityFilter.options).map((opt) => opt.value.toLowerCase()));

  for (const evt of events) {
    if (evt.city && !known.has(evt.city.toLowerCase())) {
      known.add(evt.city.toLowerCase());
      cityFilter.appendChild(el('option', { value: evt.city }, evt.city));
    }
  }
  cityFilter.value = current;
}

async function renderEvents() {
  if (!container) return;

  container.textContent = '';
  const loading = el('div', { className: 'empty-state' }, el('p', {}, 'Loading events...'));
  container.appendChild(loading);

  const criteria = {};
  if (searchInput.value.trim()) {
    criteria.q = searchInput.value.trim();
  }
  if (cityFilter.value) {
    criteria.city = cityFilter.value;
  }
  if (maxPriceInput.value) {
    const nairaVal = Number(maxPriceInput.value);
    if (!Number.isNaN(nairaVal) && nairaVal >= 0) {
      criteria.maxPriceCents = Math.round(nairaVal * 100);
    }
  }
  if (onlyAvailableToggle?.checked) {
    criteria.onlyAvailable = true;
  }

  const sortBy = sortSelect.value || 'date';

  try {
    const events = await listEvents(criteria, sortBy);
    syncCityOptions(events);
    container.textContent = '';

    if (events.length === 0) {
      const emptyState = el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'No events found'),
        el('p', {}, 'Try adjusting your search criteria, resetting the filters, or creating an event as an organizer.')
      );
      container.appendChild(emptyState);
      return;
    }

    for (const evt of events) {
      const isSoldOut = evt.seatsLeft === 0;

      const card = el(
        'article',
        { className: 'event-card' },
        el('div', { className: 'event-card-accent-bar', 'aria-hidden': 'true' }),
        el(
          'div',
          { className: 'event-card-body' },
          el(
            'div',
            { className: 'event-card-header' },
            el('h2', { className: 'event-title' }, evt.title),
            el('span', { className: 'badge badge-city' }, evt.city)
          ),
          el(
            'div',
            { className: 'event-meta' },
            el('p', { className: 'meta-item' }, el('strong', {}, 'Date: '), formatDate(evt.startsAt)),
            el('p', { className: 'meta-item' }, el('strong', {}, 'Venue: '), evt.venue || 'Venue TBA'),
            el(
              'p',
              { className: 'meta-item' },
              el('strong', {}, 'Availability: '),
              isSoldOut
                ? el('span', { className: 'badge badge-soldout' }, 'Sold out (Waitlist open)')
                : el('span', { className: 'badge badge-available' }, `${evt.seatsLeft} seats left`)
            )
          ),
          el(
            'div',
            { className: 'event-card-footer' },
            el(
              'div',
              { className: 'event-price' },
              el('small', {}, 'Tickets from'),
              evt.minPriceCents === 0 ? 'Free' : formatMoney(evt.minPriceCents)
            ),
            el(
              'a',
              {
                href: `event.html?id=${encodeURIComponent(evt.id)}`,
                className: 'btn btn-primary',
              },
              isSoldOut ? 'View & Join Waitlist' : 'View Tickets'
            )
          )
        )
      );

      container.appendChild(card);
    }
  } catch (err) {
    container.textContent = '';
    const errorState = el(
      'div',
      { className: 'alert alert-danger' },
      el('strong', {}, 'Failed to load events: '),
      err.message || 'An unexpected error occurred'
    );
    container.appendChild(errorState);
  }
}

let debounceTimer;
searchInput?.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(renderEvents, 250);
});

cityFilter?.addEventListener('change', renderEvents);
maxPriceInput?.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(renderEvents, 250);
});
sortSelect?.addEventListener('change', renderEvents);
onlyAvailableToggle?.addEventListener('change', renderEvents);

resetBtn?.addEventListener('click', () => {
  searchInput.value = '';
  cityFilter.value = '';
  maxPriceInput.value = '';
  sortSelect.value = 'date';
  if (onlyAvailableToggle) onlyAvailableToggle.checked = false;
  renderEvents();
});

initAuthNav({ activePage: 'home' });
renderEvents();
