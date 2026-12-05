# AAOS Node Registry Contract

**Status:** Proposed target contract — not yet implemented  
**Milestone:** 01A  
**Applies to:** Node palette, editor forms, graph validation, runtime dispatch, permissions and extensions

## 1. Purpose

AAOS must have one authoritative registry describing every supported node. The frontend must not independently invent node types, labels, ports or defaults while the backend maintains a separate allow-list. Registry metadata is the contract; runtime handlers remain trusted code.

## 2. Registry responsibilities

A node definition must describe:

- Stable type identifier and semantic node version.
- Display name, description, category, icon and search keywords.
- Trigger/action/transform/condition/control-flow classification.
- Input and output ports, including data types and cardinality.
- Configuration schema, defaults and UI hints.
- Input/output data-envelope expectations.
- Required capabilities and permissions.
- Side-effect classification and whether explicit approval is required.
- Execution handler identity and supported runtime version.
- Timeout, retry and idempotency characteristics.
- Deprecation and migration metadata.

## 3. Illustrative definition

```json
{
  "type": "http.request",
  "version": "1.0.0",
  "display": {
    "name": "HTTP Request",
    "category": "Integrations",
    "description": "Send an approved outbound HTTP request",
    "keywords": ["REST", "API", "request"]
  },
  "kind": "action",
  "ports": {
    "inputs": [
      { "id": "input", "dataType": "record", "required": true, "maxConnections": 1 }
    ],
    "outputs": [
      { "id": "main", "dataType": "record", "maxConnections": 0 },
      { "id": "error", "dataType": "error", "maxConnections": 0 }
    ]
  },
  "configSchema": {
    "type": "object",
    "required": ["method", "url"],
    "properties": {
      "method": { "type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE"] },
      "url": { "type": "string", "format": "uri" }
    },
    "additionalProperties": false
  },
  "permissions": ["network.http.outbound"],
  "sideEffects": ["network"],
  "approval": { "policy": "risk-based" },
  "execution": {
    "handler": "http.request",
    "timeoutMs": 30000,
    "retry": "explicit-only",
    "idempotency": "method-dependent"
  }
}
```

This example is a target shape. A registry entry does not itself make the capability implemented or safe.

## 4. Registry architecture

The registry is loaded by the local engine from trusted, versioned application code. The frontend obtains a sanitized registry manifest through an authenticated capability endpoint or generated shared package.

Recommended separation:

1. **Definition:** declarative metadata and schemas.
2. **Validation:** config, port, type and permission validation.
3. **Presentation:** palette card and dynamic configuration form.
4. **Execution handler:** trusted implementation invoked by stable handler ID.
5. **Policy:** permission, approval, resource and side-effect enforcement.

The browser may request an operation, but only the engine decides whether the node type/version is registered and permitted.

## 5. Node categories and semantics

Categories organize discovery and do not define execution behavior. Node kind does:

- Trigger: creates the initial execution context.
- Action: performs a bounded operation or side effect.
- Transform: maps one or more envelopes to output envelopes.
- Condition/router: selects named control-flow routes.
- Control-flow: manages bounded iteration, waits or joins.
- Output/terminal: emits or stores a result.

A node may expose multiple named outputs. A branch route is control-flow metadata, not a substitute for data output. The contract must distinguish a node's data ports from its control-flow routes.

## 6. Typed ports

Each port declares:

- Stable port ID.
- Direction (input/output).
- Data type or accepted type set.
- Required/optional status.
- Connection cardinality.
- Whether multiple incoming values are allowed.
- Merge policy when multiple values are accepted.
- Whether it carries data, control, or error information.

The graph validator rejects incompatible connections unless a documented conversion is present. No implicit lossy coercion should occur. Fan-in behavior is defined by the execution contract, not inferred from React Flow edge order.

## 7. Configuration forms

Configuration UI is generated from schema plus presentation hints. Forms must support required fields, enums, numeric bounds, secrets references, conditional visibility, validation messages and safe defaults.

- Secrets are references to vault entries, never raw secret values in workflow JSON.
- File selections are local resource references with explicit grants.
- Dynamic expressions use the shared expression service; arbitrary code is prohibited.
- UI validation is advisory; engine validation is authoritative.

## 8. Handler contract

Handlers receive an execution context containing run ID, node ID, attempt number, cancellation signal, scoped variables, permission grants, logger and input envelopes. Handlers return a structured success result or structured error result. They must not mutate global workflow state directly.

Handlers must declare side effects and idempotency. Retries are disabled by default for non-idempotent operations unless an idempotency key or explicit user policy makes them safe.

## 9. Extension and trust policy

Custom nodes are not arbitrary code uploaded into the engine. Extension support must be a separately designed trust boundary:

- Signed or locally approved extension packages.
- Manifest schema validation and version pinning.
- Explicit capability/permission declarations.
- Isolated execution model appropriate to the extension risk.
- Resource/time limits and audit events.
- Revocation and compatibility policy.

Until that system exists, only built-in allow-listed handlers may execute.

## 10. Acceptance criteria

- One registry is authoritative for frontend and backend metadata.
- Every executable node has a versioned definition, schema, typed ports and trusted handler.
- Unknown node types, versions, ports and permissions fail closed.
- UI forms are generated from registry schemas or validated against them.
- Tests detect duplicate IDs, missing handlers, invalid schemas and registry drift.
- Registry manifests expose no secret values or internal sensitive implementation details.

## 11. Existing baseline vs target

The audited baseline has a broad static node catalog and an allow-listed backend executor, but frontend/backend node metadata is duplicated. A unified registry, typed data/control ports, schema-generated forms, handler metadata, permission declarations and extension trust model remain target work.