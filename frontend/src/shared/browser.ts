// Browser features that only exist on a "secure context" (HTTPS or localhost) have a fallback here, because the
// VM serves the app over plain HTTP at an IP address (D-45): there `crypto.randomUUID` and `navigator.clipboard`
// are missing. Code elsewhere uses these helpers, never the raw APIs (lint rule `no-restricted-properties`).

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * An RFC 4122 version 4 UUID. Uses `crypto.randomUUID` where the page is a secure context, else the same
 * randomness from `crypto.getRandomValues`, which every browser offers on any page.
 */
export function randomUuid(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10xx
  const h = hex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Copies text to the clipboard. Uses the async Clipboard API on a secure context; on plain HTTP it falls back to
 * a hidden text area and `document.execCommand('copy')`, which browsers still allow from a click. Resolves false
 * when neither works, so the caller can show the text to copy by hand.
 */
export async function copyText(text: string): Promise<boolean> {
  // eslint-disable-next-line no-restricted-properties -- the one sanctioned use, guarded
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clipboard && globalThis.isSecureContext !== false) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Permission refused: try the fallback below.
    }
  }
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  const active = document.activeElement as HTMLElement | null;
  area.focus();
  area.select();
  area.setSelectionRange(0, text.length);
  let copied: boolean;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  active?.focus?.();
  return copied;
}
