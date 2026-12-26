import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText, randomUuid } from './browser';

// The VM serves the app over plain HTTP, where crypto.randomUUID and navigator.clipboard are missing (the bug
// "crypto.randomUUID is not a function" on Draft the design). These helpers must work there too.

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('randomUuid on a page that is not a secure context', () => {
  it('builds a valid, unique version 4 UUID from getRandomValues when randomUUID is missing', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    const ids = new Set(Array.from({ length: 500 }, () => randomUuid()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(V4);
  });

  it('uses crypto.randomUUID where the page is a secure context', () => {
    vi.stubGlobal('crypto', { randomUUID: () => '11111111-1111-4111-8111-111111111111' });
    expect(randomUuid()).toBe('11111111-1111-4111-8111-111111111111');
  });
});

describe('copyText', () => {
  it('uses the Clipboard API on a secure context', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.stubGlobal('isSecureContext', true);
    expect(await copyText('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('on plain HTTP (no Clipboard API) copies through a hidden text area and leaves nothing behind', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);
    let selected = '';
    const exec = vi.fn(() => {
      selected = (document.activeElement as HTMLTextAreaElement | null)?.value ?? '';
      return true;
    });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });
    expect(await copyText('http://192.168.1.20:8080/invite/abc')).toBe(true);
    expect(exec).toHaveBeenCalledWith('copy');
    expect(selected).toBe('http://192.168.1.20:8080/invite/abc');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('says false when the browser refuses both, so the caller shows the text to copy by hand', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: async () => Promise.reject(new Error('denied')) },
    });
    vi.stubGlobal('isSecureContext', true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => {
        throw new Error('not supported');
      },
    });
    expect(await copyText('x')).toBe(false);
  });
});
