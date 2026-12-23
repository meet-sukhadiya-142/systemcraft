import type { ReactNode } from 'react';

// The route contract between features and the composition root in app/routes.tsx. Routes need a session
// unless they are marked public.
export type AppRoute = { path: string; element: ReactNode; public?: boolean };
