// My Tickets & Waitlist page controller (Builds 7 & 8).
// Shows private bookings, server-derived hold countdowns, refund policy previews before cancel,
// and waitlist queue entries / timed seat offers with countdown and Accept action.

import {
  acceptWaitlistOffer,
  cancelBooking,
  cancelWaitlistEntry,
  getRefundPreview,
  listMyBookings,
  listMyWaitlist,
  pay,
} from '../api.js';
import {
  el,
  formatCountdown,
  formatDate,
  formatMoney,
  initAuthNav,
  renderQrMatrixSvg,
  secondsRemainingUntil,
} from '../ui.js';

const container = document.getElementById('tickets-container');
const waitlistSection = document.getElementById('waitlist-section');
const waitlistContainer = document.getElementById('waitlist-container');
const errorAlert = document.getElementById('tickets-error');
const statusAlert = document.getElementById('tickets-status');

const activeTimers = [];

function clearAllTimers() {
  while (activeTimers.length > 0) {
    clearInterval(activeTimers.pop());
  }
}

function showError(msg) {
  errorAlert.textContent = msg;
  errorAlert.style.display = 'flex';
}

function showStatus(msg) {
  statusAlert.textContent = msg;
  statusAlert.style.display = 'flex';
}

function clearAlerts() {
  errorAlert.style.display = 'none';
  errorAlert.textContent = '';
  statusAlert.style.display = 'none';
  statusAlert.textContent = '';
}

function renderStatusBadge(status) {
  if (status === 'paid' || status === 'checked_in' || status === 'accepted') {
    return el('span', { className: 'badge badge-available' }, status.toUpperCase());
  }
  if (status === 'pending' || status === 'offered' || status === 'waiting') {
    const label = status === 'pending' ? 'PENDING PAYMENT' : status.toUpperCase();
    return el('span', { className: 'badge badge-warning' }, label);
  }
  return el('span', { className: 'badge badge-soldout' }, status.toUpperCase());
}

function bindLiveCountdown(timerEl, expiresAtIso, onExpire = null) {
  let expiredTriggered = false;
  const tick = () => {
    const rem = secondsRemainingUntil(expiresAtIso);
    timerEl.textContent = formatCountdown(rem);
    if (rem <= 0 && !expiredTriggered) {
      expiredTriggered = true;
      if (typeof onExpire === 'function') {
        onExpire();
      }
    }
  };
  tick();
  const id = setInterval(tick, 1000);
  activeTimers.push(id);
}

