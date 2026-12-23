import { routes as auth } from '@/features/auth';
import { routes as editor } from '@/features/editor';
import { routes as identity } from '@/features/identity';
import { routes as projects } from '@/features/projects';
import { routes as results } from '@/features/results';
import { routes as status } from '@/features/status';
import type { AppRoute } from '@/shared/route';

// Composition root (PLT-08): each feature exports its routes from features/<name>/index.ts(x), and this
// file adds them with one line per feature.
export type { AppRoute };

export const routes: AppRoute[] = [
  ...auth,
  ...identity,
  ...projects,
  ...editor,
  ...results,
  ...status,
];
