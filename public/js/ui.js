// DOM helper utilities, currency formatters, and UI helpers.
// Uses textContent exclusively to guarantee security against XSS.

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
