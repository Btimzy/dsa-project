// Home page script: event discovery, category browsing, featured highlights,
// live search, filtering, and merge-sort ordering powered strictly by the backend API.
// Uses ui.el exclusively for DOM construction (no innerHTML).

import { listEvents } from '../api.js';
import { el, formatDate, formatMoney, initAuthNav } from '../ui.js';

const CATEGORIES = [
  'Music & Entertainment',
  'Technology & Innovation',
  'Business & Entrepreneurship',
  'Education & Learning',
  'Sports & Fitness',
  'Food & Lifestyle',
  'Arts & Culture',
];

const DEFAULT_COVER = 'images/events/default-event.svg';

const heroSearchForm = document.getElementById('hero-search-form');
const heroSearchInput = document.getElementById('hero-search-input');
const categoryPillsContainer = document.getElementById('category-pills');
const featuredSection = document.getElementById('featured-section');
const featuredContainer = document.getElementById('featured-container');
const catalogSummaryPill = document.getElementById('catalog-summary-pill');
const catalogHeading = document.getElementById('catalog-heading');
const catalogResultsMeta = document.getElementById('catalog-results-meta');

const searchInput = document.getElementById('search-input');
const categoryFilter = document.getElementById('category-filter');
const cityFilter = document.getElementById('city-filter');
const fromDateInput = document.getElementById('from-date-input');
const toDateInput = document.getElementById('to-date-input');
const maxPriceInput = document.getElementById('max-price-input');
const sortSelect = document.getElementById('sort-select');
const onlyAvailableToggle = document.getElementById('only-available-toggle');
const resetBtn = document.getElementById('reset-filters-btn');
const container = document.getElementById('events-container');

let featuredInitialized = false;

function buildCoverImage(evt) {
  const src = evt.imageUrl || DEFAULT_COVER;
  const img = el('img', {
    src,
    alt: `${evt.title} cover image`,
    className: 'event-cover-img',
    loading: 'lazy',
  });
  img.addEventListener('error', () => {
    if (!img.dataset.fallbackApplied) {
      img.dataset.fallbackApplied = '1';
      img.src = DEFAULT_COVER;
    }
  });
  return img;
}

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

