# 12 · Real-time collaboration (COL)

> **Module guide** · owner **E2**; **E4** builds the sync server and **E1** the shared document model · area: Workspace · [all modules](./README.md) · [roadmap](../ROADMAP.md) · [contracts](../CONTRACTS.md)
>
> Several people editing one diagram at the same time, as in a shared document: each change appears for everyone in well under a second, everyone sees who is here and what they are doing, undo affects only your own changes, and version history, engine verification and AI apply keep working.

## 1. Scope

| | |
|---|---|
| **Owns** | The shared document model and its projection to `ArchitectureDoc` (`packages/collab`), the sync server inside the API process, document persistence, versions created from the shared document, presence (avatars, cursors, selections, "editing" markers), per-user undo, collaborative apply, restore and repair, and the connection status in the UI |
| **Paths** | `packages/collab/**`, `apps/server/src/collab/**`, `apps/server/src/db/schema/collab.ts`, `apps/web/src/collab/**`, and the document-writer seam in `apps/web/src/store/` (with [Editor](./04-editor.md)) |
| **Not here** | Canvas, store actions and history UI ([Editor](./04-editor.md)); accounts and roles ([Identity](./07-identity.md)); the apply rules themselves ([Editor: versions, canonical runs and apply](./04-editor.md#versions-runs-and-apply), [Jobs](./08-jobs.md)) |
| **Design authority** | D-32 in [A§1.3](../../ARCHITECTURE.md#13-decision-register), [A§7.9](../../ARCHITECTURE.md#79-identity-tenancy-and-collaboration), A§7.6; [CONTRACTS §11.3](../CONTRACTS.md#113-collaboration-protocol) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `toArchitectureDoc(ydoc)`, `applyDocToY(ydoc, doc, origin)`, `repair(ydoc)` (pure, in `packages/collab`) | CONTRACTS §11.3 | Editor (store), the server snapshotter, Jobs (apply) |
| `GET /api/collab` (WebSocket, Hocuspocus protocol) for the document `project:<projectId>` | CONTRACTS §11.2, §11.3 | The web provider |
| `CollabDocs.applyVersion(projectId, doc, origin)` server port | CONTRACTS §11.3 | Jobs (apply), Editor (restore) |
| Stateless messages `head`, `repair` and `applied`; the presence state | CONTRACTS §11.3 | Editor (status bar), Results (Verified badge) |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| `req.ctx` and roles | [Identity](./07-identity.md) | CONTRACTS §11.1 | The Day 1 access-code scope (Team or Judges) through IAM-02's context |
| Store actions and the edit cycle | [Editor](./04-editor.md) | [state and data flow](./04-editor.md#state-and-data-flow) | The Day 1 single-user writer and REST autosave keep working |
| Save transaction and canonical run | [Editor](./04-editor.md), [Engine](./03-engine.md) | CONTRACTS §5.5, §5.6 | Landed on the Day 1 line |

## 3. Working independently

- [COL-01](#col-01) makes the model pure and provable before any server exists: property tests show that a document survives the round trip through the shared form, and that concurrent edits converge.
- The store keeps one public API. The collaborative writer replaces the local one behind it in [COL-03](#col-03); until then the single-user writer and REST autosave work as on Day 1. No feature flag: every project becomes live when COL-03 lands.
- The sync server has its own route, plugin and table, so nothing else changes until [COL-04](#col-04) moves version creation to the server.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [COL-01](#col-01) | Contracts and the shared document model | E1 | 2 h | D2 | planned | — |
| [COL-02](#col-02) | Sync server | E4 | 2 h | D3 | planned | — |
| [COL-03](#col-03) | Store binding and per-user undo | E2 | 3 h | D3 | planned | — |
| [COL-04](#col-04) | Versions from the shared document | E4 | 2 h | D4 | planned | — |
| [COL-05](#col-05) | Presence | E2 | 2 h | D4 | planned | — |
| [COL-06](#col-06) | Collaborative apply, restore and repair | E4 | 1.5 h | D4 | planned | — |
| [COL-07](#col-07) | Two-browser journey tests | E2 | 1 h | D5 12:30 | planned | — |
| [COL-08](#col-08) | Offline edits, follow mode, node comments and a cross-process relay | E2 | 4 h | — | P1 | — |

## 5. Tests and thresholds

- **Owns:** T-26 (new, hard): replicas converge to the same `docHash` in every concurrent-edit script, and the projection always validates or carries the expected issues; median propagation under 300 ms on the preview is measured and reported.
- Property tests in `packages/collab` (round trip and convergence), server tests for authentication, read-only viewers and persistence, and the two-browser journeys in [COL-07](#col-07).

## 6. Reference

<a id="shared-document"></a>
### Design: shared document, sync and presence

**Why this design.** A CRDT document per project (Yjs) merges concurrent edits without locks or "save conflicts", works through short disconnections and gives per-user undo. Hocuspocus serves it from inside the existing API process, so PostgreSQL stays the only stateful service (D-02). The alternatives were rejected: a hosted collaboration service sends project data to a third party; operational transforms need a custom server for every operation; last-writer-wins REST saves are what produce today's 409 rebase.

**The shared document.** One `Y.Doc` per project, named `project:<projectId>`:

| Key | Type | Content |
|---|---|---|
| `nodes` | `Y.Map<nodeId, Y.Map>` | Node fields, with `config` as a nested `Y.Map`, so two people editing different fields of one node both keep their change |
| `edges` | `Y.Map<edgeId, Y.Map>` | Edge fields. IDs come from `edgeId()`, so two people connecting the same pair create one edge |
| `layout` | `Y.Map<nodeId, { x, y }>` | Positions, kept apart from configuration, so dragging never conflicts with editing |
| `workload`, `constraints`, `settings`, `meta` | `Y.Map` | The document's other slices |
| `inputOrigins` | `Y.Map<pointer, origin>` | Whether a value is assumed or confirmed |

The order arrays are not shared: the projection sorts by ID, as canonical JSON already does (CONTRACTS §2).

**What users see when they edit at the same time.**

- Different nodes, edges or fields: both changes apply.
- The same field: the last writer wins, deterministically, and the inspector briefly shows who changed it.
- A delete and an edit: the delete wins, and the deleted entity's pending field edits are dropped.
- An edge whose endpoint was deleted is removed by the projection and by one server repair transaction (origin `system:repair`), with a toast naming who deleted the node.
- The graph limits (100 nodes, 300 edges, labels of 60 code points) are enforced when writing. A document over a limit projects as invalid with its issue; it is never truncated.

**Sync and persistence.**

- Hocuspocus 4 runs in the API process on `GET /api/collab`, mounted with `@fastify/websocket` (`hocuspocus.handleConnection(socket, request, context)`).
- `onAuthenticate` reads `req.ctx`, checks that the document's project is in the active workspace, and sets `connectionConfig.readOnly` for viewers. The Origin header must match the site. Hocuspocus's limits on unauthenticated buffering stay at their defaults, and a message is at most 1 MB.
- `onLoadDocument` reads `collab_documents.state`, or builds the document from the head version the first time. `onStoreDocument`, debounced 2 s with a 10 s maximum, stores the encoded state.
- One process hosts every room (`ROLE=all` or `api`). Splitting the API across processes needs sticky routing by project or a PostgreSQL `NOTIFY` relay ([COL-08](#col-08), P1).

**Versions, verification and AI apply.**

- **The server makes versions.** After each store it projects, validates and, when `docHash` changed, saves a version through the Day 1 save transaction (three states, canonical run), with `author_ids`, then broadcasts `head`. Browsers stop autosaving; REST saves remain for import, tests and scripts.
- **Verification is unchanged.** Each browser still previews its own copy in the worker, and the badge turns Verified when its result hash equals the head's.
- **AI apply and restore** write into the live document as one server transaction (origin `ai:<jobId>` or `restore:<userId>`), after the same pin checks as today, made against the live document. The toast's Undo reverts only the entities the AI changed that nobody has edited since; conflicts are listed, never overwritten.
- **Undo is yours.** Undo and redo use `Y.UndoManager` tracking only your own origin (capture timeout 500 ms; grouped actions call `stopCapturing()`), so you never undo a colleague's work. zundo remains for view state only.

**Presence.**

- Awareness state: `{ user: { id, name, colour }, cursor: { x, y } | null, selection: { nodeIds, edgeIds }, editing: { nodeId, field } | null }`, validated and capped at 2 KB; names render as plain text.
- Cursors update at most every 50 ms. The header shows avatars and "N editing"; selections get coloured outlines; the inspector says who else is editing the field; a status chip reads Live, Reconnecting or Offline (changes will sync). Colour never carries meaning alone.

## 7. Slice specifications

<a id="col-01"></a>
### COL-01 · Contracts and the shared document model (2 h)

*New in the module-wise plan · assignee E1 · due D2*

- **What.**
  - A new pure package, `packages/collab`: the document schema in the [design](#shared-document), `toArchitectureDoc(ydoc)`, `applyDocToY(ydoc, doc, origin)` (the smallest diff, in one transaction) and `repair(ydoc)` (dangling edges, limits). Layer rule: it imports `domain` and `yjs` only, and only `apps/web` and `apps/server` import it; add the `collab` row and the `collab-only-yjs` rule to `.dependency-cruiser.cjs` ([REPO §3](../REPO-AND-STANDARDS.md#3-layer-rules-a44-enforced-in-ci-from-day-1)).
  - A contract PR first: `CollabDocName`, `PresenceState`, the stateless message schemas and `graph_versions.author_ids` in `packages/domain` ([CONTRACTS §11.3](../CONTRACTS.md#113-collaboration-protocol)).
  - Pin `yjs` 13.6.33 (MIT); the commit body justifies the dependency ([A§4.9](../../ARCHITECTURE.md#49-technology-stack)).
- **Tests** (fast-check, in `packages/collab/test/property/`):
  - for any valid document, `toArchitectureDoc(applyDocToY(empty, doc))` has the same `docHash`;
  - random concurrent operation sequences on three replicas converge to the same projection after sync, and the projection validates or carries the expected issues (T-26 at unit level).
- **Who.** E1 takes this slice in the rest of the D2 time freed by [ENG-07](./03-engine.md#eng-07); E2 reviews as the module owner.
- **Acceptance.** The property tests run in CI, and the package imports nothing from an app.

<a id="col-02"></a>
### COL-02 · Sync server (2 h)

*New in the module-wise plan · assignee E4 · due D3*

- **What.**
  - Add `@fastify/websocket` 11.3.8 and `@hocuspocus/server` 4.11.0 (both MIT, pinned, justified in the commit body).
  - Register `GET /api/collab` as this module's plugin, with authentication from `req.ctx` ([IAM-02](./07-identity.md#iam-02)), the role check and read-only viewers.
  - A `collab_documents` table (migration and CONTRACTS §9 DDL in this PR); load from the head version on first open; debounced store; the Origin check and limits from the [design](#shared-document); spans for connect, load and store.
- **Tests.** Two in-process providers on one project converge. A viewer's update is dropped. A session from another workspace is closed with code 4401 before any sync. After a server restart, the stored state reloads.
- **Acceptance.** Two browsers on the preview see each other's edits through Caddy, whose `reverse_proxy` passes WebSockets through unchanged.

<a id="col-03"></a>
### COL-03 · Store binding and per-user undo (3 h)

*New in the module-wise plan · assignee E2 · due D3*

- **What.**
  - The store's document actions write through a `DocumentWriter` seam: the Day 1 local writer stays for tests, and the shared writer applies Y transactions. Y events update the Zustand snapshot that the canvas, inspector and preview worker read.
  - `@hocuspocus/provider` 4.11.0 connects to `project:<id>` when a project opens and disconnects in the leave sequence, which now waits for zero unsynced changes instead of draining saves.
  - `Y.UndoManager` tracks only your own origin; the undo shortcuts and toasts use it.
- **Tests.** Store unit tests through the shared writer: edits, undo grouping, and remote changes never entering the local undo stack. The Day 1 edit-cycle tests still pass with the local writer.
- **Acceptance.** Two tabs edit different nodes, then different fields of one node, and both show the merged result within 500 ms on a laptop.

<a id="col-04"></a>
### COL-04 · Versions from the shared document (2 h)

*New in the module-wise plan · assignee E4 · due D4*

- **What.**
  - The snapshotter: after each store, project, validate and, when `docHash` changed, save a version through the Day 1 save transaction (origin `user`, `author_ids` from the update origins since the last version), then broadcast `head`.
  - Browsers stop autosaving live projects; the status bar follows `head` messages.
- **Tests.** Ten edits in 2 s give one version. A version records both authors. An invalid document saves as `invalid` with its issues. The canonical run and the Verified badge behave as on Day 1 (C2.2 unchanged).
- **Acceptance.** The history drawer lists versions with their authors.

<a id="col-05"></a>
### COL-05 · Presence (2 h)

*New in the module-wise plan · assignee E2 · due D4*

- **What.** The awareness state and the UI in the [design](#shared-document): header avatars and count, live cursors with names, coloured selection outlines, the "editing" note in the inspector and the connection chip. Reduced motion is respected and colours meet WCAG AA contrast.
- **Tests.** Oversized or unknown awareness fields are dropped; a user who leaves disappears within the awareness timeout.
- **Acceptance.** Two users see each other's cursor and selection, and a screen reader announces who joined.

<a id="col-06"></a>
### COL-06 · Collaborative apply, restore and repair (1.5 h)

*New in the module-wise plan · assignee E4 · due D4*

- **What.**
  - The server port `CollabDocs.applyVersion(projectId, doc, origin)`.
  - `POST /api/jobs/:id/apply` writes the proposal into the live document in one transaction, after the existing pin checks made against the live document's hash, and records the version once.
  - The Undo toast reverts only entities still equal to the AI's values and lists the conflicts.
  - `POST /api/projects/:id/restore { versionId }` restores into the live document as a new version.
  - Dangling-edge repair, with a `repair` message naming who deleted the node.
- **Tests.** Apply while another user edits an unrelated node keeps both changes. Undo after a colleague edited one AI-changed node reverts the rest and lists the conflict. Restore by a viewer → `403 E_FORBIDDEN_ROLE`.
- **Acceptance.** The C4.5 Architect apply and undo pass with two browsers open.

<a id="col-07"></a>
### COL-07 · Two-browser journey tests (1 h)

*New in the module-wise plan · assignee E2 · due D5 12:30*

- **What.** Playwright journeys with two browser contexts, two users in one workspace: concurrent edits of different and identical fields, delete versus connect, concurrent drags, AI apply while editing, a read-only viewer, and reconnection after a dropped network. Each script records the propagation time.
- **Acceptance.** T-26 holds: both replicas reach the same `docHash` in every script, and the median propagation on the preview is under 300 ms.

<a id="col-08"></a>
### COL-08 · Offline edits, follow mode, node comments and a cross-process relay (P1, about 4 h)

*New in the module-wise plan · assignee E2 · P1, not scheduled*

- Offline edits that survive a reload (`y-indexeddb`).
- Follow a colleague's viewport.
- Comment threads on nodes and edges.
- A PostgreSQL `NOTIFY` relay so the API can run as several processes.
