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
