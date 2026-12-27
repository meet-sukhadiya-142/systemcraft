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
  await expect(page.locator('.react-flow__node')).toHaveCount(14);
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

test('AIA-10: a booking draft shows its traffic assumptions, and changing one updates the figures', async ({
  page,
}) => {
  await signUp(page);
  // The editor's tour opens in its own time, also after the reload.
  const skipTour = page.getByRole('button', { name: 'Skip tour' });
  await page.addLocatorHandler(skipTour, () => skipTour.click());
  await page.getByRole('button', { name: /^Describe it/ }).click();
  const describe = page.getByRole('dialog', { name: 'Describe the system you need' });
  await describe.getByRole('button', { name: 'Booking marketplace' }).click();
  await describe.getByRole('button', { name: 'Create and draft' }).click();

  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  const questions = assistant.getByRole('form', { name: 'Questions about the requirement' });
  // The text gives no traffic and takes payments, so both are asked for before a design is composed.
  await questions.getByRole('radio', { name: /typical for this kind of system/ }).check();
  await expect(questions).toContainText('provider rate limit for “Checkout with payment”');
  await questions.getByRole('textbox').fill('6000');
  await questions.getByRole('button', { name: 'Continue the draft' }).click();
  // Only the design shows that there is another provider.
  await expect(questions).toContainText('provider rate limit for “Third-party integration”');
  for (const box of await questions.getByRole('textbox').all()) await box.fill('6000');
  await questions.getByRole('button', { name: 'Continue the draft' }).click();

  const shares = assistant.getByRole('region', { name: 'Traffic assumptions' });
  await expect(shares).toContainText('30% of reads');
  await expect(shares).toContainText('once the design is on the canvas');
  await expect(shares.getByRole('textbox')).toHaveCount(0);
  await expect(assistant.getByRole('region', { name: 'Explanation' })).toContainText('This draft');
  await shares.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/e2e/ai-shares-draft.png' });
  await assistant.getByRole('button', { name: 'Apply to the canvas' }).click();

  const orders = shares.getByRole('textbox', { name: /^Orders and payments/ }).first();
  await expect(orders).toHaveValue('5');
  await expect(assistant).not.toContainText('You have changed the design since this draft');
  const verdict = page.getByRole('region', { name: 'Verdict' });
  await expect(verdict).toContainText('$');
  const before = await verdict.textContent();
  await orders.fill('60');
  await orders.press('Enter');
  await expect(shares).toContainText('Your value');
  await expect(verdict).not.toHaveText(before ?? '');
  await expect(assistant).toContainText('You have changed the design since this draft');
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  await shares.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/e2e/ai-shares-changed.png' });

  // The same list is there without the Assistant, and the value survives a reload.
  await assistant.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Traffic assumptions' })).toContainText(
    'Your value',
  );
  await expect(page.getByRole('textbox', { name: /^Orders and payments/ }).first()).toHaveValue(
    '60',
  );
  await page.screenshot({ path: 'evidence/e2e/ai-shares-inspector.png' });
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
  await expect(inspector).toContainText('200 ÷ 500 + 200 ÷ 500 = 0.8');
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

test('AIA-09: picking High effort sends it on the job and shows it in the runs', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  await assistant.getByRole('combobox', { name: 'AI effort' }).click();
  await page.getByRole('option', { name: 'High' }).click();
  await expect(assistant.getByRole('combobox', { name: 'AI effort' })).toContainText('High');

  const posted = page.waitForRequest(
    (request) => request.url().includes('/api/jobs') && request.method() === 'POST',
  );
  await assistant.getByRole('button', { name: 'Why is the database amber?' }).click();
  const request = await posted;
  expect((request.postDataJSON() as { input: { effort?: string } }).input.effort).toBe('high');
  await page.screenshot({ path: 'evidence/e2e/ai-effort-high.png' });

  // "AI runs" is the second view of the same docked panel.
  await assistant.getByRole('button', { name: 'AI runs' }).click();
  const runs = page.getByRole('dialog', { name: 'AI runs' });
  await expect(runs.getByText('AI effort')).toBeVisible();
  await expect(runs.getByText('High', { exact: true })).toBeVisible();
});

test('AIA-12: "what db is used in this?" and "Is this architecture secure?" are answered', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  const ask = async (question: string) => {
    await assistant.getByRole('textbox', { name: 'Your question' }).fill(question);
    await assistant.getByRole('button', { name: 'Ask', exact: true }).click();
  };
  await ask('what db is used in this?');
  await expect(assistant).toContainText('PostgreSQL: RDS (PostgreSQL), size sql.small');
  await ask('Is this architecture secure?');
  await expect(assistant).toContainText('There is no web application firewall (WAF)');
  await expect(assistant).toContainText('Not shown in the design: encryption');
  await page.screenshot({ path: 'evidence/e2e/ai-design-questions.png' });
  await assistant.getByRole('button', { name: 'Get an AI review' }).click();
  await expect(assistant.getByRole('tab', { name: 'Review' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('AIA-09: every tab fits the narrowest Assistant, and none moves the page sideways', async ({
  page,
}) => {
  await signUp(page);
  await page.evaluate(() => localStorage.setItem('systemcraft.assistant.width', '340'));
  await openCheckoutSample(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  for (const name of ['Requirements', 'Review', 'Advisor']) {
    await assistant.getByRole('tab', { name }).click();
    const seen = await assistant.evaluate((panel) => {
      const tabs = [...panel.querySelectorAll('[role=tablist] [role=tab]')];
      let moved = 0;
      for (let e: Element | null = panel; e; e = e.parentElement) moved += e.scrollLeft;
      const edge = panel.getBoundingClientRect();
      return {
        width: Math.round(edge.width),
        cutOff: tabs.filter((t) => t.getBoundingClientRect().right > edge.right).length,
        moved,
      };
    });
    expect(seen).toEqual({ width: 340, cutOff: 0, moved: 0 });
  }
});
