## Slice

<!-- Module and slice ID from the module guide, for example "Engine · ENG-08". One slice and one module per pull request. -->

## Summary

<!-- What changed and why. Explain non-obvious choices. -->

## Contracts and fixtures

<!-- The contracts this slice consumes or provides (CONTRACTS §…), and the fixture it was built against if the producer is not on `main` yet. Write "contract PR" if this changes `packages/domain`. -->

## Tests run

<!-- Commands and results. Say which checks you could not run. -->

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm lint:layers`
- [ ] `pnpm test`
- [ ] `pnpm build`

## Thresholds affected

<!-- Test or threshold IDs (for example B9-07, T-23), or "none". -->

## Screenshots

<!-- UI changes only. -->

## Checklist

- [ ] One slice in one module, under about 400 changed lines (not counting generated files, fixtures and the lockfile)
- [ ] The slice's status is updated in its module guide, and `AGENTS.md` and the affected guides are updated for any change to commands, paths, setup or scope
- [ ] No secrets, `.env` files or gateway details committed
- [ ] `contract-change` label added if `packages/domain` changed after `contracts-v1`, with only domain, fixtures and CONTRACTS.md in this PR
