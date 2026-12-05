# Milestone 01 — Platform Architecture and Foundation Audit

**Audit target:** `enemyX1X/OS`, branch `feat/visual-graph-workflows`  
**Baseline commit:** `b3b6a5775ae7d0ae2a44ca04c857b982e83330bd`  
**Audit type:** Source inspection of the repository snapshot. Runtime verification is limited to previously reported local tests/build and GitHub CI results; this document does not claim a fresh Windows test.

## 1. Executive assessment

AAOS has progressed beyond its original starter architecture. It currently contains a local Node.js execution service, React/TypeScript visual graph studio, SQLite workflow/execution persistence, a deterministic allow-listed graph executor, condition and loop control flow, local file/document intelligence, selected integrations and a credential vault.

It is **not yet a production-grade general automation runtime**. The biggest foundational gap is the execution model: the current executor uses a sequential queue and a single carried value per node. Multiple outgoing edges are queued, but there is no explicit data-join contract, merge node semantics, dependency barrier, true parallel scheduler, durable job runner or resume checkpoint model.

The UI and backend also have no single declarative node registry. Node types are duplicated between the backend allow-list and frontend TypeScript/catalog/configuration code. This creates drift risk as the node library expands.

## 2. Verified existing foundation

| Area | Observed implementation | Status |
|---|---|---|
| Monorepo/runtime | React + TypeScript + Vite frontend; Node.js ESM local engine; Node >=22.16 | Implemented |
| Local-first boundary | Browser frontend calls local engine; engine binds to `127.0.0.1`; SQLite is local | Implemented |
| Pairing | Local token file; `X-AAOS-Token`; approved origin list; automatic pairing endpoint | Implemented; hardening required |
| Persistence | SQLite tables for workflows and executions; credentials in separate encrypted file vault | Partial |
| Graph model | Node IDs/types/config/positions and edges/source handles; normalization and graph validation | Partial |
| Visual canvas | React Flow; drag/drop via library; connect ports; zoom, pan, minimap, node search, node configuration | Partial |
| Workflow management | Save/list/load workflows in local SQLite | Partial |
| Executor | Allow-listed node handlers; branch routing; sequential queue; bounded loops and For Each | Partial |
| Conditions | Nested condition tree, AND/OR groups, typed operators, evidence/trace, If/Else routing | Implemented baseline; advanced decision features missing |
| Data operations | Variables, list/table utilities, CSV, JSON, text and math operations | Partial |
| File handling | Native file picker; approved-file list; local file read/write/list; file inspection | Partial |
| File intelligence | Text/code/config, PDF, DOCX/PPTX, spreadsheet parsing, ZIP indexing, image metadata and OCR support | Partial; explicit format limits |
| Document intelligence | Heuristic document classification and extraction of commercial/date fields, tables and validation warnings | Partial |
| Integrations | Google Sheets, Gmail, Slack, HTTP(S), AI provider calls, SQLite/PostgreSQL/MySQL | Partial |
| Credentials | AES-256-GCM encrypted vault; key stored beside vault in local AAOS data directory | Implemented baseline; key protection is limited |
| Human approval | Per-node approval flags for selected external writes and document review | Partial |
| Observability | Node trace with outputs; SQLite execution history; latest 20 executions exposed | Partial |
| CI | GitHub Actions runs local-engine tests and web production build | Implemented baseline |

## 3. Architecture risks and gaps to address

### A. Workflow and node contracts

- Backend `NODE_TYPES`, frontend `NodeType`, titles, descriptions, defaults, configuration controls and node component mappings are separately maintained.
- No shared versioned node manifest currently defines ports, configuration schema, data contracts, permission requirements, side effects or executor handler.
- Workflow normalization validates IDs, supported types, edge references, selected handles, cycles, trigger and save-result reachability, but does not establish a full typed-port/dataflow contract.
- Workflow schema versioning and migration policy are not evident in the inspected model.

**Required direction:** define a versioned workflow schema and a single node registry/manifest. Generate or validate frontend and backend node metadata from it.

### B. Execution semantics — highest priority

- Executor uses a FIFO sequential queue and a single value map entry per node.
- Fan-out is queued, but there is no explicit fan-in barrier or merge contract. A node with multiple incoming edges can be enqueued more than once; this is not a defined join behavior.
- No true parallel scheduler, concurrency limit, worker pool, durable job queue or distributed execution model is present.
- Loops are executed recursively as bounded nested graphs; For Each is capped at 500 items and Loop at 100 iterations.
- Wait is an in-process delay capped at 30 seconds, not a durable pause.
- No execution cancellation, external-event resume, checkpoint recovery or long-running workflow persistence is evident.
- Current workflow validation caps workflows at 30 nodes and 80 edges.

**Required direction:** specify execution state, node attempts, dependencies, branch tokens, merge policy, cancellation, timeout, retries, checkpointing and durable resume before adding parallelism or long waits.

