// Event details and booking page script (connected to live REST API).
// Handles tier selection, quantity clamping (up to 10 or remaining seats),
// authentication prompt, seat hold countdown, payment processing, and retry on decline.

import { getEvent, createBooking, pay, cancelBooking } from '../api.js';
import { getSessionUser } from '../session.js';
import { el, formatMoney, formatDate, initAuthNav } from '../ui.js';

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
const HOLD_DURATION_SECONDS = 600;

function getEventIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('id');
}

function showError(msg) {
  if (pageError) {
    pageError.textContent = msg;
    pageError.style.display = 'block';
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

  const headerCard = el(
    'section',
    { className: 'event-hero-card' },
    el(
      'div',
      { className: 'hero-header' },
      el('h1', { style: 'font-size: 2rem; font-weight: 800;' }, event.title),
      el('span', { className: 'badge badge-city' }, event.city)
    ),
    el(
      'div',
      { className: 'hero-meta-grid' },
      el(
        'div',
        { className: 'hero-meta-col' },
        el('h3', {}, 'Date & Time'),
        el('p', {}, formatDate(event.startsAt))
      ),
      el(
        'div',
        { className: 'hero-meta-col' },
        el('h3', {}, 'Location / Venue'),
        el('p', {}, event.venue || 'To be announced')
      ),
      el(
        'div',
        { className: 'hero-meta-col' },
        el('h3', {}, 'Event Status'),
        el('p', {}, event.status.toUpperCase())
      )
    )
  );

  eventHeaderContainer.appendChild(headerCard);
}

function renderTiers(tiers) {
  tiersContainer.textContent = '';

  if (tiers.length === 0) {
    const noTiers = el('div', { className: 'empty-state' }, el('p', {}, 'No ticket tiers available.'));
    tiersContainer.appendChild(noTiers);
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
            className: `btn ${isSelected ? 'btn-primary' : 'btn-secondary'}`,
            onclick: () => selectTier({ ...tier, seatsLeft }),
          },
          isSelected ? '✓ Selected' : 'Select Tier'
        );

    tierCard.appendChild(header);
    tierCard.appendChild(price);
    tierCard.appendChild(actionBtn);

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

    checkoutSection.style.display = 'block';
    startHoldCountdown(HOLD_DURATION_SECONDS);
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

function startHoldCountdown(durationSeconds) {
  clearInterval(holdCountdownInterval);
  let remaining = durationSeconds;

  function updateDisplay() {
    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;
    const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    countdownTimerEl.textContent = formatted;

    if (remaining <= 60) {
      countdownBanner.classList.add('urgent');
    } else {
      countdownBanner.classList.remove('urgent');
    }

    if (remaining <= 0) {
      clearInterval(holdCountdownInterval);
      countdownTimerEl.textContent = '00:00';
      handleHoldExpired();
    }
    remaining--;
  }

  updateDisplay();
  holdCountdownInterval = setInterval(updateDisplay, 1000);
}

async function handleHoldExpired() {
  countdownBanner.classList.add('urgent');
  countdownBanner.textContent = '';
  countdownBanner.appendChild(
    el(
      'div',
      { className: 'countdown-title' },
      el('span', {}, '⚠️'),
      el('span', {}, 'Hold expired! Your reserved seats have been released.')
    )
  );

  paySubmitBtn.disabled = true;
  simulateDeclineToggle.disabled = true;

  if (currentBooking) {
    try {
      await cancelBooking(currentBooking.reference);
    } catch {
      // Ignore background cancellation errors on expire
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
    paymentErrorMessage.textContent = `Payment failed: ${err.message || 'Card was declined'}. You can try again or use another payment method.`;
    paymentErrorAlert.style.display = 'block';
    paySubmitBtn.disabled = false;
    paySubmitBtn.textContent = `Pay Now (${formatMoney(currentBooking.amountCents)})`;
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
    paymentErrorAlert.style.display = 'block';
  } finally {
    cancelBookingBtn.disabled = false;
    cancelBookingBtn.textContent = 'Cancel Booking & Release Seats';
  }
});

init();
