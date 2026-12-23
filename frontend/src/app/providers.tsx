import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Toaster, toast } from 'sonner';
import { isApiError, setOnUnauthenticated } from '@/shared/api/client';
import { keys } from '@/shared/api/queries';
import { useTheme } from '@/shared/theme';
import { TooltipProvider } from '@/shared/ui';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Client errors are answers, not blips: only retry network and server failures.
      retry: (count, error) =>
        count < 2 && !(isApiError(error) && error.status >= 400 && error.status < 500),
      refetchOnWindowFocus: false,
    },
  },
});

// A session that ends mid-work sends the user to sign in; the editor keeps any unsaved draft in memory
// and saves it once they are back.
setOnUnauthenticated(() => {
  if (queryClient.getQueryData(keys.me) === null) return;
  queryClient.setQueryData(keys.me, null);
  toast.warning('Your session ended. Sign in again; unsaved edits are kept.', {
    id: 'session-ended',
  });
});

export function Providers({ children }: { children: ReactNode }) {
  const theme = useTheme((s) => s.theme);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {children}
        <Toaster
          theme={theme}
          position="bottom-right"
          closeButton
          // Clear of the editor's results dock and status bar.
          offset={{ bottom: 84 }}
          mobileOffset={{ bottom: 84 }}
          toastOptions={{
            classNames: {
              toast: '!bg-surface !border-line !text-text !shadow-panel !rounded-xl !pr-9',
              description: '!text-muted',
              actionButton: '!bg-accent !text-accent-ink',
              closeButton:
                '!top-1/2 !right-2 !left-auto !-translate-y-1/2 !transform-none !border-0 !bg-transparent !text-muted hover:!text-text',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
