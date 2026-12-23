# SystemCraft

SystemCraft is a planned **Architecture Decision Intelligence Platform**. Draw a backend or import an existing one, set traffic and budget targets, then compare changes using one deterministic engine. AI explains the evidence; it does not calculate the numbers.

**Design handoff.** The documentation and the platform foundation (one-command setup, database and migrations, server kernel with health checks, CI, Docker image and VM scripts) work today, and so does the core product loop: draw an architecture on the canvas, see its health, latency, monthly cost and verdict computed live, and save it with server verification (modules 02–04: all 43 delivered components, the I1 and Appendix B.3–B.6 samples, JSON export, import and Duplicate). AI features, scenarios and image or PDF export are planned. This repository and its [GitHub Pages site](https://meet-sukhadiya-142.github.io/systemcraft/) are **public**. Never commit keys, gateway connection details, the original organiser SOP or operational evidence.

## View the architecture

[Interactive site](https://meet-sukhadiya-142.github.io/systemcraft/) · [One-page PDF](./docs/systemcraft-architecture-note.pdf) · [HTML source](./docs/index.html) · [Six-day scope](./docs/ARCHITECTURE.md#delivery-scope)

The PDF is printed from the HTML flow, not maintained separately. GitHub Pages serves `docs/` from `main` unchanged. To preview locally, open `docs/index.html` or run this from the repository root:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs
```

Visit `http://127.0.0.1:8080/`. Select a step for its low-level design, a component for its responsibilities or a numbered flow for its data path. No application install, database or API key is needed.

## Run it locally

No Docker, admin rights or global installs: Node and pnpm go into the project's `.toolchain/` folder ([setup guide](./docs/SETUP-GUIDE.md#2-quick-start)).

```sh
./scripts/setup.sh          # once; Windows: powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
./scripts/dev.sh            # http://localhost:5173; Windows: .\scripts\dev.ps1
./scripts/health-check.sh   # in a second terminal: server, database and migrations; Windows: .\scripts\health-check.ps1
./scripts/teardown.sh       # remove everything the setup created; Windows: .\scripts\teardown.ps1
```

Open `http://localhost:5173`, create an account (sign-up is open locally) and follow the short welcome tour, then load the checkout sample (or one of the four more samples), import a JSON export or start a blank project. Share a project from the editor's **Share** button. [What works today](./docs/USER-GUIDE.md#what-works-today) lists what you can do.

With Docker, the same image runs locally ([setup guide §2.4](./docs/SETUP-GUIDE.md#24-use-your-own-postgresql-or-docker-instead)) and on the company VM through `scripts/vm.sh` ([setup guide §6](./docs/SETUP-GUIDE.md#6-run-on-the-crest-vm)).

## Design decisions

- [Canvas](./docs/ARCHITECTURE.md#design-canvas) and [engine](./docs/ARCHITECTURE.md#design-engine): edit the graph, highlight the critical path and inspect the calculation behind a number.
- [Scenario simulation](./docs/ARCHITECTURE.md#design-scenarios): compare surge, scaling and swaps. [Five failure tests and N+1](./docs/ARCHITECTURE.md#failure-tests) reuse that engine on independent copies.
- [AI decision intelligence](./docs/ARCHITECTURE.md#design-ai): check proposals against the original constraints. [Verification](./docs/ARCHITECTURE.md#design-verification) precedes any recommendation. Policy checks show G4 requirements and G5 findings.
- [Documentation and sharing](./docs/ARCHITECTURE.md#design-delivery): copy the decision report, export an image or PDF, or share editable JSON. Import rechecks the design in an independent project.

## Developer references

[Implementation guide](./docs/implementation/README.md) · [Module guides](./docs/implementation/modules/README.md) · [Contracts](./docs/implementation/CONTRACTS.md) · [Roadmap](./docs/implementation/ROADMAP.md) · [Acceptance cases](./docs/implementation/INTEGRATION-AND-TESTING.md) · [Platform architecture (M1, proposed)](./docs/PLATFORM-ARCHITECTURE.md) · [Setup guide](./docs/SETUP-GUIDE.md) · [User guide](./docs/USER-GUIDE.md) · [Test scenarios](./docs/implementation/TEST-SCENARIOS.md) · [Pricing](./docs/pricing.html) · [API setup](./docs/hackathon2_api_sop.md) · [Agent instructions](./AGENTS.md)

Coding agents (Codex, GitHub Copilot, Cursor, Claude Code and others) load [AGENTS.md](./AGENTS.md) automatically when this repository's root is the workspace. It is the only agent instruction file; update it instead of adding tool-specific ones.

Use one `main` branch for documentation and future development; a push that changes `docs/` republishes the site. Application code, tests and configuration belong outside `docs/`. See [repository standards](./docs/implementation/REPO-AND-STANDARDS.md) before adding a package or a module.