### C. Execution history and reliability

- Successful workflow runs are stored in SQLite.
- The workflow run route catches failures and returns an error response; failed attempts are not visibly persisted as execution records.
- History endpoint returns only the latest 20 records.
- Trace includes node outputs, but redaction/retention controls and per-node attempt timing are not evident.
- Replay, partial rerun, pinning, mock data and recovery from a failed node are not implemented in the inspected UI/runtime.

**Required direction:** persist all execution outcomes (queued/running/succeeded/failed/cancelled), per-node attempts, timestamps, durations, structured errors and redacted data. Add retention and replay only after the state model is stable.

### D. Trigger and orchestration limitations

- Manual trigger is the only graph trigger in the current node allow-list.
- HTTP/webhook functionality in the graph is outbound request behavior; a general inbound webhook trigger/response lifecycle is not present in the inspected server routes.
- No scheduler/cron service, file watcher, email trigger, app event subscription or queue trigger is evident.
- No sub-workflow/parent-child execution contract is evident.

**Required direction:** separate trigger adapters from graph execution and define an authenticated event envelope and idempotency policy.

### E. Data and file model

- Local file selection and approval are present, but file operations are not yet universal file management.
- File Intelligence has explicit size/text/archive limits and some identified-but-unreadable formats; audio/video transcription/frame analysis and several archive/document formats are not supported.
- Document Intelligence is deterministic heuristic extraction, not a layout-aware trained document model.
- File/binary payloads do not yet appear to have a shared durable binary-reference contract for large payloads across nodes.
- Data table/list operations exist, but broad generic field mapping, aggregation, normalization, schema validation and reusable dataset storage remain incomplete.

**Required direction:** define typed data envelopes and binary references before expanding readers, connectors and data transformations.

### F. Integration and AI model

- Current documented application connectors are Google Sheets, Gmail and Slack; database support is SQLite, PostgreSQL and MySQL.
- HTTP request support is narrower than a full API engine; generic GraphQL/WebSocket, robust pagination, retry and rate-limit policy are not evidenced.
- AI node currently performs a single prompt/response call through Ollama, OpenAI or Anthropic. It is not yet an agent framework with tools, planning, bounded tool calls, memory or multi-agent coordination.
- RAG, embeddings, vector stores and MCP client/server are not present in the inspected node list.

**Required direction:** use adapter contracts and permission-scoped tools; do not label a single LLM call as a fully autonomous agent.

### G. Security and governance

- Local engine binds to loopback and validates request origin and pairing token.
- Automatic pairing returns the local token to an approved web origin. The frontend origin therefore belongs to the trusted computing boundary and must be protected against XSS and supply-chain compromise.
- Credential vault uses AES-256-GCM, but the encryption key is stored as a local file alongside the vault; this is encryption at rest, not OS-keychain-backed secret isolation.
- Selected file paths are persisted in an approved-files JSON file; a full approval revocation and path lifecycle model is not evident.
- Selected external write nodes require explicit per-node confirmation.
- Roles, teams, project permissions, audit logs, SSO, secret scopes, execution data redaction and formal backup/restore are not present in the inspected baseline.
- OAuth state is one-time and random in the inspected code, but expiry/cleanup and callback hardening should be reviewed.

**Required direction:** formalize threat model, trusted origins, token lifecycle, secret storage options, file approval/revocation, permission scopes, audit trail and data redaction before production release.

## 4. 30-milestone capability status

Statuses describe the inspected baseline branch only. The invoice-to-PO work in draft PR #2 is not included in the baseline status unless that PR is merged.

