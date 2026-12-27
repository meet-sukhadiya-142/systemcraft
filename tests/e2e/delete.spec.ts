import { expect, openCheckoutSample, signUp, test } from './journey';

test('B-DEL-05: delete a project from the editor with its name, then undo it', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  const projectUrl = page.url();

  await page.getByRole('button', { name: 'Project menu' }).click();
  await page.getByRole('menuitem', { name: 'Delete project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this project?' });
  const confirm = dialog.getByRole('button', { name: 'Delete project' });

  // The name must be typed in full before the button works.
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/Type .* to confirm/).fill('Checkout API');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/Type .* to confirm/).fill('Checkout API (sample)');
  await confirm.click();

  // Back on the home page, the project is gone from the list, with an Undo message.
  await expect(page).toHaveURL('/');
  await expect(page.getByText('No projects yet')).toBeVisible();
  await expect(page.getByText('Deleted "Checkout API (sample)"')).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/project-deleted.png' });

  // Undo brings it back, and opens it again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page).toHaveURL(projectUrl);
  await expect(page.getByRole('region', { name: 'Verdict' })).toContainText('Infeasible');
});

test('B-DEL-06: delete a project from its card on the home page', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  await page.goto('/');
  await page.getByRole('button', { name: /More actions for Checkout API/ }).click();
  await page.getByRole('menuitem', { name: 'Delete project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this project?' });
  await dialog.getByLabel(/Type .* to confirm/).fill('Checkout API (sample)');
  await dialog.getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByText('No projects yet')).toBeVisible();
  await expect(page.getByRole('link', { name: /Checkout API/ })).toHaveCount(0);
});
