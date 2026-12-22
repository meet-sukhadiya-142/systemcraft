import type { ReactNode } from 'react';

// The route contract between features and the composition root in app/routes.tsx.
export type AppRoute = { path: string; element: ReactNode };
