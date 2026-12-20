## Task

<!-- Task IDs from the DEV guides, one commit per task, for example E4-D1-01 -->

## Summary

<!-- What changed and why. Explain non-obvious choices. -->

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

- [ ] One commit per task, titled `type(scope): <task ID> …`, with no `Co-authored-by` or other trailers
- [ ] `AGENTS.md` and the affected guide are updated for any change to commands, paths, setup or scope
- [ ] No secrets, `.env` files or gateway details committed
- [ ] `contract-change` named for any commit that changed `packages/domain` after `contracts-v1`, with the domain version bumped
