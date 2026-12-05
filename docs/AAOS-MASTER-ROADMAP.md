# AAOS Master Development Roadmap

**Purpose:** A sequential engineering specification for Adaptive Automation OS (AAOS), benchmarked against the supplied n8n capability inventory. This is a target specification, not a claim that the listed capabilities already exist.

## Product objective

Build one local-first automation operating system covering the complete lifecycle:

1. Design visual workflows.
2. Connect files, applications, APIs and databases.
3. Execute workflows from manual, scheduled and event-driven triggers.
4. Process structured and unstructured data.
5. Apply deterministic rules and AI-assisted intelligence.
6. Monitor, debug, recover and replay executions.
7. Govern credentials, permissions, versions, deployments and performance.

## Non-negotiable architecture contracts

Every milestone must integrate with the same platform contracts:

- **One workflow definition:** versioned workflow schema, node definitions, typed ports, edges, metadata and migrations.
- **One node registry:** capability metadata, configuration schema, input/output contract, permission requirements and execution handler.
- **One data envelope:** typed payloads, binary/file references, metadata, provenance and safe serialization across every node.
- **One execution runtime:** graph scheduling, branch routing, parallelism, merge semantics, cancellation, timeouts, persistence and recovery.
- **One variable/expression service:** scoped variables, typed resolution, expression evaluation and secret references without exposing secret values.
- **One error model:** structured errors, retry policy, error outputs, dead-letter handling and recovery metadata.
- **One observability model:** execution IDs, node attempts, timestamps, durations, status, redacted inputs/outputs and audit events.
- **One local-first trust boundary:** local files, credentials and execution state remain on the user's device unless a user explicitly configures an external service.
- **One permission model:** every side effect declares its required permission and approval policy; dangerous operations fail closed.
- **One compatibility policy:** schema versions, node versions, migrations, deprecation and export/import compatibility.

## Stage 1 — Core platform and workflow foundation

| # | Milestone | Scope and acceptance outcome |
|---|---|---|
| 01 | Platform architecture and foundation audit | Inventory existing code, dependencies, runtime boundaries, persistence, security assumptions, tests and gaps. Publish architecture contracts and a verified baseline. |
| 02 | Workflow data model | Versioned workflow schema; node/edge/port contracts; validation; stable IDs; migration and compatibility tests. |
| 03 | Visual workflow designer | React Flow canvas; drag/drop; typed ports; zoom/pan/minimap; multi-select; copy/paste; undo/redo; grouping; annotations; layout and accessibility. |
| 04 | Node library and registry | Searchable categorized registry; configuration schemas; dynamic forms; validation; node capability/permission metadata; extension API for custom nodes. |
| 05 | Workflow management | Create, edit, save, rename, duplicate, import/export, templates, descriptions, draft/published states, activation/deactivation and local autosave. |
| 06 | Workflow execution engine | Deterministic graph scheduler; typed data propagation; branch execution; fan-in/merge; parallel execution; run/stop/cancel; background execution and persistence. |
| 07 | Variables and expressions | Workflow, execution, node and environment scopes; previous-node references; typed expressions; interpolation; safe dynamic URLs, filenames, headers and parameters. |
| 08 | Conditions and decision engine | AND/OR/NOT; nested groups; typed comparisons; null/empty/existence; regex; If/Else; Switch; default routes; decision tables, priorities and business rules. |
| 09 | Flow control | For Each, batch processing, bounded and conditional loops, break/continue, parallel branches, merge, wait, pause/resume, external-event waits, timeout and cancellation. |

## Stage 2 — Data and file intelligence

| # | Milestone | Scope and acceptance outcome |
|---|---|---|
| 10 | Local file and folder management | Native file/folder selection; read/write; upload/download; move/copy/rename/delete; directory operations; existence and metadata; explicit approval and revocation. |
| 11 | Universal file readers and writers | Defined support matrix for spreadsheets, CSV, JSON, JSONL, XML, YAML, text/code, PDF, DOCX/PPTX, images and archives; binary handling; conversion; safe size/expansion limits. Unsupported types must be explicit. |
| 12 | Document intelligence | OCR, text/layout extraction, classification, field extraction, tables/line items, confidence, evidence, validation and human review. |
| 13 | Data transformation | Set/edit/map/remove/rename fields; type conversion; JSON/XML/CSV/HTML/text/date/math operations; arrays/objects; merge/split/aggregate/sort/filter/deduplicate/limit/flatten/normalize/enrich and batch transforms. |
| 14 | Data validation | Schema validation; required fields; types; formats; business constraints; duplicate detection; row-level errors; validation reports and configurable reject/continue routes. |
| 15 | Database engine | SQLite, PostgreSQL, MySQL, MongoDB, Redis, SQL Server, Supabase and Airtable adapters as appropriate; CRUD/upsert; parameterized queries; transactions; filtering/sorting/pagination and connection testing. |
| 16 | Data storage and execution state | Durable workflow state; datasets/data tables; binary references; caching; checkpoints; retention; data sync and cross-database transfer. |

## Stage 3 — Integrations and connectivity

