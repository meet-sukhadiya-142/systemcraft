import type { AppRoute } from '@/shared/route';
import { routes as status } from '@/features/status';

// Composition root (PLT-08): each feature exports its routes from features/<name>/index.ts(x), and this
// file adds them with one line per feature. Module 04 replaces the matcher in App.tsx with the router it
// picks; the list stays the contract.
export type { AppRoute };

export const routes: AppRoute[] = [...status];
