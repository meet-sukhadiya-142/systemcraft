# SystemCraft · User guide

**How to use SystemCraft, task by task, as it is designed.** Status: design phase with a first working slice. The developer build already lets you create an account and workspaces, invite teammates, draw an architecture, see it computed live and explained number by number, keep its version history, and inspect background runs and their traces: [What works today](#what-works-today) lists exactly what. Every other workflow here is planned, and no test scenario in this guide has been run. To run SystemCraft yourself, follow the [setup guide](./SETUP-GUIDE.md).

[Platform architecture](./PLATFORM-ARCHITECTURE.md) · [Design authority](./ARCHITECTURE.md) · [Setup guide](./SETUP-GUIDE.md) · [Test scenarios](./implementation/TEST-SCENARIOS.md) · [Planned contracts](./implementation/CONTRACTS.md#11-planned-contracts-identity-tenancy-collaboration-and-onboarding) · [Proposed contracts](./implementation/CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)

---

## How to read this guide

Every workflow section starts with an **Availability** line. It uses the status labels of [PLATFORM §0](./PLATFORM-ARCHITECTURE.md#0-document-control):

| Label | Meaning |
|---|---|
| **Existing** | Built and usable in the developer build. Today that is parts of [2](#2-registering-and-signing-in), [3](#3-getting-started), [4](#4-workspaces), [5](#5-projects-and-versions), [9](#9-running-simulations) and [14](#14-account-settings), listed in [What works today](#what-works-today) |
| **Planned (hackathon)** | Part of the core release (stages 1–6 of the [roadmap](./implementation/ROADMAP.md)), including the decided accounts and workspaces (D-31), live collaboration (D-32) and onboarding (D-33) |
| **Proposed (M1)** | The extended release after the hackathon ([roadmap](./implementation/ROADMAP.md#extended-release)) and decisions D-34–D-44. Nothing in M1 starts before the hackathon's `release-1` |
| **Later (M2+)** | Mentioned only. Not designed in detail |

- **P1** marks a designed slice that is not scheduled. M1 schedules two of them: the session list and admin reset links ([IAM-09](./implementation/modules/06-accounts-workspaces-and-access.md#iam-09)), and the cross-process relay from [COL-08](./implementation/modules/16-real-time-collaboration.md#col-08). Planned work can still be cut; the cut order is in the [roadmap](./implementation/ROADMAP.md#new-scope).
- Where the design does not specify a behaviour, this guide says it is not decided. Open questions are tracked in [PLATFORM §20.2](./PLATFORM-ARCHITECTURE.md#202-open-decisions).
- To run the documentation site or the developer build, use the [setup guide](./SETUP-GUIDE.md). The acceptance scenarios for these workflows are in [TEST-SCENARIOS](./implementation/TEST-SCENARIOS.md).

**Contents.** [1 Concepts](#1-concepts) · [2 Registering and signing in](#2-registering-and-signing-in) · [3 Getting started](#3-getting-started) · [4 Workspaces](#4-workspaces) · [5 Projects and versions](#5-projects-and-versions) · [6 Requirements](#6-requirements) · [7 Requesting architecture approaches](#7-requesting-architecture-approaches) · [8 Editing together](#8-editing-together) · [9 Running simulations](#9-running-simulations) · [10 Optimising an architecture](#10-optimising-an-architecture) · [11 The Advisor and the decision report](#11-the-advisor-and-the-decision-report) · [12 Discussions and approvals](#12-discussions-and-approvals) · [13 Community](#13-community) · [14 Account settings](#14-account-settings) · [15 For platform administrators](#15-for-platform-administrators) · [16 Limits and messages](#16-limits-and-messages) · [17 Troubleshooting and FAQ](#17-troubleshooting-and-faq)

## Where to open SystemCraft

| Where | Address | AI |
|---|---|---|
| Your own machine | `http://localhost:5173` after `pnpm dev` ([setup guide](./SETUP-GUIDE.md#2-quick-start)) | Simulated by default; your own OpenAI key if you set one |
| The team preview | The preview URL from the team password manager | Always simulated, with a "Simulated AI" banner |
| The Crest host (T1) | The judge URL, over the Crest VPN or the approved route | Live (Claude models through the Crest gateway) |

Every AI answer is labelled **Simulated**, **Live** or **Replayed** (a recorded live answer played back without a new charge), and shows what it cost.

## What works today

**Availability:** Existing, in the developer build ([setup guide](./SETUP-GUIDE.md#23-run-every-day)). Modules 01–08 are built (07 and 08 in their core parts), with the AI client (09), the knowledge and policy checks (10) and a first part of onboarding (15); what each one leaves out is in its build status ([09](./implementation/modules/09-ai-gateway-and-providers.md#build-status), [10](./implementation/modules/10-knowledge-and-policy-checks.md#build-status), [02](./implementation/modules/02-component-catalog-and-pricing.md#build-status), [03](./implementation/modules/03-calculation-engine.md#build-status), [04](./implementation/modules/04-canvas-editor-and-projects.md#build-status), [05](./implementation/modules/05-results-and-explanations.md#build-status), [06](./implementation/modules/06-accounts-workspaces-and-access.md#build-status), [07](./implementation/modules/07-settings-and-administration.md#build-status), [08](./implementation/modules/08-jobs-events-and-tracing.md#build-status), [15](./implementation/modules/15-onboarding-and-templates.md#build-status)).

- **Account.** Open `/signup` and enter your first name, last name, email and a password of 10–128 characters that is not your email. Sign-up needs nothing else, locally and on the VM; only if an administrator turned on the access-code gate does it also ask for the team access code. Then sign in at `/signin` with your email and password. A wrong email and a wrong password give the same message, and after 5 failures for one email, or from one network, within 10 minutes the page says how long to wait. A session lasts 12 hours; when it ends you return to sign-in, unsaved edits are kept, and you come back to the same page. The account menu (your initials, top right) has the theme, **Take the tour** and **Sign out**. There is no password recovery yet.
- **Workspaces.** Signing up creates your own workspace, "<first name>'s workspace", with you as its owner. The workspace menu at the top left of the start screen lists every workspace you belong to with your role there (Owner, Admin, Editor or Viewer); choose one to switch, or **Create workspace…** (it asks only for a name). Everyone in a workspace can open all its projects: owners, admins and editors change them, viewers read them. **Workspace settings** shows the members (owners and admins change roles and remove people after a confirmation; you can leave, except as the last owner, and stay signed in in another of your workspaces), **Invitations** (owners and admins create a link for a role, optionally for one email address, and send it themselves; a link works once and expires after 7 days; pending links can be revoked), **Settings** (the role pre-selected for new invitations), **Activity** (who changed members, settings or applied results; owners and admins) and **Your sessions** (sign out of another session). Opening an invitation link shows the workspace, who invited you and your role; sign up through it (no team code needed) or sign in, then **Accept and open**. If you already belong to that workspace, the page says so and **Open <workspace>** keeps your role, leaving the link unused. A link to a project in another workspace of yours offers **Switch to <workspace>**.
- **Welcome tours.** The first time you open the start screen, and the first time you open a project, a short tour points at each part of the page. Use Next and Back, → to go on, or Esc to skip; the page scrolls to each part and back to where you were at the end. Each tour shows once per account, and **Take the tour** replays it.
- **Projects.** The start screen lists the projects of the active workspace (newest first, 24 at a time, with a filter); a project someone else created shows their name, and a viewer sees "Viewer" on each card and cannot create projects. Create a blank project, **Load the checkout sample** to copy the I1 reference design, or pick one of the **More samples** (Flash-sale checkout, Booking marketplace, Data pipeline, SaaS multitenancy: Appendix B.3–B.6). **Import a JSON file** turns a SystemCraft export into a new project; a file that is not an export, uses an unknown component (the message suggests the nearest one) or was made with other data versions is refused, and nothing is created. Rename a project from its name in the editor header (1–60 characters; Esc restores the old name). "Project ▾" lists the 8 most recent projects and saves your changes before switching; it also has **Duplicate project** (saves first, then opens "… (copy)") and **Export as JSON** (downloads `<name>.systemcraft.json` with the data versions and, when verified, the result hashes).
- **Share.** In the editor, **Share** shows who can open the project: everyone in its workspace. Owners and admins create an invitation link there that adds a teammate to the workspace and opens this project for them. A viewer sees a "View only" badge: the design and every result are visible, but nothing can be moved, added, deleted or saved.
- **Draw.** Drag a component from the palette onto the canvas, or click it, or search with `/` and press Enter. All 43 components in the palette can be used, from clients, CDN, WAF, gateways and load balancers to Lambda, queues, streams, DynamoDB, S3, Glue, Redshift and external APIs. **⌘K** (Ctrl+K on Windows and Linux) opens the command palette: type to find an action (save, undo, tidy, fit, history, show or hide a panel, duplicate, export) or a component to add. A clicked component goes to the right of the one selected (so adding client, gateway, service and database in turn builds a row), otherwise to a free spot in the middle of the view; it never lands on another component, and the view follows it. Drag from a handle to connect two components. The inspector edits the selected component (tier, replicas, configuration) or connection (sync or async, what it carries, calls per request, network hop latency), and the Overview tab holds design-wide settings such as availability zones. Press `?` for every shortcut: undo and redo, duplicate (the copy is placed beside the original), delete (with Undo in the message), `S`/`A` for sync or async connections, `F` to fit and `L` to tidy the layout. While the view shows the whole design it stays fitted when the window or the results dock changes size; once you pan, zoom or focus a component, the view stays where you put it until you press `F`. On a small canvas the minimap hides. A component's subtitle shows its size (for example `compute.medium`); a component without a size shows its type once you rename it, otherwise its ID. Hover it for the full type.
- **See it computed.** Every edit is recalculated in your browser at once. Components show their utilisation and health (colour, icon and text), and the verdict row shows Throughput, Latency and Budget, each passing or failing. Click a failing check to select the component that limits it. Click a dock tab to open it. Selecting a queue or stream shows its Queue section in the inspector: peak backlog, drain time, oldest message age and retention. Each component also has a health ring and a text such as "80% cpu · Warning" (click it to open the inspector); a legend explains colours and icons, and the critical path and the cache-miss path can be drawn on the canvas. Connections show their traffic and hop latency. The results dock has metric cards, the cost of every line with its official price link (a third-party API or payment provider says "billed by the provider" instead; the lines add up exactly to the total), the latency of each path with the critical path marked, the **peak timeline** (traffic, latency, queue backlog and the overlap warning band over the day) and the design's messages. If the engine data in your browser is older than the server's, a banner says "Engine data out of date — reload".
- **Explain this number.** Click a number (a utilisation, a latency, a cost line) to open the run inspector: its formula, its inputs (each one clickable when it has its own derivation), the catalog entries and prices used, the assumptions and the run's hashes. Compare two runs with the delta chip; `/p/<project>/runs/<run>` opens a stored run directly. **Reference** (`/reference`) lists every formula, catalog entry, price and assumption, sortable and filterable.
- **Workload.** The workload bar holds RPS, read share, payload size, monthly budget and maximum latency; Advanced holds the daily peak, the async completion target, load shedding and a nightly batch (records per run, window, runs per month and records per file). Values that come from the sample or a default carry a chip naming their origin; "Use as my value" confirms one without changing the number. The assumptions chip lists every assumption the engine applied.
- **Save and history.** Changes save automatically 2 seconds after you stop editing. The status bar shows Unsaved, Saving…, Not saved (click to retry), Saved · has issues, Unverified (click to verify) or Verified. History lists the versions; restoring one makes it a new version and offers Undo. If the project changed in another tab, your edits are merged; you choose "Keep mine" or "Discard mine" only for a component the other side deleted.
- **Policy checks.** The results dock's **Messages** tab lists the design checklist for every edit (G5: for example a single-AZ database, a queue without a dead-letter queue, a public entry without a WAF, a hot partition), each with its severity, the component it names and the threshold it compares against, marked "this edit". Click one to select its component. Below the list, **requirement coverage** (G4) either says "No confirmed requirements: requirement coverage (G4) is not assessed" (never 100%) or lists each must-capability gap and each violated MUST rule with the reason. The samples B.3–B.6 open with their confirmed requirement, so their coverage shows at once; the I1 checkout has none. Two cost checks need extra engine runs the server makes after a save (COST-04 serverless break-even and COST-06 DynamoDB provisioned capacity); they appear marked "saved version". Checks are advice: they never change a verdict.
- **AI runs.** A "Simulated AI" banner shows when AI runs on fixtures. The editor's **AI runs** panel lists the project's background runs (kind, status, duration, model calls, tokens, cost from the budget ledger, engine runs, and whether they were simulated, live or replayed), opens each one's trace timeline with every model call, its prompt record (redacted, kept 7 days, members only) and engine runs, shows the team's AI budget, and lists recorded runs to **Replay** in this project (labelled "Replayed", at no cost). Team members can **Publish for judges** after a confirmation. After each AI draft a **Design review** run follows by itself.

- **Traffic surge.** The row below the verdict sets the traffic to 1×, 3×, 5× or a custom multiple of the saved workload, sustained or as a burst. The whole editor then shows the design at that load, and the row names the three busiest components and the load at which the design breaks. At any load above 1×, owners, admins and editors also get a summary of the new bottlenecks, the cost to survive with the sizes it needs, and any structural limit. Your saved design and workload never change; 1× returns to them. An older summary says "From before your latest edits" with **Recompute**, and the PDF export needs 1×.
- **Scale, swap and compare.** Choose **Fix…** beside a busy component, or **Scale…** or **Swap…** in the inspector. One table shows your design beside each option at the traffic on screen: verdict, monthly cost, capacity, "Breaks at", latency and notes, with every change against your design. A swap your confirmed requirements rule out stays listed with its reason. **Add to compare** collects up to four options or saved versions for **Compare**. **Recommended** marks the best option that meets every target; when none does, a card names the closest option and the next change to try. **Apply** puts an option into your design at its saved workload and targets, in one step you can undo. On the checkout sample, swapping the API Gateway for a load balancer takes the cost from $3,341.34 to $946.14 a month.
- **Failure tests.** **Failure tests** in the traffic row lists five: lose an availability zone, the database primary or one instance, empty the cache, or slow a dependency. Pick a component and the whole editor shows the design with that failure at the traffic on screen; a strip gives the capacity and latency before and after and **What happened**, and **Reset** returns to your design. The same window runs the **N+1** check: each loaded pool loses one instance and each database its primary, one at a time. "Keeps working" looks at throughput and latency; the budget has its own column. **Verify** has the server repeat a row. A test never changes your design, its cost or its history, and it cannot be applied. On the checkout sample the design survives losing an app instance but not the database.
- **Decision report.** Choose **Generate decision report** in the surge row or beside a scale, swap or compare table. The report gives the decision, the options with their verdicts, cited points for and against each one, risks, what would change the decision, and the sources. Every figure opens its calculation. Opening the same comparison's report again costs nothing. When the AI text is missing, the decision and the figures are still shown. **Copy report** copies the text with its sources; adding it to the PDF is not built.

- **Assistant.** Start a project with "Describe it", or open **Assistant** in the editor. It drafts a design from a description and asks about anything important that is missing, answers questions about the design (what it is made of, how secure or reliable it looks, and why a figure is what it is) with figures you can open, and holds the requirements checklist. A draft changes the canvas only when you choose Apply, and you can undo it; after an undo, **Apply it again** brings the draft's version back. In the Simulated AI preview only the example questions, descriptions and designs have prepared answers; anything else stops with a message that says so.
- **Stands for.** The components list has no payment provider, outside API, schedule or workflow. Draw one with an ECS (Fargate) service, a Client or a Lambda, then set **Stands for** in the inspector, so the checks and the AI know what it is. It does not change load or cost.
- **What a draft reads from your text.** Write as you would to a colleague: "traffic triples for half an hour, 10 times a month" "2% of payments are flagged for review" or "photos of 80 KB". If the text gives no traffic, you are asked for it, with a typical value to pick. The draft lists what it assumed because your text does not say, and any figure it could not use, so check those first.
- **Outside companies.** A component that stands for a payment provider or an outside API costs you nothing itself, because its owner pays for it. You pay for the data you send there: internet transfer and, from services in your network, NAT gateways. Set **Data per call** on the connection when those calls are larger or smaller than your usual payload, and draw one component for each company you ask at the same time. If your requirement names a number, such as "three outside bidders", an AI draft with fewer of them says so.
- **Items per file.** File storage charges for every file. On a connection into S3, set **Items per file** to 1 when each item is a file, such as a photo, or higher when a worker collects small records, such as log lines, into one file. An AI draft assumes 100 for collected records.
- **Traffic assumptions.** Not every request goes everywhere: only some visitors search, and only some changes become an order. An AI draft assumes a share for each of these and lists them beside the draft, marked **Assumed**. They are our estimates, not measurements. Once the design is on the canvas you can change one, there, in the inspector with nothing selected, or on the connection itself. Cost, load and targets update at once and nothing is charged. AI answers written before the change are marked, with a button to run them again.
- **Find the lowest cost.** In the Assistant's **Optimise** tab, start from your design, from numbers or from a description, and choose what must stay. The AI Architect tries changes and sizes and proves the cheapest design that meets every target among them. You see both designs side by side and apply the result in one step you can undo. If the search stops early, **Continue search** goes on without an AI call. If your design, requirements or traffic changed meanwhile, the result is not applied: run it again, or keep it as your own edit without a savings claim.
- **Design review.** In the **Review** tab, **Run review** asks a second AI for weaknesses the checks cannot see. AI drafts and Architect results are reviewed by themselves. **Fix** starts the Architect with the suggested change, **How do I solve this?** fills in a question for **Ask**, which you send yourself; **Mark as done** is for work outside the diagram, such as in your code; **Dismiss** sets a finding aside. Findings stay after you edit the design, marked as older, until you review it again. Below it, **Found by the automatic checks** lists what the fixed design rules found, such as a database without a standby or a public entry without a firewall; these are checked at every save and use no AI. A database without a standby has **Preview fix**: it shows the cost, latency and capacity before and after, and changes the canvas only when you choose Apply, which you can undo. A review never changes a verdict.

Not built yet: password recovery, account deletion, templates, the checklist and live collaboration.

## 1. Concepts

**Availability:** Planned (hackathon) and Proposed (M1), as marked on each item.

- **Workspace.** The tenant (D-31). Every project belongs to exactly one workspace, and people join it through a membership with one role. Your session has one active workspace at a time. Content leaves a workspace only as a copy: a JSON export or a community post. Planned.
- **Member roles.** Owner, admin, editor and viewer, one per membership ([1.1](#11-roles)). Planned.
- **Platform administrator.** Runs the platform: workspaces, settings, usage and moderation. Sees no workspace content unless invited like anyone else. Proposed (M1).
- **Project.** One architecture, with its diagram, version history, requirements and results. Planned.
- **Template.** A seeded sample (I1, B3, B4, B5, B6, B10-01). Templates are global and read-only; "Use template" copies one into your workspace as an ordinary project. Planned.
- **Requirement document and revisions.** The project's requirements in five sections: overview, functional needs, workload and targets, constraints, and assumptions. Every save makes a new, immutable revision with its author and an optional change note. A **confirmed** revision is one whose targets the policy checks use, as in the hackathon design; an **agreed** revision is one that the requirement owner marked as agreed after review. Proposed (M1).
- **Version.** An immutable snapshot of the diagram. It records its parent, its origin (your edits, an AI draft, an approach, the Architect, a community copy and so on), its authors and its state: Invalid, Unverified or Verified. Verified means the server's canonical engine run matches the preview in your browser. Planned.
- **Approach set and approach.** Up to three verified candidate architectures (three by default) for one requirement revision, each built from a different pattern set, compared in a trade-off matrix. Proposed (M1).
- **Simulation and scenario.** A simulation is an engine run of one version: a preview in your browser and a canonical run on the server. A scenario changes one thing on a copy (a surge, a scaling option, a swap or a failure test) and runs the same engine. Your saved design changes only when you apply something. Planned.
- **Community post.** An immutable snapshot of one verified version that every signed-in SystemCraft user can view, copy and report. Proposed (M1).
- **AI provider key.** Your workspace's own AI provider: the API endpoint and API key of an OpenAI or Crest gateway account, entered once in the workspace settings. The workspace's AI requests then run, and are billed, on that account instead of SystemCraft's. You never choose models; SystemCraft picks them internally. Proposed (M1).

### 1.1 Roles

The requested roles map onto the workspace roles of D-31 without renaming them ([PLATFORM §3.1](./PLATFORM-ARCHITECTURE.md#31-identities-and-roles)):

| Requested role | SystemCraft role | Scope | Granted by |
|---|---|---|---|
| Tenant Administrator | Workspace `owner` or `admin` | One workspace: members, invitations, settings. The owner can also rename, transfer and delete it | The creator becomes owner; an owner or admin grants admin; only an owner grants owner |
| Tenant Member | Workspace `editor` (can change things) or `viewer` (read-only) | One workspace's projects | An owner or admin, by invitation or a role change |
| Platform Administrator | `platform_role = 'admin'` (M1) | The whole platform: workspaces, settings, usage, moderation. No access to workspace content | The bootstrap command, or another platform administrator |

- Only owners and admins invite (D-31). Nobody can give a role above their own, and admins cannot change owners. A workspace always keeps at least one owner.
- In M1, workspace settings decide who may approve, comment as a viewer and publish ([4.5](#45-workspace-settings)). A guest session for the judges exists during the hackathon only ([2.6](#26-judge-access-hackathon-only)). The full permission matrix is in [PLATFORM §3.2](./PLATFORM-ARCHITECTURE.md#32-permission-matrix).

## 2. Registering and signing in

**Availability:** Existing for sign-up (with first and last name fields, or through an invitation link), sign-in, sign-out and the judges' access code ([What works today](#what-works-today)). Proposed (M1) for password recovery and email verification.

### 2.1 Create an account

1. Open `/signup`, or the invitation link you were given.
2. Enter your email, your name and a password of 10–128 characters that is not your email address.
3. Sign-up is open by default everywhere: email and password only (D-46). If an administrator set the `auth.signup` gate to `invite_or_code`, the page also asks for the team access code, and without it or an invitation link sign-up is refused (`E_ACCESS_DENIED`); `invite_only` accepts invitation links only.
4. Submit. Without an invitation, SystemCraft creates your own workspace, "<name>'s workspace", with you as owner, signs you in and starts onboarding ([3.1](#31-new-user-creating-a-first-workspace)). With an invitation, you join the inviting workspace ([3.2](#32-user-invited-to-an-existing-workspace)). An email that already has an account is refused (`E_EMAIL_TAKEN`); sign in instead.

### 2.2 Sign in and sign out

1. Open `/signin` and enter your email and password.
2. A wrong email and a wrong password give the same message (`E_INVALID_CREDENTIALS`). After 5 failures from your network address, or for your email, within 10 minutes, sign-in is refused for a while (`E_RATE_LIMITED`). Wait for the time shown.
3. To sign out, open the account menu in the header and choose sign out. The session ends at once.

### 2.3 When your session expires

**Availability:** Planned (hackathon); the lifetime setting is Proposed (M1).

- A session lasts 12 hours from sign-in. In M1 a platform administrator can set it between 1 and 24 hours (`auth.sessionHours`). Idle expiry is Later (M2+).
- After expiry, requests are refused (`E_UNAUTHENTICATED`). Sign in again. The editor design sends you to the sign-in page and keeps your unsaved document in memory.
- A session also ends early when you sign out, reset or change your password, or delete your account. Removal from a workspace, a role change and a suspension end your sessions in that workspace only.

### 2.4 Forgot your password

**Availability:** Proposed (M1, ACC-02). The admin-link fallback is Planned as P1 (IAM-09) and scheduled in M1.

1. Open the forgot-password page (`/forgot-password`) and enter your email.
2. The page shows the same message whether or not an account exists, so it never reveals who has one.
3. If your account exists and email recovery is on, you receive a link. It works once and expires after 30 minutes. Asking again cancels any earlier unused link. You can ask 5 times an hour. If nothing arrives, check your spam folder; emails are retried for about an hour.
4. Open the link (`/reset-password`) and choose a new password.
5. Every session of your account ends. Sign in again with the new password.

- **Reset by an administrator.** In M1, only a platform administrator can issue a single-use reset link, after verifying who you are outside SystemCraft. Workspace owners and admins cannot. This is the fallback when the platform has no email provider (`auth.recovery = admin_link`); which provider M1 uses is open decision OD-3 ([PLATFORM §20.2](./PLATFORM-ARCHITECTURE.md#202-open-decisions)).
- **Recovery turned off.** A platform administrator can set `auth.recovery` to `off`. The design describes no other self-service path then.

### 2.5 Verify your email address

**Availability:** Proposed (M1, ACC-04). Optional and off by default; it applies when a platform administrator turns on `auth.requireEmailVerification`.

1. Sign-up sends a verification link to your email. It works once and expires after 24 hours.
2. A banner stays on screen until you open the link (`/verify-email`).
3. Until then, inviting others is refused (`E_EMAIL_NOT_VERIFIED`).
4. If the link expired, ask for a new one. You can ask 3 times an hour.

### 2.6 Judge access (hackathon only)

**Availability:** Planned (hackathon only, D-31). On the T1 host only.

1. On `/signin`, choose "Judge access" and enter the judge code. You need no account.
2. You land in the Judges workspace on a quick-start panel that follows the demo script: open the pre-loaded demo project, run the 3× surge, replay the published decision report and replay the Architect.
3. The guest session skips the welcome step and keeps no onboarding progress. The "Simulated AI" or "Live" label stays visible beside the panel.

## 3. Getting started

**Availability:** Planned (hackathon), decided in D-33; a home tour and an editor tour are Existing, replayed from the account menu rather than Help ([What works today](#what-works-today)) ([onboarding module](./implementation/modules/15-onboarding-and-templates.md#first-run-journey), [PLATFORM §10](./PLATFORM-ARCHITECTURE.md#10-onboarding-decided)). M1 adds no onboarding steps.

The journey is: arrive, welcome (only in a workspace you own), start screen, an optional tour, then the getting-started checklist. The target is a verified result within three minutes of signing up.

### 3.1 New user creating a first workspace

1. Sign up ([2.1](#21-create-an-account)). SystemCraft creates your workspace with you as owner.
2. **Welcome.** On your first sign-in to the workspace you own, name it (pre-filled "<first name>'s workspace") and, if you like, copy an invitation link for teammates. You can skip this step; it shows only once.
3. **Start.** Under "Create your first architecture", choose one start:
   - **a template:** I1 web app, flash-sale checkout, booking marketplace, data pipeline, SaaS multitenancy or B10-01 sizing. Each card shows its purpose, its number of components and its workload. "Use template" copies it into your workspace and opens it;
   - **Describe it:** an AI draft from your own description ([6.5](#65-describe-it-the-ai-draft));
   - **Import JSON:** a SystemCraft JSON export ([5](#5-projects-and-versions));
   - **Blank canvas.**
4. **Tour.** On your first project, take the optional tour or skip it ([3.5](#35-tour-checklist-resuming-and-empty-states)).
5. **Checklist.** Work through the getting-started checklist.

### 3.2 User invited to an existing workspace

1. Open the invitation link. The invitation page shows the workspace, who invited you, your role, the expiry and, if one is named, the project. An unknown, expired, used or revoked link is refused (`E_INVITE_INVALID`); ask for a new one.
2. Sign up, or sign in if you already have an account.
3. You land in that workspace, and in the named project if there is one. That workspace becomes your active workspace.
4. There is no welcome step, because you are not the owner. The start screen, tour and checklist work as in [3.1](#31-new-user-creating-a-first-workspace).

### 3.3 Owner or admin setting up and inviting members

1. In the welcome step, name the workspace and copy the invitation link it offers.
2. Send the link yourself. SystemCraft does not email invitations.
3. Open Settings → Members (`/settings/workspace`) to choose roles, create more links and revoke them ([4.3](#43-members-and-roles), [4.4](#44-invitations)).
4. In M1, review the workspace policies and usage on the same settings page ([4.5](#45-workspace-settings)).

### 3.4 Existing user creating another project

1. Open the start screen (`/`). It lists your projects first, with Open and Rename.
2. Choose "New project", or one of the same four starts: a template, Describe it, Import JSON or Blank canvas. The header "Project ▾" menu also has New project.
3. The tour does not repeat. Restart it from Help (`?`) if you want it again.

### 3.5 Tour, checklist, resuming and empty states

- **The tour.** Five steps on your first project: the palette; connecting components, with sync and async edges; the workload bar; results and Explain this number; scenarios and the Advisor. A sixth step, on presence, appears once the workspace has a second member. Use Next, Back or Skip tour; Esc closes it and returns focus where it was. It never blocks the canvas, and it works with the keyboard, a screen reader and reduced motion. Restart it from Help (`?`) with "Restart tour".
- **The checklist.** A collapsible panel in the left rail with a progress ring and eight items: add a component · connect two components · set the workload · see a verified result · run a surge · ask the Advisor · invite a teammate · export. Each item links to its action and completes from what you actually do. You can dismiss it and reopen it from Help.
- **Resuming.** Your welcome, tour and checklist progress is saved for you and the workspace, so it is still there when you return. Each workspace has its own progress.
- **Empty states.** An empty canvas points to the palette and the templates. An empty history explains versions. An empty Advisor suggests three questions. M1 features introduce themselves the same way, for example "No requirements yet" on the requirements panel. Whether the tour and checklist should cover requirements and approaches is open decision OD-5; for M1 they stay unchanged.

## 4. Workspaces

**Availability:** Existing for creating, switching, renaming, members with roles, invitation links, the activity list and the default invitation role ([What works today](#what-works-today)); invitations are links you send yourself, as email delivery is not built. Proposed (M1) for the other workspace settings, deletion and suspension.

### 4.1 Create and switch

1. Create a workspace and give it a name. Any signed-in user can; you become its owner.
2. Switch workspaces with the switcher in the header. Project lists, template copies and new projects use the active workspace.
3. If you open a link to a project in another workspace that you belong to, SystemCraft offers to switch. A project in a workspace you are not working in answers "not found" (`E_NOT_FOUND`), never "forbidden", so an ID reveals nothing.

### 4.2 Rename and transfer ownership

- Only the owner renames the workspace.
- To transfer ownership, make another member an owner; only an owner can. Then change your own role if you wish.
- Removing or demoting the last owner is refused (`E_LAST_OWNER`), and the last owner cannot leave.

### 4.3 Members and roles

1. As an owner or admin, open Settings → Members. It lists every member and their role; in M1 a workspace has at most 50 members by default (`usage.members`).
2. Change a role, or remove a member. Nobody can give a role above their own, and admins cannot change owners.
3. The change takes effect at once: that member's sessions in the workspace end, and their live editing connections close ([8](#8-editing-together)).

### 4.4 Invitations

Only owners and admins invite, as decided in D-31. Editors and viewers cannot, and no setting changes this.

1. In Settings → Members, create an invitation. Choose the role and, optionally, a project to open after acceptance.
2. Copy the link. It is shown only once.
3. Send it yourself. No email is sent, in the hackathon or in M1.
4. Revoke it from the invitation list if it should no longer work.

Each link is single use and valid for at most 7 days. Accepting the same invitation twice changes nothing. When email verification is required (M1), verify your email before inviting ([2.5](#25-verify-your-email-address)). Details: [identity module](./implementation/modules/06-accounts-workspaces-and-access.md#tenancy-model).

### 4.5 Workspace settings

**Availability:** Proposed (M1, ADM-07).

Owners and admins change these on the workspace settings page; every member can read them. A change takes effect within 30 seconds, applies to the next AI job (never a running one) and is audited with its old and new values. Only the four M1 features in the table can be switched off; live collaboration and the AI assistant have no off switch.

| Setting | Default | Choices |
|---|---|---|
| Default invitation role (`workspace.defaultInviteRole`) | Editor | Editor or viewer |
| Approver roles (`workspace.approverRoles`) | Owner, admin | Any of owner, admin, editor |
| Viewers can comment (`workspace.viewersCanComment`) | On | On or off |
| Community publishing roles (`workspace.communityPublishRoles`) | Owner, admin | Any of owner, admin, editor; none turns publishing off |
| Default approach count (`workspace.approachesDefault`) | 3 | 1 up to the platform maximum |
| Feature opt-outs: approaches, discussions, approvals and community | On; community off | A workspace can turn each one off, but cannot turn on a feature that the platform has off |

**Usage against limits.** The page shows members, projects, AI jobs a day, approach sets a day, AI spend a day and community posts against their limits. You see a warning at 80%. At 100% the action is refused (`E_USAGE_LIMIT`) until the reset time shown; daily limits reset each day, total limits do not. A workspace can lower its limits but not raise them. To raise one, ask a platform administrator for a quota override. A value outside its bounds is refused (`E_SETTING_INVALID`). The defaults are in [16.1](#161-default-limits) and in the [settings catalogue](./PLATFORM-ARCHITECTURE.md#134-settings-catalogue).

### 4.6 Delete a workspace

**Availability:** Supported (D-51), except the automatic purge and restore, which are proposed (M1, ADM-04).

1. As an **owner**, open Workspace settings → **Danger zone** → **Delete workspace**. Admins, editors and viewers do not see it.
2. Read the warning: **every project in the workspace is removed**, with its versions, results, reports and AI runs; every member loses access at once; its invitation links stop working and its saved AI keys are destroyed.
3. Type the workspace's exact name and choose **Delete workspace**. You land in another of your workspaces; every other member is moved the same way, and someone with no other workspace gets a new one of their own.
4. The data is kept for 30 days (`retention.deletedWorkspaceDays`) and then purged. Restoring within that time is a platform administrator's job (proposed).

**Your default workspace cannot be deleted.** The workspace created when you signed up is your default: its Delete button is disabled, and the API refuses it (`E_DEFAULT_WORKSPACE`). The Judges workspace cannot be deleted either.

### 4.7 Suspension

**Availability:** Proposed (M1, ADM-04).

Only a platform administrator suspends or reactivates a workspace, always with a reason ([PLATFORM §4.1](./PLATFORM-ARCHITECTURE.md#41-tenant-model-and-lifecycle)). While it is suspended:

- its data is kept, and its community posts stay published;
- your sessions lose that workspace, and its live editing rooms and streams close;
- its queued jobs are cancelled, and its running jobs stop at their next step;
- every request to it is refused (`E_WORKSPACE_SUSPENDED`), and the app shows a suspended message;
- your other workspaces keep working.

### 4.8 Use your own AI provider key

**Availability:** Supported (D-50). OpenAI everywhere; the Crest gateway where the server has its address (`CREST_GATEWAY_URL`).

Owners and admins can run the workspace's AI on their own key. Every AI request in the workspace then uses it: drafts, Advisor questions, reports, the reviewer and the Architect. You choose **OpenAI** or the **Crest gateway** and paste the key; SystemCraft picks the address and the models itself.

1. On the home page, the **AI** card shows what the workspace uses. Choose **Set up your AI key** (owners and admins), or open Workspace settings → **AI provider**.
2. Pick **OpenAI** or **Crest LLM gateway** in the **Provider** dropdown (Crest is greyed out where the server has no gateway address), paste the key into **API key**, then choose:
   - **Save & test**: SystemCraft asks the provider for its model list, which costs nothing. If the key works, it is saved encrypted, becomes the workspace's AI at once, and a green banner says *"Your … API key is configured. You are ready to use the AI features."* If not, nothing is saved and the message says why: the provider rejected the key, the account cannot use the models SystemCraft needs, or the provider did not answer (the Crest gateway answers only on approved machines, such as the Crest VM over the VPN).
   - **Save**: stores the key without contacting the provider, marked **Not tested**; AI features use it straight away, and its first rejection marks it **Rejected**.

   The field is cleared either way.
3. **Test connection** (in the form, or on the home page's AI card) checks the saved key. A key the provider now rejects is marked **Rejected** and the banner turns red.
4. To change the key, paste a new one and check it. **Use the platform's AI instead** switches back without deleting the key; **Use this provider** switches to it again. **Remove key** deletes it.

What to know:

- **Your key is never shown again**: only its last four characters. Nobody can read it back, not other members and not the API.
- **Members** see which AI is in use but cannot change it.
- **Costs** are billed by your provider and do not count against the team's AI budget.
- **No silent switch.** Requests already running keep the key they started with. If the key is removed or rejected, they stop; SystemCraft never moves your work onto another key.
- **When the chosen key is missing or rejected**, new AI requests are refused (`E_PROVIDER_KEY_REQUIRED`) until an owner or admin fixes it. Everything else keeps working.
- **At most 5 key checks** per workspace in 10 minutes.

## 5. Projects and versions

**Availability:** Planned (hackathon); create, rename, switch, version history, states and restore are Existing, and so is sharing one project by email with an editor or viewer role ([What works today](#what-works-today)). Owners, admins and editors make changes; viewers read. Duplicate is P1.

- **Create.** From the start screen, or "Project ▾" → New project ("Untitled architecture"). The other starts are in [3.1](#31-new-user-creating-a-first-workspace). In M1 a workspace holds at most 200 projects by default (`usage.projects`).
- **Scale with traffic.** On a service or worker, turn on **Scale with traffic** in the inspector to run more copies only during a peak. Set the fewest and most copies and the target load. It saves money only when the workload has a peak.
- **Panel sizes.** Drag the border between the components list, the canvas, the inspector and the results dock to resize them (or focus a border with Tab and use the arrow keys). Your browser remembers the sizes. On a narrow screen the side panels open as drawers instead. The **Assistant** and **AI runs** sheets resize the same way from their left edge (double-click it to go back to the default width); on a phone they fill the screen.
- **Rename.** "Project ▾" → Rename, or Rename on the start screen. Names are limited to 60 characters (`E_TEXT_LIMIT`).
- **Switch.** "Project ▾" lists the most recent projects (8 by default, the `editor.recentProjects` setting) and All projects. Before you leave a project, the editor makes sure your changes are saved.
- **Export.** "Project ▾" (or ⌘K) offers **Export as PNG** and **Export as SVG** (the whole diagram, including parts outside the view, with health text and a legend; prices are left out because an image cannot keep their sources), **Export as PDF report** and **Export as JSON** for editing and re-import. The PDF needs a verified design: it holds the diagram; the workload, constraints and peaks with each value's origin; the verdict per regime; node metrics; cost lines with clickable official price links and the snapshot date; assumptions; and capacity sources. Every number in it links to the run inspector with the same value. The decision report is not in the PDF yet (planned); copy it from its dialog with **Copy report**. A file never gives anyone access to your project. Labels, workload, requirements and configuration can be sensitive, so review them before you send a file. Details: [ARCHITECTURE §6.10](./ARCHITECTURE.md#610-export-and-import).
- **Import.** "Import JSON" accepts a SystemCraft JSON export only. SystemCraft validates it and re-runs it with its pinned versions. It reports an invalid graph (`E_GRAPH_INVALID`), a missing catalogue or pricing version (`E_BUNDLE_MISSING`) or an unknown component variant (`E_UNKNOWN_VARIANT`, with a suggestion), and never substitutes silently. Before you import, the dialog shows what the file holds (components, connections, assumed values, whether it was verified) and warns when it needs a catalogue or pricing version this server does not carry. If the server refuses the file, the dialog lists the reasons. "Optimise this design" after a verified import arrives with the AI Architect ([10.1](#101-the-ai-architect)).
- **Version history.** The History drawer lists versions with their authors, origin and state. The server makes a version from the live document after 2 seconds without edits (the `editor.autosaveIdleMs` setting; 10 seconds at most). Compare two versions to see the nodes and edges added, removed or changed.
- **States.** The status bar shows Invalid (with the issues), Unverified (one automatic retry, then a Verify button) or Verified.
- **Restore.** Choose an older version in the History drawer and restore it. It becomes a new version in the live document for everyone; history is never rewritten. Viewers cannot restore (`E_FORBIDDEN_ROLE`).
- **Move.** Moving a project to another workspace means copying it: export and import, or a community post.
- **Delete.** Open the project menu in the editor, or the ⋯ menu on a project card, and choose **Delete project**. Type the project's name to confirm. The person who created a project, and every owner and admin of the workspace, can delete it; other editors and viewers cannot. A deleted project disappears from every list and link, and **Undo** in the confirmation message brings it back for an hour. Versions, runs and AI history are kept, not erased; only deleting the whole workspace ([4.6](#46-delete-a-workspace)) removes data for good (D-49).

## 6. Requirements

**Availability:** Proposed (M1, module 14, D-38), except [6.5](#65-describe-it-the-ai-draft), which exists.

Everything in a project is visible to every member of its workspace. M1 adds no per-project access lists; restricted projects are open decision OD-2 ([PLATFORM §20.2](./PLATFORM-ARCHITECTURE.md#202-open-decisions)). Owners, admins and editors write; viewers read.

### 6.1 Write and save the document

1. Open the project's requirements panel. A project without requirements says "No requirements yet. Write them here or describe the system and let the AI draft them".
2. Write the five sections as plain text: overview, functional needs, workload and targets, constraints, and assumptions. Each section holds at most 8,000 characters (`E_TEXT_LIMIT`). Workload and targets are also kept as structured fields.
3. Add a change note if you like, then save. Each save is a new revision (rev 1, 2, …), with you as its author.
4. If a colleague saved first, your save is refused (`E_STALE_REQUIREMENT`) and you see the difference. Reload, merge your change and save again.

### 6.2 History, owner and agreed revisions

- **History and diff.** Every revision shows its author and change note. Compare any two revisions section by section.
- **Requirement owner.** The project's creator by default. The requirement owner answers for the document and marks revisions as agreed. A workspace owner or admin can transfer the role to another member.
- **Mark a revision as agreed.** The requirement owner, a workspace owner or an admin does this after review. It is refused while blocking questions are open (`E_QUESTIONS_OPEN`).
- **Confirmed revisions.** Approach sets and approvals need a confirmed revision: one whose workload and targets were confirmed, as in the requirements checklist of [6.5](#65-describe-it-the-ai-draft). Only a person confirms: choose Confirm when you save, as in the checklist. A save without it keeps the previous revision's state, and so does a revision created by answering questions. The AI never confirms a revision for you.
- **Older results stay as they were.** A newer revision never rewrites earlier results. An approach set from an older revision is marked "based on rev N (current rev M)".

### 6.3 Answer clarifying questions

Code finds conflicts and missing targets, the AI phrases them as questions, and code decides which ones block. Editors can also ask a question of their own (up to 1,000 characters).

| Kind | When | What you can do |
|---|---|---|
| Blocking | Two values conflict for the same target, or the workload or a core target is missing with no default | Answer it, or choose "Proceed with this assumption", which records the assumption in the revision. It cannot be dismissed |
| Assumption | A default was applied | Answer it, or confirm the assumption |
| Informational | Anything else | Answer it, or dismiss it with a reason |

1. Open the questions panel, or the "Open questions in my projects" list.
2. Answer, assume or dismiss each question; any editor can. One batch of answers makes one new revision. Viewers cannot answer; whether they should is open decision OD-4.
3. While blocking questions are open, nothing runs: an approach set shows "Waiting for answers". As soon as an editor answers them or chooses "Proceed with this assumption", which makes one new revision, generation continues automatically on that revision. There is no time limit.

### 6.4 Share and request reviews

Sharing means one of three things:

1. **Point members at the document.** Every member can already see it.
2. **Request a review.** Choose the subject (a requirement revision, an approach set or a version), 1–10 members as reviewers, and an optional note. Reviewers find it under "Needs my review" and respond "reviewed" or "changes requested", with an optional comment. The requester, an owner or an admin closes or cancels the request.
3. **Invite someone to the workspace, naming the project** ([4.4](#44-invitations)). Reviewers must be members, so invite an outsider first.

Viewers can respond to reviews while `workspace.viewersCanComment` is on (the default). Notifications are in-app lists only: "Needs my review" and "Open questions in my projects". Email notifications and @mentions are Later (M2+).

### 6.5 Describe it: the AI draft

**Availability:** Existing, in the developer build. Owners, admins and editors.

1. On the start screen choose Describe it, which creates a blank project and drafts into it, or open the AI draft inside a project.
2. Type the requirement (up to 2,000 characters), or start from an example chip.
3. Follow the staged progress. If the text has conflicting targets or misses a required value, a clarification form asks you to choose. No graph is drafted until you answer.
4. The draft arrives as a checked proposal, labelled "Valid and engine-verified" or "As built — does not meet the target" with its failed checks. It is never called the best or the optimal design.
   A draft over your budget is made cheaper where that costs nothing you asked for, such as leaving out a gateway nobody needs. The summary says what changed.
5. Choose Apply. The draft becomes one new version, and Undo reverts it in one step. The explanation and the review may arrive later; they never block Apply.
6. Review the requirements checklist beside it: edit values, check the trait chips and the "Assumed" chips, and choose Confirm. In M1 the draft also fills the requirement document's sections from its text ([ARCHITECTURE §10.5](./ARCHITECTURE.md#105-ai-first-draft)).

## 7. Requesting architecture approaches

**Availability:** Proposed (M1, module 13, D-39). Owners, admins and editors request and apply; every member reads. Hidden when `features.approaches` is off.

### 7.1 Request an approach set

1. Open the project's approaches panel and request an approach set.
2. In the request dialog, choose the confirmed requirement revision and the number of approaches: at most 3, defaulting to the workspace setting.
3. Submit. If the revision has open blocking questions, nothing runs yet: the set shows "Waiting for answers" until an editor resolves them ([6.3](#63-answer-clarifying-questions)).

A request can be refused by the admission limits: active AI jobs (`E_QUEUE_FULL`), AI jobs per 10 minutes (`E_RATE_LIMITED`), approach sets per day (`E_USAGE_LIMIT`), or a full platform queue or an estimated wait of more than 5 minutes (`E_BUSY`, with a time to retry). See [16](#16-limits-and-messages).

### 7.2 Follow progress

- **Queue.** The job shows its position and an estimate, for example "3rd in line, about 1 minute". The position counts only the jobs ahead of yours and reveals nothing about other workspaces.
- **Waiting for answers.** Nothing runs while blocking questions are open. When an editor answers them or chooses "Proceed with this assumption", generation continues automatically on the new revision. There is no time limit.
- **Waiting for the AI provider.** When the provider is busy or down, the job stays in the queue with its position and an estimated time. It does not fail for up to about 10 minutes in total; after that it fails with `E_GATEWAY_UNAVAILABLE`. Deterministic features keep working.
- **Partial results.** Approaches appear one by one as each finishes, so a slow or failed approach never hides the others.
- **Not produced.** An approach that still fails validation after repairs is reported as not produced, with its reasons. It is never shown as a valid design, and the set is marked degraded.
- **Template approach.** When the AI provider stays unavailable past those 10 minutes and a reference template fits your requirements, the set finishes as degraded with one labelled template approach instead of failing. It has no AI pros and cons, and you can apply it like any other approach; the new version is labelled as coming from a template.
- **Smaller sets.** If fewer distinct pattern sets apply, the set is smaller and says why.
- **Time.** An attempt runs for at most 150 seconds. A second attempt resumes from checkpoints and repeats no paid step.

### 7.3 Read the trade-off matrix

Every value comes from engine runs and checks on each sized approach, at the same workload ([PLATFORM §7.4](./PLATFORM-ARCHITECTURE.md#74-trade-off-analysis)):

| Dimension | What it shows |
|---|---|
| Verdict | At 1× and at the peak, with the binding check |
| Monthly cost | With its pricing status: priced, partly priced or unavailable |
| Latency | The slowest synchronous path at the peak |
| Headroom | The highest utilisation at the peak, and "Breaks at" |
| Resilience | Failure tests passed, out of five, and the N+1 result |
| Coverage and checklist | Mandatory gaps against the confirmed requirement; checklist findings by severity |
| Size and complexity | Components, distinct families and managed services |
| Cheaper design | Whether a cheaper verified variant exists, none was found, or the search was incomplete |
| Qualitative labels | Labels from knowledge cards, such as operational complexity. Labels, not scores |

- There is no weighted score. An approach that is worse or equal on every measured dimension is marked dominated. You can sort the matrix, and selecting any number opens Explain this number with its run and derivation.
- The recommendation is deterministic: feasible approaches first, then lower monthly cost, larger latency margin, more headroom, lower operational effort and a stable ID. If none fits, the matrix shows the no-fit action instead. An unpriced approach shows its cost as unavailable and is never ranked by price. The AI writes cited pros and cons; it cannot change the recommendation.

### 7.4 Compare, apply and request a review

1. Compare the approaches' diagrams side by side. They are read-only.
2. If you want a written comparison, ask for a decision report over the approaches.
3. Apply the approach you choose. It becomes a new version in the live document, and every member sees it at once. Only produced approaches can be applied. If the head changed in the meantime, the apply is refused (`E_HEAD_CHANGED`) with the difference.
4. Request a review of the approach set ([6.4](#64-share-and-request-reviews)), or discuss it ([12.1](#121-discussion-threads)).
5. Refine the applied design together ([8](#8-editing-together)) and optimise it ([10.2](#102-optimise-a-shared-or-approved-version)).

## 8. Editing together

**Availability:** Planned (hackathon), decided in D-32 ([collaboration module](./implementation/modules/16-real-time-collaboration.md#shared-document), [PLATFORM §9](./PLATFORM-ARCHITECTURE.md#9-real-time-collaborative-editing-decided)). Offline edits that survive a reload, follow mode and node comments are P1 ([COL-08](./implementation/modules/16-real-time-collaboration.md#col-08)), not planned.

1. **Open the same project as your colleagues.** The server checks your membership and role before it sends anything. A user from another workspace is disconnected before any data is sent. Up to 50 people can be in one project.
2. **See who is there.** The header shows avatars and "N editing". The canvas shows coloured cursors with names and coloured outlines on other people's selections. The inspector says when someone else is editing the same field. A screen reader announces who joins, and colour never carries meaning on its own.
3. **Watch the connection chip.**
   - **Live:** your changes reach the others well under a second later.
   - **Reconnecting:** the connection dropped. When it returns, your copy resyncs.
   - **Offline (changes will sync):** keep working; your changes sync when the connection returns. Do not reload the page while offline: edits that survive a reload are P1 and not planned.
4. **Edit as usual.** When two people change things at the same time:
   - different nodes, edges or fields: both changes apply;
   - the same field: the last writer wins, and the inspector briefly shows who changed it;
   - a delete against an edit: the delete wins. An edge left without an end is removed, with a notice that names who deleted the node;
   - moving nodes never conflicts with editing them, because positions are kept apart from settings.
5. **Undo is yours.** Undo and redo affect only your own changes, never a colleague's.
6. **AI results arrive as one change.** When someone applies an AI result, everyone sees it. Its Undo reverts only what nobody has edited since, and lists the conflicts.
7. **Versions are made for you.** The server saves versions with every author's name ([5](#5-projects-and-versions)). Your Verified badge appears when your preview matches the server's run.

- **Viewers** see the live diagram, the cursors and the presence list, but cannot change anything. Their edits are dropped.
- **Losing access mid-session.** If an owner or admin removes you or changes your role, your live connection closes at once and your sessions in that workspace end. Sign in again. After a role change you continue with the new role; after removal, that workspace's projects are not found.

## 9. Running simulations

**Availability:** Planned (hackathon); the workload controls, the surge, scaling, swaps, the compare view, the five failure tests and the N+1 sweep are Existing ([What works today](#what-works-today)). Owners, admins and editors run scenarios. Details: [ARCHITECTURE §9](./ARCHITECTURE.md#design-scenarios) and [§6.7](./ARCHITECTURE.md#67-scenarios-and-compare-view).

- **Workload controls.** The workload bar keeps RPS, read share, payload size, monthly budget and maximum latency in view; Advanced holds peaks and other options. An applied default shows an "Assumed" chip naming its source; "Use as my value" confirms it without changing the number.
- **Surge 1×, 3×, 5× or custom.** One click previews in your browser, then runs on the server. New bottlenecks pulse, and a summary shows the cost to survive, any structural limit and "Breaks at". Every multiplier starts from the saved workload.
- **Vertical versus horizontal scaling.** From a bottleneck, the scale dialog compares a larger tier, more replicas and a mix, each with its change in cost and capacity. "Apply this option" saves it as a new version at your saved workload.
- **Component swap.** Compare a swap side by side: relational database to DynamoDB, compute to Lambda, a synchronous call to a queue-backed worker, or API gateway to ALB. A blocked target stays visible with the rule that blocks it.
- **Five failure tests.** Lose one instance, cold cache, primary database failure, dependency slowdown and availability-zone loss. Each changes one assumption on a copy, and Reset returns to the original. They are diagnostics: never ranked and never applied ([ARCHITECTURE §9.4](./ARCHITECTURE.md#failure-tests)).
- **N+1 sweep.** Tests losing one instance of each loaded pool and each relational primary, one row at a time from the same starting point. The budget check is shown apart from survival.
- **Compare view.** Up to four columns: the current design, a surge, a scale or swap option, or saved versions. Only an eligible recommendation gets a badge; otherwise a no-fit card offers "Try …" or the Architect.
- **Explain this number.** Select any number to open its derivation: the formula, inputs, capacity and price sources, regime and run.

## 10. Optimising an architecture

**Availability:** Planned (hackathon) for the AI Architect. Proposed (M1) for optimising shared versions and for the lineage panel.

### 10.1 The AI Architect

**Availability:** Planned (hackathon). Owners, admins and editors. Details: [ARCHITECTURE §10.8](./ARCHITECTURE.md#108-ai-architect-d-07) and [§10.8.1](./ARCHITECTURE.md#1081-optimise-an-existing-or-shared-design).

1. Open the Architect from the header, from "Fix…" on a bottleneck, or from "Optimise this design" after an import.
2. Choose a mode: improve the current design, design from a requirement (an AI draft first) or design from numbers only.
3. Follow the timeline. Each candidate is kept or rejected with a reason, and a chart shows the best verified cost so far. Each attempt is limited to 60 seconds.
4. Read the result. OPTIMAL means the lowest cost within the declared search space. INFEASIBLE names what stands in the way and, when it is only the budget, the lowest budget that works. INCOMPLETE offers "Continue search" and never Apply; "Use this design" puts the best design so far on the canvas as your own edit, without a claim that it is the cheapest.
   A result about an earlier version of the design says so at its top.
5. Apply appears only for a certified result that is strictly better and fully priced. After it applies, the toast shows "Applied · Undo · View diff".
6. If the design changed while the search ran, apply is refused (`E_PROOF_STALE`). Choose "Re-run the Architect on the current design" or "Save the proposed design as my edit", which is labelled "Your edit — not certified, no savings claim".

### 10.2 Optimise a shared or approved version

**Availability:** Proposed (M1, APR-06). Owners, admins and editors.

1. Choose "Optimise" on any version: the head, an approved version, a colleague's version or an applied approach. Start it from the version history or from an approach.
2. The Architect runs pinned to that version, its requirement revision and its constraints. The panel says whose version is the baseline and whether it is approved.
3. Compare the original and the optimised design: the diff, before and after on each dimension, the certificate status and, on request, the decision report.
4. Apply it, or leave it. An unapplied result stays on the project as "ready to apply", visible to every member. Optimising never changes the original version.
5. Applying creates a new version in the live document. Any approval stays on its own version, so the new version needs approving again ([12.2](#122-approvals)).
6. Open the lineage panel to see where a design came from: requirement revision, approach set, applied approach, versions, optimisation and approval. Each item links to its evidence, and the trace view shows every AI call, tool run and decision for the jobs involved.

## 11. The Advisor and the decision report

**Availability:** Planned (hackathon). Owners, admins and editors start AI jobs; every member can read the results. Details: [ARCHITECTURE §6.8](./ARCHITECTURE.md#68-ai-panels), [§10.6](./ARCHITECTURE.md#106-advisor) and [§10.7](./ARCHITECTURE.md#107-decision-report-d-08).

- **Ask the Advisor.** Open **Assistant** in the editor header, choose **Ask** and ask about the open design (up to 2,000 characters). Answers carry number chips that open Explain this number, and citations from reviewed knowledge cards. "n claims withheld" counts statements that failed the grounding checks. Suggested scenario buttons run in one click, and "Open as report" turns an answer into a report. The Advisor never edits your design.
- **Decision report.** In the compare view, choose "Generate decision report". It shows the verdict for each option, cited pros and cons, the deterministic recommendation or no-fit action, risks and sources. Use **Copy report** to copy its text with the sources; including the report in the PDF export of that version is planned, not built. If the AI explanation fails, it shows "AI explanation unavailable — deterministic comparison shown".
- **Review.** "Run review" asks the advisory reviewer for findings. "Fix" starts the Architect with that move pinned; "Dismiss" sets a finding aside. Findings never change a verdict.
- **Origin.** Every AI panel shows whether its answer is Simulated, Live or Replayed, and what the job cost. On local installs and the preview, AI answers are simulated from labelled fixtures. Every number comes from the engine; the AI never calculates.
- **In M1,** Advisor threads also record who started them and a title. Like everything in a project, every member of the workspace can read them.

### 11.1 Choosing an AI effort level

The **AI effort** selector in the Assistant header applies to everything the Assistant does: Ask, Draft, Optimise, Review and decision reports. You choose a level, never a model — the deployment maps each level to its own model routes.

| Level | For | Relative cost |
|---|---|---|
| Low | Lowest cost. Good for questions, explanations and simple designs. | $ |
| Medium | Recommended. Balanced quality and cost; the default for every job. | $$ |
| High | A stronger model drafts and optimises the design. Slower, and several times the cost of Medium. | $$$ |
| Advanced | The strongest models for every step, including reviews. Slowest and most expensive. | $$$$ |

In our first screening runs (2026-12-25, a small development set), Low matched Medium on questions and simple drafts at a fraction of the cost, and High did not improve drafts; Medium stays the default until larger, independent runs confirm it. See [module 18's build status](implementation/modules/18-evaluation-and-release.md#build-status).

- **Medium is the default** and behaves exactly as AI always has. If you never choose a level, everything runs at Medium.
- **Workspace default.** Owners and admins set "Default AI effort" (`ai.effort`) on the workspace settings page; the selector starts there for every member who has not picked a level.
- **Administrator ceiling.** A platform setting (`ai.maxEffort`) caps what any job may use — `high` on the Crest deployment. Levels above it are disabled in the selector ("Limited by your administrator"), and a request above it is clamped down. A level the provider cannot serve right now shows "Not available right now".
- **Where the used level shows.** The AI runs panel and the run's trace header show "AI effort" for each job, and the trace timeline carries it on each model call. Retries, the automatic review after a draft and **Continue search** all keep the level the job started with.

## 12. Discussions and approvals

**Availability:** Proposed (M1, module 14, D-38). Hidden when `features.discussions` or `features.approvals` is off.

### 12.1 Discussion threads

1. Open the discussion side panel on the project, a requirement revision, an approach set, an approach, a version or a review.
2. Start a thread, or reply in one. Comments are plain text of 1–4,000 characters. Owners, admins and editors comment; viewers comment while `workspace.viewersCanComment` is on.
3. Edit your own comments. Delete your own; owners and admins can delete any. A deleted comment shows as deleted.
4. Resolve a thread when it is settled, and reopen it if needed. Editors and above can do this. Discussions stay in the workspace and are never published ([13.3](#133-edit-unpublish-and-report)).

### 12.2 Approvals

1. Choose a version that has a canonical run (Verified) and a confirmed requirement revision.
2. Approve the version against that revision, optionally naming the approach and adding a note. Approvers are the roles in `workspace.approverRoles`: owners and admins by default, editors only if the setting includes them, never viewers. A version without a canonical run is refused (`E_NOT_VERIFIED`).
3. The approval records the coverage check of that version against that revision. If the check shows mandatory gaps, you must choose "Approve with exceptions" and add a note (`E_APPROVAL_EXCEPTIONS` otherwise). The approval is then labelled "with exceptions" and is never shown as verified compliance.
4. The version history shows the approved version with its approver, revision and note.

- **Superseding.** At most one approval is current. A new approval supersedes it, and earlier approvals remain in the history.
- **Revoking.** An approver can revoke an approval, giving a reason.
- **Changed since approval.** Later edits make new versions, and the approval stays on its version. When the head moves past it, the project shows "changed since approval".

## 13. Community

**Availability:** Proposed (M1, module 17, D-40). Off by default (`features.community`) until moderation is staffed. Only signed-in users can see posts; there is no anonymous access, and public links are open decision OD-1 ([PLATFORM §20.2](./PLATFORM-ARCHITECTURE.md#202-open-decisions)). There are no comments, reactions, follows or feeds.

### 13.1 Browse, view and copy

1. Open `/community`. Posts are listed newest first.
2. Filter by tag or by component family, or search titles (up to 100 characters).
3. Open a post. It shows a read-only diagram; the verdict, monthly cost with pricing status and slowest-path latency, with the engine, catalogue and pricing versions; the summary; and any extras the author included.
4. Choose "Copy to my workspace". Only published posts can be copied. You need the editor role or above in your active workspace, and the copy counts towards its project limit. The copy is an independent project, re-evaluated by the current engine, so its numbers may differ from the post; the page says so.

### 13.2 Publish a version

1. On a verified version, choose "Publish to community". You need one of the roles in `workspace.communityPublishRoles`: owners and admins by default.
2. Write a title (up to 120 characters), a summary (up to 2,000, plain text) and up to 5 tags. Optionally include the requirement overview of the pinned revision and the decision report for that version. A decision report is published as plain text, without internal links.
3. Check the preview. It shows exactly what will become public.
4. Confirm that the post contains no confidential names or data.
5. Publish. SystemCraft checks that the version has a canonical run for exactly that version (`E_NOT_VERIFIED`); that the diagram passes import validation and its labels are plain text; that no text field matches a credential pattern, such as a cloud access key, a private key, a token in a URL or a connection string with a password (`E_POST_REJECTED`, with the reasons); and that you are within the daily limit of 5 posts (`E_USAGE_LIMIT`).

### 13.3 Edit, unpublish and report

- **Edit or unpublish.** The author, or an owner or admin of the source workspace, can change the title, summary and tags, or unpublish the post. The snapshot never changes, even when the project does; to share a newer version, publish a new post. An unpublished or hidden post stays visible to its author, the source workspace's owners and admins, and platform administrators, but nobody can copy it.
- **Report.** Any signed-in user can report a post as spam, inappropriate, sensitive data or other, with an optional note. You can have one open report per post. Three open reports from different users hide the post until a platform administrator reviews it.
- **Never published.** Discussions, review requests and Advisor conversations stay in the workspace. A post reveals nothing about its source workspace beyond its display name.
- **When things change.** If the author leaves or deletes their account, the post stays, attributed to the workspace, whose admins manage it. Deleting the workspace unpublishes its posts; suspending it does not.

## 14. Account settings

**Availability:** Proposed (M1, module 06), except the session list, which is Existing under **Workspace settings → Your sessions** (IAM-09). Open Account to find Profile, Security and Data ([accounts module](./implementation/modules/06-accounts-workspaces-and-access.md#accounts-design)).

- **Profile.** Change your display name (1–80 characters, plain text).
- **Password.** Enter your current password and a new one. Your other sessions end; this one continues with a new session ID.
- **Email.** Enter your password and the new address. A link goes to the new address (valid for 24 hours), and a notice goes to the old one. The change applies when you open the link. An address that already has an account is refused (`E_EMAIL_TAKEN`).
- **Verification.** When the platform requires it, see [2.5](#25-verify-your-email-address).
- **Your sessions.** See where you are signed in, and revoke a session.
- **Export my data.** Download a JSON file with your profile, your memberships and the comments you wrote.
- **Delete account.** Enter your password. Deletion is refused while you are the last owner of any workspace (`E_LAST_OWNER`): make another member an owner first. It removes your memberships, sessions and credentials. Versions, comments and approvals you made stay with their workspace, shown as "Deleted user". Your email address can be used to register again.

## 15. For platform administrators

**Availability:** Proposed (M1, modules 07, 01 and 17, D-35).

- **Becoming an administrator.** An operator with database access grants the first platform administrator with the bootstrap command ([setup guide](./SETUP-GUIDE.md)). After that, administrators grant the role to others. The last administrator cannot be removed (`E_LAST_PLATFORM_ADMIN`).
- **What you cannot see.** Workspace content. The console shows workspace names, member counts, usage and status, never projects, requirements or conversations. To see a workspace's content you must be invited like anyone else; otherwise its projects are not found. Every action you take is audited with its actor, target and before and after values.
- **Password reset links.** In M1, only a platform administrator can issue a single-use reset link for a user, after verifying who they are outside SystemCraft. The link is shown once, for delivery through that verified channel, and the action is audited. Workspace owners and admins cannot issue reset links ([2.4](#24-forgot-your-password)).

The admin console is at `/admin` ([administration module](./implementation/modules/07-settings-and-administration.md#administration-design), [PLATFORM §13](./PLATFORM-ARCHITECTURE.md#13-configuration)):

1. **Workspaces.** Search by name and status, with usage. Create a workspace for a named owner; you get an owner invitation link to send them. Suspend or reactivate a workspace with a reason ([4.7](#47-suspension)). Delete a workspace, or restore it within the grace period, with a reason; restoring fails once the purge has started. Set quota overrides within the platform bounds.
2. **Users.** Find users. Grant or remove the platform role, with a reason.
3. **Settings.** Each platform setting shows its bounds; give a reason with every change. A value outside its bounds is refused (`E_SETTING_INVALID`). Changes apply within 30 seconds and to the next job. They cover authentication, feature availability (a switch for each M1 feature; live collaboration and the AI assistant have none, and setting `ai.dailyCostCapMicroUsd` to 0 stops paid AI calls platform-wide), model routes (listed, rated models only), limits, usage defaults and retention. Nothing that changes an engine number can be configured.
4. **Audit.** Filter the audit trail by workspace, actor and action.
5. **Job monitor.** Queue depth and age by job kind and workspace, stuck and failed jobs (including failed emails) and live workers.
6. **Moderation.** Reported posts. Hide or restore a post with a reason, and resolve reports.

## 16. Limits and messages

**Availability:** As marked on each row.

### 16.1 Default limits

These limits apply across several workflows; the others are given where they apply. Values in the [settings catalogue](./PLATFORM-ARCHITECTURE.md#134-settings-catalogue) are defaults that a platform administrator can change within code bounds.

| Limit | Default | Status |
|---|---|---|
| Sign-in and API requests | 5 failed sign-ins per network address or email in 10 minutes; 300 requests a minute per user | Planned |
| AI jobs started | 10 per user and 30 per workspace in 10 minutes | Planned |
| Active AI jobs | 2 per user and 6 per workspace; 200 queued platform-wide | M1 |
| Estimated wait when you start an AI job | Refused above 5 minutes (`E_BUSY`) | M1 |
| Waiting for the AI provider | About 10 minutes in total, then the job fails (`E_GATEWAY_UNAVAILABLE`) | M1 |
| Diagram | 100 nodes, 300 edges, labels of 60 characters | Planned |
| Members and projects per workspace | 50 and 200 | M1 |
| Per workspace per day | 200 AI jobs, 50 approach sets, $2 of AI spend | M1 |
| Community posts per user per day | 5 | M1 |

### 16.2 Messages and codes

Codes are from [CONTRACTS §4](./implementation/CONTRACTS.md#4-error-model), [§11.6](./implementation/CONTRACTS.md#116-errors-and-ids) and [§12.6](./implementation/CONTRACTS.md#126-errors-ids-and-job-kinds). Rows marked M1 are proposed.

| Message or code | What it means | What to do |
|---|---|---|
| "Offline (changes will sync)" | You are editing without a connection | Keep working, and do not reload until the chip says Live |
| "3rd in line, about 1 minute" (M1) | Your AI job is queued | Wait, or cancel the job |
| "Waiting for answers" (M1) | Blocking questions are open on the revision, so nothing runs | Answer them or choose "Proceed with this assumption"; generation then continues by itself. There is no time limit |
| "waiting for the AI provider" (M1) | The provider is busy or down; the job keeps its place in the queue, with a position and an estimated time | Wait; it fails only after about 10 minutes in total. Deterministic features keep working |
| Blocked by budget | No AI budget is left for this call | Use the deterministic features; ask the team or a platform administrator |
| "n claims withheld" | Statements that failed the grounding checks were removed | Read the rest; every number comes from the engine |
| "based on rev N (current rev M)" (M1) | The results came from an older requirement revision | Request a new set if the change matters |
| "changed since approval" (M1) | The head has moved past the approved version | Review the new version and approve it if it is right |
| `E_APPROVAL_EXCEPTIONS` (409, M1) | The version has mandatory coverage gaps against the revision you approve it for | Choose "Approve with exceptions" and add a note, or resolve the gaps before approving |
| `E_INVALID_CREDENTIALS` (401) | Wrong email or password, with one message for both; or a wrong current password | Check both, or reset your password (M1) |
| `E_UNAUTHENTICATED` (401) | No session, or it expired | Sign in again |
| `E_ACCESS_DENIED` (401) | Sign-up without an invitation or the team code where an administrator set that gate, or a wrong access code | Use an invitation link or the team code |
| `E_RATE_LIMITED` (429) | Too many attempts or requests in a short time | Wait for the time shown, then try again |
| `E_TOKEN_INVALID` (400, M1) | A recovery, verification or email-change link is unknown, expired or used | Ask for a new link |
| `E_WEAK_PASSWORD` (422) | The password is too short or too long, or equals your email | Choose another password |
| `E_EMAIL_TAKEN` (409) | That email already has an account | Sign in, or recover the password |
| `E_EMAIL_NOT_VERIFIED` (403, M1) | The action needs a verified email | Open the verification link, or ask for a new one |
| `E_INVITE_INVALID` (404) | The invitation is unknown, expired, used or revoked | Ask the inviter for a new link |
| `E_FORBIDDEN_ROLE` (403) | Your role does not allow the action | Ask an owner or admin to change your role |
| `E_NOT_FOUND` (404) | It does not exist, or it belongs to a workspace you are not working in | Switch workspace, or ask to be invited |
| `E_LAST_OWNER` (409) | The change would leave a workspace without an owner | Make another member an owner first |
| `E_WORKSPACE_SUSPENDED` (403, M1) | A platform administrator suspended the workspace | Contact a platform administrator; your other workspaces still work |
| `E_FEATURE_DISABLED` (404, M1) | A feature such as approaches, discussions, approvals or community is off for the platform or the workspace | Ask a workspace owner or admin; a platform-wide switch needs a platform administrator |
| `E_SETTING_INVALID` (422, M1) | An unknown setting, or a value outside its bounds | Use a value within the bounds shown |
| `E_QUEUE_FULL` (429, M1) | You or your workspace already have the most active AI jobs allowed | Wait for one to finish, or cancel one |
| `E_BUSY` (503, M1) | The platform's queue or compute pool is full, or the estimated wait for an AI job is over 5 minutes | Try again after the time shown; your browser keeps its preview |
| `E_GATEWAY_UNAVAILABLE` (job error) | The AI provider stayed busy or down for about 10 minutes in total (M1), so the job failed | Try again later; in M1, Retry starts a new job. Deterministic features keep working |
| `E_USAGE_LIMIT` (429, M1) | A daily or total usage limit is reached; the message names it and when it resets | Wait for the reset, or ask a platform administrator for an override |
| `E_WORKSPACE_QUOTA` (429) | The job would exceed the workspace's AI spending quota | Wait for the quota to reset, or ask a platform administrator |
| `E_STALE_REQUIREMENT` (409) | Someone saved a newer requirement revision first | Reload, merge your change and save again |
| `E_QUESTIONS_OPEN` (409, M1) | Blocking questions are open on the revision | Answer or assume them first |
| `E_PROVIDER_KEY_REQUIRED` (409, M1) | The workspace has no usable AI provider: the active provider has no valid key, or the platform offers no key of its own | An owner or admin adds a key or chooses another provider ([4.8](#48-use-your-own-ai-provider-key)) |
| `E_PROVIDER_KEY_INVALID` (422 or a job error, M1) | The provider rejected the key, or the endpoint does not offer the models SystemCraft uses | Check the key with your provider and use the endpoint for the provider type you chose, then check and save again |
| `E_ENDPOINT_NOT_ALLOWED` (422, M1) | The endpoint is not an `https` address on a public host, or it contains a user name, password, query or IP address | Enter the provider's public API base URL, such as `https://api.openai.com/v1` |
| `E_PROVIDER_UNREACHABLE` (503, M1) | The endpoint did not answer the check in time; nothing was saved | Check the endpoint, then try again after the time shown |
| `E_PROVIDER_KEY_REVOKED` (job error, M1) | The key this request used was removed | Start the request again with the workspace's current provider |
| `E_HEAD_CHANGED` (409) | The design changed before your apply or restore | Review the difference; for a draft, "Apply anyway" re-checks it against the current design |
| `E_PROOF_STALE` (409) | The design changed after the Architect started | Re-run the Architect, or save the proposal as your own edit |
| `E_NOT_VERIFIED` (409, M1) | The version has no canonical run, so it cannot be approved or published | Wait for Verified, or use Verify; fix the issues if it is Invalid |
| `E_POST_REJECTED` (422, M1) | Publishing failed validation or the credential scan; the reasons are listed | Remove the flagged text or fix the diagram, then publish again |

## 17. Troubleshooting and FAQ

**Availability:** As marked in the sections it links to. Open decisions that affect these workflows are listed in [PLATFORM §20.2](./PLATFORM-ARCHITECTURE.md#202-open-decisions).

- **I cannot sign up on the preview.** Sign-up is open by default; if the page asks for an access code, an administrator turned that gate on, so ask them for the code or an invitation link ([2.1](#21-create-an-account)).
- **I cannot share with a colleague.** They need an account first: ask them to sign up, then share again with the same email.
- **Is our API key safe with SystemCraft?** It is checked with your endpoint, stored only encrypted, sent only to the endpoint it was saved with, used only for your workspace's AI requests and never shown again; remove it at any time ([4.8](#48-use-your-own-ai-provider-key)). Proposed (M1).
- **Which models does SystemCraft use with my key?** You don't need to choose: SystemCraft picks a model for each kind of task internally and keeps model settings out of the workspace. Proposed (M1).
- **I cannot find a project a colleague mentioned.** Check the active workspace in the header switcher. A project in another workspace is reported as not found, never as forbidden.
- **The password reset email did not arrive.** Check your spam folder and wait a little; emails are retried for about an hour. The page shows the same message for every address, so also check the spelling. Without email, only a platform administrator can issue a reset link, after verifying you outside SystemCraft ([2.4](#24-forgot-your-password)).
- **My change disappeared.** Someone probably edited the same field after you (the inspector shows who) or deleted the item (a notice names who). Undo reverts only your own changes ([8](#8-editing-together)).
- **An AI job is not moving.** Read its status: a queue position, "Waiting for answers", "waiting for the AI provider" or Blocked by budget. You can cancel a job; a running AI call still finishes and is charged. In M1, Retry starts a new job and never reopens the old one.
- **The Architect offers no Apply.** Apply appears only for a certified, strictly better, fully priced result. INCOMPLETE offers "Continue search" instead ([10.1](#101-the-ai-architect)).
- **Can we switch off live collaboration or the AI assistant?** No. A workspace can switch off only approaches, discussions, approvals and community (M1, [4.5](#45-workspace-settings)).
- **Can a platform administrator read my projects?** No, unless your workspace invites them ([15](#15-for-platform-administrators)).
- **Can I keep a project private from other members?** No. Every member sees every project in the workspace; restricted projects are open decision OD-2.
- **Why can a viewer not answer a clarifying question?** Answers change the requirements, so M1 allows editors only; this is open decision OD-4.
- **Are community posts public on the web?** No. Only signed-in users can see them; public links are open decision OD-1.
- **Will I get email notifications?** No. Notifications are in-app lists only; email notifications and @mentions are Later (M2+).
- **Can I delete a project?** Yes, if you created it or you are a workspace owner or admin: **Delete project** in the project menu. You can undo for an hour ([5](#5-projects-and-versions)).
- **How do I report a problem?** In M1, error messages show a trace ID; include it in your report.
