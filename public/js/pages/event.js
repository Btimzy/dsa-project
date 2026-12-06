// Event details, waitlist join, booking, server-derived hold countdown, and payment page controller.
// Exclusively uses textContent and DOM nodes via ui.el (no innerHTML).

import { getEvent, getBooking, createBooking, pay, cancelBooking, joinWaitlist } from '../api.js';
import { getSessionUser } from '../session.js';
import {
  el,
  formatCountdown,
  formatDate,
  formatMoney,
  initAuthNav,
  secondsRemainingUntil,
} from '../ui.js';

const pageError = document.getElementById('page-error');
const eventHeaderContainer = document.getElementById('event-header-container');
const tiersSection = document.getElementById('tiers-section');
const tiersContainer = document.getElementById('tiers-container');
const bookingBoxContainer = document.getElementById('booking-box-container');
const bookingAuthCallout = document.getElementById('booking-auth-callout');
const bookingErrorAlert = document.getElementById('booking-error-alert');
const quantityInput = document.getElementById('ticket-quantity');
const selectedTierSummary = document.getElementById('selected-tier-summary');
const proceedToCheckoutBtn = document.getElementById('proceed-to-checkout-btn');

const checkoutSection = document.getElementById('checkout-section');
const countdownBanner = document.getElementById('countdown-banner');
const countdownTimerEl = document.getElementById('countdown-timer');
const countdownSrStatus = document.getElementById('countdown-sr-status');
const checkoutRefCode = document.getElementById('checkout-ref-code');
const checkoutEventTitle = document.getElementById('checkout-event-title');
const checkoutTierName = document.getElementById('checkout-tier-name');
const checkoutQuantity = document.getElementById('checkout-quantity');
const checkoutTotalAmount = document.getElementById('checkout-total-amount');
const paymentForm = document.getElementById('payment-form');
const paymentErrorAlert = document.getElementById('payment-error-alert');
const paymentErrorMessage = document.getElementById('payment-error-message');
const simulateDeclineToggle = document.getElementById('simulate-decline-toggle');
const paySubmitBtn = document.getElementById('pay-submit-btn');
const cancelBookingBtn = document.getElementById('cancel-booking-btn');

const confirmationSection = document.getElementById('confirmation-section');
const confirmedReferenceCode = document.getElementById('confirmed-reference-code');
const receiptEventTitle = document.getElementById('receipt-event-title');
const receiptTierName = document.getElementById('receipt-tier-name');
const receiptQuantity = document.getElementById('receipt-quantity');
const receiptTotalPaid = document.getElementById('receipt-total-paid');
const receiptTransactionId = document.getElementById('receipt-transaction-id');

let currentEvent = null;
let selectedTier = null;
let currentBooking = null;
let currentUser = null;
let holdCountdownInterval = null;

function getEventIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('id');
}

function showError(msg) {
  if (pageError) {
    pageError.textContent = msg;
    pageError.style.display = 'flex';
  }
}

function clearError() {
  if (pageError) {
    pageError.textContent = '';
    pageError.style.display = 'none';
  }
}

function updateBookingAuthNotice() {
  if (!bookingAuthCallout) return;
  bookingAuthCallout.textContent = '';

  const user = currentUser || getSessionUser();
  if (!user) {
    const redirectTarget = encodeURIComponent(`event.html?id=${getEventIdFromUrl() || ''}`);
    bookingAuthCallout.appendChild(
      el('span', {}, 'Please ', el('a', { href: `login.html?redirect=${redirectTarget}` }, 'log in or sign up'), ' to reserve tickets.')
    );
    bookingAuthCallout.style.display = 'flex';
  } else if (user.role === 'staff') {
    bookingAuthCallout.textContent = 'Staff accounts cannot book tickets. Please sign in with an attendee account.';
    bookingAuthCallout.style.display = 'flex';
  } else {
    bookingAuthCallout.style.display = 'none';
  }
}

async function init() {
  currentUser = await initAuthNav({
    activePage: 'event',
    onAuthChange: (user) => {
      currentUser = user;
      updateBookingAuthNotice();
    },
  });

  const eventId = getEventIdFromUrl();
  if (!eventId) {
    showError('No event specified. Please select an event from the catalog.');
    eventHeaderContainer.textContent = '';
    tiersSection.style.display = 'none';
    return;
  }

  try {
    clearError();
    currentEvent = await getEvent(eventId);
    renderEventHeader(currentEvent);
    renderTiers(currentEvent.tiers || []);
    updateBookingAuthNotice();
  } catch (err) {
    eventHeaderContainer.textContent = '';
    showError(err.message || 'Failed to load event details.');
    tiersSection.style.display = 'none';
  }
}

