import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SheetResizeHandle, useSheetWidth } from './sheet-resize';

// The resizable Assistant and AI runs sheets: keyboard resizing, the remembered width and the window fit.

const KEY = 'test.sheet.width';

function Sheet() {
  const sheet = useSheetWidth(KEY, { label: 'Resize the sheet' });
  return (
    <div data-testid="sheet" data-width={sheet.width}>
      <SheetResizeHandle {...sheet.handleProps} />
    </div>
  );
}

const width = () => Number(screen.getByTestId('sheet').dataset['width']);

function setWindowWidth(px: number) {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: px });
    window.dispatchEvent(new Event('resize'));
  });
}

beforeEach(() => {
  localStorage.clear();
  setWindowWidth(1440);
});
afterEach(cleanup);

describe('a resizable side sheet', () => {
  it('starts at 440 px and resizes with the arrow keys, Home and End', async () => {
    render(<Sheet />);
    expect(width()).toBe(440);
    const handle = screen.getByRole('separator', { name: 'Resize the sheet' });
    handle.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(width()).toBe(488);
    await userEvent.keyboard('{ArrowRight}');
    expect(width()).toBe(464);
    await userEvent.keyboard('{Home}');
    expect(width()).toBe(360);
    await userEvent.keyboard('{End}');
    expect(width()).toBe(960);
    expect(handle).toHaveAttribute('aria-valuenow', '960');
  });

  it('remembers the chosen width and double-click resets it', async () => {
    const { unmount } = render(<Sheet />);
    screen.getByRole('separator').focus();
    await userEvent.keyboard('{ArrowLeft}');
    unmount();
    render(<Sheet />);
    expect(width()).toBe(464);
    await userEvent.dblClick(screen.getByRole('separator'));
    expect(width()).toBe(440);
    expect(localStorage.getItem(KEY)).toBe('440');
  });

  it('fits a narrow window and grows back to the chosen width when the window widens', async () => {
    render(<Sheet />);
    screen.getByRole('separator').focus();
    await userEvent.keyboard('{End}');
    setWindowWidth(600);
    expect(width()).toBe(552);
    setWindowWidth(1440);
    expect(width()).toBe(960);
  });
});
