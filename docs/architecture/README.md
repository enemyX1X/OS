# AAOS Core Architecture Contracts

**Milestone:** 01A — Core Architecture Contracts  
**Status:** Proposed target architecture; implementation and runtime verification are separate milestones.

These documents define the shared contracts that later AAOS milestones must implement consistently.

| Contract | Purpose |
|---|---|
| [Workflow Schema](WORKFLOW-SCHEMA.md) | Versioned workflow documents, node/edge identity, validation, migrations and import/export |
| [Node Registry](NODE-REGISTRY.md) | Single source of truth for node metadata, typed ports, configuration, permissions and handlers |
| [Data Envelope](DATA-ENVELOPE.md) | Standard node inputs/outputs, typed payloads, file references, errors and provenance |
| [Execution State Machine](EXECUTION-STATE-MACHINE.md) | Run/node states, branch activation, fan-in, parallelism, retries, waits, cancellation and recovery |
| [Security and Permissions](SECURITY-PERMISSIONS.md) | Local trust boundaries, scoped grants, approvals, secrets, network controls and audit requirements |

## Required implementation order

1. Ratify the contracts and resolve cross-document decisions.
2. Implement shared schema/types and validation.
3. Implement the unified node registry and typed ports.
4. Introduce the data-envelope adapters at the runtime boundary.
5. Refactor execution into persisted state transitions and deterministic scheduling.
6. Enforce permissions and approvals at execution time.
7. Add migration, security, failure-path and regression tests.

Do not implement parallel execution, durable waits, replay or extension loading ahead of the relevant contracts and safety controls.

## Cross-document invariants

- The workflow schema pins node type and node version.
- The node registry declares ports, envelope expectations, handler and permissions.
- The envelope carries payload and provenance; it does not grant resource access.
- The execution engine owns scheduling, state transitions and permission checks.
- Approval is bound to a specific operation and does not replace permission validation.
- Workflow exports never contain credentials, secret values or live local resource grants.

## Baseline reference

See [Milestone 01 Foundation Audit](../MILESTONE-01-FOUNDATION-AUDIT.md) for the inspected baseline and gaps. Existing behavior must be adapted incrementally; these proposals do not imply that the target capabilities are already implemented.
