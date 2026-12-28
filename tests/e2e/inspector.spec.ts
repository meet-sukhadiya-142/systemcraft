import { expect, openCheckoutSample, signUp, test } from './journey';

test('EDT: after the inspector is hidden, clicking a component shows it again with that component', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const toggle = page.getByRole('button', { name: 'Inspector panel' });
  // The component's name, not its utilisation ring (a button of its own: "Explain this number").
  const postgres = page
    .locator('.react-flow__node')
    .filter({ hasText: 'PostgreSQL' })
    .first()
    .getByText('PostgreSQL', { exact: true });

  await expect(inspector).toBeVisible();
  await toggle.click();
  await expect(inspector).toBeHidden();

  // A click on a component brings the panel back, describing that component.
  await postgres.click();
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('PostgreSQL');

  // Hidden again with the component still selected: a second click on the same component also opens it.
  await toggle.click();
  await expect(inspector).toBeHidden();
  await postgres.click();
  await expect(inspector).toBeVisible();

  // A connection does the same.
  await toggle.click();
  await page.locator('.react-flow__edge').first().click({ force: true });
  await expect(inspector).toBeVisible();
});

test('EDT: with the AI Assistant open, clicking a component shows it in the inspector and the Assistant keeps its tab', async ({
  page,
}) => {
  await signUp(page);
  await openCheckoutSample(page);
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const assistant = page.getByRole('dialog', { name: 'Assistant' });
  const shown = inspector.getByRole('textbox', { name: 'Component name' });
  const node = (name: string) =>
    page
      .locator('.react-flow__node')
      .filter({ hasText: name })
      .first()
      .getByText(name, { exact: true });

  // The Assistant takes the inspector's place on the right.
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(assistant).toBeVisible();
  await expect(inspector).toBeHidden();
  await assistant.getByRole('tab', { name: 'Review' }).click();

  // A click on a component swaps it for the inspector, describing that component.
  await node('PostgreSQL').click();
  await expect(inspector).toBeVisible();
  await expect(shown).toHaveValue('PostgreSQL');
  await expect(assistant).toBeHidden();

  // The Assistant comes back where it was, and a click on another component swaps again.
  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(assistant.getByRole('tab', { name: 'Review' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(inspector).toBeHidden();
  await node('Redis cache').click();
  await expect(inspector).toBeVisible();
  await expect(shown).toHaveValue('Redis cache');
});
