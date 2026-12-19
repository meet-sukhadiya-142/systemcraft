# SystemCraft · contributor guide

**Design only.** The documentation site works locally and on [GitHub Pages](https://meet-sukhadiya-142.github.io/systemcraft/). No application, engine, gateway integration, migrations, dependency manifest or application test suite exists yet. Code fences and expected results are specifications, not shipped behaviour.

The repository and its Pages site are public. Never commit credentials, the gateway origin or host mapping, the signing CA bundle, the original organiser SOP, staging research, logs, recordings or `evidence/`. If a secret is pushed, revoke it first; history keeps it.

## Start here

- [Blueprint](docs/ARCHITECTURE.md) defines the system. [§14.5](docs/ARCHITECTURE.md#delivery-scope) is the only scope table. [Implementation guide](docs/implementation/README.md) links the four owners, [contracts](docs/implementation/CONTRACTS.md) and [six-day plan](docs/implementation/DAILY-PLAN.md).
- [index.html](docs/index.html) is the only diagram source. Keep text in HTML, relative links, shared [styles](docs/site.css) and [navigation](docs/explorer.js). Pages serves `docs/` from `main` unchanged (`docs/.nojekyll`); there, [source-links.js](docs/source-links.js) opens Markdown links in GitHub's rendered view. Regenerate the [one-page PDF](docs/systemcraft-architecture-note.pdf) from `docs/index.html#note` per blueprint §15.4.
- [Prices](docs/pricing.html) and [API setup](docs/hackathon2_api_sop.md) are reference pages. Model spend and infrastructure costs are separate.

## Check the handoff

Open `docs/index.html` directly or run `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs` from the root. At `http://127.0.0.1:8080/` check seven flow steps, nine components, ten traces, keyboard/history, narrow screens, no-script content and the PDF. Filter `apigw` to two rates; clearing restores 71. After pushing, repeat this on the Pages site and confirm a Markdown link opens GitHub's rendered view.

Browser, embedded TypeScript and SQL checks validate documentation only. [Planned acceptance tests](docs/implementation/INTEGRATION-AND-TESTING.md#product-cases) include import → improve, the five independent failure changes and N+1. I1 should cost $3,341.34 vs $946.14 with eligible ALB-only ingress; losing one of four tasks leaves three serving, four billed. Interrupted search is `INCOMPLETE`.

## When development starts

Follow [repository standards](docs/implementation/REPO-AND-STANDARDS.md) §§1–8 and E4-D1-01. Use `apps/web` (React, Vite, React Flow), `apps/server` (Fastify, PostgreSQL 16, Drizzle, pg-boss, Piscina) and strict TypeScript/Zod in `packages/`. Keep code, tests and tools outside `docs/`.

After scaffolding, use the pinned Node LTS, pnpm and Docker Compose v2. Run `nvm use`, `pnpm install --frozen-lockfile`, configure local `.env` per §5, then `pnpm db:up`, `pnpm db:migrate`, `pnpm dev`. Planned checks: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm contracts`, `pnpm test:golden`, `pnpm test:property`, `pnpm build`, `pnpm test:e2e`.

- One pure analytic engine serves preview and server. Keep pinned inputs, integer micro-USD, source links and explicit unavailable states. AI explains; code verifies and ranks. Preserve the original until explicit Apply.
- Use G4/G5 for Policy checks, the decision report for documentation and exports for sharing. Never inject real faults.
- Use labelled fixtures locally and on protected preview. Only approved Crest calls may spend the shared $10. Enforce the 100,000-input-token ceiling and billing guard before every paid attempt.

Update this file when actual paths, commands, scope or validation change.
