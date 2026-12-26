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
