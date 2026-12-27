import { expect, openCheckoutSample, signUp, test } from './journey';

// The search has no screen until module 13, so the job is started as the page itself would start it.
test('I1: the built server proves a cheaper design and lists the run', async ({ page }) => {
  await signUp(page);
  await openCheckoutSample(page);
  await expect(page.getByRole('button', { name: /^Save status: Verified/ })).toBeVisible();
  const projectId = new URL(page.url()).pathname.split('/').at(-1);

  const found = await page.evaluate(async (id) => {
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'alternatives',
        projectId: id,
        idempotencyKey: 'e2e-alternatives',
        input: { kind: 'alternatives' },
      }),
    });
    const { jobId } = await response.json();
    for (let i = 0; i < 100; i += 1) {
      const job = await (await fetch(`/api/jobs/${jobId}`)).json();
      if (!['queued', 'running'].includes(job.status)) {
        const { certificateId, winnerRunId } = job.search ?? {};
        const read = async (path: string) => (await fetch(path)).json();
        return {
          status: job.status,
          search: job.search?.status,
          certificate: (await read(`/api/search/certificates/${certificateId}`)).status,
          cost: (await read(`/api/engine/runs/${winnerRunId}`)).result?.cost.totalMicroUsd,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return null;
  }, projectId);
  expect(found).toMatchObject({ status: 'succeeded', search: 'OPTIMAL', certificate: 'OPTIMAL' });
  expect(found?.cost).toBeLessThan(946_140_880);
  await test.info().attach('result', { body: JSON.stringify(found) });

  await page.getByRole('button', { name: 'Assistant' }).click();
  await page.getByRole('button', { name: 'AI runs' }).click();
  await expect(page.getByText(/alternatives|cheaper/i).first()).toBeVisible();
  await page.screenshot({ path: 'evidence/e2e/search-run.png', animations: 'disabled' });
});