function renderEventHeader(event) {
  eventHeaderContainer.textContent = '';

  const fallbackCover = 'images/events/default-event.svg';
  const coverImg = el('img', {
    src: event.imageUrl || fallbackCover,
    alt: `${event.title} cover image`,
    className: 'event-hero-cover',
  });
  coverImg.addEventListener('error', () => {
    if (!coverImg.dataset.fallbackApplied) {
      coverImg.dataset.fallbackApplied = '1';
      coverImg.src = fallbackCover;
    }
  });

  const scheduleText = event.endsAt
    ? `${formatDate(event.startsAt)} — ${formatDate(event.endsAt)}`
    : formatDate(event.startsAt);

  const headerCard = el(
    'section',
    { className: 'event-hero-card' },
    el('div', { className: 'event-hero-media' }, coverImg),
    el(
      'div',
      { className: 'event-hero-content' },
      el(
        'div',
        { className: 'hero-header' },
        el(
          'div',
          { className: 'hero-title-group' },
          event.category
            ? el('span', { className: 'badge badge-category' }, event.category)
            : null,
          el('h1', { style: 'font-size: 2rem; font-weight: 800; color: var(--primary-dark);' }, event.title)
        ),
        el('span', { className: 'badge badge-city' }, event.city)
      ),
      event.description
        ? el('p', { className: 'event-hero-description' }, event.description)
        : null,
      el(
        'div',
        { className: 'hero-meta-grid' },
        el('div', { className: 'hero-meta-col' }, el('h3', {}, 'Schedule'), el('p', {}, scheduleText)),
        el('div', { className: 'hero-meta-col' }, el('h3', {}, 'Venue & City'), el('p', {}, `${event.venue || 'To be announced'}, ${event.city}`)),
        el('div', { className: 'hero-meta-col' }, el('h3', {}, 'Organizer'), el('p', {}, event.organizerEmail || event.organizerId)),
        el('div', { className: 'hero-meta-col' }, el('h3', {}, 'Status'), el('p', {}, event.status.toUpperCase()))
      )
    )
  );

  eventHeaderContainer.appendChild(headerCard);
}

function renderWaitlistJoinBox(tier) {
  const qtyId = `wl-qty-${tier.id}`;
  const qtyInput = el('input', {
    type: 'number',
    id: qtyId,
    className: 'form-input',
    min: '1',
    max: String(Math.min(10, tier.capacity)),
    value: '1',
  });

  const feedback = el('div', { style: 'display: none;', role: 'status' });
  const joinBtn = el('button', {
    type: 'button',
    className: 'btn btn-accent btn-sm',
    onclick: async () => {
      feedback.style.display = 'none';
      const qty = Number(qtyInput.value);
      joinBtn.disabled = true;
      joinBtn.textContent = 'Joining...';
      try {
        const entry = await joinWaitlist(tier.id, qty);
        feedback.className = 'alert alert-success';
        feedback.textContent = '';
        feedback.appendChild(
          el(
            'span',
            {},
            `Added to waitlist at position #${entry.position}. `,
            el('a', { href: 'tickets.html' }, 'Track in My Tickets')
          )
        );
        feedback.style.display = 'flex';
      } catch (err) {
        feedback.className = 'alert alert-danger';
        if (err.code === 'UNAUTHENTICATED') {
          const redirectTarget = encodeURIComponent(`event.html?id=${getEventIdFromUrl() || ''}`);
          feedback.textContent = '';
          feedback.appendChild(
            el('span', {}, 'Please ', el('a', { href: `login.html?redirect=${redirectTarget}` }, 'log in'), ' to join the waitlist.')
          );
        } else if (err.code === 'ALREADY_ON_WAITLIST') {
          feedback.textContent = '';
          feedback.appendChild(
            el('span', {}, 'You are already on this waitlist. ', el('a', { href: 'tickets.html' }, 'View My Tickets'))
          );
        } else {
          feedback.textContent = err.message || 'Could not join waitlist.';
        }
        feedback.style.display = 'flex';
      } finally {
        joinBtn.disabled = false;
        joinBtn.textContent = 'Join Waitlist';
      }
    },
  }, 'Join Waitlist');

  return el(
    'div',
    { className: 'waitlist-join-box' },
    el(
      'div',
      { className: 'waitlist-join-row' },
      el(
        'div',
        { className: 'form-group', style: 'width: 90px;' },
        el('label', { htmlFor: qtyId }, 'Waitlist Qty'),
        qtyInput
      ),
      joinBtn
    ),
    feedback
  );
}

