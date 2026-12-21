import { expect, test } from '@playwright/test';
import {
  connect,
  dragToCanvas,
  edgeIds,
  edges,
  logIn,
  newBlankProject,
  nodeIds,
  nodes,
} from './support';

// E2-D1-03 acceptance (DEV-2 §4): drag four components, connect them, delete one; node count, edges and slug edge
// IDs are correct; undo restores.

test('E2-D1-03: drag, connect and delete with slug edge IDs, then undo', async ({ page }) => {
  await logIn(page);
  await newBlankProject(page, 'E2E canvas');

  // Two rows, so every node stays inside the canvas between the palette and the inspector.
  await dragToCanvas(page, 'apiGateway.http', 60, 80);
  await dragToCanvas(page, 'loadBalancer.alb', 420, 80);
  await dragToCanvas(page, 'compute.fargate', 60, 320);
  await dragToCanvas(page, 'rdbms.postgres', 420, 320);
  await expect(nodes(page)).toHaveCount(4);
  expect(await nodeIds(page)).toEqual(['app', 'db', 'gw', 'lb']);

  await connect(page, 'gw', 'lb');
  await connect(page, 'lb', 'app');
  await connect(page, 'app', 'db');
  await expect(edges(page)).toHaveCount(3);
  expect(await edgeIds(page)).toEqual(['app__db', 'gw__lb', 'lb__app']);

  await page.getByTestId('rf__node-lb').click();
  await page.keyboard.press('Delete');
  await expect(nodes(page)).toHaveCount(3);
  expect(await nodeIds(page)).toEqual(['app', 'db', 'gw']);
  await expect(edges(page)).toHaveCount(1);
  expect(await edgeIds(page)).toEqual(['app__db']);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(nodes(page)).toHaveCount(4);
  await expect(edges(page)).toHaveCount(3);
  expect(await nodeIds(page)).toEqual(['app', 'db', 'gw', 'lb']);
  expect(await edgeIds(page)).toEqual(['app__db', 'gw__lb', 'lb__app']);
});
