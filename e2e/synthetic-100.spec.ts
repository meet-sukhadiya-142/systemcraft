import { expect, test } from '@playwright/test';
import { collectErrors, logIn, nodes } from './support';

// DAILY-PLAN Day 1 acceptance: the web app renders 100 synthetic nodes without console errors (performance is
// measured on D2). The graph is saved through the API, then opened in the editor.

type Doc = {
  nodes: {
    id: string;
    type: string;
    variant: string;
    label: string;
    tier?: string;
    config: object;
  }[];
  edges: { id: string; source: string; target: string; mode: 'sync' | 'async'; carries: 'auto' }[];
  layout: Record<string, { x: number; y: number }>;
  [key: string]: unknown;
};

test('Day 1: 100 synthetic nodes render without console errors', async ({ page }) => {
  await logIn(page);

  const created = await page.request.post('/api/projects', {
    data: { name: 'E2E 100 nodes', sample: null },
  });
  expect(created.status()).toBe(201);
  const { project } = (await created.json()) as {
    project: { projectId: string; headVersionId: string };
  };
  const head = await page.request.get(`/api/versions/${project.headVersionId}`);
  const { doc } = (await head.json()) as { doc: Doc };
  const catalog = (await (await page.request.get('/api/catalog')).json()) as {
    variants: { id: string; family: string; defaultTier?: string; defaults: object }[];
  };
  const compute = catalog.variants.find((variant) => variant.id === 'compute.fargate');
  expect(compute).toBeDefined();

  const ids = Array.from({ length: 100 }, (_, index) => `n${String(index).padStart(3, '0')}`);
  doc.nodes = ids.map((id) => ({
    id,
    type: compute?.family ?? 'compute',
    variant: 'compute.fargate',
    label: `Synthetic ${id}`,
    ...(compute?.defaultTier === undefined ? {} : { tier: compute.defaultTier }),
    config: compute?.defaults ?? {},
  }));
  // Short slugs, so `${source}__${target}` is exactly what edgeId() returns for them.
  doc.edges = ids.slice(1).map((id, index) => ({
    id: `${ids[index]}__${id}`,
    source: ids[index] ?? '',
    target: id,
    mode: 'sync',
    carries: 'auto',
  }));
  doc.layout = Object.fromEntries(
    ids.map((id, index) => [id, { x: (index % 10) * 280, y: Math.floor(index / 10) * 160 }]),
  );

  const saved = await page.request.post(`/api/projects/${project.projectId}/versions`, {
    data: { parentId: project.headVersionId, clientRev: 1, doc, inputOrigins: {} },
  });
  expect(saved.status()).toBe(201);

  // Collected from here on: before login the session probe's expected 401 is logged by the browser.
  const errors = collectErrors(page);
  await page.goto(`/p/${project.projectId}`);
  await expect(nodes(page)).toHaveCount(100);
  await expect(page.locator('.react-flow__edge')).toHaveCount(99);
  expect(errors).toEqual([]);
});
