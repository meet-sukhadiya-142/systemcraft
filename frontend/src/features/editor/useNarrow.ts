import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 1023px)';

/** True below the `lg` breakpoint, where the side panels become drawers (one open at a time). */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(QUERY);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
