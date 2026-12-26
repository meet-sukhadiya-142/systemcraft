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
  await expect(result).toContainText('You undid this change.');
  await expect(result).not.toContainText('Applied to your design');
  // Nothing hidden in the result makes the page taller than the window.
  const taller = await assistant.evaluate((panel) => {
    for (let e = panel.parentElement; e; e = e.parentElement)
      if (e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY !== 'visible')
        return e.className;
    return null;
  });
  expect(taller).toBeNull();
  await result.getByRole('button', { name: 'Apply it again' }).click();
  await expect(verdict).toContainText('$729.40/mo');
  await expect(result).toContainText('Applied to your design');
});

test('AID-05: a budget nothing fits is answered with the least that does, and the result turns old with an edit', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  const budget = page.getByRole('textbox', { name: 'Budget, US dollars per month' });
  await budget.fill('300');
  await budget.press('Enter');
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('tab', { name: 'Optimise' }).click();
  await assistant.getByRole('button', { name: 'Find the lowest cost' }).click();
  const result = assistant.getByRole('region', { name: 'Search result' });
  await expect(result).toContainText('Proven: no design fits', { timeout: 30_000 });
  await expect(result).toContainText('Only the budget stands in the way.');
  await expect(result).toContainText('$729.40');
  await page.screenshot({ path: 'evidence/e2e/architect-no-fit.png' });
  await budget.fill('800');
  await budget.press('Enter');
  await expect(result).toContainText('This result is about an earlier version of the design.');
  await result.getByRole('button', { name: 'Search again' }).click();
  await expect(result).toContainText('Proven lowest cost', { timeout: 30_000 });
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

test('AID-FR-20: a review survives an edit, and its findings can be asked about and marked as done', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  const status = page.getByRole('button', { name: /^Save status: Verified/ });
  await expect(status).toBeVisible();
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('tab', { name: 'Review' }).click();
  // The automatic checks are there before any review, with the database that has no standby.
  const checks = assistant.getByRole('region', { name: 'Rule checks' });
  await expect(checks).toContainText('Only one copy or one availability zone: PostgreSQL.');
  await assistant.getByRole('button', { name: 'Run review' }).click();
  const review = assistant.getByRole('region', { name: 'Design review' });
  await expect(review.getByRole('listitem')).toHaveCount(2);
  await review
    .getByRole('listitem')
    .filter({ hasText: 'Security basics' })
    .getByRole('button', { name: 'Mark as done' })
    .click();
  await expect(review).toContainText('Done (1)');

  const budget = page.getByRole('textbox', { name: 'Budget, US dollars per month' });
  await budget.fill('1600');
  await budget.press('Enter');
  await expect(review).toContainText('The design has changed since this review.');
  await expect(review).toContainText('Done (1)');
  await page.screenshot({ path: 'evidence/e2e/review-after-edit.png' });

  await review.getByRole('button', { name: 'How do I solve this?' }).click();
  await expect(assistant.getByRole('textbox', { name: 'Your question' })).toHaveValue(
    /^How do I fix this in my design\? API Gateway and the Load balancer/,
  );
});

test('AID-FR-20: a fix is previewed, applied as one edit, checked again and undone', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  const verdict = page.getByRole('region', { name: 'Verdict' });
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('tab', { name: 'Review' }).click();
  const checks = assistant.getByRole('region', { name: 'Rule checks' });
  await expect(checks).toContainText('No standby');
  await checks.getByRole('button', { name: 'Preview fix' }).click();
  const preview = checks.getByRole('region', { name: 'Preview of the change' });
  await expect(preview.getByRole('row', { name: /^Monthly cost/ })).toContainText('$3,341.34');
  await expect(verdict).toContainText('$3,341/mo');
  await page.screenshot({ path: 'evidence/e2e/review-preview-fix.png' });

  await preview.getByRole('button', { name: 'Apply to the canvas' }).click();
  await expect(verdict).not.toContainText('$3,341/mo');
  await expect(checks).not.toContainText('No standby');
  await expect(checks).toContainText('Budget');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(verdict).toContainText('$3,341/mo');
  await expect(checks).toContainText('No standby');
});
