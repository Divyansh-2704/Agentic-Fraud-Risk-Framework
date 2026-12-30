import cors from 'cors'
import express, { type NextFunction, type Request, type Response } from 'express'
import type { Section, User } from '../../shared/src/index.js'
import { canOpen, SECTION_LABEL } from '../../shared/src/index.js'
import { AGENTS, AGENT_GUARDRAILS, ALERT_STATUSES, CASE_STATUSES, DROPDOWNS, PRECAUTION_CATALOGUE, RISK_CATEGORIES, CHECKLIST_TEMPLATES, ALERT_SUBCLASS, PREVENTION_DECISIONS, POST_TASK_TYPES } from '../../shared/src/index.js'
import { all, get, getConfig, initDb, loadFile, refreshCache, setConfig } from './db.js'
import * as A from './services/alerts.js'
import * as AI from './services/ai.js'
import { rebalance } from './services/allocation.js'
import { autofillCase, markChecked } from './services/autofill.js'
import * as C from './services/cases.js'
import { getUser, hasRole, HttpError, listUsers, forbidden, bad, notFound, canSeeAlert, canSeeCase, REPORT_TEAMS, runAsActor } from './services/common.js'
import * as ACT from './services/activity.js'
import * as ID from './services/identity.js'
import * as AUTH from './services/auth.js'
import { dashboard, processCounts } from './services/dashboard.js'
import { listOutbox, outboxAttachment, reportEmailDraft, sendCaseReport } from './services/caseReport.js'
import { isEmail, mailSetup } from './services/mailer.js'
import { buildCaseReport, DOCX_MIME, reportFileName, reportLang } from './services/report.js'
import { scenarioRecordIds } from '../../shared/src/scenarios.js'
import { seedAll } from './seed.js'

declare global { namespace Express { interface Request { user: User; session: AUTH.Session | null } } }

type H = (req: Request, res: Response) => unknown
/** Role check for a whole section (the same table drives the sidebar): passes if any of the sections is part of the user's role. */
const need = (u: User, ...sections: Section[]): undefined => {
  if (!sections.some((s) => canOpen(u, s))) throw forbidden(`${SECTION_LABEL[sections[0]]} is not part of your role.`)
  return undefined
}

const h = (fn: H) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const out = await fn(req, res)
    if (out !== undefined && !res.headersSent) res.json(out)
  } catch (e) { next(e) }
}

const CONFIG_KEYS = ['routingRules', 'afsThresholdAed', 'slaMinutes', 'caseSlaDays', 'maxReschedules', 'rescheduleHours', 'historyAlerts', 'txnMonths', 'eddAlertDays', 'archiveDays', 'reminderDays', 'autoAllocate', 'scenarios', 'precautionMapping', 'checklistByCategory', 'reportableByCategory', 'holidays', 'aiAgent', 'autofill', 'reportTeamEmails', 'identityChecks']

