import { expect, openCheckoutSample, signUp, test } from './journey';

test('S-I1: a traffic surge shows what breaks and the cost to survive', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  const verdict = page.getByRole('region', { name: 'Verdict' });
  const bottlenecks = page.getByRole('group', { name: 'Bottlenecks' });
  const traffic = page.getByRole('radiogroup', { name: 'Traffic' });
  const status = page.getByRole('button', { name: /^Save status: Verified/ });

  await expect(verdict).toContainText('$3,341/mo');
  await expect(bottlenecks).toContainText('1,187.5');
  await expect(status).toBeVisible();

  await traffic.getByRole('radio', { name: '3×' }).click();
  await expect(bottlenecks).toContainText('240%');
  await expect(page.getByText('At 3× sustained')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cost to survive/ })).toContainText('$8,931.36');
  await expect(status).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/surge-3x.png' });

  await traffic.getByRole('radio', { name: '5×' }).click();
  await expect(bottlenecks).toContainText('400%');
  await expect(page.getByText('At 5× sustained')).toBeVisible();

  await traffic.getByRole('radio', { name: '1×' }).click();
  await expect(bottlenecks).toContainText('80%');
  await expect(verdict).toContainText('$3,341/mo');
  await expect(page.getByText(/^At \d× sustained/)).toHaveCount(0);
});
