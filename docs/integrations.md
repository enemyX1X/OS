# AAOS Business Integrations

All integration requests execute through the Windows local engine. Vercel serves the UI only. OAuth tokens, API keys and database connection strings are stored in the local encrypted vault under `%USERPROFILE%\\.aaos`.

## Node inventory

- Google Sheets: read, append and update a range.
- Excel: read and write XLSX workbooks inside the AAOS workspace.
- Gmail: search messages, read a message, create a draft and send an email.
- Slack: read recent channel messages and post a message.
- Databases: parameterized SQL against local SQLite, PostgreSQL or MySQL.
- AI agent: local Ollama, OpenAI Responses API or Anthropic Messages API.

Write operations are guarded by explicit per-node approval settings. Gmail send, Slack send, Google Sheets append/update and SQL writes fail closed until their approval toggle is enabled.

## First-time local setup

Run from `apps/local-engine`:

```cmd
npm install
npm start
```

The engine must be Node.js 22.16 or newer. Keep the engine running while using the browser builder.

## Google Sheets and Gmail

1. Create a Google Cloud project and enable **Google Sheets API** and **Gmail API**.
2. Configure the OAuth consent screen and add your Google account as a test user if the app is in testing mode.
3. Create an OAuth 2.0 Web application client.
4. Add this exact authorized redirect URI: `http://127.0.0.1:4317/oauth/google/callback`.
5. Enter the OAuth Client ID and Client Secret in AAOS → Workflow Builder → Integrations, then choose Connect Google account.
6. Review and approve the requested Sheets, Gmail and email-profile scopes.

Google Sheets nodes take a spreadsheet ID and A1 range. Append/update nodes consume an array of rows from the previous node. Gmail search uses Gmail query syntax. Gmail read can consume the first search result or a configured message ID. Draft/send nodes require a recipient, subject and body.

## Slack

1. Create a Slack app in the workspace you administer.
2. Add the redirect URL `http://127.0.0.1:4317/oauth/slack/callback`.
3. Add bot scopes: `channels:read`, `channels:history`, `chat:write`, and `users:read`.
4. Install the app to the workspace.
5. Enter the Slack Client ID and Client Secret in AAOS Integrations and choose Connect Slack workspace.

Use the channel ID (for example, C...) in Slack nodes. The bot must be a member of private channels it reads or posts to.

## Excel

Place workbooks in the local AAOS workspace folder, then use a relative path such as `reports/stock.xlsx`. The engine does not accept arbitrary paths outside that workspace. Excel read returns a two-dimensional array; Excel write converts incoming rows into a workbook.

## Databases

- SQLite: no account setup; database files are created inside the AAOS workspace.
- PostgreSQL: save a PostgreSQL connection URI in Integrations.
- MySQL: save a MySQL connection URI in Integrations.

Use a least-privilege database account. SQL is limited to one SELECT, INSERT, UPDATE or DELETE statement with bound parameters. INSERT/UPDATE/DELETE require the node's explicit write-approval toggle.

## AI providers

- Ollama: install and run Ollama locally, pull a model, then select Local Ollama in the AI Agent node.
- OpenAI: save an API key in Integrations, then select OpenAI.
- Anthropic: save an API key in Integrations, then select Anthropic Claude.

API keys are never embedded in workflow definitions.

## Credential storage and disconnect

The local engine encrypts the vault using AES-256-GCM. The encrypted vault and its machine-local key are stored under the AAOS data directory. The browser receives only connection metadata, never stored secret values. Disconnect removes the local saved credentials; revoke provider access separately in the provider's security/app settings if you need provider-side revocation.
