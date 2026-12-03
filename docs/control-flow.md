# AAOS control-flow nodes

This milestone adds the first control-flow building blocks to the local graph engine.

## Condition

A Condition node evaluates the incoming value and routes execution to exactly one output.

Supported comparisons:

- Contains (default, preserves older workflows)
- Equals
- Does not equal
- Greater than / Less than (numeric)
- Is empty / Is not empty

For equality and text comparisons, values are compared case-insensitively. Numeric comparisons require finite numeric input.

## Switch / case

A Switch node compares the incoming value (or its `text` / `value` property) against a configured JSON array and routes to the first matching case. If no case matches, it routes to Default.

Example:

```json
[
  { "value": "Approved" },
  { "value": "Rejected" }
]
```

Use one to three cases. Every configured Case output and the Default output must be connected to a path that reaches Save result. The editor intentionally does not auto-connect a new Switch node because each route must be wired explicitly.

## Wait

Wait pauses the local workflow for a configured number of milliseconds. The duration is capped at 30,000 ms per node to avoid unbounded pauses.

## Execution constraints

- Conditional and Switch branches are validated before a workflow can be saved.
- Cycles remain blocked in this milestone. Structured loop support requires a bounded iteration scheduler and dedicated loop-body validation; it will be added separately rather than allowing arbitrary graph cycles.
- No arbitrary shell, JavaScript, PowerShell or Python execution is introduced by these nodes.
- Existing saved workflows and legacy sequential Condition behavior remain supported.


## Structured loops

Loops use dedicated **Body** and **Done** outputs. The graph itself remains acyclic: the local engine runs the Body subgraph repeatedly rather than allowing a user-drawn back-edge.

### For Each

- Accepts a list or a header-based 2D table from the previous node (or optional JSON configured on the node).
- Table rows are converted into objects using the first row as column names.
- Runs the connected Body once per item, up to 500 items.
- The Done output receives an object containing the original items, per-item results and iteration count.

### Loop

- Repeats its Body until an Exit loop node is reached or the configured maximum is reached.
- Maximum is configurable from 1 to 100 iterations (default 10).
- The previous Body output becomes the next iteration's input.
- Variables are shared across iterations.

### Loop control and trace

- **Next iteration** ends the current Body pass and continues with the next item/iteration.
- **Exit loop** stops the current loop immediately.
- Every executed Body node is recorded separately with its loop ID, iteration number and (for For Each) item index.
- Every Body path must terminate at Next iteration or Exit loop. Each loop must have exactly one Body and one Done connection, and the Done path must reach Save result.
- Nested loops are supported through the same bounded scheduler; arbitrary graph cycles remain rejected.
- No arbitrary shell, JavaScript, PowerShell or Python execution is introduced.
