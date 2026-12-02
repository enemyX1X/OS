# Architecture

```text
Browser (hosted on Vercel)
  ├─ React UI
  ├─ browser capability probes (limited)
  └─ authenticated localhost HTTP
          │
          ▼
User device: 127.0.0.1:4317
  ├─ pairing/auth middleware
  ├─ capability service
  ├─ allow-listed workflow executor
  └─ SQLite database (user-owned)
```

## Ownership

The hosted frontend is static application delivery. The local engine owns pairing credentials, local metadata and execution history. There is no central workflow or user database in this architecture.

## Browser limits

A website cannot silently inspect exact installed applications, all RAM, disk contents, GPU model, API keys or local processes. M1 uses browser APIs for limited signals and the local engine for OS/runtime information. Deeper probes require explicit user permission and will be added incrementally.

## Trust model

The local engine is a privileged local service. It binds only to loopback, requires a pairing token, validates origin and request shape, and exposes only a small allow-listed API. Never add arbitrary shell/code execution without a separate threat model, sandbox and explicit user consent.
