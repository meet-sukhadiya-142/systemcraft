import type { Page } from '@playwright/test';
import { expect, openCheckoutSample, test } from './journey';

// Editor fixes that only a browser shows: native input limits and leaving with a failed save.

/** A new account of its own; `E2E_EMAIL_PREFIX` names it when the journey runs against a shared server. */
async function signUp(page: Page) {
  await page.goto('/signup');
  await page.getByLabel('First name').fill('Editor');
  await page.getByLabel('Last name').fill('Tester');
  const prefix = process.env['E2E_EMAIL_PREFIX'] ?? 'journey-editor';
  await page.getByLabel('Work email').fill(`${prefix}-${Date.now()}@example.com`);
  await page.locator('#signup-password').fill('a long test password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  await page.getByRole('button', { name: 'Skip tour' }).click();
}

/** Saves of new versions fail as if the network were down, until `restore` is called. */
async function failSaves(page: Page) {
  const pattern = '**/api/projects/*/versions';
  await page.route(pattern, (route) =>
    route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue(),
  );
  return () => page.unroute(pattern);
}

/** Edits the workload and waits until the save has failed. */
async function editAndFailToSave(page: Page, rps: string) {
  const traffic = page.getByRole('textbox', { name: 'Traffic' });
  await traffic.fill(rps);
  await traffic.press('Enter');
  await expect(page.getByRole('button', { name: /^Save status: Not saved/ }).first()).toBeVisible({
    timeout: 15_000,
  });
}

test('EDT-07: a new project name takes 60 emoji characters, as the counter counts', async ({
  page,
}) => {
  await signUp(page);
  await page.getByRole('button', { name: /New blank project/ }).click();
  const name = page.getByRole('dialog').getByLabel('Project name');
  await name.pressSequentially('😀'.repeat(65));
  await expect(page.getByRole('dialog').getByText('60/60')).toBeVisible();
  expect([...(await name.inputValue())]).toHaveLength(60);
});

test('EDT-08: leaving while the save fails asks first; stay, retry or leave without it', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  const editor = page.url();
  const restore = await failSaves(page);
  // The aborted saves log network errors in the console; this journey expects them.
  page.removeAllListeners('console');

  await editAndFailToSave(page, '1500');
  await page.getByRole('link', { name: 'Back to all projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your changes are not saved' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(dialog).toBeHidden();
  expect(page.url()).toBe(editor);

  // Once the server is reachable again, "Try again" saves and then leaves.
  await page.getByRole('link', { name: 'Back to all projects' }).click();
  await expect(dialog).toBeVisible();
  await restore();
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL('/');

  // And "Leave without saving" leaves at once.
  await page.goto(editor);
  await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
  await failSaves(page);
  await editAndFailToSave(page, '1700');
  await page.getByRole('link', { name: 'Back to all projects' }).click();
  await dialog.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page).toHaveURL('/');
});