function renderBookingCard(booking) {
  const card = el('article', { className: 'ticket-card', id: `booking-${booking.reference}` });

  const header = el(
    'div',
    { className: 'event-card-header' },
    el(
      'div',
      {},
      el('h3', { className: 'event-title' }, booking.eventTitle || 'Event'),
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
      el('p', { className: 'meta-item', style: 'margin-top: 0.75rem;' }, el('strong', {}, 'Transaction ID: '), booking.transactionId)
    );
  }

  if (booking.status === 'paid' && booking.qrPayload) {
    const qrInputId = `qr-token-${booking.reference}`;
    const qrInput = el('input', {
      type: 'text',
      id: qrInputId,
      className: 'form-input',
      value: booking.qrPayload,
      readOnly: true,
      style: 'font-family: monospace; font-size: 0.82rem;',
    });

    const copyBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(booking.qrPayload);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy QR Code'; }, 1500);
        } catch {
          qrInput.select();
        }
      },
    }, 'Copy QR Code');

    card.appendChild(
      el(
        'div',
        { className: 'subpanel', style: 'display: flex; flex-wrap: wrap; gap: 1rem; align-items: center;' },
        renderQrMatrixSvg(booking.qrPayload, 112),
        el(
          'div',
          { style: 'flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 0.5rem;' },
          el('strong', {}, 'Digital Door Pass (Signed QR)'),
          el('label', { htmlFor: qrInputId, className: 'meta-item' }, 'QR Token Payload'),
          qrInput,
          el('div', { className: 'action-row' }, copyBtn)
        )
      )
    );
  }

  if (booking.status === 'checked_in') {
    card.appendChild(
      el(
        'p',
        { className: 'meta-item', style: 'margin-top: 0.75rem;' },
        el('strong', {}, 'Checked In At: '),
        booking.checkedInAt ? formatDate(booking.checkedInAt) : 'Admitted'
      )
    );
  }

  if (booking.status === 'refunded' || (booking.status === 'cancelled' && booking.refundCents !== null && booking.refundCents !== undefined)) {
    card.appendChild(
      el(
        'p',
        { className: 'meta-item', style: 'margin-top: 0.75rem;' },
        el('strong', {}, 'Refunded Amount: '),
        formatMoney(booking.refundCents ?? 0),
        booking.refundId ? ` (Refund ID: ${booking.refundId})` : ''
      )
    );
  }

  if (booking.status === 'pending') {
    const inlineError = el('div', {
      className: 'alert alert-danger',
      style: 'display: none; margin-top: 0.75rem;',
      role: 'alert',
    });

    const holdTimerSpan = el('span', { className: 'countdown-timer', 'aria-live': 'off' }, '--:--');
    if (booking.expiresAt) {
      card.appendChild(
        el(
          'div',
          { className: 'countdown-banner', style: 'margin-top: 0.85rem; margin-bottom: 0;' },
          el('span', { className: 'countdown-title' }, 'Hold expires in:'),
          holdTimerSpan
        )
      );
      bindLiveCountdown(holdTimerSpan, booking.expiresAt);
    }

    const declineCheckboxId = `decline-${booking.reference}`;
    const declineToggle = el('input', { type: 'checkbox', id: declineCheckboxId });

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
          await loadAll();
        } catch (err) {
          inlineError.textContent = `Payment failed: ${err.message}`;
          inlineError.style.display = 'flex';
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
          await loadAll();
        } catch (err) {
          inlineError.textContent = `Could not cancel: ${err.message}`;
          inlineError.style.display = 'flex';
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel Hold';
        }
      },
    }, 'Cancel Hold');

    card.appendChild(inlineError);
    card.appendChild(
      el(
        'div',
        { className: 'ticket-actions' },
        el('label', { htmlFor: declineCheckboxId, className: 'inline-checkbox-label' }, declineToggle, ' Simulate declined card'),
        el('div', { className: 'action-row' }, payBtn, cancelBtn)
      )
    );
  }

  // Build 8 S09: Paid booking cancel shows refund preview BEFORE confirmation
  if (booking.status === 'paid') {
    const inlineError = el('div', {
      className: 'alert alert-danger',
      style: 'display: none; margin-top: 0.75rem;',
      role: 'alert',
    });
    const previewContainer = el('div', { style: 'display: none;' });

    const requestCancelBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger btn-sm',
      onclick: async () => {
        inlineError.style.display = 'none';
        requestCancelBtn.disabled = true;
        requestCancelBtn.textContent = 'Checking refund policy...';
        try {
          const preview = await getRefundPreview(booking.reference);
          previewContainer.textContent = '';

          const confirmBtn = el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            onclick: async () => {
              confirmBtn.disabled = true;
              confirmBtn.textContent = 'Cancelling & Refunding...';
              try {
                const cancelled = await cancelBooking(booking.reference);
                const msg = cancelled.refundCents > 0
                  ? `Booking ${booking.reference} cancelled. Refunded ${formatMoney(cancelled.refundCents)} (${cancelled.refundPercent}%).`
                  : `Booking ${booking.reference} cancelled (0% refund per policy). Seats released.`;
                showStatus(msg);
                await loadAll();
              } catch (err) {
                inlineError.textContent = err.message || 'Cancellation failed';
                inlineError.style.display = 'flex';
                confirmBtn.disabled = false;
                confirmBtn.textContent = 'Confirm Cancellation';
              }
            },
          }, 'Confirm Cancellation');

          const keepBtn = el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            onclick: () => {
              previewContainer.style.display = 'none';
            },
          }, 'Keep Tickets');

          previewContainer.className = 'refund-preview-box';
          previewContainer.appendChild(
            el(
              'p',
              {},
              el('strong', {}, 'Refund Policy Preview: '),
              `You will receive ${formatMoney(preview.refundCents)} (${preview.refundPercent}% of ${formatMoney(preview.amountCents)}) and your ${booking.quantity} seat(s) will be released.`
            )
          );
          previewContainer.appendChild(el('div', { className: 'action-row' }, confirmBtn, keepBtn));
          previewContainer.style.display = 'flex';
        } catch (err) {
          inlineError.textContent = err.message || 'Cannot preview refund';
          inlineError.style.display = 'flex';
        } finally {
          requestCancelBtn.disabled = false;
          requestCancelBtn.textContent = 'Cancel & Request Refund';
        }
      },
    }, 'Cancel & Request Refund');

    card.appendChild(inlineError);
    card.appendChild(previewContainer);
    card.appendChild(el('div', { className: 'ticket-actions' }, el('span', { className: 'meta-item' }, 'Refund depends on time to event start.'), requestCancelBtn));
  }

  return card;
}

