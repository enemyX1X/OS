# AAOS Execution State Machine and Scheduling Contract

**Status:** Proposed target contract — not yet implemented  
**Milestone:** 01A  
**Applies to:** Graph execution, branching, fan-in, loops, retries, wait, cancellation, persistence and replay

## 1. Goals

Define deterministic execution semantics before introducing parallel scheduling, long-running waits or workers. The runtime must be observable, restart-safe and explicit about dependencies, branch outcomes and side effects.

## 2. Run lifecycle

Canonical run states:

- **queued** — accepted and durably recorded, not yet scheduled.
- **running** — scheduler has started work.
- **waiting** — paused for a timer, event or human decision.
- **succeeded** — all required paths completed successfully.
- **failed** — terminal failure under the configured policy.
- **cancel_requested** — cancellation requested; active handlers are being stopped safely.
- **cancelled** — cancellation completed.
- **timed_out** — execution deadline exceeded.
- **needs_attention** — blocked pending explicit recovery or operator decision.

Terminal states are succeeded, failed, cancelled and timed_out. A run cannot leave a terminal state; reruns create new run IDs linked by replay/parent metadata.

## 3. Node attempt lifecycle

Each scheduled node attempt has its own durable record:

`pending → ready → running → succeeded | failed | skipped | waiting | cancelled`

Retries create a new attempt record; they do not overwrite the previous attempt. Node status is derived from attempts and graph state. Each attempt records run/node IDs, attempt number, timestamps, duration, input/output envelope references, route decision, structured error and redaction status.

## 4. Graph execution model

The scheduler operates on a validated immutable workflow snapshot. It tracks:

- Node dependencies and incoming/outgoing edges.
- Control-flow tokens/branch activations.
- Data envelopes associated with each activated port.
- Node readiness and fan-in barriers.
- Loop iteration scope and maximum iteration budget.
- Cancellation/deadline state.
- Permission/approval decisions.
- Durable checkpoints and pending external waits.

A node becomes ready only when its activation policy is satisfied. The runtime must not enqueue a node once per incoming edge without an explicit join rule.

## 5. Branching and fan-in

Branch nodes emit explicit route activations, such as `true`, `false`, or a switch case. Only selected routes activate downstream nodes unless a node declares otherwise.

Fan-in must be declared by the target input port or a dedicated merge node. Supported policies should be explicit, for example:

- **all-selected-predecessors:** wait for all predecessors selected by the active branch context.
- **any-first:** continue on the first eligible input and record ignored/late arrivals.
- **collect:** wait for all expected inputs and deliver an ordered collection.
- **keyed-merge:** merge by declared keys with conflict policy.
- **explicit-merge-node:** route inputs to a dedicated node that defines merge behavior.

The scheduler must understand branch context so an unselected branch does not deadlock an all-input barrier. Cycles are permitted only through bounded loop/control-flow constructs with explicit iteration limits. Arbitrary graph cycles are rejected.

## 6. Parallel execution

Parallelism is a scheduler policy, not an incidental result of multiple queued edges. The engine must define global and per-workflow concurrency limits, per-node resource limits, fairness, backpressure and ordering guarantees. Parallel handlers may not mutate shared run state directly. Outputs are committed atomically per attempt.

Determinism means that the same workflow snapshot, input envelopes and recorded external outcomes produce the same routing and merge decisions. It does not promise identical results from external services or nondeterministic AI models.

## 7. Retries and idempotency

- Retry policy is declared by node metadata and workflow policy.
- Default retry count is zero for non-idempotent side effects.
- Retryable failures use bounded attempts, exponential backoff and jitter within the run deadline.
- Every side-effecting operation uses an idempotency key where the provider supports it.
- The runtime records whether a failure occurred before or after a side effect may have committed.
- Unknown commit outcome is not blindly retried; it enters needs_attention or a reconciliation path.

## 8. Wait, pause and resume

Wait is a durable state transition, not a sleeping worker. A waiting run stores a resume condition, due time/event subscription, timeout and correlation key. On process restart, the scheduler reconstructs pending waits from persisted state. External resume events must be authenticated, correlated, replay-protected and idempotent.

Human approval uses the same durable waiting mechanism, with approval decision and actor recorded as an audit event.

## 9. Cancellation and timeouts

Cancellation is cooperative. The engine marks cancel_requested, stops scheduling new nodes, signals active handlers and records whether external side effects may already have occurred. It then reaches cancelled only after safe cleanup or timeout policy. Node and run deadlines are enforced by the engine. A timeout does not imply rollback of external systems.

## 10. Persistence and recovery

Persist state transitions transactionally. At minimum store:

- Run snapshot/version, input envelope references and trigger metadata.
- Run state, timestamps, deadline and cancellation status.
- Node activation/dependency state and each attempt.
- Branch tokens, loop scope and merge buffers.
- Waiting conditions and resume correlation IDs.
- Error and recovery metadata.
- Approval and permission decisions.
- Checkpoint sequence and schema version.

After restart, recover only from a committed checkpoint. Do not re-run a side-effecting node merely because its completion acknowledgement was not persisted; reconcile using idempotency or require operator attention.

## 11. Replay and partial rerun

Replay creates a new run linked to the source run and records which inputs were reused, mocked or recomputed. Partial rerun is allowed only when dependency and side-effect boundaries are understood. Secrets are resolved at execution time under current policy; historical secret values are never replayed from logs.

## 12. Acceptance criteria

- State transitions are validated and persisted.
- Every run outcome, including failures and cancellations, is recorded.
- Each node attempt has independent durable history.
- Fan-out, branch activation and fan-in behavior have deterministic tests.
- Parallelism obeys configured concurrency and resource limits.
- Durable waits survive engine restart.
- Cancellation and timeout paths do not silently lose side-effect uncertainty.
- Recovery does not duplicate non-idempotent operations.
- Replay creates a new run and preserves provenance.

## 13. Existing baseline vs target

The audited baseline uses a FIFO sequential queue, has branch routing and bounded loop constructs, and persists successful run history. It does not yet establish this durable state machine, explicit fan-in barriers, true parallel scheduler, durable waits, cancellation, complete failed-run persistence, checkpoints or restart recovery.