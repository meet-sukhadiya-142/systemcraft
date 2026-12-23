import type { AppRoute } from '@/shared/route';
import { StatusPage } from './StatusPage';

export const routes: AppRoute[] = [{ path: '/status', element: <StatusPage />, public: true }];
