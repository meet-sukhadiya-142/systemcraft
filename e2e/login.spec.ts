import { expect, test } from '@playwright/test';
import { SIMULATED_AI_TEXT, accessCode, logIn } from './support';

// E2-D1-01 acceptance (DEV-2 §4): login with the team code reaches the start screen; the banner is visible.

test('E2-D1-01: a visitor without a session lands on /login, with the Simulated AI banner', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login\?next=%2F$/);
  await expect(page.getByText(SIMULATED_AI_TEXT)).toBeVisible();
});

test('E2-D1-01: a wrong code shows the server message', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Access code').fill(`${accessCode()}-wrong`);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toHaveText('The access code is not valid');
});

test('E2-D1-01: login with the team code reaches the start screen and keeps the banner and versions', async ({
  page,
}) => {
  await logIn(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(SIMULATED_AI_TEXT)).toBeVisible();
  const footer = page.getByRole('contentinfo', { name: 'Build and versions' });
  await expect(footer).toContainText('env local');
  await expect(footer).toContainText('engine ');
});