function renderTiers(tiers) {
  tiersContainer.textContent = '';

  if (tiers.length === 0) {
    tiersContainer.appendChild(el('div', { className: 'empty-state' }, el('p', {}, 'No ticket tiers available.')));
    return;
  }

  for (const tier of tiers) {
    const seatsLeft = tier.seatsLeft !== undefined ? tier.seatsLeft : Math.max(0, tier.capacity - tier.sold);
    const isSoldOut = seatsLeft <= 0;
    const isSelected = selectedTier && selectedTier.id === tier.id;

    const tierCard = el('div', {
      className: `tier-card ${isSoldOut ? 'sold-out' : ''} ${isSelected ? 'selected' : ''}`,
      id: `tier-card-${tier.id}`,
    });

    const header = el(
      'div',
      { className: 'tier-header' },
      el('h3', { className: 'tier-name' }, tier.name),
      isSoldOut
        ? el('span', { className: 'badge badge-soldout' }, 'Sold out')
        : el('span', { className: 'badge badge-available' }, `${seatsLeft} seats left`)
    );

    const price = el(
      'div',
      { className: 'tier-price' },
      tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)
    );

    const actionBtn = isSoldOut
      ? el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary',
            disabled: true,
            'aria-disabled': 'true',
          },
          'Sold out'
        )
      : el(
          'button',
          {
            type: 'button',
            className: `btn ${isSelected ? 'btn-accent' : 'btn-primary'}`,
            onclick: () => selectTier({ ...tier, seatsLeft }),
          },
          isSelected ? '✓ Selected' : 'Select Tier'
        );

    tierCard.appendChild(header);
    tierCard.appendChild(price);
    tierCard.appendChild(actionBtn);

    if (isSoldOut) {
      tierCard.appendChild(renderWaitlistJoinBox(tier));
    }

    tiersContainer.appendChild(tierCard);
  }
}

