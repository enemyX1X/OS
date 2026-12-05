# AAOS Security, Permissions and Approval Contract

**Status:** Proposed target contract — not yet implemented  
**Milestone:** 01A  
**Applies to:** Local engine, browser pairing, files, credentials, integrations, workflow execution and audit

## 1. Security objectives

AAOS is a local-first automation platform. The local engine has access to user-selected files, credentials and external services, so it must be treated as a privileged local service. Security controls must be enforced by the engine even when the browser UI is modified or bypassed.

Primary objectives:

1. Keep workflows, credentials and execution state local by default.
2. Minimize exposed network surfaces and trusted origins.
3. Grant each operation only the permissions it needs.
4. Require explicit approval for high-impact or irreversible side effects.
5. Prevent secrets, private file contents and tokens from leaking into traces, exports or errors.
6. Make grants, approvals and execution decisions revocable and auditable.
7. Fail closed when policy or permission state is missing or ambiguous.

## 2. Threat boundaries

Threats include malicious or compromised browser origins, XSS in the hosted frontend, CSRF, local web pages attempting to call localhost, token theft, malicious workflow imports, path traversal/symlink attacks, credential exfiltration, SSRF, unsafe archive expansion, provider callback abuse, dependency compromise and untrusted extensions.

The hosted frontend is part of the trusted computing boundary because it can initiate authenticated local-engine requests. HTTPS delivery alone does not eliminate XSS or supply-chain risk.

## 3. Permission model

Permissions are capability-based and scoped. A permission grant should identify:

- Principal: local user/session or trusted workflow owner.
- Capability: e.g. `files.read`, `files.write`, `network.http.outbound`, `database.query`, `email.send`.
- Resource scope: selected file/folder, connector account, host/domain, database/schema or provider resource.
- Operation scope: read, create, update, delete, send, execute.
- Workflow/node scope where appropriate.
- Grant source: user approval, policy or trusted local configuration.
- Created/expiry/revocation timestamps.
- Whether approval is required per run, per operation or for a bounded session.

A node declares required permissions in its registry definition. The engine checks grants immediately before the operation, not only when the workflow is saved.

## 4. Risk and approval policy

Classify operations by impact:

- **Read-only local:** read an explicitly approved resource.
- **Read-only external:** outbound read/query to an approved service.
- **Reversible write:** create/update where rollback or compensation is available.
- **External communication:** send email/message, publish, notify or submit.
- **Destructive/irreversible:** delete, overwrite, transfer funds, change access or perform other high-impact actions.

Approval policy may be none, once per run, per operation or always. High-impact operations require explicit confirmation with a clear summary of target, action and data being sent. Approval is bound to a specific run/node/operation and expires; it cannot be reused for a materially different payload. UI presence or a workflow's active status is not approval.

## 5. File and folder grants

- File selection uses native OS dialogs or another explicit user-mediated selection flow.
- Grants identify approved resources and allowed operations.
- Canonicalize paths and defend against traversal, symlink/junction changes and time-of-check/time-of-use races.
- A grant to one file does not imply access to its parent directory or sibling files.
- Revalidate the resource at use time.
- Support listing, inspection, expiry and revocation.
- Deletion/overwrite requires a distinct permission and risk-based confirmation.
- Workflow exports never carry live local grants; import requires reapproval.

## 6. Credential and secret handling

- Workflow configuration stores secret references, not secret values.
- Secrets are resolved only by the local engine for a permitted node operation.
- Redact authorization headers, cookies, API keys, OAuth tokens, passwords and provider payload fields from logs and traces.
- Do not include secret values in errors, workflow exports, clipboard output or AI prompts unless explicitly approved and required.
- Credential scopes are limited to provider permissions required by the connector.
- Token rotation, revocation, expiry and OAuth callback state are managed explicitly.

The current baseline uses AES-256-GCM encryption, but the key is stored beside the vault in the local AAOS data directory. This is encryption at rest, not equivalent to OS-keychain-backed isolation. A stronger OS credential-store integration remains a separate hardening task.

## 7. Network and SSRF controls

Outbound requests must be mediated by the engine. Apply protocol restrictions, DNS/IP validation, private/link-local/loopback address protections, redirect revalidation, response size/time limits and domain allowlists where policy requires. Prevent workflows from reaching cloud metadata endpoints or internal network services by default. Webhook endpoints require authentication, signature verification, replay protection and rate limits.

## 8. Browser pairing and local API

- Bind only to loopback unless a separately designed remote-access mode is explicitly enabled.
- Validate Origin and pairing token on every protected request.
- Use CSRF-resistant request patterns and restrictive CORS; CORS alone is not authentication.
- Pairing tokens must be high entropy, stored safely, rotated and revocable.
- Avoid exposing pairing tokens to untrusted pages, logs, URLs or referrers.
- Rate-limit pairing and sensitive endpoints.
- Apply strict request size/content-type validation.
- Keep the public API surface minimal and versioned.

## 9. Workflow and extension supply chain

Imported workflows are untrusted data. Validate schema, node types, configuration, references, sizes and expression syntax before save or execution. No arbitrary shell, JavaScript, Python or dynamic module loading is permitted by default.

Custom extensions require a separate threat model, trust approval, signature/version checks, capability declarations, isolation and resource limits. A node manifest is metadata, not proof of safe code.

## 10. Audit and data governance

Record security-relevant events: pairing, grant creation/revocation, credential changes, approvals/rejections, workflow activation, execution start/stop, external side effects, policy denials and recovery actions.

Audit records include actor, timestamp, target, action, decision, correlation IDs and safe details. They must not include raw secrets or unnecessary document content. Define retention, export and deletion policies. Sensitive execution payload inspection is separately permissioned and redacted by default.

## 11. Failure behavior

Deny by default if a permission is missing, expired, revoked or out of scope. If approval cannot be obtained, do not perform the side effect. If the engine cannot establish whether an external write committed, record uncertainty and require reconciliation rather than blindly retrying.

## 12. Acceptance criteria

- Every executable node declares permissions and side-effect class.
- The engine enforces permissions at execution time.
- File grants are scoped, revalidated, revocable and excluded from exports.
- Secret references are separated from values and logs are redacted.
- High-impact actions use operation-bound approval.
- Local API pairing, origins, token rotation and request validation are tested.
- SSRF, path traversal, malicious import, replay and token leakage tests exist.
- Audit events cover security-relevant state transitions.
- Threat model and security test results are documented before production claims.

## 13. Existing baseline vs target

The audited baseline binds to loopback, uses origin checks and a pairing token, has approved-file paths, an encrypted credential vault and selected per-node confirmations. It does not yet demonstrate the complete scoped/revocable permission system, OS-keychain isolation, generalized approval lifecycle, comprehensive audit trail, formal SSRF defenses, secret redaction policy or full security test suite described here.