function renderWaitlistCard(entry) {
  const card = el('article', { className: 'ticket-card', id: `waitlist-${entry.id}` });

  const header = el(
    'div',
    { className: 'event-card-header' },
    el(
      'div',
      {},
      el('h3', { className: 'event-title' }, entry.eventTitle || 'Event'),
      el('p', { className: 'meta-item' }, `${entry.tierName || entry.tierId} • ${entry.quantity} ticket(s)`)
    ),
    renderStatusBadge(entry.status)
  );

  card.appendChild(header);

  const inlineError = el('div', {
    className: 'alert alert-danger',
    style: 'display: none; margin-top: 0.75rem;',
    role: 'alert',
  });

  if (entry.status === 'waiting') {
    card.appendChild(
      el('p', { className: 'meta-item' }, el('strong', {}, 'Queue Position: '), `#${entry.position ?? '-'}`)
    );
    const leaveBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      onclick: async () => {
        leaveBtn.disabled = true;
        leaveBtn.textContent = 'Leaving...';
        try {
          await cancelWaitlistEntry(entry.id);
          showStatus('Removed from waitlist.');
          await loadAll();
        } catch (err) {
          inlineError.textContent = err.message;
          inlineError.style.display = 'flex';
          leaveBtn.disabled = false;
          leaveBtn.textContent = 'Leave Waitlist';
        }
      },
    }, 'Leave Waitlist');

    card.appendChild(inlineError);
    card.appendChild(el('div', { className: 'ticket-actions' }, el('span', { className: 'meta-item' }, 'We will notify you here if seats open up.'), leaveBtn));
  } else if (entry.status === 'offered') {
    const offerTimerSpan = el('span', { className: 'countdown-timer', 'aria-live': 'off' }, '--:--');
    const acceptBtn = el('button', {
      type: 'button',
      className: 'btn btn-accent btn-sm',
      onclick: async () => {
        inlineError.style.display = 'none';
        acceptBtn.disabled = true;
        acceptBtn.textContent = 'Claiming seats...';
        try {
          const res = await acceptWaitlistOffer(entry.id);
          showStatus(`Offer accepted! Complete payment for booking ${res.booking.reference} below.`);
          await loadAll();
        } catch (err) {
          inlineError.textContent = err.message || 'Could not accept offer';
          inlineError.style.display = 'flex';
          acceptBtn.disabled = false;
          acceptBtn.textContent = 'Accept Offer & Claim Seats';
        }
      },
    }, 'Accept Offer & Claim Seats');

    const declineBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger btn-sm',
      onclick: async () => {
        declineBtn.disabled = true;
        declineBtn.textContent = 'Declining...';
        try {
          await cancelWaitlistEntry(entry.id);
          showStatus('Offer declined; seats passed to the next person in line.');
          await loadAll();
        } catch (err) {
          inlineError.textContent = err.message;
          inlineError.style.display = 'flex';
          declineBtn.disabled = false;
          declineBtn.textContent = 'Decline';
        }
      },
    }, 'Decline');

    card.appendChild(
      el(
        'div',
        { className: 'countdown-banner', style: 'margin-top: 0.75rem; margin-bottom: 0;' },
        el('span', { className: 'countdown-title' }, 'Seat offer available! Expires in:'),
        offerTimerSpan
      )
    );

    if (entry.offerExpiresAt) {
      bindLiveCountdown(offerTimerSpan, entry.offerExpiresAt, () => {
        acceptBtn.disabled = true;
      });
    }

    card.appendChild(inlineError);
    card.appendChild(el('div', { className: 'ticket-actions' }, el('span', { className: 'meta-item' }, 'Seats are held exclusively for you until timer expires.'), el('div', { className: 'action-row' }, acceptBtn, declineBtn)));
  } else if (entry.status === 'accepted' && entry.bookingReference) {
    card.appendChild(
      el('p', { className: 'meta-item' }, el('strong', {}, 'Claimed Booking Ref: '), entry.bookingReference)
    );
  }

  return card;
}

async function loadAll() {
  clearAllTimers();
  container.textContent = '';
  container.appendChild(el('div', { className: 'empty-state' }, el('p', {}, 'Loading your bookings...')));

  try {
    const [bookings, waitlist] = await Promise.all([listMyBookings(), listMyWaitlist()]);
    container.textContent = '';

    if (bookings.length === 0) {
      container.appendChild(
        el(
          'div',
          { className: 'empty-state' },
          el('h3', {}, 'No bookings yet'),
          el('p', {}, 'Browse upcoming events on Tixora to reserve your first ticket.'),
          el('a', { href: 'index.html', className: 'btn btn-primary' }, 'Explore Events')
        )
      );
    } else {
      for (const booking of bookings) {
        container.appendChild(renderBookingCard(booking));
      }
    }

    waitlistContainer.textContent = '';
    if (waitlist.length > 0) {
      waitlistSection.style.display = 'block';
      for (const entry of waitlist) {
        waitlistContainer.appendChild(renderWaitlistCard(entry));
      }
    } else {
      waitlistSection.style.display = 'none';
    }
  } catch (err) {
    container.textContent = '';
    if (err.code === 'UNAUTHENTICATED') {
      container.appendChild(
        el(
          'div',
          { className: 'empty-state' },
          el('h3', {}, 'Sign in to view your tickets'),
          el('p', {}, 'Your bookings and waitlist entries are private.'),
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
    waitlistSection.style.display = 'none';
    container.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Sign in to view your tickets'),
        el('p', {}, 'Your bookings are private. Log in to view, pay, cancel, or claim waitlist offers.'),
        el('a', { href: 'login.html?redirect=tickets.html', className: 'btn btn-primary' }, 'Log In')
      )
    );
    return;
  }

  if (user.role === 'staff') {
    container.textContent = '';
    waitlistSection.style.display = 'none';
    container.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', {}, 'Attendee feature'),
        el('p', {}, 'Staff accounts are restricted to door check-in and do not hold attendee bookings.')
      )
    );
    return;
  }

  await loadAll();
}

init();