function renderCategoryPills() {
  if (!categoryPillsContainer) return;
  categoryPillsContainer.textContent = '';

  const activeCategory = categoryFilter ? categoryFilter.value : '';

  const makePill = (value, label) => {
    const isActive = activeCategory.toLowerCase() === value.toLowerCase();
    return el(
      'button',
      {
        type: 'button',
        className: `category-pill${isActive ? ' active' : ''}`,
        'aria-pressed': isActive ? 'true' : 'false',
        onclick: () => {
          if (categoryFilter) {
            categoryFilter.value = value;
          }
          renderCategoryPills();
          renderEvents();
          document.getElementById('events-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      },
      label
    );
  };

  categoryPillsContainer.appendChild(makePill('', 'All Categories'));
  for (const cat of CATEGORIES) {
    categoryPillsContainer.appendChild(makePill(cat, cat));
  }
}

function renderEventCard(evt, { isFeatured = false } = {}) {
  const isSoldOut = evt.seatsLeft === 0;
  const hasRealDemand = Number.isInteger(evt.totalSold) && evt.totalSold > 0;
  const categoryLabel = evt.category || 'Featured Event';

  const mediaWrapper = el(
    'div',
    { className: 'event-card-media' },
    buildCoverImage(evt),
    el('span', { className: 'event-card-category-overlay' }, categoryLabel),
    isFeatured
      ? el('span', { className: 'event-card-featured-tag' }, 'Featured')
      : hasRealDemand && !isSoldOut
        ? el('span', { className: 'event-card-popular-tag' }, `${evt.totalSold} booked`)
        : null
  );

  const startingPriceText =
    evt.minPriceCents === null || evt.minPriceCents === undefined
      ? 'Price TBA'
      : evt.minPriceCents === 0
        ? 'Free'
        : formatMoney(evt.minPriceCents);

  const descriptionExcerpt = evt.description
    ? el('p', { className: 'event-card-excerpt' }, evt.description)
    : null;

  return el(
    'article',
    { className: `event-card${isFeatured ? ' event-card-featured' : ''}` },
    mediaWrapper,
    el(
      'div',
      { className: 'event-card-body' },
      el(
        'div',
        { className: 'event-card-header' },
        el('h3', { className: 'event-title' }, evt.title),
        el('span', { className: 'badge badge-city' }, evt.city)
      ),
      descriptionExcerpt,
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
          startingPriceText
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
}

function selectFeaturedEvents(allEvents) {
  const picked = [];
  const usedCategories = new Set();

  for (const evt of allEvents) {
    if (evt.seatsLeft <= 0) continue;
    const catKey = (evt.category || '').toLowerCase();
    if (!usedCategories.has(catKey)) {
      usedCategories.add(catKey);
      picked.push(evt);
    }
    if (picked.length === 3) break;
  }

  if (picked.length < 3) {
    for (const evt of allEvents) {
      if (!picked.some((p) => p.id === evt.id)) {
        picked.push(evt);
      }
      if (picked.length === 3) break;
    }
  }

  return picked;
}

function renderFeatured(allEvents) {
  if (!featuredSection || !featuredContainer) return;

  const featured = selectFeaturedEvents(allEvents);
  if (featured.length === 0) {
    featuredSection.style.display = 'none';
    return;
  }

  featuredSection.style.display = 'block';
  featuredContainer.textContent = '';
  for (const evt of featured) {
    featuredContainer.appendChild(renderEventCard(evt, { isFeatured: true }));
  }
}

function resetAllFilters() {
  if (heroSearchInput) heroSearchInput.value = '';
  if (searchInput) searchInput.value = '';
  if (categoryFilter) categoryFilter.value = '';
  if (cityFilter) cityFilter.value = '';
  if (fromDateInput) fromDateInput.value = '';
  if (toDateInput) toDateInput.value = '';
  if (maxPriceInput) maxPriceInput.value = '';
  if (sortSelect) sortSelect.value = 'date';
  if (onlyAvailableToggle) onlyAvailableToggle.checked = false;
  renderCategoryPills();
  renderEvents();
}

function hasActiveFilters() {
  return Boolean(
    searchInput?.value.trim() ||
    categoryFilter?.value ||
    cityFilter?.value ||
    fromDateInput?.value ||
    toDateInput?.value ||
    maxPriceInput?.value ||
    onlyAvailableToggle?.checked
  );
}

async function renderEvents() {
  if (!container) return;

  container.textContent = '';
  container.appendChild(el('div', { className: 'empty-state' }, el('p', {}, 'Loading events...')));

  const criteria = {};
  if (searchInput?.value.trim()) {
    criteria.q = searchInput.value.trim();
  }
  if (categoryFilter?.value) {
    criteria.category = categoryFilter.value;
  }
  if (cityFilter?.value) {
    criteria.city = cityFilter.value;
  }
  if (fromDateInput?.value) {
    criteria.from = fromDateInput.value;
  }
  if (toDateInput?.value) {
    criteria.to = toDateInput.value;
  }
  if (maxPriceInput?.value) {
    const nairaVal = Number(maxPriceInput.value);
    if (!Number.isNaN(nairaVal) && nairaVal >= 0) {
      criteria.maxPriceCents = Math.round(nairaVal * 100);
    }
  }
  if (onlyAvailableToggle?.checked) {
    criteria.onlyAvailable = true;
  }

  const sortBy = sortSelect?.value || 'date';

  try {
    const events = await listEvents(criteria, sortBy);
    syncCityOptions(events);

    if (!featuredInitialized && !hasActiveFilters()) {
      featuredInitialized = true;
      renderFeatured(events);
      if (catalogSummaryPill) {
        catalogSummaryPill.textContent = `${events.length} Live Events Across Nigeria`;
      }
    }

    if (catalogHeading) {
      catalogHeading.textContent = categoryFilter?.value
        ? `${categoryFilter.value}`
        : hasActiveFilters()
          ? 'Matching Events'
          : 'Explore All Upcoming Events';
    }
    if (catalogResultsMeta) {
      catalogResultsMeta.textContent = `Showing ${events.length} published event${events.length === 1 ? '' : 's'} sorted by ${sortBy}.`;
    }

    container.textContent = '';

    if (events.length === 0) {
      const emptyState = el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'No matching events found'),
        el('p', {}, 'No published events matched your current search or filter combination.'),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary',
            onclick: resetAllFilters,
          },
          'Reset All Filters'
        )
      );
      container.appendChild(emptyState);
      return;
    }

    for (const evt of events) {
      container.appendChild(renderEventCard(evt));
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
function scheduleRender() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(renderEvents, 220);
}

heroSearchForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (searchInput && heroSearchInput) {
    searchInput.value = heroSearchInput.value;
  }
  renderEvents();
  document.getElementById('events-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

heroSearchInput?.addEventListener('input', () => {
  if (searchInput) {
    searchInput.value = heroSearchInput.value;
  }
  scheduleRender();
});

searchInput?.addEventListener('input', () => {
  if (heroSearchInput) {
    heroSearchInput.value = searchInput.value;
  }
  scheduleRender();
});

categoryFilter?.addEventListener('change', () => {
  renderCategoryPills();
  renderEvents();
});
cityFilter?.addEventListener('change', renderEvents);
fromDateInput?.addEventListener('change', renderEvents);
toDateInput?.addEventListener('change', renderEvents);
maxPriceInput?.addEventListener('input', scheduleRender);
sortSelect?.addEventListener('change', renderEvents);
onlyAvailableToggle?.addEventListener('change', renderEvents);
resetBtn?.addEventListener('click', resetAllFilters);

initAuthNav({ activePage: 'home' });
renderCategoryPills();
renderEvents();
