import { expect, openCheckoutSample, signUp, test } from './journey';

test('S-I1: fail the database, reset, then check every loss and verify one', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  const verdict = page.getByRole('region', { name: 'Verdict' });
  const dialog = page.getByRole('dialog', { name: 'Failure tests' });
  const strip = page.getByRole('region', { name: 'Failure test' });
  const status = page.getByRole('button', { name: /^Save status: Verified/ });
  await expect(status).toBeVisible();

  await page.getByRole('button', { name: 'Failure tests' }).click();
  await expect(dialog).toContainText('The design keeps working in 1 of 2 cases.');
  await page.screenshot({ path: 'evidence/e2e/failure-tests.png' });
  await dialog
    .getByRole('group', { name: 'Lose the database primary' })
    .getByRole('button', { name: 'PostgreSQL' })
    .click();
  await expect(strip).toContainText('PostgreSQL loses its primary');
  await expect(strip).toContainText('No: throughput');
  await expect(verdict).toContainText('$3,341/mo');
  await expect(status).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/failure-canvas.png' });
  await strip.getByRole('button', { name: 'Reset' }).click();
  await expect(strip).toBeHidden();

  await page
    .getByRole('radiogroup', { name: 'Traffic' })
    .getByRole('radio', { name: '3×' })
    .click();
  await page.getByRole('button', { name: 'Failure tests' }).click();
  await expect(dialog).toContainText('3,000 requests per second');
  await expect(dialog).toContainText('The design keeps working in 0 of 2 cases.');
  // Chromium's worker and the server agree on the hash of this very row.
  await dialog.getByRole('button', { name: 'Verify PostgreSQL on the server' }).click();
  await expect(dialog).toContainText('Verified by the server');
  await page.screenshot({ path: 'evidence/e2e/failure-verified.png' });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(status).toBeVisible();
});
