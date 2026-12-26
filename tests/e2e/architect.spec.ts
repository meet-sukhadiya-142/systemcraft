import { expect, openCheckoutSample, signUp, test } from './journey';

test('AID-05: find the lowest cost, apply it, read the review and undo', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  const verdict = page.getByRole('region', { name: 'Verdict' });
  const status = page.getByRole('button', { name: /^Save status: Verified/ });
  await expect(status).toBeVisible();
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('tab', { name: 'Optimise' }).click();
  await page.screenshot({ path: 'evidence/e2e/architect-start.png' });
  await assistant.getByRole('button', { name: 'Find the lowest cost' }).click();

  const result = assistant.getByRole('region', { name: 'Search result' });
  await expect(result).toContainText('Proven lowest cost', { timeout: 30_000 });
  await expect(result).toContainText('$729.40');
  await expect(result.getByRole('list', { name: 'What changes' })).toContainText(
    'Removed: API Gateway',
  );
  await page.screenshot({ path: 'evidence/e2e/architect-result.png' });
  await result.getByRole('img', { name: /^Proposed/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/e2e/architect-diff.png' });

  // The automatic review of the proposal arrives by itself; a fix has to wait for Apply.
  const review = result.getByRole('region', { name: 'Design review' });
  await expect(review).toContainText('Security basics', { timeout: 15_000 });
  await result.getByRole('button', { name: 'Apply to the canvas' }).click();
  await expect(result).toContainText('Applied to your design');
  await expect(verdict).toContainText('$729.40/mo');
  await expect(status).toBeVisible();
  await review.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/e2e/architect-applied.png' });
  await result.getByRole('button', { name: 'Undo' }).click();
  await expect(verdict).toContainText('$3,341/mo');
});

test('AID-05: a review of the saved design, a fix from it, and an edit that makes the proof stale', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  const verdict = page.getByRole('region', { name: 'Verdict' });
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('tab', { name: 'Review' }).click();
  await expect(assistant).toContainText('This design has not been reviewed yet.');
  await assistant.getByRole('button', { name: 'Run review' }).click();
  const cards = assistant.getByRole('region', { name: 'Design review' }).getByRole('listitem');
  await expect(cards).toHaveCount(2);
  await page.screenshot({ path: 'evidence/e2e/review-findings.png' });
  await cards.first().getByRole('button', { name: 'Dismiss' }).click();
  await expect(assistant).toContainText('Dismissed (1)');

  await cards.filter({ hasText: 'Effort to run' }).getByRole('button', { name: 'Fix' }).click();
  const result = assistant.getByRole('region', { name: 'Search result' });
  await expect(result).toContainText('Proven lowest cost', { timeout: 30_000 });

  const budget = page.getByRole('textbox', { name: 'Budget, US dollars per month' });
  await budget.fill('1600');
  await budget.press('Enter');
  await result.getByRole('button', { name: 'Apply to the canvas' }).click();
  const stale = page.getByRole('dialog', { name: 'This result no longer matches your design' });
  await expect(stale).toContainText('Your design changed after this search started.');
  await page.screenshot({ path: 'evidence/e2e/architect-stale.png' });
  await stale.getByRole('button', { name: /^Save the proposed design/ }).click();
  await expect(page.getByText('Your edit — not certified, no savings claim')).toBeVisible();
  await expect(verdict).toContainText('$729.40/mo');
});
