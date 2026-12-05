# AAOS control-flow nodes

This milestone adds the first control-flow building blocks to the local graph engine.

## Condition

A Condition node evaluates a typed expression tree and routes execution to exactly one output: **True** or **False**. Older saved workflows using the original `contains`, `compareValue` and `operator` fields remain supported.

### Groups and nesting

A group has `type: "group"`, `logic: "AND"` or `"OR"`, and a `conditions` array. Groups may contain other groups. Nesting is limited to 8 levels, each group to 20 children, and each Condition node to 50 total groups/comparisons.

### Operands

Each comparison uses a left operand and (except unary checks) a right operand:

- `{"source":"input"}` — incoming value from the previous node; defaults to its `value` or `text` property when present.
- `{"source":"input","path":"customer.status"}` — safely read a property path from the incoming value.
- `{"source":"variable","name":"stock"}` — read a named workflow variable.
- `{"source":"variable","name":"order","path":"status"}` — read a property from a variable.
- `{"source":"literal","value":10}` — use a literal value (string, number, Boolean or null).

Variables must already have been set by an earlier executed node. Arbitrary code and expression evaluation are not supported.

### Data types and operators

Set `valueType` to `auto`, `number`, `text`, `date` or `boolean`.

- Equality: `equals`, `not_equals`
- Numeric: `greater_than`, `greater_or_equal`, `less_than`, `less_or_equal`
- Text: `contains`, `not_contains`, `starts_with`, `ends_with`
- Date: `before`, `after`, `on_or_before`, `on_or_after`
- Empty/null: `is_empty`, `is_not_empty`, `is_null`, `is_not_null`

Text comparisons are case-insensitive. Numeric and date comparisons reject invalid values as non-matches. Null and empty are distinct: null means missing or explicit null; empty also includes empty strings, arrays and objects.

### Example: stock below threshold AND status is active OR stock is above reorder point

The following example shows a nested AND group containing an OR group:

```json
{
  "type": "group",
  "logic": "AND",
  "conditions": [
    {
      "left": {"source": "variable", "name": "stock"},
      "operator": "less_than",
      "right": {"source": "literal", "value": 10},
      "valueType": "number"
    },
    {
      "type": "group",
      "logic": "OR",
      "conditions": [
        {
          "left": {"source": "variable", "name": "status"},
          "operator": "equals",
          "right": {"source": "literal", "value": "ACTIVE"},
          "valueType": "text"
        },
        {
          "left": {"source": "variable", "name": "stock"},
          "operator": "greater_than",
          "right": {"source": "variable", "name": "reorderPoint"},
          "valueType": "number"
        }
      ]
    }
  ]
}
```

### Preview and execution evidence

The node editor displays a live symbolic expression preview before execution. At runtime the engine records each evaluated comparison's resolved left and right values, operator, type and Boolean result. The trace records the overall TRUE/FALSE result and selected branch, and the result panel displays the evidence. All of this runs locally on the user's machine.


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