export function createApp() {
  const app = express()
  app.use(cors())
  app.use(express.json({ limit: '60mb' })) // FR-CASE-025: large evidence files (base64)

  // Every API request sees the latest users + configuration (cached per server instance between requests).
  app.use('/api', async (_req, _res, next) => { try { await initDb(); await refreshCache(); next() } catch (e) { next(e) } })

  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  // ---------- Sign-in (demo: one shared password; SSO is out of scope for the prototype) ----------
  // The sign-in page lists who can sign in: name and role only.
  app.get('/api/auth/users', h(() => listUsers().map((u) => ({ id: u.id, name: u.name, roles: u.roles }))))
  app.post('/api/auth/login', h((req) => AUTH.signIn(req.body?.userId, req.body?.password)))

  // Every other API call needs a signed session token (Authorization: Bearer ...).
  // Only the automated tests may name the user in an X-User header instead.
  app.use('/api', (req, _res, next) => {
    const bearer = /^Bearer\s+(.+)$/i.exec(req.header('authorization') ?? '')?.[1]
    const session = bearer ? AUTH.readToken(bearer) : null
    const u = session ? getUser(session.u) : AUTH.allowUserHeader() ? getUser(String(req.header('x-user') ?? '')) : undefined
    if (!u) return next(new HttpError(401, bearer ? 'Your session has ended. Sign in again.' : 'Sign in to continue.'))
    req.user = u
    req.session = session
    runAsActor(u.id, () => next())
  })

  app.get('/api/users', h(() => listUsers()))
  app.get('/api/me', h((req) => req.user))
  // System Administrator: open the app as another user, and come back (the token remembers the admin).
  app.post('/api/auth/view-as', h((req) => AUTH.viewAs(req.user, req.session, req.body?.userId)))
  app.get('/api/meta', h(() => ({
    alertStatuses: ALERT_STATUSES, caseStatuses: CASE_STATUSES, dropdowns: DROPDOWNS, precautions: PRECAUTION_CATALOGUE, riskCategories: RISK_CATEGORIES,
    checklistTemplates: CHECKLIST_TEMPLATES, alertSubclass: ALERT_SUBCLASS, preventionDecisions: PREVENTION_DECISIONS, postTaskTypes: POST_TASK_TYPES,
    emailTemplates: Object.entries(A.ALERT_EMAIL_TEMPLATES).map(([id, t]) => ({ id, ...t })),
  })))

  // ---------- Test-scenario pack ----------
  app.get('/api/scenarios/status', h(async (req) => {
    if (!hasRole(req.user, 'SUPER_USER')) throw forbidden('Test scenarios are for the System Administrator only.')
    const rows = [...await all<{ id: string; status: string }>('SELECT id, status FROM alerts'), ...await all<{ id: string; status: string }>('SELECT id, status FROM cases')]
    const st = new Map(rows.map((r) => [r.id, r.status]))
    return Object.fromEntries(scenarioRecordIds().map((id) => [id, st.get(id) ?? null]))
  }))
  app.post('/api/admin/reset', h(async (req) => {
    if (!hasRole(req.user, 'SUPER_USER')) throw forbidden('Only a super user can reset the demo data.')
    await seedAll()
    return { ok: true }
  }))

  // ---------- Config (FR-CASE-035 "X" configurable by FP&I; others super user) ----------
  app.get('/api/config', h((req) => need(req.user, 'config') ?? Object.fromEntries(CONFIG_KEYS.map((k) => [k, getConfig(k, null)]))))
  // Report teams with their demo addresses, and whether real email delivery is set up in .env (never the password).
  app.get('/api/config/report-teams', h((req) => need(req.user, 'config') ?? ({ teams: REPORT_TEAMS.map((t) => ({ id: t.id, label: t.label, demo: t.email })), delivery: mailSetup() })))
  app.get('/api/config/vision-status', h((req) => need(req.user, 'config') ?? ID.visionHealth()))
  app.put('/api/config/:key', h(async (req) => {
    const key = req.params.key
    if (!CONFIG_KEYS.includes(key)) throw notFound('Unknown config key')
    const fpiAllowed = ['afsThresholdAed', 'routingRules', 'checklistByCategory']
    if (!hasRole(req.user, 'SUPER_USER') && !(fpiAllowed.includes(key) && hasRole(req.user, 'FPI_APPROVER', 'FPI_REVIEWER'))) throw forbidden('Not allowed to change this setting.')
    if (key === 'reportTeamEmails') { // team -> real address; an empty address means the demo address
      const v = req.body.value ?? {}
      if (typeof v !== 'object' || Array.isArray(v)) throw bad('Expected an address for each team.')
      const clean: Record<string, string> = {}
      for (const [team, addr] of Object.entries(v)) {
        if (!REPORT_TEAMS.some((t) => t.id === team)) throw bad(`Unknown team "${team}".`)
        const a = String(addr ?? '').trim()
        if (a && !isEmail(a)) throw bad(`"${a.slice(0, 80)}" is not a valid email address.`)
        if (a) clean[team] = a
      }
      req.body.value = clean
    }
    if (key === 'identityChecks') req.body.value = ID.cleanIdentityConfig(req.body.value)
    await setConfig(key, req.body.value, req.user.id)
    return { ok: true }
  }))

  // ---------- Alerts ----------
  app.get('/api/alerts', h((req) => need(req.user, 'alerts', 'prevention') ?? A.listAlerts(req.user, req.query as any)))
  app.post('/api/alerts/ingest', h(async (req) => { // DSP real-time API (FR-ALT-01)
    if (!hasRole(req.user, 'SUPER_USER')) throw forbidden('Only the integration user can ingest alerts.')
    return { id: await A.ingestAlert(req.body) }
  }))
  app.post('/api/alerts/assign', h((req) => need(req.user, 'alerts') ?? A.assignAlerts(req.user, req.body.ids ?? [], req.body.toUserId)))
  // Balanced allocation: preview (apply = false) or apply the redistribution of unstarted alerts (manager / super user)
  app.post('/api/alerts/rebalance', h((req) => rebalance(req.user, req.body?.apply === true)))
  // AI disposition agent: verdict + evidence per alert (masked data only reaches the LLM)
  app.get('/api/alerts/:id/ai', h((req) => AI.getAnalysis(req.user, req.params.id)))
  app.post('/api/alerts/:id/ai/analyse', h((req) => AI.analyseNow(req.user, req.params.id)))
  app.get('/api/ai/status', h((req) => need(req.user, 'agents', 'config') ?? AI.queueStatus()))
  app.post('/api/ai/backfill', h((req) => AI.backfill(req.user, { includeClosed: req.body?.includeClosed === true, force: req.body?.force === true })))
  app.post('/api/ai/process', h(async (req) => { // continue the queue (e.g. on Vercel, where each request has a time limit)
    if (!hasRole(req.user, 'MANAGER', 'SUPER_USER')) throw forbidden('Only a manager or super user can run the AI queue.')
    AI.kick()
    return AI.queueStatus()
  }))
  app.get('/api/alerts/:id', h((req) => A.alertWorkspace(req.user, req.params.id)))
  app.post('/api/alerts/:id/act', h((req) => A.alertAct(req.user, req.params.id, req.body)))
  app.put('/api/alerts/:id/precautions', h((req) => A.updatePrecautions(req.user, req.params.id, req.body.steps ?? [])))
  app.put('/api/alerts/:id', h((req) => A.updateAlertFields(req.user, req.params.id, req.body)))
  app.post('/api/alerts/:id/email', h((req) => A.sendAlertEmail(req.user, req.params.id, req.body.template)))
  app.post('/api/alerts/:id/case', h(async (req) => {
    const a = await get('SELECT * FROM alerts WHERE id = ?', req.params.id)
    if (!a) throw notFound()
    if (a.serviced_by !== req.user.id && !hasRole(req.user, 'SUPER_USER')) throw forbidden('Only the analyst who decided the alert can create its case.')
    return { caseId: await C.createCaseFromAlert(req.user, req.params.id) }
  }))
  app.post('/api/alerts/:id/evidence', h((req) => C.addEvidence(req.user, { alertId: req.params.id }, req.body)))
  app.post('/api/jobs/daily-sla-summary', h((req) => {
    if (!hasRole(req.user, 'SUPER_USER', 'MANAGER')) throw forbidden('Managers only.')
    return A.dailySlaSummary()
  }))

  // ---------- Cases ----------
  app.get('/api/cases', h((req) => need(req.user, ...(req.query.type === 'WHISTLEBLOWER' ? ['whistleblower'] as Section[] : ['cases', 'whistleblower'] as Section[])) ?? C.listCases(req.user, req.query as any)))
  app.post('/api/cases', h(async (req) => ({ id: await C.createCase(req.user, req.body) })))
  app.post('/api/integrations/crm-sr', h(async (req) => { // auto creation from a CRM service request (FR-CASE-01)
    if (!hasRole(req.user, 'SUPER_USER')) throw forbidden('Integration user only.')
    return { id: await C.createCase(req.user, { cif: req.body.cif, srNumber: req.body.srNumber, description: req.body.description }, { system: true }) }
  }))
  app.get('/api/cases/:id', h((req) => C.getCaseFull(req.user, req.params.id)))
  app.put('/api/cases/:id', h((req) => C.saveCase(req.user, req.params.id, req.body)))
  app.delete('/api/cases/:id', h((req) => C.deleteDraft(req.user, req.params.id)))
  // Rules-based auto-fill of the current stage, and "Mark as checked" for auto-filled values / rows.
  app.post('/api/cases/:id/autofill', h((req) => autofillCase(req.user, req.params.id)))
  app.post('/api/cases/:id/autofill/check', h((req) => markChecked(req.user, req.params.id, { paths: req.body?.paths ?? [], rows: req.body?.rows ?? [] })))
  app.post('/api/cases/:id/claim', h((req) => C.claimCase(req.user, req.params.id, req.body?.toUserId)))
  app.post('/api/cases/:id/transition', h((req) => C.transitionCase(req.user, req.params.id, req.body.action, String(req.body.comment ?? ''))))
  app.post('/api/cases/:id/disable', h((req) => C.setDisabled(req.user, req.params.id, !!req.body.disabled, req.body.comment)))
  app.get('/api/cases/:id/txn-search', h((req) => C.searchCaseTransactions(req.params.id, req.query as any)))
  app.post('/api/cases/:id/transactions', h((req) => C.addCaseTransactions(req.user, req.params.id, req.body.txnIds ?? [])))
  app.put('/api/cases/:id/transactions/:rid', h((req) => C.updateCaseTransaction(req.user, req.params.id, Number(req.params.rid), req.body)))
  app.delete('/api/cases/:id/transactions/:rid', h((req) => C.removeCaseTransaction(req.user, req.params.id, Number(req.params.rid))))
  app.get('/api/lookup/:kind/:ref', h((req) => C.lookupParty(req.params.kind, req.params.ref)))
  app.post('/api/cases/:id/parties', h((req) => C.addParty(req.user, req.params.id, req.body)))
  app.put('/api/cases/:id/parties/:pid', h((req) => C.updateParty(req.user, req.params.id, Number(req.params.pid), req.body)))
  app.delete('/api/cases/:id/parties/:pid', h((req) => C.removeParty(req.user, req.params.id, Number(req.params.pid))))
  app.post('/api/cases/:id/checklist', h((req) => C.addChecklistItem(req.user, req.params.id, req.body)))
  app.put('/api/cases/:id/checklist/:cid', h((req) => C.updateChecklistItem(req.user, req.params.id, req.params.cid, req.body)))
  app.delete('/api/cases/:id/checklist/:cid', h((req) => C.removeChecklistItem(req.user, req.params.id, req.params.cid)))
  app.post('/api/cases/:id/log', h((req) => C.addLog(req.user, req.params.id, req.body)))
  app.put('/api/cases/:id/log/:lid', h((req) => C.updateLog(req.user, req.params.id, Number(req.params.lid), req.body)))
  app.post('/api/cases/:id/evidence', h((req) => C.addEvidence(req.user, { caseId: req.params.id }, req.body)))
  // Identity checks: face / signature in a case document against the customer's approved reference (services/identity.ts)
  app.get('/api/cases/:id/identity', h((req) => ID.identityOverview(req.user, req.params.id)))
  app.post('/api/cases/:id/identity/references', h((req) => ID.addReference(req.user, req.params.id, req.body ?? {})))
  app.get('/api/cases/:id/identity/references/:rid/image', h(async (req, res) => {
    const f = await ID.referenceImage(req.user, req.params.id, Number(req.params.rid))
    res.setHeader('Cache-Control', 'no-store')
    res.type(f.mime).send(f.data)
  }))
  app.post('/api/cases/:id/identity/references/:rid/approve', h((req) => ID.approveReference(req.user, req.params.id, Number(req.params.rid))))
  app.post('/api/cases/:id/identity/references/:rid/retire', h((req) => ID.retireReference(req.user, req.params.id, Number(req.params.rid), req.body?.reason)))
  app.post('/api/cases/:id/identity/checks', h((req) => ID.runCheck(req.user, req.params.id, req.body ?? {})))
  app.get('/api/cases/:id/identity/checks/:kid/pictures', h((req) => ID.checkPictures(req.user, req.params.id, Number(req.params.kid))))
  app.post('/api/cases/:id/identity/checks/:kid/review', h((req) => ID.reviewCheck(req.user, req.params.id, Number(req.params.kid), req.body ?? {})))
  app.post('/api/cases/:id/identity/checks/:kid/diary', h((req) => ID.checkToDiary(req.user, req.params.id, Number(req.params.kid))))
  app.post('/api/cases/:id/investigators', h((req) => C.addCoInvestigator(req.user, req.params.id, req.body.userId, req.body.stage ?? 'INVESTIGATION')))
  app.post('/api/cases/:id/investigators/done', h((req) => C.markCoDone(req.user, req.params.id, req.body.stage ?? 'INVESTIGATION', req.body.done !== false)))
  app.post('/api/cases/:id/recoveries', h((req) => C.createRecovery(req.user, req.params.id, req.body)))
  app.post('/api/cases/:id/recoveries/:rid/decide', h((req) => C.decideRecovery(req.user, req.params.id, Number(req.params.rid), !!req.body.approve, String(req.body.comment ?? ''))))
  app.get('/api/cases/:id/report.docx', h(async (req, res) => { // FR-CASE-061/062: on-demand report of the steps done so far, in Word (?lang=en|ar)
    const full = await C.getCaseFull(req.user, req.params.id)
    const lang = reportLang(req.query.lang)
    const buf = await buildCaseReport(full, lang)
    res.attachment(reportFileName(full.case, lang)).type(DOCX_MIME).send(buf)
  }))
  // Send the report of the step just completed to the chosen teams: drafted email, then send.
  app.get('/api/cases/:id/report-email', h((req) => reportEmailDraft(req.user, req.params.id)))
  app.post('/api/cases/:id/report-email', h((req) => sendCaseReport(req.user, req.params.id, req.body ?? {})))
  const attachment = (n: number) => h(async (req, res) => {
    const f = await outboxAttachment(req.user, Number(req.params.id), n)
    res.attachment(f.name).type(DOCX_MIME).send(f.data)
  })
  app.get('/api/outbox/:id/attachment', attachment(0)) // first file (links in older emails)
  app.get('/api/outbox/:id/attachments/:n', (req, res, next) => attachment(Number(req.params.n) || 0)(req, res, next))

  app.post('/api/evidence/:id/remove', h((req) => C.removeEvidence(req.user, Number(req.params.id), req.body?.reason)))
  app.get('/api/evidence/:id/download', h(async (req, res) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) throw notFound('No such evidence item.')
    const e = await get('SELECT * FROM evidence WHERE id = ?', id)
    if (!e || !e.path) throw notFound('No file stored for this evidence item.')
    if (e.case_id) { const c = await get('SELECT * FROM cases WHERE id = ?', e.case_id); if (c && !canSeeCase(req.user, c)) throw forbidden('Chinese wall.') }
    else if (e.alert_id) { const a = await get('SELECT * FROM alerts WHERE id = ?', e.alert_id); if (a && !canSeeAlert(req.user, a)) throw forbidden('Chinese wall.') }
    const buf = await loadFile(e.path)
    if (!buf) throw notFound('File missing')
    res.setHeader('Content-Type', e.mime || 'application/octet-stream')
    res.setHeader('Content-Disposition', `attachment; filename="${String(e.name).replace(/"/g, '')}"`)
    res.send(buf)
  }))

  app.get('/api/post-tasks', h((req) => need(req.user, 'postClosure') ?? C.listPostTasks(req.user)))
  app.put('/api/post-tasks/:id', h((req) => need(req.user, 'postClosure') ?? C.updatePostTask(req.user, req.params.id, req.body)))
  app.get('/api/calendar', h((req) => C.calendar(req.user)))
  app.get('/api/outbox', h((req) => listOutbox(req.user)))
  // Type-ahead for the global search box: top matches across cases and alerts (live and history), Chinese wall applied.
  app.get('/api/search/suggest', h(async (req) => {
    const q = String(req.query.q ?? '').trim()
    if (q.length < 2) return []
    const cases = [...(await C.listCases(req.user, { scope: 'live', q })).rows, ...(await C.listCases(req.user, { scope: 'history', q })).rows]
    const withAlerts = canOpen(req.user, 'alerts') || canOpen(req.user, 'prevention') // alerts only for roles that work on them
    const alerts = withAlerts ? [...(await A.listAlerts(req.user, { scope: 'live', q })).rows, ...(await A.listAlerts(req.user, { scope: 'history', q })).rows] as any[] : []
    const exact = (id: string) => (id.toLowerCase() === q.toLowerCase() ? 0 : id.toLowerCase().includes(q.toLowerCase()) ? 1 : 2)
    return [
      ...cases.map((c: any) => ({ kind: 'Case', id: c.id, label: `${c.id} · ${c.customer_name ?? 'No customer'}`, sub: c.status, rank: exact(c.id) })),
      ...alerts.map((a: any) => ({ kind: 'Alert', id: a.id, label: `${a.id} · ${a.customer_name}`, sub: a.status, rank: exact(a.id) })),
    ].sort((x, y) => x.rank - y.rank).slice(0, 8).map(({ rank: _r, ...rest }) => rest)
  }))
  // ---------- Employee activity (super user only) ----------
  app.get('/api/admin/employees', h((req) => ACT.listEmployees(req.user)))
  app.get('/api/admin/employees/:id/records', h((req) => ACT.employeeRecords(req.user, req.params.id)))
  app.get('/api/admin/employees/:id/timeline', h((req) => ACT.employeeTimeline(req.user, req.params.id, { from: req.query.from as string, to: req.query.to as string, kind: req.query.kind as string })))
  app.get('/api/admin/employees/:id/emails', h((req) => ACT.employeeEmails(req.user, req.params.id)))
  app.get('/api/admin/employees/:id/export', h((req) => ACT.employeeExport(req.user, req.params.id)))
  app.get('/api/admin/trail/:kind/:id', h((req) => ACT.recordTrail(req.user, req.params.kind, req.params.id)))
  app.get('/api/dashboard', h((req) => dashboard(req.user, req.query as any)))
  app.get('/api/process-counts', h((req) => processCounts(req.user)))

  // ---------- AI agents (Sheet 8): registry only in v1; the agent layer plugs in here later ----------
  app.get('/api/agents', h(async (req) => {
    need(req.user, 'agents')
    const reg = new Map((await all('SELECT id, status FROM agent_registry')).map((r) => [r.id, r.status]))
    const ai = AI.aiState()
    const statusOf = (id: string) => id === 'disposition' ? (!ai.enabled ? 'switched off' : ai.configured ? 'live' : 'ready: needs API key') : reg.get(id) ?? 'planned'
    return { guardrails: AGENT_GUARDRAILS, ai, agents: AGENTS.map((a) => ({ ...a, status: statusOf(a.id) })), runs: await all('SELECT * FROM agent_runs ORDER BY ts DESC LIMIT 50') }
  }))
  app.post('/api/agents/:id/run', h((req, res) => {
    need(req.user, 'agents')
    if (!AGENTS.find((a) => a.id === req.params.id)) throw notFound('Unknown agent')
    res.status(501)
    return { error: 'Agent layer not enabled in this release. The tool contract is defined in /api/agents and will be wired to Claude tool use in the next phase.' }
  }))
  app.post('/api/assistant/ask', h((_req, res) => { res.status(501); return { error: 'Gen AI Q&A is not enabled in this release.' } }))

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : 500
    if (status === 500) console.error(err)
    res.status(status).json({ error: err.message ?? 'Server error' })
  })
  return app
}
export { bad }
