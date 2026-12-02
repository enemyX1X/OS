# Graph workflow designer (M2.1)

The Workflow Studio now uses a connected node graph. The browser stores node positions and edges; the local engine validates and executes the graph on the user's Windows machine.

## Supported nodes

- **Manual trigger** — graph entry point.
- **Read capabilities** — reads local OS/runtime capability data.
- **Text template** — creates text using the allow-listed `{{hostname}}` and `{{platform}}` variables.
- **Condition** — checks the preceding value and selects exactly one outgoing `true` or `false` handle.
- **Save result** — marks the result for the local SQLite execution history.

## Graph rules

- Exactly one Manual trigger.
- Between 2 and 30 nodes; no more than 80 edges.
- Every node must be reachable from the trigger.
- Connections must refer to existing nodes.
- Directed cycles are rejected.
- Every Condition must have both True and False paths, and both paths must reach Save result.
- Only the fixed node allow-list is executable. Arbitrary shell commands and JavaScript are not supported.

The executor uses a deterministic queue. It supports conditional routing, but this milestone does not claim parallel fan-in/join semantics, loops, retries, or subgraphs.

## Compatibility

Definitions saved by the earlier sequential builder have no `edges` field. They are normalized to sequential edges and continue to execute with their original sequential condition behavior. When saved from the graph editor, the workflow becomes an explicit graph definition.

## Local verification

From the repository root:

```bash
npm test
npm run build
```
