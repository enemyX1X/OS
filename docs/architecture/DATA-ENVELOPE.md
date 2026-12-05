# AAOS Universal Data Envelope Contract

**Status:** Proposed target contract — not yet implemented  
**Milestone:** 01A  
**Applies to:** Node inputs/outputs, files, records, variables, integrations, execution traces and persistence

## 1. Purpose

Every node must exchange data through a consistent envelope. The contract must support structured records, arrays, scalar values, tabular data, files/binary objects, errors and control metadata without forcing large binary content through JSON or losing provenance.

## 2. Design rules

- A node receives zero or more named input envelopes and returns zero or more named output envelopes.
- Payload type is explicit; consumers validate it rather than guessing.
- JSON-compatible data is serialized with defined limits.
- Large files and binary data are represented by local opaque references, not base64 blobs in workflow JSON or execution traces.
- Secret values never appear in envelopes, logs or ordinary node outputs.
- Metadata and provenance travel with data but remain distinct from business payload.
- Envelopes are immutable by convention; transforms create new outputs.
- Serialization is versioned and deterministic.

## 3. Illustrative envelope

```json
{
  "envelopeVersion": "1.0.0",
  "id": "env_01...",
  "kind": "record",
  "payload": {
    "invoiceNumber": "INV-1007",
    "total": 12500.00,
    "currency": "INR"
  },
  "metadata": {
    "createdAt": "2026-12-05T08:00:00.000Z",
    "source": {
      "kind": "file",
      "displayName": "invoice.pdf",
      "resourceRef": "localfile_opaque_123"
    },
    "contentType": "application/json",
    "schemaRef": null,
    "tags": []
  },
  "provenance": {
    "workflowId": "wf_01...",
    "runId": "run_01...",
    "nodeId": "node_01...",
    "parentEnvelopeIds": []
  }
}
```

The example is illustrative. The envelope itself must not contain a raw local absolute path, credential, pairing token or other secret.

## 4. Supported kinds

| Kind | Payload representation | Notes |
|---|---|---|
| null | null | Explicit absence, distinct from missing input |
| scalar | string, number, boolean | Finite numbers only; no implicit NaN/Infinity |
| record | JSON object | Keys and nested values subject to depth/size limits |
| array | JSON array | Element types may be declared by schema |
| table | columns + rows | Column metadata and row-level validation diagnostics |
| text | UTF-8 text | Encoding and size explicitly recorded |
| binary | opaque resource reference | Bytes stored in managed local storage |
| file | opaque file/resource reference | Includes safe name, media type, size and grant reference |
| error | structured error object | Stable code, safe message, retryability and details |
| collection | references to multiple envelopes | Avoids copying large datasets unnecessarily |

## 5. Binary and file references

A binary reference is an opaque, unguessable identifier resolved only by the local engine under the current run's permission context. It may include:

- Resource ID and storage class.
- Display filename (sanitized), media type and byte size.
- Content hash where appropriate.
- Creation time and retention policy.
- Origin/source metadata.
- Permission/grant reference.

It must not be a bearer token that grants access by possession alone. Every resolution checks the run, node, user approval and path/resource grant. A local file reference must not bypass the approved-file mechanism. File bytes remain local unless the user explicitly configures an external destination.

## 6. Tables and records

Tables use explicit column definitions and row arrays or a documented row-object representation. Preserve source row numbers and cell-level diagnostics when ingesting spreadsheets. Do not silently coerce dates, currency or identifiers such as postal codes and invoice numbers. Large tables should support paging/streaming or managed dataset references.

## 7. Errors

Errors use a separate envelope kind and include:

- Stable machine-readable code.
- Safe human-readable message.
- Origin node and operation.
- Retryable flag and suggested retry classification.
- Sanitized details and correlation ID.
- Optional validation issues.

Stack traces, request headers, access tokens, secret values and raw provider responses must be redacted or kept in restricted diagnostics.

## 8. Serialization and limits

The engine defines limits for nesting depth, string length, item count, table rows, binary size, and total per-run storage. Limits are configurable only within safe hard bounds. Serialization must reject cyclic objects, unsupported runtime objects, functions, symbols and non-finite numbers. Large payloads are externalized to managed local storage and referenced by ID.

## 9. Node I/O semantics

- Inputs are addressed by declared port IDs.
- A node that accepts multiple values must declare whether it receives an ordered list, keyed collection, stream or explicit merged envelope.
- Output ports are named and typed.
- Control-flow route decisions are represented separately from payloads.
- A node cannot read arbitrary prior-node memory; it receives only declared inputs and permitted scoped variables.
- Missing input, explicit null and empty collection are distinct states.

## 10. Provenance and observability

Provenance should identify source, parent envelope(s), workflow/run/node and transformation lineage. User-facing execution inspection shows safe summaries by default. Full payload inspection is subject to retention and redaction policy.

## 11. Acceptance criteria

- All node handlers use a common typed envelope interface.
- File/binary payloads use opaque managed references with permission checks.
- Missing, null, empty and error values are distinct.
- Table schemas and row diagnostics survive node-to-node transfer.
- Serialization limits and redaction are tested.
- Provenance can trace outputs to source inputs and producing node.
- No secret or raw local path leaks through normal traces or workflow exports.

## 12. Existing baseline vs target

The audited baseline passes JavaScript values between nodes and has file/document processing features, but no complete shared envelope, durable binary-reference store, uniform typed ports, provenance lineage or envelope-level redaction policy is established.