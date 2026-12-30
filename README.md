# Agentic Fraud Risk Framework: FAMS + FCMS prototype

This is an **Auronova Consulting** full-stack prototype of a bank fraud alert and case management system. It is built from the two source documents in the parent folder:

- The FCMS BRD (Word): FR-LP, FR-ALT and FR-CASE requirements.
- The agentic flow workbook (Excel): the process flow, the 12-agent map and the Q&A.

The system has two stages:

| Stage | Module | Question it answers |
|---|---|---|
| A | **FAMS**: alert management | "This rule fired. Is it fraud, and what do we do right now?" |
| B | **FCMS**: fraud case management | "It is fraud. Who checks it, who investigates, who approves, how do we close and report it?" |

The UI follows the Auronova Consulting style (auronova.in):

| Element | Value |
|---|---|
| Surfaces | White cards on a light lavender background (`#f6f8ff` / `#f3f6ff`) |
| Headings | Deep navy `#1c2045` |
| Accent | Amber `#ffb339` → orange `#ff7810` (active nav, primary CTAs, heading underline) |
| Font | Outfit, bundled locally as a free stand-in for Sofia Pro, the font used on auronova.in |
| Logo | The Auronova logo, in the sidebar and on the Word report |

All of these live in `client/src/styles/theme.css`.

Bank entities are generic (**Retail**, **Islamic**, **Digital**), and every demo email address uses `@auronova.example`.

## Run it

You need Node.js 22.5 or later and PostgreSQL (tested with PostgreSQL 18). The app runs on PostgreSQL only, locally and on Vercel.

**1. Database settings.** Copy `.env.example` to `.env` and put in your PostgreSQL password:

```ini
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/fraud_detection
TEST_DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/fraud_detection_test
```

`.env` is git-ignored, so the password never goes to GitHub. Without a `DATABASE_URL` the API answers 503 with a message explaining what to set.

**2. Install, set up the database, start.**

```powershell
cd fraud-framework
npm install
npm run db:setup     # creates fraud_detection + fraud_detection_test (if missing), the tables, and the demo data
npm run dev          # API on http://localhost:4000, UI on http://localhost:5173, Presidio masking service on :5055, face and signature service on :5056
```

**3. AI agent (optional).** The AI disposition agent needs Python 3.12 for the Presidio masking service and an Anthropic API key:

```powershell
python -m venv masking-service/.venv
masking-service/.venv/Scripts/pip install -r masking-service/requirements.txt uvicorn
# in .env:  ANTHROPIC_API_KEY=sk-ant-...   (and MASKING_PYTHON=<path to python> if the venv is elsewhere)
npm run ai:backfill  # one-off: analyse the alerts that already exist (new alerts are analysed on arrival)
```

Without Python, `npm run dev` still starts the app; the AI panel then says the masking service is unavailable and nothing is sent to the LLM.

