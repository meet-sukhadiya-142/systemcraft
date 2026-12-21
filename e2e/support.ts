import { expect, type Locator, type Page } from '@playwright/test';

// Shared steps of the judge path (DEV-2 §8 E2E-D5P-01 grows from these). The access code comes from the environment
// (CI generates one; locally the root .env), never from the repository.

export const SIMULATED_AI_TEXT =
  'Simulated AI — responses are synthetic and are not evidence of model quality';

export function accessCode(): string {
  const code = process.env.APP_ACCESS_CODE;
  if (code === undefined || code === '') {
    throw new Error('APP_ACCESS_CODE must be set (CI generates it; locally put it in .env)');
  }
  return code;
}

export async function logIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Access code').fill(accessCode());
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
}

/** Creates a blank project from the start screen and waits for the editor. */
export async function newBlankProject(page: Page, name: string): Promise<string> {
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Create blank project' }).click();
  await page.waitForURL(/\/p\/prj_[a-z2-7]{16}$/);
  await expect(page.getByTestId('canvas')).toBeVisible();
  await expect(page.getByTestId('palette-item-apiGateway.http')).toBeVisible();
  return new URL(page.url()).pathname.split('/').at(-1) ?? '';
}

export const nodes = (page: Page): Locator => page.locator('.react-flow__node');
export const edges = (page: Page): Locator => page.locator('.react-flow__edge');

export async function nodeIds(page: Page): Promise<string[]> {
  return (
    await nodes(page).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-id') ?? ''),
    )
  ).sort();
}

export async function edgeIds(page: Page): Promise<string[]> {
  return (
    await edges(page).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-id') ?? ''),
    )
  ).sort();
}

/** HTML5 drag from the palette to a point on the canvas. */
export async function dragToCanvas(
  page: Page,
  variantId: string,
  x: number,
  y: number,
): Promise<void> {
  await page.getByTestId(`palette-item-${variantId}`).dragTo(page.getByTestId('canvas'), {
    targetPosition: { x, y },
  });
}

/** Drags from the source handle of one node to the target handle of another. */
export async function connect(page: Page, source: string, target: string): Promise<void> {
  await page
    .locator(`.react-flow__handle.source[data-nodeid="${source}"]`)
    .dragTo(page.locator(`.react-flow__handle.target[data-nodeid="${target}"]`));
  await expect(page.getByTestId(`rf__edge-${source}__${target}`)).toBeAttached();
}

/** Console errors and uncaught exceptions, for the "renders without console errors" checks. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Waits until the last save is acknowledged: the badge has left "Unsaved changes" and "Saving…". */
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-badge')).toHaveAttribute(
    'data-badge',
    /^(invalid|unverified|verified)$/,
    {
      timeout: 15_000,
    },
  );
}
