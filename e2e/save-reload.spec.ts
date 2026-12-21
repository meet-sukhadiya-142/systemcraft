import { expect, test } from '@playwright/test';
import {
  SIMULATED_AI_TEXT,
  connect,
  dragToCanvas,
  edgeIds,
  edges,
  logIn,
  newBlankProject,
  nodeIds,
  nodes,
  waitForSaved,
} from './support';

// DAILY-PLAN Day 1 definition of done: log in → open a blank project → drag API gateway, load balancer, compute,
// relational DB → connect them → save → reload and see the same graph → the "Simulated AI" banner is visible.

test('Day 1 definition of done: save, reload and see the same graph', async ({ page }) => {
  await logIn(page);
  await newBlankProject(page, 'E2E save and reload');
  // Two rows, so every node stays inside the canvas between the palette and the inspector.
  await dragToCanvas(page, 'apiGateway.http', 60, 80);
  await dragToCanvas(page, 'loadBalancer.alb', 420, 80);
  await dragToCanvas(page, 'compute.fargate', 60, 320);
  await dragToCanvas(page, 'rdbms.postgres', 420, 320);
  await connect(page, 'gw', 'lb');
  await connect(page, 'lb', 'app');
  await connect(page, 'app', 'db');

  // Autosave after 2 s idle (an explicit Save would race it); the badge leaves "Unsaved changes" once acknowledged.
  await waitForSaved(page);
  await page.reload();

  await expect(nodes(page)).toHaveCount(4);
  await expect(edges(page)).toHaveCount(3);
  expect(await nodeIds(page)).toEqual(['app', 'db', 'gw', 'lb']);
  expect(await edgeIds(page)).toEqual(['app__db', 'gw__lb', 'lb__app']);
  await expect(page.getByText(SIMULATED_AI_TEXT)).toBeVisible();
});
