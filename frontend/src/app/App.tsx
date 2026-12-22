import { routes } from './routes';

/** Renders the route whose path equals the current location; unknown paths fall back to `/`. */
export function App() {
  const path = window.location.pathname;
  const route = routes.find((r) => r.path === path) ?? routes.find((r) => r.path === '/');
  return <>{route?.element}</>;
}
