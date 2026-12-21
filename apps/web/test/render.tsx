import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { Providers } from '../src/app/providers';
import { appRoutes } from '../src/app/routes';

export function testQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

/** The whole app at `path`, on a memory router. */
export function renderApp(path: string) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  const client = testQueryClient();
  const view = render(
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { ...view, router, client };
}

/** One component with the app providers. */
export function renderWithProviders(ui: ReactElement) {
  const client = testQueryClient();
  return { ...render(<Providers client={client}>{ui}</Providers>), client };
}
