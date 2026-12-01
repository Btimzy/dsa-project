// My Tickets page controller (S13: attendee sees only their own bookings).

import { cancelBooking, listMyBookings, pay } from '../api.js';
import { el, formatDate, formatMoney, initAuthNav } from '../ui.js';

const container = document.getElementById('tickets-container');
const errorAlert = document.getElementById('tickets-error');
const statusAlert = document.getElementById('tickets-status');

function showError(msg) {
  errorAlert.textContent = msg;
  errorAlert.style.display = 'block';
}

function showStatus(msg) {
  statusAlert.textContent = msg;
  statusAlert.style.display = 'block';
}

function clearAlerts() {
  errorAlert.style.display = 'none';
  errorAlert.textContent = '';
  statusAlert.style.display = 'none';
  statusAlert.textContent = '';
}

function renderStatusBadge(status) {
  if (status === 'paid' || status === 'checked_in') {
    return el('span', { className: 'badge badge-available' }, status.toUpperCase());
  }
  if (status === 'pending') {
    return el('span', { className: 'badge badge-warning' }, 'PENDING PAYMENT');
  }
  return el('span', { className: 'badge badge-soldout' }, status.toUpperCase());
}

function renderBookingCard(booking) {
  const card = el('article', { className: 'ticket-card', id: `booking-${booking.reference}` });

  const header = el(
    'div',
    { className: 'event-card-header' },
    el(
      'div',
      {},
      el('h2', { className: 'event-title' }, booking.eventTitle || 'Event'),
      el('p', { className: 'meta-item' }, `Reference: ${booking.reference}`)
    ),
    renderStatusBadge(booking.status)
  );

  const details = el(
    'div',
    { className: 'ticket-details-grid' },
    el('p', { className: 'meta-item' }, el('strong', {}, 'Tier: '), booking.tierName || booking.tierId),
    el('p', { className: 'meta-item' }, el('strong', {}, 'Quantity: '), String(booking.quantity)),
    el('p', { className: 'meta-item' }, el('strong', {}, 'Total: '), formatMoney(booking.amountCents)),
    el(
      'p',
      { className: 'meta-item' },
      el('strong', {}, 'When: '),
      booking.eventStartsAt ? formatDate(booking.eventStartsAt) : '-'
    ),
    el(
      'p',
      { className: 'meta-item' },
      el('strong', {}, 'Venue: '),
      [booking.eventVenue, booking.eventCity].filter(Boolean).join(', ') || '-'
    )
  );

  card.appendChild(header);
  card.appendChild(details);

  if (booking.status === 'paid' && booking.transactionId) {
    card.appendChild(
      el(
        'p',
        { className: 'meta-item', style: 'margin-top: 0.75rem;' },
        el('strong', {}, 'Transaction ID: '),
        booking.transactionId
      )
    );
  }

  if (booking.status === 'pending') {
    const inlineError = el('div', {
      className: 'alert alert-danger',
      style: 'display: none; margin-top: 0.75rem;',
      role: 'alert',
    });

    const declineCheckboxId = `decline-${booking.reference}`;
    const declineToggle = el('input', {
      type: 'checkbox',
      id: declineCheckboxId,
    });

    const payBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      onclick: async () => {
        inlineError.style.display = 'none';
        payBtn.disabled = true;
        payBtn.textContent = 'Processing...';
        try {
          const shouldDecline = declineToggle.checked;
          await pay(booking.reference, {
            shouldDecline,
            declineReason: shouldDecline ? 'Insufficient funds on mock card' : undefined,
          });
          showStatus(`Payment confirmed for booking ${booking.reference}.`);
          await loadBookings();
        } catch (err) {
          inlineError.textContent = `Payment failed: ${err.message}. You can try again.`;
          inlineError.style.display = 'block';
          payBtn.disabled = false;
          payBtn.textContent = `Pay ${formatMoney(booking.amountCents)}`;
        }
      },
    }, `Pay ${formatMoney(booking.amountCents)}`);

    const cancelBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger btn-sm',
      onclick: async () => {
        inlineError.style.display = 'none';
        cancelBtn.disabled = true;
        cancelBtn.textContent = 'Cancelling...';
        try {
          await cancelBooking(booking.reference);
          showStatus(`Booking ${booking.reference} cancelled and seats released.`);
          await loadBookings();
        } catch (err) {
          inlineError.textContent = `Could not cancel: ${err.message}`;
          inlineError.style.display = 'block';
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel Hold';
        }
      },
    }, 'Cancel Hold');

    const actions = el(
      'div',
      { className: 'ticket-actions' },
      el(
        'label',
        { htmlFor: declineCheckboxId, className: 'inline-checkbox-label' },
        declineToggle,
        ' Simulate declined card'
      ),
      el('div', { className: 'action-row' }, payBtn, cancelBtn)
    );

    card.appendChild(inlineError);
    card.appendChild(actions);
  }

  return card;
}

async function loadBookings() {
  container.textContent = '';
  container.appendChild(el('div', { className: 'empty-state' }, el('p', {}, 'Loading your bookings...')));

  try {
    const bookings = await listMyBookings();
    container.textContent = '';

    if (bookings.length === 0) {
      container.appendChild(
        el(
          'div',
          { className: 'empty-state' },
          el('h3', {}, 'No bookings yet'),
          el('p', {}, 'Browse upcoming events to reserve your first ticket.'),
          el('a', { href: 'index.html', className: 'btn btn-primary' }, 'Explore Events')
        )
      );
      return;
    }

    for (const booking of bookings) {
      container.appendChild(renderBookingCard(booking));
    }
  } catch (err) {
    container.textContent = '';
    if (err.code === 'UNAUTHENTICATED') {
      container.appendChild(
        el(
          'div',
          { className: 'empty-state' },
          el('h3', {}, 'Sign in to view your tickets'),
          el('p', {}, 'Your bookings are private. Log in to access your reservations.'),
          el('a', { href: 'login.html?redirect=tickets.html', className: 'btn btn-primary' }, 'Log In')
        )
      );
      return;
    }
    showError(err.message || 'Failed to load bookings.');
  }
}

async function init() {
  clearAlerts();
  const user = await initAuthNav({
    activePage: 'tickets',
    onAuthChange: () => init(),
  });

  if (!user) {
    container.textContent = '';
    container.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Sign in to view your tickets'),
        el('p', {}, 'Your bookings are private. Log in to view or pay for your tickets.'),
        el('a', { href: 'login.html?redirect=tickets.html', className: 'btn btn-primary' }, 'Log In')
      )
    );
    return;
  }

  if (user.role === 'staff') {
    container.textContent = '';
    container.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Attendee feature'),
        el('p', {}, 'Staff accounts are restricted to door check-in and do not hold attendee ticket bookings.')
      )
    );
    return;
  }

  await loadBookings();
}

init();
