import type { Page } from '@playwright/test';
import { expect, openCheckoutSample, signUp, test } from './journey';

/** Creates a link from the form on screen (workspace settings, or Share in a project) and returns its path. */
async function createLink(page: Page) {
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByLabel(/Send this link to your teammate/).inputValue();
  return new URL(link).pathname;
}

/** Opens the link as someone without an account and signs up through it. */
async function joinThrough(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('First name').fill('Grace');
  await page.getByLabel('Last name').fill('Tester');
  await page.getByLabel('Work email').fill(`invited-${Date.now()}@example.com`);
  await page.locator('#signup-password').fill('a long test password');
  await page.getByRole('button', { name: 'Create account' }).click();
}

// Signing up uses the link, so going back to it would say "This invitation is not valid" (IAM-07).
test('IAM-07 · signing up through an invitation opens the workspace', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/settings/workspace');
  const link = await createLink(page);

  const teammate = await (await browser.newContext()).newPage();
  await joinThrough(teammate, link);
  await expect(teammate.getByRole('button', { name: 'Skip tour' })).toBeVisible();
  await expect(teammate).toHaveURL('/');
  await expect(
    teammate.getByRole('button', { name: "Workspace Journey's workspace, your role Editor" }),
  ).toBeVisible();
  await teammate.context().close();
});

test('IAM-07 · signing up through a project invitation opens that project', async ({
  page,
  browser,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  await page.getByRole('button', { name: 'Share' }).click();
  const link = await createLink(page);

  const teammate = await (await browser.newContext()).newPage();
  await joinThrough(teammate, link);
  await expect(teammate.getByRole('region', { name: 'Verdict' })).toContainText('Infeasible');
  await expect(teammate).toHaveURL(page.url());
  await teammate.context().close();
});