| Command | What it does |
|---|---|
| `npm run db:setup` | Safe to re-run. Creates the databases and tables if missing; seeds demo data only into an empty database |
| `npm run db:setup -- --reseed` or `npm run seed` | Wipes the application database and re-seeds the demo data |
| `npm run test:all` | **Runs every automated test** and writes a report (see [Automated tests](#automated-tests)) |
| `npm test` | Server tests only (Vitest) |
| `npm run test:ui` | UI tests only (Playwright) |
| `npm run test-guide` | Rebuilds `docs/Agentic-Fraud-Test-Scenarios.xlsx` from the scenario catalogue |
| `npm run typecheck` / `npm run build` | Type check / production build |
| `npm run dev:masking` | Presidio masking service only (port 5055) |
| `npm run dev:vision` | Face and signature service only (port 5056) |
| `npm run ai:backfill` | Analyses every open alert without an AI result (`-- --all` adds closed alerts, `-- --force` re-analyses) |

`GET /api/health` reports the database server and name the API is using (no credentials) and how many users it holds.

## Automated tests

```powershell
npm run test:all
# or: powershell -ExecutionPolicy Bypass -File scripts/run-all-tests.ps1 [-SkipUI] [-SkipUnit] [-Headed] [-Grep "TC-C1"]
```

The script checks the PostgreSQL connection, type-checks, runs both suites below, and writes `test-runs/<date-time>/summary.md` with the raw results and the Playwright HTML report (screenshots and traces of any failure). All tests use `TEST_DATABASE_URL`: your demo data in `DATABASE_URL` is never touched.

| Suite | Tests | Covers |
|---|---|---|
| Server (Vitest, `server/test`) | 235 | 23 workflow-rule tests; 9 API end-to-end tests (alert to closed case, recovery, re-open); scenario-pack tests (every scenario's start state and outcome, plus the UAT issues-log fixes); allocation, AI agent, case auto-fill and employee-activity, evidence-removal, case-report, email-delivery and identity-check tests |
| UI (Playwright + Chromium, `e2e-ui/`) | 100 | Every scenario's **Start** button opens the right record in the right state; TC-A01 and TC-A02 end to end through the screens; one check per issue in the UAT issues log; allocation, AI panel, auto-fill, collapsible navigation, Employee activity, case reports, AI decision buttons, admin-only Test scenarios and identity checks |
| Face and signature service (pytest, `vision-service/tests`; run separately) | 12 | Real models: same / different person, rotated and blurred pictures, PDFs, several or no faces, bad files, size limit, token. `vision-service/.venv/Scripts/python -m pytest vision-service/tests` after installing `requirements-dev.txt` |

The UI tests start their own API and UI on ports 4100 and 5273, so they can run while `npm run dev` is open.
## Test scenarios (UAT pack)

55 scripted scenarios cover every alert and case situation in the flow workbook (Sheets 2 to 7) and the BRD:

| Group | Scenarios |
|---|---|
| A · Detection alerts | End-to-end alert to closed case, each False Positive / Confirmed Fraud sub-classification, EDD round-trip, CRM failure, re-schedule limit, FP&I referral, send back / re-assign, multi-alert decision, data-quality exception, HR and Governance queues, SLA overdue, EDD over 8 days |
| B · Prevention alerts | Grey approve / reject, Red, Green, SLA escalation |
| C · Maker-Checker and routing | Manual case, golden rule and return loop, reject, every routing rule R1 to R4 (including AFS below, equal to and above X), changing X, draft delete, CRM SR and FP&I-initiated cases |
| D · FP&I | Full investigation, financial validations, investigator return, AFS approval, reviewer return, approver approve / return (AFS return to Maker), reviewer-cannot-approve |
| E · Joint and whistleblower | Joint investigation, joint review, whistleblower to HR and to Governance |
| F · Post-closure | Tasks, recovery maker-checker, re-open, disable, archive |
| X · Cross-cutting | Chinese wall, search, MI |

- Each scenario has its own synthetic customer (CIF `88xxxxx`) and a fixed-ID record (`ALT-TC-A01`, `FC-TC-C04`, `WB-TC-E03`…) already placed at the start of the test.
- **In the app (System Administrator only):** Overview > **Test scenarios** lists them with a Ready / Already run indicator. **Start** continues as the right user (View as, no password needed) and opens the record; the user menu (top right) has **Back to System Administrator** to return to the list. **Reset demo data** re-seeds everything.
- **In Excel:** `docs/Agentic-Fraud-Test-Scenarios.xlsx` has the scenario index, step-by-step instructions with Pass / Fail columns, a status flow chart per scenario, a coverage matrix, users and customers.
- The catalogue lives in `shared/src/scenarios.ts`. The seed (`server/src/scenarios.ts`), the page, the tests (`server/test/scenarios.test.ts`) and the Excel generator (`scripts/build-test-guide.ts`) all read it.

To check types or build for production: `npm run typecheck` / `npm run build`.

## Demo users

Each user signs in on the sign-in page: choose the name, then type the demo password (**`Demo@2026`**, or `DEMO_PASSWORD` in `.env` / the Vercel settings). To switch person, use **Sign out** in the user menu (top right). The sign-in lasts for one browser tab and 8 hours, so two tabs can show two people side by side. The System Administrator can also **View as** any user from the same menu, and go back. SSO is out of scope for the prototype.

The server accepts only the signed session token from sign-in. The automated tests name the user in an `X-User` header instead, which the server allows only while tests run.

| User | Roles | Try |
|---|---|---|
| Aisha Rahman | Fraud Ops Analyst + Maker | Work an alert, decide Confirmed Fraud, create and prepare a case |
| Omar Haddad | Analyst + Maker + Checker | Open FC-2026-0002: you made it, so you **cannot** check it (golden rule) |
| Layla Nasser | Checker | Pick up FC-2026-0002 and approve it. Routing rules then decide close or investigate |
| Rashid Al Mansoori | FP&I Investigator | Checklist, diary, evidence, financial impact, joint investigation (FC-2026-0011) |
| Priya Menon | FP&I Investigator (no Digital entity access) | Co-investigator on FC-2026-0011. Whistleblower draft WB-2026-0002 |
| Khalid Suleiman | FP&I Reviewer | FC-2026-0012: return, approve and close, or send to Approver |
| Mariam Qasim | FP&I Approver | FC-2026-0013: approve, which generates the final report and closes the case. Approve recoveries |
| Daniel Fernandes | HR | Whistleblower WB-2026-0001 |
| Sana Iqbal | Governance | Governance queue |
| Hassan Tariq | Fraud Ops Manager + Checker | Supervisor assignment, daily SLA breach email |
| System Administrator | Super user | Everything, including re-open or disable a case, configuration and the email outbox |

## What's covered (mapped to the Excel sheets)

| Sheet | Screens | Key rules enforced server-side |
|---|---|---|
| 1 · Big Picture | Home; Appendix: **Process map** (live counts per station), Who does what | Golden rule FR-CASE-030/085 |
| 2 · Detection alerts | Alert queue, Alert workspace | Ingest and normalise with immutable raw payload and data-quality exceptions. L1/L2 triage, department routing, pre-filled precautionary steps, EDD SR via a simulated CRM, re-schedule (+24h, max 3, TAT paused), refer to FP&I, multi-alert decision, mandatory rationale, decision fed back to DSP and CRM |
| 3 · Prevention alerts | Prevention desk | Prioritised and auto-allocated, Green/Red/Grey codes, Grey transactions held, Approve/Reject, SLA breach escalates to the manager |
| 4 · Case + Checker | Case workspace (Fraud Ops sections) | Unique Case ID, alert details inherited, save draft, mandatory validation on submit. Checker must be a different person. Routing table (FR-CASE-035) with a configurable "X" |
| 5 · FP&I | Investigation workspace | Checklist generated from risk category, diary with "Include in Final Report", evidence vault, financial validations (FR-CASE-045), recommendation, Word report at every step, Reviewer and Approver desks, Advance Fee Scam return goes to the Maker |
| 6 · Joint & Whistleblower | Joint investigation panel, Whistleblower list | The lead submits only when every co-investigator has finished. Whistleblower cases skip Fraud Ops and go to HR/Governance |
| 7 · Post-closure | Post-closure board, case post-closure tab | Final report saved and case frozen; the closing user chooses the teams it is emailed to. Tasks for Op Risk Event, STR, Generic and Non-Generic issues each need a reference. Recovery is maker-checker. Super user can re-open or disable |
| 8 · AI agent map | **Agent hub**, AI-assist slots on each screen | All 12 agents are registered with their stage, autonomy, phase and planned tool calls. **No agents run yet** (see below) |
| BRD 4.2 / 5.13 / 5.15 | Landing KPIs, Dashboards, Calendar | KPI filters, fuzzy and global search, Excel export, TAT per actor excluding weekends and holidays, rule precision for DSP feedback (full width), cases by risk category with an L1 → L2 drill-down (click a bar; the Tables view and Excel export list both levels), reminder emails 10 days ahead |

**Cross-cutting rules:**
- Chinese wall: entity-level access, Fraud Ops cannot see whistleblower cases, FP&I can view all alerts.
- A comment is required on every routing action.
- Full audit trail and **Show Diff** (previous vs new value).
- Every email goes to the **Email outbox**. Report emails are also delivered for real when Gmail is set up (see Case reports).

## Architecture

```
fraud-framework/
  shared/src/index.ts       Roles, statuses, drop-downs, precaution catalogue, agent registry (used by client + server)
  server/src/
    workflow/               Pure state machines (unit-tested): alert.ts, case.ts, steps.ts, routing.ts, financial.ts
    services/               DB-backed services: alerts, cases, report (docx), caseReport (send to teams), reportArabic + translate (Arabic part), eml, dashboard, common (Chinese wall, outbox, fuzzy search)
    index.ts                Entry point (default-exports the Express app for Vercel; creates tables + seeds an empty DB)
    routes.ts               Express routes;  seed.ts: replays real workflows;  db-setup.ts: creates the PostgreSQL databases
    db.ts                   Database layer: PostgreSQL (DATABASE_URL), connection pool, async helpers, transactions, advisory locks
  server/test/              workflow.test.ts (rules), e2e.test.ts (whole lifecycle over HTTP), scenarios.test.ts (UAT pack + issues log)
  e2e-ui/                   Playwright UI tests;  scripts/run-all-tests.ps1: runs everything and writes a report
  client/src/
    pages/                  One page per screen; caseSections.tsx holds every case section
    components/             Layout + role switcher, DataTable, KPI filters, Evidence, AI-assist slot
    styles/theme.css        All colour tokens (Auronova palette)
  client/public/            Auronova logo, favicon, landing illustration
```

The seed drives every case through the **same services the API uses**, so the audit trails, emails, checklists and post-closure tasks in the demo data are real outputs of the workflow.

## Integration stubs

| External system | Stub in the prototype |
|---|---|
| DSP / SAS ingestion | `POST /api/alerts/ingest` (super user) |
| CRM service request → case | `POST /api/integrations/crm-sr` |
| CRM EDD | Simulated. The SR fails for a CIF starting `NEW`, to show FR-ALT-025 |
| Feature Store / Finacle / HRMS | Seeded tables, plus the HRMS list in config |
| OpenPages / FIU | "Push" generates a reference ID |
| Outlook | `outbox` table. Users see mail to them and to their team mailbox (fraud.ops@, fpi.team@, hr.governance@, or the team's real address). Report emails go out over SMTP (Gmail) when set up |
| Maktaba | Link by reference |

## Navigation

- **Sidebar.** The button next to the logo collapses the sidebar to a strip of icons (hover for the name). Each group heading (Overview, Stage A, Stage B, Insight, AI agents, Admin, Appendix) folds open or closed. The browser remembers both choices.
- **Appendix.** Reference pages: **Process map** and **Who does what** (the roles and what each one can do).
- **Alert and case pages.** The left list opens one section at a time (AI analysis, Alert record, Customer, Transactions, ...). The **Actions** panel stays on the right on every section. The **Sections** button hides the list; switching sections keeps unsaved edits. Group headings (Assessment, Customer, Work, Record on alerts; Fraud Ops, Investigation, Record on cases) are amber labels with a divider line, so they never look like a clickable section. A heading folds or opens its group and shows its item count when folded. The open section always stays listed. The browser remembers folded groups.
- **Pre-populated emails** on the alert page are bordered amber buttons, so they stand out from the other actions.
- **Evidence uploads.** Picked files first wait in a **Ready to upload** list (several at once), where each can be removed, and go in only on **Upload**. After upload, the person who added a document can still **Remove** it while the alert or case is open (not closed or frozen), with an optional reason. System documents (final report, emails) cannot be removed. The row is kept with who removed it and when, and the removal shows in the alert's activity log or the case's audit trail (`POST /api/evidence/:id/remove`).

## Case reports

- **Report (English) and Report (Arabic).** Every case page has both buttons at every step, for whistleblower cases too. An open case gives an *interim* report: a Progress table (each step, who completed it and when) and the sections reached so far. Fields nobody filled in print as "Not provided"; an entered 0 prints as AED 0.00.
- **Two files, same content.** The English file and the Arabic file (laid out right to left) are separate Word documents. Arabic headings, statuses, risk categories, checklist items and workflow actions come from a fixed dictionary (`server/src/services/reportArabic.ts`). Names, IDs, file names and amounts stay as recorded.
- **Typed text in the Arabic file** (description, findings, recommendation, comments) is translated by Claude and marked with `*`. Names, accounts, IDs and phone numbers are masked first by the same masking service as the AI agent. A translation that loses a masked value or a number is rejected. Each text is translated once per case and saved (`report_translations` table).
- **When text is not translated.** Whistleblower text is never sent. Neither is text typed in Arabic or another non-Latin script, because masking only recognises names in English text. If the AI or the masking service is off, the report is still produced, with the typed text as written and a note that says so. Switching the AI agent off in Configuration also switches this translation off.
- **Send report to teams.** Whoever completed the last step gets this button in the Workflow card until the next hand-over (the System Administrator always has it). The system drafts the subject and message and suggests the next team. The user edits them, ticks teams, types any other addresses in **Add email addresses** (paste a list, or pick one used before), adds colleagues who can open the case, and sends. Both report files are attached.
- **At closure** both final report files are saved in the evidence vault automatically, but they are emailed only when the closing user sends them. The email carries exactly the saved files.
- **What is kept.** The outbox email with both files downloadable, the reports sent (vault folder *Step reports*), the email as a real `.eml` that opens in Outlook (folder *Emails*), every address the email went to with its delivery result (`email_recipients` table, shown in the Email outbox), and audit-trail entries with the recipients and the delivery result.
- **Whistleblower cases.** Fraud Operations, Business unit, Compliance and Op Risk cannot view these cases, and nor can anyone reached through a typed address. Sending them the report needs a confirmed confidentiality warning, which is checked on the server and recorded in the audit trail. The drafted email has no case details, and the attachment opens in the app only for its recipients and people who can open the case.
- **Time zone.** All times in a report use one time zone, `Asia/Dubai` by default. Set `REPORT_TIMEZONE` (an IANA name such as `Asia/Kolkata`) to change it.

### Real email delivery (Gmail)

Report emails are delivered for real once the server has mail settings. Other system emails stay in the Email outbox only.

1. On the Google account that will send: turn on **2-Step Verification**, then create an **App password** (Google Account > Security > 2-Step Verification > App passwords).
2. In `.env`, set `SMTP_USER=you@gmail.com` and `SMTP_PASS=` the 16-character app password. Restart the server (`npm run dev`).
3. As System Administrator, open **Admin > Configuration > Team email addresses for case reports** and enter each team's real address. An empty team keeps its demo address.

Addresses on the reserved `.example` domain (the demo users and teams) are never delivered. Without mail settings, real addresses are recorded as *Not sent*. A failed delivery (wrong password, address refused) is shown in the Send dialog, the Email outbox and the audit trail; the email and reports are still kept. Gmail allows about 500 recipients a day. For a company mailbox, set `SMTP_HOST` and `SMTP_PORT` as well. The automated tests never send real email.

API: `GET /api/cases/:id/report.docx?lang=en|ar`, `GET` (draft) and `POST` (send) `/api/cases/:id/report-email`, `GET /api/outbox/:id/attachments/:n`.

## AI analysis on the alert page

- The **AI analysis** section shows the verdict in a coloured banner (confidence, fraud type, the key reason and flags), one line of alert facts, and the strongest evidence as a list. **View full analysis** opens everything else.
- **Approve AI decision** fills the Final decision in the Actions panel with the AI's decision, sub-classification and draft rationale, taken from the analysis already made (no new AI call). **Reject AI decision** sets the other decision and leaves the rest for the analyst. Prevention alerts map fraud to Reject and false positive to Approve. An Inconclusive answer has no buttons. The analyst still submits the decision.
- On submit, the activity log records what the AI recommended, which button was used, and whether the final decision agrees with the AI.

## Employee activity (super user)

**Admin > Employee activity** is visible only to the super user, and the API refuses everyone else (403).

1. **Pick an employee.** Each card shows their open alerts, open cases, overdue items, the alerts and cases they closed this month, and how many actions they have recorded.
2. **Their work.**
   - **Alerts & cases**: everything they are assigned to, decided, hold a case role on (Maker, Checker, Investigator, co-investigator, ...) or acted on, with the current stage of each. Filter: all / open / closed.
   - **Timeline**: every action they took, newest first, with a date range and type filter (Alert / Case / Diary).
   - **Emails sent**: system emails their actions triggered. New emails record the sender. Older emails are matched to the employee's action on the same record within 5 seconds.
3. **Full audit trail.** Click any alert or case to see its complete trail, all actors included. The employee's own steps are highlighted.
4. **Export to Excel.** One workbook with five sheets: Summary, Alerts & cases, Timeline, Emails, and Audit trails (every record's full trail, with a "By this employee" column).

API: `GET /api/admin/employees`, `/api/admin/employees/:id/{records,timeline,emails,export}`, `/api/admin/trail/{alert|case}/:id`.

## Alert allocation (balanced)

Every new alert (prevention and detection) is assigned when it arrives (`server/src/services/allocation.ts`), to an analyst with the right department and entity access:

1. **Equal totals:** the analyst with the fewest open alerts (existing + new).
2. **Priority mix:** on a tie, the fewest open alerts of the same priority (High / Medium / Low).
3. **Typology mix:** still tied, the fewest of the same fraud typology.

Alerts of one customer stay with one analyst, so they can still be decided together (FR-ALT-011). **Rebalance workload** on the alert queue (Fraud Ops Manager / Super User) previews, then redistributes, every open alert nobody has started (no decision, action, note, edit or evidence yet); a swap pass then evens out the priority and typology mix without changing totals. Switch auto-allocation per category under Configuration.

## Case auto-fill (rules)

Every stage of a fraud case has an **Auto-fill this stage** button in the Workflow box. It fills what the system already knows, and the person only cross-checks. The logic is rules only, with no AI: pure rules in `server/src/workflow/autofill.ts` and data gathering in `server/src/services/autofill.ts`.

| Stage | What it fills |
|---|---|
| Fraud Ops Maker | Risk L1 / L2 / title (from the fraud typology, only if the case has none yet), complexity, case description, source, customer role, reporting channel and dates. Adds related transactions to the alerted beneficiary IBAN (±7 days). Financial summary (balance at fraud, lost, saved incl. recorded lien and blocked payments on the case, recovered, prevented count). Mandatory actions from precautionary steps that have a date / reference recorded (a pre-ticked step proves nothing). Adds the alerted payment's beneficiary as a suspect third party. Fraud Ops recommendation from the risk class on the case |
| FP&I Investigator | Fraud and reportable flags, the financial impact (built so every FR-CASE-045 validation passes), draft diary entries from case facts, and the investigator recommendation incl. STR required |
| Checker, Reviewer, Approver, HR / Governance | A **Checks before you decide** panel (mandatory fields, amounts vs transactions, risk vs typology, routing, financial validations, checklist, diary, evidence, unchecked auto values) |
| Every stage | The action dialog (Submit, Approve, Return, ...) opens with a drafted comment |

- **Highlight.** Auto-filled values are shown in blue-violet with an AUTO tag; the tooltip says where each value came from. The colour goes when the person edits the value or clicks **Mark as checked** on the section. Auto-added rows (transactions, parties, diary drafts) are highlighted the same way. Diary drafts stay out of the final report until ticked.
- **Facts only.** Fields no system holds (scam reach-out method / type / number, source of compromise, unit / branch involved, memo ref, SR actioned time, amount withdrawn after reporting) are listed as "enter manually" instead of guessed.
- **Never overwrites.** A value a person entered is never replaced. A field is filled only when it is blank, still at its system default, or still holds an earlier auto value nobody changed. No emails are sent, so notifications already sent at the alert stage are not repeated. Re-running it takes back its own earlier values (and auto-added rows) that the rules no longer support, unless someone changed or checked them.
- **Audit.** "Auto-filled N field(s) (rules)" with Show Diff, "Checked auto-filled values", and at each hand-over "Auto-fill status at hand-over": how many values were accepted, checked, not checked, or changed by the user.
- **Mapping tables and thresholds** (typology → risk class / scam details, risk → recommendation, L2 and STR thresholds, related-transaction window) are in the `autofill` config key, editable by the super user.

## AI disposition agent (#4)

For every new alert, the agent recommends **Confirmed Fraud**, **False Positive** or **Inconclusive**, with a confidence and the evidence behind it (`server/src/services/ai.ts`, prompt in `aiPrompt.ts`).

1. It collects the alert, customer KYC (date of birth becomes an age band), 90 days of transactions with baselines, beneficiary history, earlier alerts and cases, alerts sharing the device or beneficiary, and the rule's precision. The alert's own decision is never sent.
2. The **Presidio masking service** (`masking-service/main.py`) replaces every name, CIF, IBAN, Emirates ID, passport, card, device and transaction ID with a consistent placeholder (`<PERSON_1>`, `<IBAN_GB_2>`...). Known PII fields are always masked; free text goes through Presidio (spaCy + bank/UAE recognizers + the names already found). Merchants in `known_counterparties.txt` are kept. The placeholder table never leaves the Node server.
3. **Fails closed:** if masking is unavailable, or any known real value is still in the masked JSON, nothing is sent.
4. The masked JSON goes to **Claude through the Anthropic API** (official `@anthropic-ai/sdk`; default model `claude-opus-5-5` at effort `medium`, both set under Configuration) with the answer's JSON schema enforced (structured outputs). The SDK retries rate limits, overload and connection errors twice; an empty or cut-off answer is asked for once more. If Claude declines a request (refusal), the API's **server-side refusal fallback** answers on its fallback model and the result says so. Errors are shown in plain words (rejected key, credit balance, unknown model...). Answers that break a rule the schema cannot express (e.g. confidence 0-100) get one repair attempt.
5. **Grounding:** every evidence item must cite record IDs or field paths that exist in the data; a Confirmed Fraud / False Positive without two verified, non-weak supporting items is downgraded to Inconclusive.
6. Placeholders are swapped back to real values for the analyst only. The queue has an **AI verdict** column.

**On the alert page it is kept short.** The **AI analysis** section (first in the Sections list) shows:
- a key-facts table: Alert ID, alert details, fraud type (the AI's suggestion, with the alert's typology under it), AI verdict and confidence, customer, amount, analyst, and the analyst's decision marked **Agrees with AI** or **Differs from AI**;
- a **Details** line: the strongest evidence for the verdict in one line, plus up to two red-flag (▲) or mitigating (▼) chips;
- **Key evidence**: the four strongest points, one line each, with the direction and weight.

Long text is cut at a word boundary; hover shows it in full. **View full analysis** opens a side drawer with the summary and tabs for Evidence (all points with sources), Flags & gaps, Next steps, Draft rationale (with Copy) and **What the model saw** (the masked request and answer, for audit). The **AI analysis** box in the Actions rail shows only the verdict, confidence and the one-line reason, with **Full analysis** and **Re-analyse**. The short view is built from the model's existing answer, so no extra LLM call or re-analysis is needed.

The agent only recommends: the analyst still decides, and maker-checker is unchanged. Runs are logged to `agent_runs`; results live in `ai_analyses`. Tests never call a real LLM (`AI_AGENT_DISABLED=1`); `server/test/ai.test.ts` uses mock services, and `MASKING_IT=1 npx vitest run test/masking-integration.test.ts` runs every seeded alert through the real Presidio service and checks that no real value reaches the (mock) LLM.

The other eleven agents are still the registry and tool contract (`GET /api/agents`); `POST /api/assistant/ask` returns 501.

## Identity checks (faces and signatures)

On a fraud case, **Identity checks** compares a face or signature in an uploaded picture or PDF with that customer's own approved reference. It shows both pictures side by side with **Match**, **No match** or **Unclear**. The result is a recommendation: a person confirms it, or changes it with a reason, and can add it to the diary. There is no search across customers.

- **References.** Added on the case page, up to 5 signatures per customer. A second person must approve each one.
- **Confirming.** Every step is in the audit trail. Frozen cases are read-only, and whistleblower cases have no identity checks.
- **AI disposition agent.** It sees only confirmed outcomes on the customer's earlier cases: never pictures, scores or unconfirmed results.
- **Service stopped.** The check says the service is not available and saves nothing. Everything else keeps working.

### Start it

`npm run dev` starts it on port 5056 (`npm run dev:vision` starts it alone). It uses Docker when Docker is running, otherwise a Python 3.12 virtual environment:

```powershell
winget install Docker.DockerDesktop      # option 1: Docker, then start Docker Desktop
py -3.12 -m venv vision-service/.venv    # option 2: no Docker
vision-service/.venv/Scripts/pip install -r vision-service/requirements.txt
```

The first start downloads the models (about 280 MB) and checks each file against a fixed SHA-256.

The service (`vision-service/`) stores nothing: pictures are in memory for one request, and it has no database access. References, results and evidence stay in PostgreSQL, so the container can be deleted and rebuilt at any time.

An existing database gets the new tables by itself. The demo pictures (cases `FC-TC-C03`, `C15`, `C16`, `D01`, `D04`, `E01`) come with a re-seed; to add them without wiping anything, run `npm run identity:demo`.

### Models and licences

| Job | Model | Licence |
|---|---|---|
| Find a face | OpenCV YuNet | MIT |
| Compare faces | OpenCV SFace | Apache 2.0 |
| Find a signature | tech4humans conditional-detr-50 signature detector | Apache 2.0 |
| Compare signatures | SigNet (`luizgh/sigver`) | Code BSD-3, **weights non-commercial: prototype only** |

Before bank use, replace SigNet with a licensed engine (`SignatureEngine` in `vision-service/engines.py`), and have legal review the face models' training data and the rules on biometric data.

### How accurate it is

Similarity runs from 0 to 1. The cut-offs are under **Configuration**; scores between the two are Unclear.

| | Face | Signature |
|---|---|---|
| Match from / No match below | 0.40 / 0.25 | 0.65 / 0.45 |
| Sample | 150 people (LFW photos), 1 reference | 86 people, cropped signatures, 3 references |
| Different person shown as Match | 0.02% | 0.05% |
| Same person shown as No match | 1.98% | 1.16% |
| Same person not shown as Match (Unclear or No match) | 4.44% | 26.7% |

Limits:

- **Copied signatures were not measured.** The sample has no forgeries, so a good imitation may well show as Match. Never rely on a signature Match alone.
- The signature cut-offs are provisional. Match was raised from 0.60 to 0.65 after an imitation in the demo set scored 0.603.
- On low-resolution scans, more genuine signatures are Unclear.
- The signature finder was right on 48 of 58 test pictures. If it finds several, the user picks one.
- It does not detect a photo of a screen, a mask or an edited picture.
- The demo faces are synthetic and the demo signatures are drawn with a font (`server/demo-identity/README.md`). They say nothing about accuracy.

To set better signature cut-offs, ask about 6 volunteers to sign an invented name 6 times each, plus some copies made by others. Then run this in `vision-service/` and enter the result under Configuration:

```powershell
.venv/Scripts/python calibrate.py signature samples/   # samples/<person>/genuine/*.png and samples/<person>/forged/*.png
```

## Deploy on Vercel (PostgreSQL)

Vercel cannot reach the PostgreSQL on your laptop, so the hosted app uses a cloud PostgreSQL. One-time setup:

1. In Vercel, open the project, then **Storage** > **Create Database** > **Neon** (serverless PostgreSQL, free plan is enough).
   Pick the region **US East (Washington, D.C. / aws-us-east-1)**, the same region as Vercel's functions (`iad1`), so the first-start seeding takes seconds, not minutes.
2. Connect it to the project for **Production** and **Preview**. Vercel adds `DATABASE_URL` to the project's environment variables (`POSTGRES_URL` is also accepted).
3. **Redeploy** (Deployments > ... > Redeploy). Environment variables only reach new deployments.
4. Open `/api/health`. The first request creates the tables and seeds the demo data into the empty database (about 10 to 20 seconds, once). After that it shows `"users": 11` and `"db": "postgresql://...neon.tech/..."`.

Notes:
- Every serverless instance shares the same database, so changes persist across requests and users.
- Concurrent cold starts are safe: schema creation and seeding run under PostgreSQL advisory locks, so one instance seeds and the others wait.
- SSL is switched on automatically for non-local servers, with certificate checks. Add `?sslmode=no-verify` to the URL only for a provider whose certificate Node.js does not trust.
- To reset the hosted demo data, switch to the System Administrator and use **Scenarios > Reset demo data** (it re-seeds on Vercel, next to the database). Running `npm run seed` from a laptop against a far-away cloud database works but is slow (thousands of round trips).
- Without `DATABASE_URL` the hosted API answers 503 with a message that says what to configure.
- **AI agent on Vercel:** `vercel.json` deploys `masking-service/` as a third, private Python service (FastAPI + Presidio + spaCy `en_core_web_md`, ~360 MB, within Vercel's 500 MB Python limit). It has no public route; the Express service reaches it through a service binding that injects `MASKING_URL`. Add **`ANTHROPIC_API_KEY`** under Project > Settings > Environment Variables (Production + Preview) and redeploy. New alerts are analysed in the background of the request that created them (`waitUntil`); for the existing backlog, open **Agent hub > Analyse all open alerts** as the manager and keep the page open (it continues the queue every few seconds, since each Vercel request has a time limit).
- **Identity checks on Vercel (not yet tried on a real deployment):** `vercel.json` adds `vision-service/` as a private container service, a Vercel beta. In `Settings > Environment Variables` set `VISION_SERVICE_TOKEN` to a long random value. The container listens on port 80, Vercel's default. In Docker it peaked at about 1 GB of memory, so the 2 GB Hobby limit should be enough. It stops after 5 idle minutes (30 seconds in previews), so the next check is slower. Use synthetic data only.

## Known limitations

- Data is synthetic.
- The BRD appendix files ("New Drop-down values.xlsx", "Fraud Tracker categories update.xlsx", "BRD for Fraud Management Reports") were not supplied. The risk categories and drop-downs in `shared/src/index.ts` are representative placeholders and can be configured.
- FX rates are a static table, applied and stored per transaction.
- Authentication is a demo header.
- Evidence files and final reports are stored in the database (`evidence_files` table), so every server instance can serve them.
