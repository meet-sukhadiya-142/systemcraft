import type { TourStep } from '@/shared/tour';

export const HOME_TOUR: TourStep[] = [
  {
    title: 'Welcome to SystemCraft',
    body: 'Design a cloud architecture and see its health, latency and monthly cost computed as you draw. Here is a quick look around; it takes 30 seconds.',
  },
  {
    target: 'new-project',
    title: 'Start a design',
    body: 'Open an empty canvas. The workload and budget start from sensible defaults you can change.',
  },
  {
    target: 'sample',
    title: 'Or explore a worked example',
    body: 'The checkout API sample is a complete reference design. Your copy is yours to change.',
  },
  {
    target: 'workspace-projects',
    title: 'Your workspace',
    body: 'Every project here belongs to this workspace, so everyone in it can open it. Most recently edited first.',
  },
  {
    target: 'workspace-switcher',
    title: 'Workspaces',
    body: 'Switch between your workspaces, create a new one, or invite teammates from its settings.',
  },
  {
    target: 'user-menu',
    title: 'Your account',
    body: 'Switch theme, take this tour again or sign out from here.',
  },
];
