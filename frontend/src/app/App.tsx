import { PlatformStatus } from './PlatformStatus';
import { routes } from './routes';

export function App() {
  const route = routes.find((candidate) => candidate.path === window.location.pathname);
  return route === undefined ? <PlatformStatus /> : route.element;
}
