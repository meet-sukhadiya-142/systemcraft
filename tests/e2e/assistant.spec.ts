import { expect, openCheckoutSample, signUp, test } from './journey';

test('AIA-09: describe a flash sale, answer, apply the draft, undo it', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: /^Describe it/ }).click();
  const describe = page.getByRole('dialog', { name: 'Describe the system you need' });
  await describe.getByRole('button', { name: 'Flash sale' }).click();
  await page.screenshot({ path: 'evidence/e2e/ai-describe.png' });
  await describe.getByRole('button', { name: 'Create and draft' }).click();
  await expect(page).toHaveURL(/\/p\/prj_/);

  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  const questions = assistant.getByRole('form', { name: 'Questions about the requirement' });
  await expect(questions).toBeVisible();
  const skipTour = page.getByRole('button', { name: 'Skip tour' });
  if (await skipTour.isVisible()) await skipTour.click();
  for (const box of await questions.getByRole('textbox').all()) await box.fill('6000');
  await page.screenshot({ path: 'evidence/e2e/ai-questions.png' });
  await questions.getByRole('button', { name: 'Continue the draft' }).click();

  const proposal = assistant.getByRole('region', { name: 'Proposed design' });
  await expect(proposal).toContainText('does not meet the target');
  await expect(assistant).toContainText('Simulated');
  await expect(assistant.getByRole('region', { name: 'Explanation' })).toContainText(
    'This draft does not meet every target.',
  );
  await page.screenshot({ path: 'evidence/e2e/ai-proposal.png' });
  await proposal.getByRole('button', { name: 'Apply to the canvas' }).click();
  await expect(proposal.getByRole('button', { name: 'Applied' })).toBeDisabled();
  await expect(page.locator('.react-flow__node')).toHaveCount(16);
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/ai-applied.png' });

  await assistant.getByRole('tab', { name: 'Requirements' }).click();
  await expect(assistant).toContainText('Not confirmed yet');
  await assistant.getByRole('button', { name: 'Confirm' }).click();
  await expect(assistant.getByText('Confirmed', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/ai-requirements.png' });

  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
});

test('AIA-09: "Why is the database amber?" opens the derivation behind the answer', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('button', { name: 'Why is the database amber?' }).click();
  await expect(assistant).toContainText('is in the Warning band, shown in amber');
  await page.screenshot({ path: 'evidence/e2e/ai-answer.png' });
  await assistant.getByRole('button', { name: /^80%/ }).click();
  const inspector = page.getByRole('dialog', { name: 'Explain this number' });
  await expect(inspector).toContainText('80');
  await page.screenshot({ path: 'evidence/e2e/ai-derivation.png' });
  await inspector.getByRole('button', { name: 'Close' }).click();

  // A reload keeps the conversation.
  await page.reload();
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(assistant).toContainText('Why is the database amber?');
  await expect(assistant).toContainText('is in the Warning band');

  await assistant
    .getByRole('textbox', { name: 'Your question' })
    .fill('Do we need API Gateway here?');
  await assistant.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(assistant).toContainText('costs less than this one');
  await page.screenshot({ path: 'evidence/e2e/ai-conversation.png' });
});
