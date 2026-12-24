import type { TourStep } from '@/shared/tour';

const welcome: TourStep = {
  title: 'This is the editor',
  body: 'Draw your architecture on the canvas. Every change is computed instantly and saved automatically.',
};
const verdict: TourStep = {
  target: 'verdict',
  title: 'The verdict',
  body: 'Whether the design meets the traffic, budget and latency targets. The row below raises the traffic and shows what breaks first.',
};
const results: TourStep = {
  target: 'results',
  title: 'Results',
  body: 'Each cost line with its price source, the slowest request path and any issues to fix.',
};

export const EDITOR_TOUR: TourStep[] = [
  welcome,
  {
    target: 'palette',
    title: 'Components',
    body: 'Drag a component onto the canvas, or focus it and press Enter. Search with /.',
  },
  {
    target: 'canvas',
    title: 'The canvas',
    body: 'Connect components by dragging from one edge handle to another. Each one shows its health, load and monthly cost.',
  },
  {
    target: 'workload',
    title: 'Workload and targets',
    body: 'Set traffic, read share, budget and the latency target. Results update as you type.',
  },
  verdict,
  {
    target: 'inspector',
    title: 'Inspector',
    body: 'Select a component or connection to change its tier, replicas and settings.',
  },
  results,
  {
    target: 'save-status',
    title: 'Saved for you',
    body: 'Edits save two seconds after you stop. Version history lets you restore any earlier design.',
  },
  {
    target: 'share',
    title: 'Share',
    body: 'Everyone in this workspace can open the project. Owners and admins create invitation links for new teammates.',
  },
];

export const VIEWER_TOUR: TourStep[] = [
  {
    title: 'You can view this design',
    body: 'You are a viewer in this workspace: explore the design and every result, but changes are off.',
  },
  {
    target: 'canvas',
    title: 'The canvas',
    body: 'Select a component or connection to see its details in the inspector.',
  },
  verdict,
  results,
  {
    target: 'share',
    title: 'People with access',
    body: 'See who else in the workspace can open this project.',
  },
];
