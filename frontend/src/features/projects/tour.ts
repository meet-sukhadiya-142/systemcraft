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
    target: 'mine-projects',
    title: 'Your projects',
    body: 'Everything you own, most recently edited first. Open one to carry on where you left off.',
  },
  {
    target: 'shared-projects',
    title: 'Shared with you',
    body: 'Projects teammates share with you appear here, marked "Can edit" or "View only".',
  },
  {
    target: 'user-menu',
    title: 'Your account',
    body: 'Switch theme, take this tour again or sign out from here.',
  },
];