| # | Milestone | Baseline status | Evidence / principal gap |
|---|---|---|---|
| 01 | Platform architecture and foundation audit | In progress | Core pieces exist; architecture contracts and current docs are stale/incomplete. |
| 02 | Workflow data model | Partial | Normalized nodes/edges exist; no shared versioned schema, node manifest or migrations. |
| 03 | Visual workflow designer | Partial | React Flow canvas, ports, search, minimap; no complete editing lifecycle (undo/redo, grouping, sticky notes, autosave). |
| 04 | Node library and registry | Partial | Broad static catalog; frontend/backend definitions duplicated; no extension contract. |
| 05 | Workflow management | Partial | Local save/list/load; import/export, templates, version lifecycle and publishing missing. |
| 06 | Workflow execution engine | Partial | Sequential graph execution and branch routing; parallelism, fan-in, durable jobs and cancellation missing. |
| 07 | Variables and expressions | Partial | Runtime variables and safe template substitutions; scoped variables and general expression editor missing. |
| 08 | Conditions and decision engine | Partial | Nested AND/OR and typed comparisons; decision tables, priorities and richer routing missing. |
| 09 | Flow control | Partial | For Each, bounded Loop, Next/Exit and short Wait; pause/resume, parallel branches and external waits missing. |
| 10 | Local file and folder management | Partial | Native file picker, read/write/list; move/copy/rename/delete and folder workflow missing. |
| 11 | Universal file readers/writers | Partial | Many text/office/PDF/spreadsheet formats; known unsupported audio/video, legacy office and archive formats. |
| 12 | Document intelligence | Partial | Heuristic classification/extraction/OCR; advanced layout understanding and robust field models missing. |
| 13 | Data transformation | Partial | Lists, tables, CSV, JSON, text, math and filtering; broad mapping/aggregation/normalization incomplete. |
| 14 | Data validation | Partial | Condition and document validation; generic schema and row-level validation framework missing. |
| 15 | Database engine | Partial | SQLite/PostgreSQL/MySQL; MongoDB, Redis, SQL Server, Supabase and Airtable missing. |
| 16 | Data storage and execution state | Partial | SQLite workflow/history storage; durable checkpoints, shared datasets and cache/state contracts missing. |
| 17 | API integration engine | Partial | HTTP methods and outbound requests; GraphQL/WebSockets, generic pagination/retries/rate limits incomplete. |
| 18 | Webhooks and event triggers | Partial | Outbound webhook request; inbound webhook trigger/event lifecycle missing. |
| 19 | Application connector ecosystem | Partial | Google, Gmail, Slack and selected DB/AI integrations; broad connector ecosystem missing. |
| 20 | Trigger ecosystem | Not started beyond manual | Manual trigger exists; schedule, file, email, app, database and queue triggers missing. |
| 21 | Modular workflows | Not started | No sub-workflow invocation/parent-child contract found. |
| 22 | Error and recovery engine | Partial | Exceptions surface to caller; persisted failure records, retries, error branches and recovery missing. |
| 23 | Testing and debugging | Partial | CI, graph tests and execution trace; partial-node execution, pinning, replay and evaluation framework missing. |
| 24 | Scheduling and queue engine | Not started | No scheduler, worker queue or concurrency controller found. |
| 25 | AI model integration | Partial | Ollama/OpenAI/Anthropic single-call adapters; Gemini and generalized model adapter/structured output missing. |
| 26 | AI agent framework | Not started | Existing AI node is a single prompt/response call; tool calling, agent memory and multi-agent orchestration missing. |
| 27 | Knowledge and RAG engine | Not started | No embedding/vector/retrieval system found. |
| 28 | MCP and intelligent orchestration | Not started | No MCP client/server or workflow-as-tool implementation found. |
| 29 | Human-in-the-loop | Partial | Per-node write confirmation and document review; durable approval tasks, multi-person routing and resume missing. |
| 30 | Production, security and governance | Partial | Loopback/token/vault baseline; roles, audit, redaction, backup/restore, SSO and scaling missing. |

## 5. Priority decisions for the foundation

Implement these in order before adding large new capability groups:

1. **Canonical contracts:** workflow schema version, node registry, port contracts and data envelope.
2. **Execution state model:** run lifecycle, node attempts, branch tokens, fan-in/merge policy, cancellation and structured errors.
3. **Persistence model:** durable execution records, checkpoint schema, retention and migration strategy.
4. **Security model:** permission declarations, approvals, credential references, token lifecycle, file approval/revocation and redaction.
5. **Extension boundaries:** trigger adapters, integration adapters, node executor interface and UI-generated configuration forms.
6. **Documentation and compatibility:** update README, architecture docs, supported format matrix and setup requirements to reflect the actual code.

## 6. Milestone 01 exit criteria

Milestone 01 is complete only when:

- [ ] The architecture decision record defines all non-negotiable contracts.
- [ ] Workflow schema and node registry ownership are documented.
- [ ] Data envelope and binary reference strategy are documented.
- [ ] Execution state, fan-out/fan-in, parallelism and resume semantics are specified.
- [ ] Security threat model and permission/approval model are documented.
- [ ] Persistence, migrations, backup and retention strategy are specified.
- [ ] Existing capabilities and known unsupported formats/providers are documented.
- [ ] CI and local baseline test/build commands are repeatable.
- [ ] No existing feature is removed without a compatibility/migration plan.

## 7. Evidence and limitations

Inspected source files include `README.md`, `docs/ARCHITECTURE.md`, `docs/MILESTONE-1.md`, `apps/local-engine/package.json`, `apps/local-engine/src/server.js`, `apps/local-engine/src/graph.js`, `apps/local-engine/src/file-intelligence.js`, `apps/local-engine/src/document-intelligence.js`, `apps/local-engine/src/vault.js`, `apps/web/package.json`, `apps/web/src/App.tsx`, `apps/web/src/WorkflowStudio.tsx`, `apps/web/src/IntegrationManager.tsx`, `docs/integrations.md` and `.github/workflows/ci.yml`.

The baseline branch does not include the invoice-to-PO implementation from draft PR #2. That work should be assessed separately and integrated only after its branch is tested against the agreed contracts. A source audit is not a penetration test, Windows platform certification, provider live-account test or production load test.
