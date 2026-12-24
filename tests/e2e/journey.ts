import { expect, type Page, test as base } from '@playwright/test';

/** Every journey fails on a console error or an uncaught exception, CSP violations included. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      // The session probe before sign-in answers 401 by design.
      if (message.type() === 'error' && !message.text().includes('401')) {
        problems.push(message.text());
      }
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});
export { expect };

/** Signs up a new account; each journey gets its own workspace. */
export async function signUp(page: Page) {
  await page.goto('/signup');
  await page.getByLabel('First name').fill('Journey');
  await page.getByLabel('Last name').fill('Tester');
  await page.getByLabel('Work email').fill(`journey-${Date.now()}@example.com`);
  await page.locator('#signup-password').fill('a long test password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  await page.getByRole('button', { name: 'Skip tour' }).click();
}

/** Creates the I1 sample ("Checkout API") and waits for the first verified result. */
export async function openCheckoutSample(page: Page) {
  await page.getByRole('button', { name: /Load the checkout sample/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/p\/prj_/);
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await expect(page.getByRole('region', { name: 'Verdict' })).toContainText('Infeasible');
}
