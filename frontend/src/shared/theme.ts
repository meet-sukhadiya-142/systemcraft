import { create } from 'zustand';

// K7: dark-first theme with a light toggle; the choice persists per browser.

export type Theme = 'dark' | 'light';
const KEY = 'sc-theme';

const initial = (): Theme => {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // Storage can be blocked; fall back to the default.
  }
  return 'dark';
};

const apply = (theme: Theme) => document.documentElement.setAttribute('data-theme', theme);

export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => {
  const theme = initial();
  apply(theme);
  return {
    theme,
    toggle: () => {
      const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
      apply(next);
      try {
        localStorage.setItem(KEY, next);
      } catch {
        // Ignore: the toggle still works for this tab.
      }
      set({ theme: next });
    },
  };
});
