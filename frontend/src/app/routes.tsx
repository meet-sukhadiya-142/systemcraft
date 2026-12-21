import type { ReactNode } from 'react';

// The web composition root (PLT-08): each feature exports its route array from frontend/src/features/<module>/index.ts
// and this file adds exactly one line per feature, for example `...editorRoutes,`. No feature has landed yet, so the
// app shows the platform status page (module 04's EDT-01 builds the real shell and the router choice).

export type AppRoute = { path: string; element: ReactNode };

export const routes: AppRoute[] = [];
