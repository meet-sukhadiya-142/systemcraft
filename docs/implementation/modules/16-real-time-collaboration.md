# 16 · Real-time collaboration (COL)

> **In one line:** several people edit one diagram at the same time, as in a shared document. Each change reaches everyone in well under a second, everyone sees who is here and what they are doing, undo affects only your own changes, and version history, engine verification and AI apply keep working.
>
> Area: Workspace · Release: Core and extended · [All modules](./README.md) · [Contracts](../CONTRACTS.md)

## 1. Requirements

### 1.1 Purpose

Teams design together. Without live co-editing, two people saving the same project collide on a version conflict and one of them has to rebase. This module gives each project one shared, conflict-free document (D-32) with presence and per-user undo, while the server stays the only place that creates versions and runs the canonical engine. It serves the UX score area (15%) and the architecture score area (15%: no new stateful service, D-02 holds). It never changes a number: every result still comes from the same engine.

**Scope status.** [ARCHITECTURE §14.5](../../ARCHITECTURE.md#delivery-scope) lists **real-time co-editing of a project with presence and per-user undo (D-32)** under **Must** for the hackathon, following the scope decision of 2026-12-21 ("Collaboration leaves the Won't list"). Only **comments and offline editing (P1 of D-32)** are on the Won't list. The priorities below follow §14.5: COL-01 to COL-07 are Must, COL-08 is Later. The assignment for this rewrite said that §14.5 lists collaboration as Won't, which does not match the current §14.5; see [COL-P-01](#proposals-for-review).

### 1.2 Scope

| In scope | Out of scope (and the module that owns it) |
|---|---|
| The shared document model and its projection to `ArchitectureDoc` (`core/collab`) | Canvas, store actions and the history UI ([04 Canvas editor and projects](./04-canvas-editor-and-projects.md)) |
| The sync server inside the API process and document persistence | Accounts, workspaces and roles ([06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md)) |
| Versions created by the server from the shared document | The apply rules and pin checks themselves ([04: versions, runs and apply](./04-canvas-editor-and-projects.md#versions-runs-and-apply), [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md)) |
| Presence: avatars, cursors, selections, "editing" markers, connection status | The engine and canonical runs ([03 Calculation engine](./03-calculation-engine.md)) |
| Per-user undo; collaborative apply, restore and repair | Running several API processes and a connection pooler ([01 Platform and operations](./01-platform-and-operations.md#ops-08)) |
| The document-writer seam in `frontend/src/shared/store/` (shared with [04](./04-canvas-editor-and-projects.md)) | Workspace discussions and review comments ([14 Requirements and design review](./14-requirements-and-design-review.md)) |
| (Extended) offline edits, follow mode, node comments, a cross-process relay | — |

### 1.3 Functional requirements

| ID | The system shall… | Priority | Source |
|---|---|---|---|
| COL-FR-01 | Keep one shared Yjs document per project, named `project:<projectId>`, with the keys `nodes`, `edges`, `layout`, `workload`, `constraints`, `settings`, `meta` and `inputOrigins`; the projection sorts by ID | Must | D-32, CONTRACTS §11.3 |
| COL-FR-02 | Merge concurrent edits: different nodes, edges or fields both apply; the same field is last-writer-wins, deterministically, and the inspector briefly shows who changed it; a delete wins over an edit and drops the deleted entity's pending field edits | Must | D-32, [A§7.9](../../ARCHITECTURE.md#79-identity-tenancy-and-collaboration) |
| COL-FR-03 | Remove an edge whose endpoint was deleted, in the projection and in one server repair transaction (origin `system:repair`), with a notice naming who deleted the node | Must | D-32 |
| COL-FR-04 | Enforce the graph limits (100 nodes, 300 edges, labels of 60 code points) when writing; a document over a limit projects as invalid with its issue and is never truncated | Must | D-32, CONTRACTS §11.3 |
| COL-FR-05 | Serve the document on `GET /api/collab` (WebSocket, Hocuspocus protocol), authenticated from the request context, checked against the active workspace, with viewers read-only and an Origin check | Must | D-32, CONTRACTS §11.3 |
| COL-FR-06 | Close connections with 4401 (not authenticated or another workspace, before any sync), 4403 (role lost) and 4413 (message over 1 MB); close a user's live connections when their membership or role changes | Must | CONTRACTS §11.3, PLATFORM §9 |
| COL-FR-07 | Persist the document state in `collab_documents`, build it from the head version on first open, store it debounced, and reload it after a server restart | Must | D-32 |
| COL-FR-08 | Create versions on the server: after each store, project, validate and, when `docHash` changed, save a version through the standard save transaction with `author_ids`, then broadcast `head`; browsers stop autosaving live projects | Must | D-32, CONTRACTS §5.5, §11.3 |
| COL-FR-09 | Keep verification unchanged: each browser previews its own copy in the worker, and the Verified badge turns on when its result hash equals the head's | Must | D-32, A§6.11 |
| COL-FR-10 | Give each user their own undo and redo, tracking only their own origin, so nobody undoes a colleague's work | Must | D-32 |
| COL-FR-11 | Show presence: header avatars and "N editing", live cursors with names, coloured selection outlines, the "editing" note in the inspector and a Live / Reconnecting / Offline chip | Must | D-32, A§6.15 |
| COL-FR-12 | Write AI apply and restore into the live document as one server transaction (origin `ai:<jobId>` or `restore:<userId>`) after the pin checks against the live document, recording the version once | Must | D-32, D-22 |
| COL-FR-13 | Make the apply toast's Undo revert only entities still equal to the AI's values, and list the conflicts instead of overwriting them | Must | D-32 |
| COL-FR-14 | Restore a version into the live document as a new version; a viewer gets `403 E_FORBIDDEN_ROLE` | Must | D-32 |
| COL-FR-15 | Keep REST saves for import, tests and scripts | Must | D-32 |
| COL-FR-16 | Keep offline edits through a reload (`y-indexeddb`) | Later | A§14.5 Won't (P1 of D-32) |
| COL-FR-17 | Let a user follow a colleague's viewport | Later | Old COL-08 |
| COL-FR-18 | Offer comment threads on nodes and edges | Later | A§14.5 Won't (P1 of D-32) |
| COL-FR-19 | Relay updates between API processes through PostgreSQL `NOTIFY`, so the API can run as several processes | Later | A§12 scaling path, PLATFORM §17.2 |

The ROADMAP's new-scope cut order allows, in this order and only if capacity forces it: COL-05 live cursors → Later (keeping avatars and selections), then COL-06 restore and repair → Later (keeping collaborative apply). Until such a cut is recorded, they stay Must.

### 1.4 Non-functional requirements

| ID | Requirement | Target or rule |
|---|---|---|
| COL-NFR-01 | Convergence (T-26, hard in CI) | 100% of concurrent-edit scripts on two and three replicas converge to one `docHash`; the projection validates or carries the expected issues |
| COL-NFR-02 | Propagation (T-26, reported) | Median under 300 ms between two browsers on the preview |
| COL-NFR-03 | Local merge | Two tabs editing different nodes, then different fields of one node, show the merged result within 500 ms on a laptop |
| COL-NFR-04 | Room size | Up to 50 people in one project |
| COL-NFR-05 | Message and state limits | A message is at most 1 MB; presence state at most 2 KB; Hocuspocus's unauthenticated-buffering limits stay at their defaults |
| COL-NFR-06 | Security | Authenticated upgrade, Origin check, workspace and role check; viewers read-only; names rendered as plain text and sanitised as labels |
| COL-NFR-07 | Architecture | No new stateful service: the sync server runs inside the API process and PostgreSQL stays the only store (D-02) |
| COL-NFR-08 | Accessibility | Colour never carries meaning alone; colours meet WCAG AA contrast; reduced motion is respected; a screen reader announces who joined |
| COL-NFR-09 | Observability | Spans for connect, load and store |

### 1.5 Configuration

| Setting | Kind | Default | Bounds | Effect |
|---|---|---|---|---|
| `limits.collabEditorsPerProject` | Platform setting (extended release) | 50 | 2–50 | Maximum people in one project |
| `ROLE` | Env var (owned by [01](./01-platform-and-operations.md)) | Set by 01 | `all`, `api`, `worker` | Rooms are hosted only where `ROLE` is `all` or `api`; one process hosts every room |
| Store debounce | Code constant | 2 s idle, 10 s at most | — | How often `onStoreDocument` writes the state |
| Maximum message size | Code constant (CONTRACTS §11.3) | 1 MB | — | Larger messages close with 4413 |
| Presence state cap | Code constant (CONTRACTS §11.3) | 2 KB | — | Larger or unknown fields are dropped |
| Cursor update interval | Code constant | at most every 50 ms | — | Presence traffic |
| Undo capture timeout | Code constant | 500 ms | — | Groups rapid edits into one undo step |
| Graph limits | Code constant | 100 nodes, 300 edges, 60 code points per label | — | Enforced when writing |

No URL, host or secret is configured here; the WebSocket is same-origin (`wss://<site>/api/collab`).

### 1.6 Acceptance criteria

1. For any valid document, `toArchitectureDoc(applyDocToY(empty, doc))` has the same `docHash`, and random concurrent operation sequences on three replicas converge to the same projection (COL-FR-01, COL-FR-02, COL-NFR-01).
2. Two in-process providers on one project converge; a viewer's update is dropped; a session from another workspace is closed with 4401 before any sync; after a server restart the stored state reloads (COL-FR-05–07).
3. Two browsers on the preview see each other's edits through Caddy (COL-FR-05).
4. Two tabs edit different nodes, then different fields of one node, and both show the merged result within 500 ms on a laptop; remote changes never enter the local undo stack (COL-FR-02, COL-FR-10, COL-NFR-03).
5. Ten edits in 2 s give one version; a version records both authors; an invalid document saves as `invalid` with its issues; the canonical run and Verified badge behave as in integration check S2.2 (COL-FR-08, COL-FR-09).
6. Two users see each other's cursor and selection, oversized or unknown awareness fields are dropped, and a user who leaves disappears within the awareness timeout (COL-FR-11).
7. An apply while another user edits an unrelated node keeps both changes; Undo after a colleague edited one AI-changed node reverts the rest and lists the conflict; restore by a viewer → `403 E_FORBIDDEN_ROLE` (COL-FR-12–14).
8. The S4.5 Architect apply and undo pass with two browsers open (COL-FR-12).
9. In every two-browser journey both replicas reach the same `docHash`, and the median propagation on the preview is under 300 ms (COL-NFR-01, COL-NFR-02).

### 1.7 Depends on and used by

| Direction | Module | What | Contract | Stand-in until it exists |
|---|---|---|---|---|
| Uses | [06 Accounts, workspaces and access](./06-accounts-workspaces-and-access.md) | `req.ctx`, workspace and roles ([IAM-02](./06-accounts-workspaces-and-access.md#iam-02)) | CONTRACTS §11.1 | The access-code scope (Team or Judges) through IAM-02's context |
| Uses | [04 Canvas editor and projects](./04-canvas-editor-and-projects.md) | Store actions and the edit cycle | [State and data flow](./04-canvas-editor-and-projects.md#state-and-data-flow) | The single-user local writer and REST autosave keep working |
| Uses | [04](./04-canvas-editor-and-projects.md), [03 Calculation engine](./03-calculation-engine.md) | Save transaction and canonical run | CONTRACTS §5.5, §5.6 | — |
| Uses | [08 Jobs, events and tracing](./08-jobs-events-and-tracing.md) | `POST /api/jobs/:id/apply` and its pin checks | CONTRACTS §5.8 | — |
| Used by | [04 Editor](./04-canvas-editor-and-projects.md) | `toArchitectureDoc`, `applyDocToY`, `repair`; the shared writer; `head` messages for the status bar | CONTRACTS §11.3 | — |
| Used by | [08 Jobs](./08-jobs-events-and-tracing.md), [13 AI decisions and approaches](./13-ai-decisions-and-approaches.md) | `CollabDocs.applyVersion` for apply and restore | CONTRACTS §11.3 | — |
| Used by | [05 Results and explanations](./05-results-and-explanations.md) | `head` for the Verified badge | CONTRACTS §11.3 | — |
| Used by | [01 Platform and operations](./01-platform-and-operations.md#ops-08) | The cross-process relay (COL-08) before a second API process | — | One API process |

## 2. Design

### 2.1 Key terms

| Term | Meaning here |
|---|---|
| CRDT | Conflict-free replicated data type: a data structure whose copies merge to the same state without locks |
| Yjs, `Y.Doc` | The CRDT library and its document object |
| Hocuspocus | The Yjs WebSocket server and provider used here (version 4) |
| Shared document | The project's live `Y.Doc`, named `project:<projectId>` |
| Projection | `toArchitectureDoc(ydoc)`: the shared document turned into a validated `ArchitectureDoc` |
| Origin | The tag on a Yjs transaction saying who or what made it: `user:<id>`, `ai:<jobId>`, `restore:<userId>`, `system:load`, `system:repair` |
| Awareness | Hocuspocus's ephemeral presence channel (not stored) |
| Snapshotter | The server step that turns stored document state into versions |
| `head` | The stateless message telling clients the latest version, its state and result hash |
| Repair | Removing dangling edges and reporting limit breaches in one server transaction |
| Per-user undo | `Y.UndoManager` tracking only the local user's origin |

<a id="shared-document"></a>
### 2.2 Design: shared document, sync and presence

**Why this design.** A CRDT document per project (Yjs) merges concurrent edits without locks or "save conflicts", works through short disconnections and gives per-user undo. Hocuspocus serves it from inside the API process, so PostgreSQL stays the only stateful service (D-02). Rejected alternatives:

- a hosted collaboration service: sends project data to a third party;
- operational transforms: need a custom server for every operation;
- last-writer-wins REST saves: produce the 409 rebase this module removes.

**The shared document.** One `Y.Doc` per project, named `project:<projectId>` (checked against the GD-11 ID pattern before authentication completes):

| Key | Type | Content |
|---|---|---|
| `nodes` | `Y.Map<nodeId, Y.Map>` | Node fields, with `config` as a nested `Y.Map`, so two people editing different fields of one node both keep their change |
| `edges` | `Y.Map<edgeId, Y.Map>` | Edge fields. IDs come from `edgeId()`, so two people connecting the same pair create one edge |
| `layout` | `Y.Map<nodeId, { x, y }>` | Positions, kept apart from configuration, so dragging never conflicts with editing |
| `workload`, `constraints`, `settings`, `meta` | `Y.Map` | The document's other slices |
| `inputOrigins` | `Y.Map<pointer, origin>` | Whether a value is assumed or confirmed |

The order arrays are not shared: the projection sorts by ID, as canonical JSON does (CONTRACTS §2).

**What users see when they edit at the same time.**

- Different nodes, edges or fields: both changes apply.
- The same field: the last writer wins, deterministically, and the inspector briefly shows who changed it.
- A delete and an edit: the delete wins, and the deleted entity's pending field edits are dropped.
- An edge whose endpoint was deleted is removed by the projection and by one server repair transaction (origin `system:repair`), with a toast naming who deleted the node.
- The graph limits (100 nodes, 300 edges, labels of 60 code points) are enforced when writing. A document over a limit projects as invalid with its issue; it is never truncated.

**Sync and persistence.**

- Hocuspocus 4 runs in the API process on `GET /api/collab`, mounted with `@fastify/websocket` (`hocuspocus.handleConnection(socket, request, context)`).
- `onAuthenticate` reads `req.ctx`, checks that the document's project is in the active workspace, and sets `connectionConfig.readOnly` for viewers. The Origin header must match the site. Hocuspocus's limits on unauthenticated buffering stay at their defaults, and a message is at most 1 MB.
- `onLoadDocument` reads `collab_documents.state`, or builds the document from the head version the first time (origin `system:load`). `onStoreDocument`, debounced 2 s with a 10 s maximum, stores the encoded state.
- One process hosts every room (`ROLE=all` or `api`). Splitting the API across processes needs sticky routing by project or a PostgreSQL `NOTIFY` relay ([COL-08](#col-08)).
- On reconnect, the client resyncs the document state.

**Versions, verification and AI apply.**

- **The server makes versions.** After each store it projects, validates and, when `docHash` changed, saves a version through the standard save transaction (three states, canonical run), with `author_ids`, then broadcasts `head`. Browsers stop autosaving; REST saves remain for import, tests and scripts. Shared edits keep the version origin `user`.
- **Verification is unchanged.** Each browser still previews its own copy in the worker, and the badge turns Verified when its result hash equals the head's.
- **AI apply and restore** write into the live document as one server transaction (origin `ai:<jobId>` or `restore:<userId>`), after the same pin checks, made against the live document. The toast's Undo reverts only the entities the AI changed that nobody has edited since; conflicts are listed, never overwritten.
- **Undo is yours.** Undo and redo use `Y.UndoManager` tracking only your own origin (capture timeout 500 ms; grouped actions call `stopCapturing()`), so you never undo a colleague's work. zundo remains for view state only.

**Presence.**

- Awareness state: `{ user: { id, name, colour }, cursor: { x, y } | null, selection: { nodeIds, edgeIds }, editing: { nodeId, field } | null }`, validated and capped at 2 KB; unknown fields are dropped; names render as plain text.
- Cursors update at most every 50 ms. The header shows avatars and "N editing"; selections get coloured outlines; the inspector says who else is editing the field; a status chip reads Live, Reconnecting or Offline (changes will sync). Colour never carries meaning alone.

### 2.3 Protocol and pure functions

From [CONTRACTS §11.3](../CONTRACTS.md#113-collaboration-protocol):

```ts
toArchitectureDoc(ydoc: Y.Doc): { doc: ArchitectureDoc; issues: Issue[] };   // sorted by ID; never throws
applyDocToY(ydoc: Y.Doc, doc: ArchitectureDoc, origin: CollabOrigin): void;  // the smallest diff, in one transaction
repair(ydoc: Y.Doc): RepairNotice[];                                       // removes dangling edges; reports limits, never truncates
type CollabOrigin = `user:${string}` | `ai:${string}` | `restore:${string}` | 'system:load' | 'system:repair';
type RepairNotice = { removedEdgeIds: string[]; causedBy: string | null };

type CollabMessage =   // Hocuspocus stateless messages, server to client
  | { type: 'head'; versionId: string; state: 'invalid' | 'pending' | 'verified'; runId: string | null;
      resultHash: string | null; authorIds: string[] }
  | ({ type: 'repair' } & RepairNotice)
  | { type: 'applied'; jobId: string; versionId: string; by: string };
```

- **Transport:** the Hocuspocus 4 protocol over a same-origin WebSocket (`wss://<site>/api/collab`); the session cookie authenticates the upgrade.
- **Close codes:** 4401 not authenticated or another workspace; 4403 role lost; 4413 message over 1 MB.
- **Server port:** `CollabDocs.applyVersion(projectId: string, doc: ArchitectureDoc, origin: CollabOrigin): Promise<{ versionId: string }>`, used by apply and restore.
- **Versions:** `graph_versions.author_ids` lists who changed the document since the previous version; `SavedVersion` adds `authorIds`.

### 2.4 Data and routes

| Item | Detail |
|---|---|
| `collab_documents` | The encoded Yjs state per project (DDL in CONTRACTS §11.4 / §9, migration in [COL-02](#col-02)) |
| `graph_versions.author_ids` | Authors since the previous version |
| `GET /api/collab` | WebSocket upgrade for the document `project:<projectId>` |
| `POST /api/jobs/:id/apply` | Writes the proposal into the live document (pins checked against its hash) |
| `POST /api/projects/:id/restore { versionId }` | Restores into the live document as a new version; viewers → `403 E_FORBIDDEN_ROLE` |

### 2.5 Code layout and dependencies

| Path | Contents |
|---|---|
| `core/collab/**` | The pure model: schema, `toArchitectureDoc`, `applyDocToY`, `repair`; property tests in `core/collab/test/property/` |
| `backend/src/modules/collab/**` | The Hocuspocus plugin, authentication, persistence, snapshotter, `CollabDocs` |
| `database/src/schema/collab.ts` | `collab_documents` |
| `frontend/src/features/collab/**` | Provider, presence UI, connection chip |
| `frontend/src/shared/store/` | The `DocumentWriter` seam (with [04](./04-canvas-editor-and-projects.md)) |

**Layer rule.** `core/collab` imports `domain` and `yjs` only, and only `frontend` and `backend` import it. Only `core/collab` and the `collab` folders of the apps import `yjs` or `@hocuspocus/*`. `.dependency-cruiser.cjs` gains the `collab` row and the `collab-only-yjs` rule ([REPO §3](../REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1)).

**Pinned dependencies** (all MIT; each justified in its commit body, [A§4.9](../../ARCHITECTURE.md#49-technology-stack)): `yjs` 13.6.33, `@fastify/websocket` 11.3.8, `@hocuspocus/server` 4.11.0, `@hocuspocus/provider` 4.11.0. Extended: `y-indexeddb`.

## 3. Implementation plan

### 3.1 How to work in this module

- **Prove the model first.** [COL-01](#col-01) makes the model pure and provable before any server exists: property tests show that a document survives the round trip through the shared form and that concurrent edits converge.
- **One store API.** The collaborative writer replaces the local one behind the store's `DocumentWriter` seam in [COL-03](#col-03); until then the single-user writer and REST autosave keep working. No feature flag: every project becomes live when COL-03 is merged.
- **Isolated server.** The sync server has its own route, plugin and table, so nothing else changes until [COL-04](#col-04) moves version creation to the server.
- **Never** let the browser create versions for a live project, never truncate an over-limit document, and never let a remote change enter the local undo stack.

### 3.2 Increments

| Increment | Goal | Slices | Done when |
|---|---|---|---|
| **1 · Shared model** | The shared document round-trips and converges, with no server | [COL-01](#col-01) | Acceptance criterion 1 passes in CI |
| **2 · Live sync** | Two browsers edit one project live with per-user undo | [COL-02](#col-02), [COL-03](#col-03) | Acceptance criteria 2–4 pass |
| **3 · Versions, presence and apply** | The server makes versions; people see each other; AI apply and restore work while others edit | [COL-04](#col-04), [COL-05](#col-05), [COL-06](#col-06) | Acceptance criteria 5–8 pass |
| **4 · Journey proof** | T-26 holds end to end | [COL-07](#col-07) | Acceptance criterion 9 passes |
| **5 · Offline, follow, comments, relay (extended)** | Later collaboration features and scale-out | [COL-08](#col-08) | Each item's tests pass |

### 3.3 Slice list

| Slice | Title | Increment | Implements |
|---|---|---|---|
| [COL-01](#col-01) | Contracts and the shared document model | 1 | COL-FR-01–04 |
| [COL-02](#col-02) | Sync server | 2 | COL-FR-05–07 |
| [COL-03](#col-03) | Store binding and per-user undo | 2 | COL-FR-02, COL-FR-10, COL-FR-11 (chip) |
| [COL-04](#col-04) | Versions from the shared document | 3 | COL-FR-08, COL-FR-09, COL-FR-15 |
| [COL-05](#col-05) | Presence | 3 | COL-FR-11 |
| [COL-06](#col-06) | Collaborative apply, restore and repair | 3 | COL-FR-03, COL-FR-12–14 |
| [COL-07](#col-07) | Two-browser journey tests | 4 | COL-NFR-01, COL-NFR-02 |
| [COL-08](#col-08) | Offline edits, follow mode, node comments and a cross-process relay | 5 | COL-FR-16–19 |

### 3.4 Slices

<a id="col-01"></a>
#### COL-01 · Contracts and the shared document model

*Increment 1 · implements COL-FR-01–04*

- **Goal.** A pure, tested `core/collab` package that maps any valid `ArchitectureDoc` to the shared form and back.
- **Needs.** `core/domain` schemas and `edgeId()`.
- **Build.**
  - A contract PR first: `CollabDocName`, `PresenceState`, the stateless message schemas and `graph_versions.author_ids` in `core/domain` ([CONTRACTS §11.3](../CONTRACTS.md#113-collaboration-protocol)).
  - The package `core/collab`: the document schema in [§2.2](#shared-document), `toArchitectureDoc(ydoc)`, `applyDocToY(ydoc, doc, origin)` (the smallest diff, in one transaction) and `repair(ydoc)` (dangling edges, limits).
  - The `collab` row and `collab-only-yjs` rule in `.dependency-cruiser.cjs`.
  - Pin `yjs` 13.6.33; the commit body justifies the dependency.
- **Rules.** The package imports only `domain` and `yjs`, and imports nothing from an app.
- **Tests** (fast-check, in `core/collab/test/property/`):
  - for any valid document, `toArchitectureDoc(applyDocToY(empty, doc))` has the same `docHash`;
  - random concurrent operation sequences on three replicas converge to the same projection after sync, and the projection validates or carries the expected issues (T-26 at unit level).
- **Done when.** The property tests run in CI and the layer check passes.

<a id="col-02"></a>
#### COL-02 · Sync server

*Increment 2 · implements COL-FR-05–07*

- **Goal.** The API process serves each project's shared document securely and persists it.
- **Needs.** [COL-01](#col-01); the request context ([IAM-02](./06-accounts-workspaces-and-access.md#iam-02)).
- **Build.**
  - Add `@fastify/websocket` 11.3.8 and `@hocuspocus/server` 4.11.0 (MIT, pinned, justified in the commit body).
  - Register `GET /api/collab` as this module's plugin, with authentication from `req.ctx`, the role check and read-only viewers.
  - The `collab_documents` table (migration and CONTRACTS DDL in this PR); load from the head version on first open; debounced store; the Origin check and limits from [§2.2](#shared-document); spans for connect, load and store.
- **Rules.** A session from another workspace is closed before any sync. Viewers' updates never reach the document.
- **Tests.** Two in-process providers on one project converge. A viewer's update is dropped. A session from another workspace is closed with code 4401 before any sync. After a server restart, the stored state reloads.
- **Done when.** Two browsers on the preview see each other's edits through Caddy, whose `reverse_proxy` passes WebSockets through unchanged.

<a id="col-03"></a>
#### COL-03 · Store binding and per-user undo

*Increment 2 · implements COL-FR-02, COL-FR-10, COL-FR-11 (connection chip)*

- **Goal.** The editor store writes through the shared document, and each user undoes only their own changes.
- **Needs.** [COL-01](#col-01), [COL-02](#col-02); the store ([04](./04-canvas-editor-and-projects.md#state-and-data-flow)).
- **Build.**
  - The store's document actions write through a `DocumentWriter` seam: the local writer stays for tests, and the shared writer applies Y transactions. Y events update the Zustand snapshot that the canvas, inspector and preview worker read.
  - `@hocuspocus/provider` 4.11.0 connects to `project:<id>` when a project opens and disconnects in the leave sequence, which waits for zero unsynced changes instead of draining saves.
  - `Y.UndoManager` tracks only your own origin; the undo shortcuts and toasts use it.
- **Tests.** Store unit tests through the shared writer: edits, undo grouping, and remote changes never entering the local undo stack. The edit-cycle tests still pass with the local writer.
- **Done when.** Two tabs edit different nodes, then different fields of one node, and both show the merged result within 500 ms on a laptop.

<a id="col-04"></a>
#### COL-04 · Versions from the shared document

*Increment 3 · implements COL-FR-08, COL-FR-09, COL-FR-15*

- **Goal.** The server, not the browser, turns the shared document into immutable versions with their authors.
- **Needs.** [COL-02](#col-02); the save transaction and canonical run ([04](./04-canvas-editor-and-projects.md#versions-runs-and-apply), [03](./03-calculation-engine.md)).
- **Build.**
  - The snapshotter: after each store, project, validate and, when `docHash` changed, save a version through the standard save transaction (origin `user`, `author_ids` from the update origins since the last version), then broadcast `head`.
  - Browsers stop autosaving live projects; the status bar follows `head` messages.
- **Tests.** Ten edits in 2 s give one version. A version records both authors. An invalid document saves as `invalid` with its issues. The canonical run and the Verified badge behave as in integration check S2.2.
- **Done when.** The history drawer lists versions with their authors.

<a id="col-05"></a>
#### COL-05 · Presence

*Increment 3 · implements COL-FR-11*

- **Goal.** Everyone sees who is in the project and what they are doing.
- **Needs.** [COL-03](#col-03).
- **Build.** The awareness state and UI in [§2.2](#shared-document): header avatars and count, live cursors with names, coloured selection outlines, the "editing" note in the inspector and the connection chip. Respect reduced motion; colours meet WCAG AA contrast.
- **Rules.** Presence is at most 2 KB; names render as plain text; colour never carries meaning alone.
- **Tests.** Oversized or unknown awareness fields are dropped; a user who leaves disappears within the awareness timeout.
- **Done when.** Two users see each other's cursor and selection, and a screen reader announces who joined.

<a id="col-06"></a>
#### COL-06 · Collaborative apply, restore and repair

*Increment 3 · implements COL-FR-03, COL-FR-12–14*

- **Goal.** AI apply, restore and invariant repair work safely while other people edit.
- **Needs.** [COL-04](#col-04); apply and its pin checks ([08](./08-jobs-events-and-tracing.md)).
- **Build.**
  - The server port `CollabDocs.applyVersion(projectId, doc, origin)`.
  - `POST /api/jobs/:id/apply` writes the proposal into the live document in one transaction, after the pin checks made against the live document's hash, and records the version once.
  - The Undo toast reverts only entities still equal to the AI's values and lists the conflicts.
  - `POST /api/projects/:id/restore { versionId }` restores into the live document as a new version.
  - Dangling-edge repair, with a `repair` message naming who deleted the node.
- **Tests.** Apply while another user edits an unrelated node keeps both changes. Undo after a colleague edited one AI-changed node reverts the rest and lists the conflict. Restore by a viewer → `403 E_FORBIDDEN_ROLE`.
- **Done when.** The S4.5 Architect apply and undo pass with two browsers open.

<a id="col-07"></a>
#### COL-07 · Two-browser journey tests

*Increment 4 · proves COL-NFR-01, COL-NFR-02*

- **Goal.** End-to-end proof that T-26 holds in real browsers.
- **Needs.** [COL-02](#col-02) to [COL-06](#col-06).
- **Build.** Playwright journeys in `tests/e2e/` with two browser contexts and two users in one workspace: concurrent edits of different and identical fields, delete versus connect, concurrent drags, AI apply while editing, a read-only viewer, and reconnection after a dropped network. Each script records the propagation time.
- **Tests.** The journeys above; RTE-01 to RTE-12 in [TEST-SCENARIOS](../TEST-SCENARIOS.md) are the planned scenario set.
- **Done when.** Both replicas reach the same `docHash` in every script, and the median propagation on the preview is under 300 ms.

<a id="col-08"></a>
#### COL-08 · Offline edits, follow mode, node comments and a cross-process relay

*Increment 5 (extended, not scheduled) · implements COL-FR-16–19*

- **Goal.** Later collaboration features, and the relay that lets the API scale out.
- **Needs.** Increments 1–4. The relay is a prerequisite for a second API process ([OPS-08](./01-platform-and-operations.md#ops-08)); its other items stay Later.
- **Build.**
  - Offline edits that survive a reload (`y-indexeddb`).
  - Follow a colleague's viewport.
  - Comment threads on nodes and edges.
  - A PostgreSQL `NOTIFY` relay so the API can run as several processes.
- **Done when.** Each item has its own tests, specified when it is scheduled; for the relay, the COL-07 journeys pass with two API processes.

## 4. Testing

- **Owns T-26** (hard in CI for convergence): replicas converge to the same `docHash` in every concurrent-edit script, and the projection always validates or carries the expected issues; median propagation under 300 ms on the preview is measured and reported.
- **Layers.** Property tests in `core/collab` (round trip and convergence); server tests for authentication, read-only viewers and persistence; store unit tests through both writers; two-browser Playwright journeys ([COL-07](#col-07)).
- **Integration checks** in [ROADMAP](../ROADMAP.md): S3.7 (sync server → store: two browsers merge within 500 ms, a viewer cannot change the document, a reload keeps the shared state) and S4.8 (versions, presence, apply: one version per idle period with both authors, matching Verified badge in both browsers, cursors and avatars, an Architect apply that lands once while another user edits and whose Undo leaves the colleague's change).
- **Shares** T-25 (tenant isolation) with [06](./06-accounts-workspaces-and-access.md): a session from another workspace never syncs.

## 5. Production readiness checklist

| Area | Requirement | Where |
|---|---|---|
| Authentication | Upgrade authenticated from the session cookie; Origin must match; workspace and role checked before sync | COL-02 |
| Authorisation | Viewers read-only; role loss closes with 4403; membership changes close live connections | COL-02 |
| Limits | 1 MB messages (4413); 2 KB presence; default unauthenticated buffering; graph limits enforced, never truncated | COL-01, COL-02, COL-05 |
| Data safety | Debounced store (2 s, 10 s max); state reloads after restart; versions only from the server; apply recorded once | COL-02, COL-04, COL-06 |
| Text safety | Names and labels rendered as plain text | COL-05 |
| Observability | Spans for connect, load and store; repair and apply events named | COL-02, COL-06 |
| Scaling | One process hosts every room; a second API process needs sticky routing or the relay | COL-08 |
| Accessibility | WCAG AA colours, reduced motion, screen-reader join announcements, colour never alone | COL-05 |
| Performance | T-26 propagation median under 300 ms; 500 ms local merge | COL-03, COL-07 |

<a id="proposals-for-review"></a>
## 6. Proposals for review

| ID | Proposal | Why | Cost |
|---|---|---|---|
| COL-P-01 | Confirm the scope of this module. The rewrite assignment said ARCHITECTURE §14.5 lists collaboration as Won't, so every requirement would be Later. The current §14.5 and the 2026-12-21 scope decision list real-time co-editing with presence and per-user undo as **Must**; only comments and offline editing are Won't. This guide follows §14.5. If the team wants collaboration out of the hackathon, change §14.5, D-32, AGENTS.md and the ROADMAP first, then mark COL-FR-01–15 Later and the release "Extended" | The design authority and the assignment disagree; the guide must not contradict §14.5 | Documentation decision; large scope effect either way |
| COL-P-02 | Expose the store debounce (2 s / 10 s), cursor interval (50 ms) and undo capture timeout (500 ms) as platform settings with bounds | UR-3 asks for tunable values to be configurable; they are code constants today | Small |
| COL-P-03 | Show a "Changes not yet synced" count in the Offline chip and block closing the tab while it is non-zero | The leave sequence waits for zero unsynced changes, but a dropped network can still lose edits before offline storage (COL-08) exists | Small UI change |
