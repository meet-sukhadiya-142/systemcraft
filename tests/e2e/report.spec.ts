import { expect, openCheckoutSample, signUp, test } from './journey';

test('AID-04: a surge comparison becomes a report whose figures open their runs', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUp(page);
  await openCheckoutSample(page);
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  await page
    .getByRole('radiogroup', { name: 'Traffic' })
    .getByRole('radio', { name: '3×' })
    .click();
  await page
    .getByRole('region', { name: 'Surge summary' })
    .getByRole('button', { name: 'Generate decision report' })
    .click();

  const report = page.getByRole('dialog', { name: 'Decision report' });
  await expect(report.getByRole('region', { name: 'Decision', exact: true })).toContainText(
    'No option meets every target.',
  );
  await expect(report).toContainText('$8,931.36');
  await expect(report).toContainText('Simulated');
  await expect(report.getByRole('region', { name: 'Risks and what to do' })).toContainText(
    'Keep the service stateless',
  );
  await page.screenshot({ path: 'evidence/e2e/report-top.png' });

  await report
    .getByRole('button', { name: /Explain this difference/ })
    .first()
    .click();
  const inspector = page.getByRole('dialog', { name: /Explain/ });
  await expect(inspector).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/report-inspector.png' });
  await inspector.getByRole('button', { name: 'Close' }).click();
  await expect(report).toBeVisible();

  await report.getByRole('region', { name: 'For and against' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/e2e/report-tradeoffs.png' });
  await report.getByText(/^Price sources/).click();
  await report.getByText('Engine-verified within model assumptions.').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/e2e/report-sources.png' });

  await report.getByRole('button', { name: 'Copy report' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('Text: Simulated AI.');
  await report.getByRole('button', { name: 'Close' }).click();

  // A swap has no simulated text: its report still shows the stored decision, over the dialog that asked for it.
  await page
    .getByRole('radiogroup', { name: 'Traffic' })
    .getByRole('radio', { name: '1×' })
    .click();
  await page
    .locator('.react-flow__node[data-id="gw"]')
    .getByText('API Gateway', { exact: true })
    .click();
  await page.getByRole('button', { name: 'Swap…' }).click();
  const swap = page.getByRole('dialog', { name: /^Swap / });
  await swap.getByRole('button', { name: /^Application Load Balancer/ }).click();
  await swap.getByRole('button', { name: 'Generate decision report' }).click();
  await expect(report).toContainText('AI explanation unavailable');
  await expect(report).toContainText('Recommended');
  await expect(report).toContainText('$946.14');
  await page.screenshot({ path: 'evidence/e2e/report-degraded.png' });
  await report.getByRole('button', { name: 'Close' }).click();
  await expect(swap).toBeVisible();
});