| # | Milestone | Scope and acceptance outcome |
|---|---|---|
| 17 | API integration engine | HTTP GET/POST/PUT/PATCH/DELETE; REST; GraphQL; WebSockets where supported; auth; headers/query/body; pagination; retries; timeout; rate limits; response parsing and validation. |
| 18 | Webhooks and event triggers | Authenticated inbound webhooks; outgoing webhook responses; event subscriptions; polling; signatures; replay protection and delivery/retry handling. |
| 19 | Application connector ecosystem | Extensible connectors for Google/Microsoft, communication, CRM, productivity, cloud storage, development, commerce, marketing, finance, analytics and infrastructure. |
| 20 | Trigger ecosystem | Manual, schedule/cron, webhook, file, email, database, app, form, chat, queue, polling, cloud storage, Git, CRM, commerce, error, sub-workflow and AI/MCP triggers. |

## Stage 4 — Advanced workflow orchestration

| # | Milestone | Scope and acceptance outcome |
|---|---|---|
| 21 | Modular workflows | Sub-workflows; parent/child calls; input/output parameters; reusable components; shared logic; reusable error handlers; workflow libraries and templates. |
| 22 | Error and recovery engine | Error triggers/outputs; try/catch patterns; retry policies; exponential backoff; continue/stop; classification; fallback; notifications; recovery; dead-letter integration and failure escalation. |
| 23 | Testing and debugging | Node/partial execution; input/output inspection; pinned/mock data; workflow test cases; expression/branch tests; replay; AI evaluations; failure diagnostics and reproducible runs. |
| 24 | Scheduling and queue engine | One-time/recurring schedules; cron/time zones; delayed runs; background workers; queue mode; concurrency limits; polling and event dispatch. |

## Stage 5 — AI and intelligent automation

| # | Milestone | Scope and acceptance outcome |
|---|---|---|
| 25 | AI model integration | Provider adapters for OpenAI, Anthropic, Gemini and local/compatible models; prompt templates; system instructions; structured outputs; JSON parsing and validation; model selection and usage/error reporting. |
| 26 | AI agent framework | Agent node; tools and permissioned tool calling; memory; conversation history; sub-agents; multi-agent orchestration; bounded steps; human approval for sensitive actions. |
| 27 | Knowledge and RAG engine | Document loaders; chunking; embeddings; vector stores; semantic search; retrieval; knowledge bases; context injection and document Q&A. |
| 28 | MCP and intelligent orchestration | MCP client/server; MCP tools; workflow-as-tool; agent/workflow communication; AI-assisted workflow authoring; generated editable graphs and evaluation. |

## Stage 6 — Human interaction and production readiness

| # | Milestone | Scope and acceptance outcome |
|---|---|---|
| 29 | Human-in-the-loop | Forms/chat; approval and rejection; dynamic, multi-person, sequential and parallel approval; pause/resume; email/chat/webhook actions; escalation, timeout and audit trail. |
| 30 | Production, security and governance | Credentials and secret scopes; user/team/project roles; permissions; SSO options where applicable; audit and redaction; version history/rollback; monitoring/analytics; backup/restore; deployment, scaling and governance. |

## Required engineering lifecycle for every milestone

1. Write the capability specification, dependencies, threat model and edge cases.
2. Implement backend/runtime behavior.
3. Implement the connected UI and node configuration.
4. Add unit, integration and end-to-end tests.
5. Run regression tests for all previous milestones.
6. Document limitations, setup and supported providers/platforms.
7. Commit and push to a dedicated development branch.
8. Verify CI, deployment checks and a real local workflow where applicable.
9. Sign off the milestone before starting the next one.

## Completion states

Use only these statuses in the project tracker:

- **Not started**
- **In progress**
- **Implemented — unverified**
- **Partially verified**
- **Verified**
- **Blocked**
- **Deferred by decision**

A UI control or node definition alone does not qualify as implementation. A capability is Verified only when backend behavior, UI integration, error paths, permissions and regression tests pass.

## Advanced benchmark capabilities

The following cross-cutting requirements must be explicitly covered by their dependent milestones: execution replay; workflow branching; true parallel execution; programmatic and AI workflow generation; workflow-as-a-tool; MCP; durable execution persistence; long-running pause/resume; human approval gates; workflow evaluations; pinned test data; event-driven execution and multiple workers.

## Differentiation goals beyond feature parity

1. Universal local file intelligence without copying files into the application.
2. Unified ingestion across files, databases, APIs and structured/unstructured data.
3. Explainable visual decision trees and execution simulation.
4. AI-native but permission-bounded workflows.
5. Hybrid local and external service execution.
6. Visual data movement and predicted branch previews.
7. Diagnosable failures with safe recovery recommendations.
8. Natural-language workflow generation that remains editable.
9. Reusable node/workflow ecosystem.
10. Unified automation, document intelligence, agents and data processing workspace.

## Current starting point

Begin with **Milestone 01 — Platform architecture and foundation audit**. Use `docs/MILESTONE-01-FOUNDATION-AUDIT.md` as the baseline. Do not mark future milestones complete based on roadmap descriptions.
