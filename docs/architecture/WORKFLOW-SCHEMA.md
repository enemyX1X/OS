# AAOS Workflow Schema Contract

**Status:** Proposed target contract — not yet implemented  
**Milestone:** 01A  
**Applies to:** Workflow storage, editor, validation, import/export, execution and migrations

## 1. Goals

A workflow must have one canonical, versioned representation shared by the browser editor, local engine, import/export and execution runtime. UI-only state must not silently change runtime semantics. The engine is authoritative for validation and execution.

## 2. Contract principles

- Every workflow, node, edge, port and run has a stable identifier.
- The schema version is explicit and independent of the AAOS application version.
- Node type and node version are explicit; display labels are not identifiers.
- Configuration is data, never executable source code.
- Edges reference node IDs and declared output/input port IDs.
- Unknown fields may be preserved for forward-compatible round trips, but unknown node types or unsupported schema versions must not execute.
- Runtime-only state, secrets and local absolute paths must not be embedded in portable workflow exports.
- Saving a workflow and starting a run are separate operations.

## 3. Canonical workflow shape

The following is an illustrative contract, not a claim that the current stored format already matches it:

```json
{
  "schemaVersion": "1.0.0",
  "id": "wf_01...",
  "name": "Invoice review",
  "description": "",
  "status": "draft",
  "createdAt": "2026-12-05T08:00:00.000Z",
  "updatedAt": "2026-12-05T08:00:00.000Z",
  "settings": {
    "timezone": "Asia/Kolkata",
    "executionTimeoutMs": 3600000,
    "dataPolicy": "local"
  },
  "nodes": [
    {
      "id": "node_01...",
      "type": "file.read",
      "version": "1.0.0",
      "position": { "x": 120, "y": 100 },
      "config": {},
      "metadata": { "label": "Read invoice" }
    }
  ],
  "edges": [
    {
      "id": "edge_01...",
      "source": "node_01...",
      "sourcePort": "main",
      "target": "node_02...",
      "targetPort": "input"
    }
  ],
  "metadata": {
    "tags": [],
    "author": null
  }
}
```

## 4. Field requirements

| Field | Requirement |
|---|---|
| schemaVersion | Required semantic version of the workflow document contract |
| id | Required stable workflow ID; immutable across ordinary edits |
| name | Required human-readable name |
| status | draft, active, archived; activation policy is enforced by the engine |
| nodes | Required array; each node has stable id, type, version, config |
| edges | Required array; each edge has stable id and explicit source/target ports |
| settings | Optional workflow-level runtime policy, validated by the engine |
| metadata | Optional non-executable descriptive data |
| createdAt / updatedAt | UTC ISO-8601 timestamps |

Node position and editor presentation metadata are persisted with the workflow but are not execution inputs. The runtime must ignore presentation-only fields.

## 5. Node and edge validation

Before save and again before execution, validate:

1. Schema version is supported or migratable.
2. IDs are unique and within configured limits.
3. Every node type/version exists in the trusted registry.
4. Node config conforms to that node version's schema.
5. Every edge references existing nodes and declared ports.
6. Port data types are compatible or an explicit conversion node is present.
7. Trigger cardinality and required terminal/result behavior are satisfied.
8. Graph topology is valid for the selected control-flow model.
9. Node permissions and workflow policy are compatible with the current local trust context.
10. Resource limits (node count, edge count, payload size, loop bounds and execution timeout) are enforced by the engine, not just the UI.

Validation returns structured diagnostics with stable codes, severity, node/edge reference and actionable message. A UI may add convenience validation but cannot weaken engine validation.

## 6. Versioning and migrations

- Use semantic versions for schema contracts.
- A patch version may clarify validation without changing serialized meaning.
- A minor version may add optional fields with safe defaults.
- A major version may change meaning or remove fields and requires an explicit migration.
- Migrations are deterministic, ordered and idempotent where practical.
- Migration runs on a copy; the original is retained until the migrated document validates and is saved successfully.
- Never silently reinterpret an unknown major schema version.
- Node versions are versioned independently from the workflow schema. A workflow pins the node version it was authored against.
- Deprecation requires a replacement path, compatibility window and migration note.

## 7. Import/export

Portable exports must include schema version, workflow definition, referenced node identifiers/versions and optional non-sensitive metadata. They must exclude credentials, pairing tokens, vault contents, execution history, machine-specific approved-file grants and secret values.

Local path references must be marked as environment-bound references. On another device, the user must reselect or reapprove the resource. Import is untrusted input: parse with size/depth limits, validate all identifiers and configs, and never execute during import.

## 8. Save, publish and run boundaries

- Draft edits do not mutate an already-running execution's immutable workflow snapshot.
- Each run stores the exact workflow snapshot or immutable version reference used.
- Active/published state is a lifecycle label, not permission to bypass runtime approvals.
- A run must fail closed if the workflow or a node version is unavailable.

## 9. Acceptance criteria

- A documented JSON schema validates canonical workflows.
- Stable IDs and explicit schema/node versions are enforced.
- Editor and engine share generated or imported contract types.
- Invalid ports, node versions, configs and unsupported schema versions are rejected by the engine.
- Migration fixtures cover every supported historical schema.
- Import/export round trips preserve supported workflow semantics and exclude secrets/local grants.
- Running workflows remain bound to their start-time snapshot.

## 10. Existing baseline vs target

The audited baseline already normalizes node/edge identifiers and validates portions of graph topology. A complete shared versioned schema, node-version pinning, migration framework, typed-port compatibility and immutable run snapshot contract remain target work.