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

## Local files and Excel

File and Excel nodes offer **Browse local files**, which opens the native file picker on the computer running the local engine. The picker accepts any file extension; the chosen absolute path is approved locally and stored in the AAOS data directory. Workflows can then read that explicitly selected file or write to a destination explicitly selected with the save dialog. Files are not uploaded to Vercel or copied into the application installation folder. The local engine requires a paired browser session and an approved web origin.

The generic **File Read** node uses a shared File Intelligence service. Supported extraction includes common text/code/config formats (TXT, Markdown, CSV/TSV, JSON/JSONL, XML, YAML, HTML, SQL, source code and logs); PDF text; DOCX paragraph text; PPTX slide text; XLSX/XLS/XLSM/XLSB/ODS worksheet values; and ZIP entry indexing without extracting files to disk. Spreadsheet output is represented as tab-separated text for generic downstream nodes, while Excel Read remains the dedicated two-dimensional table node. File processing is capped at 25 MB per file, extracted text at 2 million characters, and ZIP inspection at 5,000 entries / 100 MB expanded size.

### Local OCR setup (images and scanned PDFs)

AAOS uses Tesseract.js and a local OCR worker. OCR runs on the computer hosting the local engine; selected image/PDF bytes are not sent to a cloud OCR provider. Supported raster image inputs are PNG, JPEG, BMP, TIFF and WebP. SVG and HEIC are identified as images but are not OCR inputs in this release. Scanned PDF pages are rendered locally and OCR is attempted on up to 10 pages per PDF; pages that already contain selectable text use the PDF text extractor. PDF render dimensions and image dimensions have safety limits.

OCR language data is not bundled in the repository. Install the English language pack once in Windows PowerShell:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.aaos\tessdata"
Invoke-WebRequest "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata" -OutFile "$env:USERPROFILE\.aaos\tessdata\eng.traineddata"
```

Restart the AAOS local engine after installing the language data. The default language is English (`eng`). To use multiple languages, download each corresponding `*.traineddata` file into the same folder and set the environment variable before starting the engine, for example:

```cmd
set "AAOS_OCR_LANGS=eng+hin"
npm start
```

The local engine reads language data from `%USERPROFILE%\.aaos\tessdata` by default. Advanced users can override this with `AAOS_TESSDATA_DIR`. OCR results include confidence metadata; OCR is not guaranteed to be perfect, especially for handwriting, low-resolution scans or complex page layouts. Review extracted text before using it for business decisions. If language data is absent, AAOS explains how to install it and continues to preserve any selectable PDF text. Image OCR is not performed until local language data is installed.

Audio/video files are identified but not transcribed or frame-analyzed. 7Z, RAR, TAR and GZ archives are identified but not unpacked; legacy DOC/PPT formats and unknown binary formats are not parsed. The picker remains format-agnostic, but File Read fails clearly when no safe reader exists. No selected file is uploaded to Vercel.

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


## First end-to-end business test: purchase-order exception report

Use this workflow to validate the engine before adding more integrations. It creates one internal procurement summary draft; it does not email suppliers or send messages automatically.

1. Add **Manual trigger**.
2. Add **Google Sheets · Read rows** and configure the spreadsheet ID and a range containing the header row.
3. Add **Filter purchase orders**. It expects a header row and supports up to 12 AND-combined rules. Start with:
   ```json
   [
     {"column":"Expected Delivery","operator":"date_before_today"},
     {"column":"Status","operator":"not_equals","value":"Received"}
   ]
   ```
4. Add **AI Agent** after the filter. Prompt example:
   ```
   You are a procurement analyst. Review these overdue purchase orders:
   {{input}}

   Prepare a concise internal exception report. Group by supplier, list PO number,
   item, expected delivery date and status, identify the most urgent cases, and
   recommend the next action. Do not invent missing information.
   ```
5. Connect the AI node to **Gmail · Create draft**. Set the recipient to your internal procurement mailbox, subject to `Overdue purchase order exceptions`, and body to `{{input}}`. The draft node inserts the AI response.
6. Also connect the AI node to **Write file**, using `reports/po-exceptions.json`, to keep a local copy. Connect both output nodes to **Save result** nodes.
7. Run the workflow and inspect the execution trace, local report and Gmail Drafts folder.

Expected sheet columns: `PO Number`, `Supplier`, `Item`, `Expected Delivery`, and `Status`. Dates must be parseable by JavaScript's date parser. The filter keeps rows where the expected delivery date is before today and status is not Received. Rules are combined with AND.

For a connector-free smoke test, replace Google Sheets Read with a JSON Parse node containing a small table using those headers. Use a configured AI provider (local Ollama or a saved OpenAI/Anthropic key) and a connected Gmail account for the live draft step. A Gmail draft is a real external side effect, but it is not sent.


## Local Document Intelligence

The **Document Intelligence** workflow node uses the local file reader and OCR pipeline, then applies deterministic document classification and field extraction. It recognizes invoice, purchase order, receipt, contract and form patterns, with an `unknown` fallback. The first extraction schema includes invoice/PO/receipt identifiers, supplier, invoice and due dates, subtotal, tax, total and currency. Delimited and tabular text is converted into line-item row objects.

The authenticated local engine endpoint `POST /documents/analyze` accepts a previously approved local file path. Files must first be selected through the native Browse picker (or be inside the configured AAOS workspace). The response includes source metadata, type scores, field values with evidence and confidence, tables, line items, structured key/value data, and validation warnings. Nothing is uploaded to a hosted extraction service.

The Workflow Studio node provides a visual review of extracted fields and allows each supported field to be mapped to a named workflow variable. If validation flags uncertainty, workflow execution is blocked at this node until a user explicitly checks the human-review approval control in the node. Changing the selected path clears the on-screen analysis; review the newly selected file before approving it. The node output includes:
- `fields`: per-field value, confidence, evidence and extraction status
- `structured`: compact field-name/value JSON
- `tables` and `lineItems`: extracted row data
- `validation`: warnings and a `reviewRequired` flag
- `mapped`: user-configured field-to-variable mappings

Extraction is heuristic and evidence-based in this milestone, not a trained document-layout model. Confidence values are extraction heuristics, not calibrated probabilities. Scanned documents depend on the locally installed OCR language data described above. Complex multi-column tables, handwriting, unusual layouts, signatures, legal clause interpretation and semantic form-field understanding are not guaranteed. Always review low-confidence or warning-bearing values before payment, posting, sending, or other consequential actions.