function selectTier(tier) {
  if (tier.seatsLeft <= 0) return;

  selectedTier = tier;
  renderTiers(currentEvent.tiers || []);
  if (bookingErrorAlert) {
    bookingErrorAlert.style.display = 'none';
  }

  const maxAllowed = Math.min(10, tier.seatsLeft);
  quantityInput.min = '1';
  quantityInput.max = String(maxAllowed);

  let currentVal = Number(quantityInput.value) || 1;
  if (currentVal > maxAllowed) currentVal = maxAllowed;
  if (currentVal < 1) currentVal = 1;
  quantityInput.value = String(currentVal);

  updateSummary();
  updateBookingAuthNotice();
  bookingBoxContainer.style.display = 'block';
  bookingBoxContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function updateSummary() {
  if (!selectedTier) return;

  const maxAllowed = Math.min(10, selectedTier.seatsLeft);
  let qty = Number(quantityInput.value);
  if (qty > maxAllowed) {
    qty = maxAllowed;
    quantityInput.value = String(maxAllowed);
  } else if (qty < 1) {
    qty = 1;
    quantityInput.value = '1';
  }

  const totalCents = selectedTier.priceCents * qty;
  selectedTierSummary.textContent = `${selectedTier.name}: ${formatMoney(totalCents)} (${qty} × ${formatMoney(selectedTier.priceCents)})`;
}

quantityInput?.addEventListener('input', updateSummary);
quantityInput?.addEventListener('change', updateSummary);

proceedToCheckoutBtn?.addEventListener('click', async () => {
  if (!selectedTier) return;
  bookingErrorAlert.style.display = 'none';

  const qty = Number(quantityInput.value);
  proceedToCheckoutBtn.disabled = true;
  proceedToCheckoutBtn.textContent = 'Reserving Seats...';

  try {
    const booking = await createBooking(selectedTier.id, qty);
    currentBooking = booking;

    tiersSection.style.display = 'none';
    bookingBoxContainer.style.display = 'none';

    checkoutRefCode.textContent = booking.reference;
    checkoutEventTitle.textContent = currentEvent.title;
    checkoutTierName.textContent = selectedTier.name;
    checkoutQuantity.textContent = String(booking.quantity);
    checkoutTotalAmount.textContent = formatMoney(booking.amountCents);
    paySubmitBtn.textContent = `Pay Now (${formatMoney(booking.amountCents)})`;
    paySubmitBtn.disabled = false;
    simulateDeclineToggle.disabled = false;

    checkoutSection.style.display = 'block';
    startServerDerivedHoldCountdown(booking.expiresAt);
    checkoutSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    if (err.code === 'UNAUTHENTICATED') {
      const redirectTarget = encodeURIComponent(`event.html?id=${getEventIdFromUrl() || ''}`);
      bookingErrorAlert.textContent = '';
      bookingErrorAlert.appendChild(
        el(
          'span',
          {},
          'You must log in before booking tickets. ',
          el('a', { href: `login.html?redirect=${redirectTarget}` }, 'Log in or sign up now')
        )
      );
    } else {
      bookingErrorAlert.textContent = `Could not complete reservation: ${err.message}`;
    }
    bookingErrorAlert.style.display = 'flex';
  } finally {
    proceedToCheckoutBtn.disabled = false;
    proceedToCheckoutBtn.textContent = 'Proceed to Checkout';
  }
});

// Server-derived countdown strictly calculated from booking.expiresAt
function startServerDerivedHoldCountdown(expiresAtIso) {
  clearInterval(holdCountdownInterval);
  let announcedOneMinute = false;

  async function updateDisplay() {
    const remaining = secondsRemainingUntil(expiresAtIso);
    countdownTimerEl.textContent = formatCountdown(remaining);

    if (remaining <= 60) {
      countdownBanner.classList.add('urgent');
      if (!announcedOneMinute && remaining > 0 && countdownSrStatus) {
        announcedOneMinute = true;
        countdownSrStatus.textContent = 'Less than 1 minute remaining for your seat hold.';
      }
    } else {
      countdownBanner.classList.remove('urgent');
    }

    if (remaining <= 0) {
      clearInterval(holdCountdownInterval);
      await handleHoldExpired();
    }
  }

  updateDisplay();
  holdCountdownInterval = setInterval(updateDisplay, 1000);
}

async function handleHoldExpired() {
  countdownTimerEl.textContent = '00:00';
  countdownBanner.classList.add('urgent');
  if (countdownSrStatus) {
    countdownSrStatus.textContent = 'Booking hold expired. Reserved seats have been released.';
  }

  const titleEl = countdownBanner.querySelector('.countdown-title');
  if (titleEl) {
    titleEl.textContent = 'Hold expired! Please verify status or start a new reservation.';
  }

  paySubmitBtn.disabled = true;
  simulateDeclineToggle.disabled = true;

  // Confirm authoritative hold status with server
  if (currentBooking) {
    try {
      await getBooking(currentBooking.reference);
    } catch {
      // Ignore transient read errors
    }
  }
}

paymentForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!currentBooking) return;

  paymentErrorAlert.style.display = 'none';
  paymentErrorMessage.textContent = '';
  paySubmitBtn.disabled = true;
  paySubmitBtn.textContent = 'Processing Payment...';

  const shouldDecline = simulateDeclineToggle.checked;
  const paymentDetails = {
    shouldDecline,
    declineReason: shouldDecline ? 'Insufficient funds on mock payment card' : undefined,
  };

  try {
    const result = await pay(currentBooking.reference, paymentDetails);
    clearInterval(holdCountdownInterval);

    checkoutSection.style.display = 'none';
    confirmedReferenceCode.textContent = result.booking.reference;
    receiptEventTitle.textContent = currentEvent.title;
    receiptTierName.textContent = selectedTier.name;
    receiptQuantity.textContent = String(result.booking.quantity);
    receiptTotalPaid.textContent = formatMoney(result.booking.amountCents);
    receiptTransactionId.textContent = result.payment.transactionId;

    confirmationSection.style.display = 'block';
    confirmationSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    if (err.code === 'BOOKING_EXPIRED') {
      await handleHoldExpired();
      paymentErrorMessage.textContent = 'Your hold expired on the server. Seats have been released.';
    } else {
      paymentErrorMessage.textContent = `Payment failed: ${err.message || 'Card was declined'}. You can try again.`;
      paySubmitBtn.disabled = false;
      paySubmitBtn.textContent = `Pay Now (${formatMoney(currentBooking.amountCents)})`;
    }
    paymentErrorAlert.style.display = 'flex';
  }
});

cancelBookingBtn?.addEventListener('click', async () => {
  if (!currentBooking) return;

  cancelBookingBtn.disabled = true;
  cancelBookingBtn.textContent = 'Cancelling...';

  try {
    clearInterval(holdCountdownInterval);
    await cancelBooking(currentBooking.reference);
    checkoutSection.style.display = 'none';
    tiersSection.style.display = 'block';
    selectedTier = null;
    currentBooking = null;
    await init();
  } catch (err) {
    paymentErrorMessage.textContent = `Could not cancel booking: ${err.message}`;
    paymentErrorAlert.style.display = 'flex';
  } finally {
    cancelBookingBtn.disabled = false;
    cancelBookingBtn.textContent = 'Cancel Hold & Release Seats';
  }
});

init();
