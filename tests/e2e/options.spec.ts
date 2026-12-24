import { expect, openCheckoutSample, signUp, test } from './journey';

test('S-I1: scale, compare, then swap the gateway, apply it and undo', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  const verdict = page.getByRole('region', { name: 'Verdict' });
  const bottlenecks = page.getByRole('group', { name: 'Bottlenecks' });
  const dialog = page.getByRole('dialog', { name: /^(Scale|Swap|Compare) / });
  const status = page.getByRole('button', { name: /^Save status: Verified/ });
  await expect(status).toBeVisible();

  await page
    .getByRole('radiogroup', { name: 'Traffic' })
    .getByRole('radio', { name: '3×' })
    .click();
  await bottlenecks.getByRole('button', { name: 'Fix PostgreSQL' }).click();
  await page.getByRole('menuitem', { name: 'Scale…' }).click();
  await expect(dialog).toContainText('Vertical: sql.medium');
  await expect(dialog).toContainText('+$75.19');
  await page.screenshot({ path: 'evidence/e2e/scale-3x.png' });

  // The run inspector opens over the dialog and stays usable.
  await dialog
    .getByRole('row', { name: /^Monthly cost/ })
    .getByRole('button')
    .first()
    .click();
  const inspector = page.getByRole('dialog', { name: 'Explain this number' });
  await expect(inspector).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/scale-inspector.png' });
  await inspector.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Add Vertical: sql.medium to compare' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /^Compare \(1\)/ }).click();
  await expect(dialog.getByRole('columnheader')).toHaveCount(2);
  await page.screenshot({ path: 'evidence/e2e/compare.png' });
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page
    .getByRole('radiogroup', { name: 'Traffic' })
    .getByRole('radio', { name: '1×' })
    .click();
  await page
    .locator('.react-flow__node[data-id="gw"]')
    .getByText('API Gateway', { exact: true })
    .click();
  await page.getByRole('button', { name: 'Swap…' }).click();
  await dialog.getByRole('button', { name: /^Application Load Balancer/ }).click();
  await expect(dialog).toContainText('API Gateway → Application Load Balancer');
  await expect(dialog).toContainText('$946.14');
  await expect(dialog).toContainText('35.4 ms');
  await page.screenshot({ path: 'evidence/e2e/swap-gateway.png' });
  await dialog
    .getByRole('button', { name: /^Apply / })
    .first()
    .click();

  await expect(dialog).toBeHidden();
  await expect(verdict).toContainText('$946.14/mo');
  await expect(status).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/swap-applied.png' });
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(verdict).toContainText('$3,341/mo');
});
