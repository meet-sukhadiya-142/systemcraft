import type { AppRoute } from '@/shared/route';
import { ProjectsPage } from './ProjectsPage';

export const routes: AppRoute[] = [{ path: '/', element: <ProjectsPage /> }];
