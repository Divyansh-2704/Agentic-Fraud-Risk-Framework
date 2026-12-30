import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CASE_ACTION_LABELS, type CaseAction } from '../../../shared/src/index'
import { api, getUserId, useAct, useApi } from '../api'
import { Icon, Tracker, type IconName } from '../aureon/aureon-ui'
import { AiAssist } from '../components/AiAssist'
import { IdentitySection } from '../components/IdentityChecks'
import { hasRole, useMe, useStored } from '../components/Layout'
import { SectionNav } from '../components/SectionNav'
import { ReportButtons, SendReportBox, SendReportDialog } from '../components/SendReport'
import { Badge, Card, CommentModal, ConfirmModal, ErrorBox, Field, fmtAed, fmtDateTime, fmtDur, Loading, PriorityBadge, Select, StatusBadge, useToast } from '../components/ui'
import { ownerLabel } from './CaseList'
import * as S from './caseSections'

const STD_STAGES: { label: string; icon: IconName }[] = [
  { label: 'Fraud Ops Maker', icon: 'file-plus' }, { label: 'Fraud Ops Checker', icon: 'shield-check' }, { label: 'FP&I Investigator', icon: 'search' },
  { label: 'FP&I Reviewer', icon: 'clipboard-check' }, { label: 'FP&I Approver', icon: 'tasks' }, { label: 'Closed', icon: 'archive' },
]
function stageIndex(c: any) {
  if (c.closed) return 5
  switch (c.owner) { case 'FO_MAKER': return 0; case 'FO_CHECKER': return 1; case 'FPI_INVESTIGATOR': return 2; case 'FPI_REVIEWER': return 3; case 'FPI_APPROVER': return 4; default: return 0 }
}

type Sec = { id: string; label: string; group: string; badge?: string | number }

export function CaseWorkspace() {
  const { id } = useParams()
  const q = useApi<any>(`/cases/${id}`)
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorBox error={q.error} />
  return <CaseView full={q.data} />
}

function CaseView({ full }: { full: any }) {
  const me = useMe()
  const act = useAct()
  const c = full.case
  const init = useMemo<S.Draft>(() => ({ fields: { cif: c.cif, complexity: c.complexity, risk_l1: c.risk_l1, risk_l2: c.risk_l2, risk_title: c.risk_title, sr_number: c.sr_number }, data: full.data }), [full])
  const [draft, setDraft] = useState<S.Draft>(init)
  useEffect(() => setDraft(init), [init])
  const dirty = JSON.stringify(draft) !== JSON.stringify(init)
  const isCo = full.investigators.some((i: any) => i.user_id === me.id && i.role === 'Co' && !i.done)
  const editable = !!full.canEdit || (isCo && !c.frozen)
  const wb = c.type === 'WHISTLEBLOWER'
  const reachedFpi = !!c.investigator_id || ['Approved for Investigation', 'Investigation in progress', 'Review in progress', 'Pending Approval', 'Final report generated and closed', 'Case re-opened'].includes(c.status) || (c.status === 'Return for re-work' && c.owner === 'FPI_INVESTIGATOR')
  const sections: Sec[] = wb
    ? [{ id: 'details', label: 'Case details', group: 'Whistleblower' }, { id: 'parties', label: 'Parties (staff / third party)', group: 'Whistleblower', badge: full.parties.length }, { id: 'evidence', label: 'Evidence vault', group: 'Whistleblower', badge: full.evidence.length }, { id: 'diary', label: 'Diary of activity log', group: 'Whistleblower' }, { id: 'report', label: 'Investigation report', group: 'Whistleblower' }, { id: 'audit', label: 'Audit trail', group: 'Record' }, { id: 'diff', label: 'Show Diff', group: 'Record' }]
    : [
      { id: 'details', label: 'Fraud case details', group: 'Fraud Ops' }, { id: 'customer', label: 'Customer details', group: 'Fraud Ops' }, { id: 'source', label: 'Source details', group: 'Fraud Ops' },
      { id: 'risk', label: 'Risk classification', group: 'Fraud Ops' }, { id: 'txns', label: 'Transaction details', group: 'Fraud Ops', badge: full.transactions.length }, { id: 'finsum', label: 'Financial summary', group: 'Fraud Ops' },
      { id: 'actions', label: 'Mandatory actions', group: 'Fraud Ops', badge: full.data.precautions?.length }, { id: 'parties', label: 'Parties involved', group: 'Fraud Ops', badge: full.parties.length }, { id: 'rec', label: 'Recommendation', group: 'Fraud Ops' },
      { id: 'evidence', label: 'Documents / evidence vault', group: 'Fraud Ops', badge: full.evidence.length }, { id: 'identity', label: 'Identity checks', group: 'Fraud Ops' },
      ...(reachedFpi ? [
        { id: 'checklist', label: 'Checklist', group: 'Investigation', badge: `${full.checklist.filter((i: any) => i.status === 'Completed').length}/${full.checklist.length}` },
        { id: 'diary', label: 'Diary of activity log', group: 'Investigation', badge: full.activityLog.length }, { id: 'impact', label: 'Financial impact', group: 'Investigation' },
        { id: 'fpirec', label: 'Investigator recommendation', group: 'Investigation' }, { id: 'joint', label: 'Joint investigation', group: 'Investigation', badge: full.investigators.filter((i: any) => i.role === 'Co').length || undefined },
        { id: 'report', label: 'Fraud investigation report', group: 'Investigation' },
      ] : []),
      { id: 'audit', label: 'Audit trail', group: 'Record' }, { id: 'diff', label: 'Show Diff', group: 'Record', badge: full.diffs.length || undefined },
      { id: 'post', label: 'Post-closure activity', group: 'Record', badge: full.postTasks.length || undefined },
    ]
  const defaultSec = c.owner === 'FPI_INVESTIGATOR' && reachedFpi && !wb ? 'checklist' : 'details'
  const [sec, setSec] = useState(defaultSec)
  const [navCollapsed, setNavCollapsed] = useStored<boolean>('ws.sections.collapsed', false)
  const save = () => act(() => api(`/cases/${c.id}`, { method: 'PUT', body: draft }), 'Saved')
  const props: S.SecProps = { full, draft, setDraft, editable, dirty, save }
  const canWork = editable
  const idx = stageIndex(c)

  return (
    <>
      <div>
        <div className="crumbs"><Link to={wb ? '/whistleblower' : '/cases'}>{wb ? 'Whistleblower cases' : 'Fraud cases'}</Link><span>›</span><span className="mono">{c.id}</span></div>
        <div className="mhead page-head">
          <div style={{ minWidth: 0 }}>
            <h1>{c.customer_name ?? (wb ? 'Whistleblower case' : 'Fraud case')}</h1>
            <div className="meta">
              <span>ID: <b className="mono">{c.id}</b></span>
              <span>Status: <StatusBadge s={c.status} /></span>
              <span>Priority: <PriorityBadge p={c.priority} /></span>
              {wb && <Badge tone="violet">Whistleblower</Badge>} {c.frozen && <Badge>Frozen</Badge>} {c.disabled && <Badge tone="bad">Disabled</Badge>}
              {c.cif && <span>CIF: <b className="mono">{c.cif}</b></span>}
              <span>Entity: <b>{c.entity}</b></span>
              <span>Risk: <b>{c.risk_l1 ?? 'Unclassified'}{c.risk_title ? ` / ${c.risk_title}` : ''}</b></span>
              <span>Complexity: <b>{c.complexity ?? '–'}</b></span>
              <span>TAT: <b>{fmtDur(c.tat_ms)}</b></span>
            </div>
          </div>
          <div className="row">
            <ReportButtons c={c} save={dirty && editable ? save : undefined} />
          </div>
        </div>
      </div>
      {!wb ? (
        <Tracker current={c.closed ? STD_STAGES.length : idx} stages={STD_STAGES.map((s, i) => ({
          label: s.label, icon: s.icon,
          note: i < idx || c.closed ? (i === 5 ? c.status.replace('Final report generated and closed', 'Final report') : 'Completed') : i === idx ? 'Current stage' : 'Not started',
        }))} />
      ) : (() => {
        const wi = c.status === 'Draft' ? 0 : c.status === 'Under Investigation' ? 1 : 3
        return <Tracker current={wi} stages={([{ label: 'FP&I creates (Draft)', icon: 'file-plus' }, { label: 'HR / Governance investigate', icon: 'search' }, { label: 'Closed', icon: 'archive' }] as { label: string; icon: IconName }[]).map((s, i) => ({ ...s, note: i < wi ? 'Completed' : i === wi ? 'Current stage' : 'Not started' }))} />
      })()}
      {c.status === 'Return for re-work' && <div className="alert-box warn">Returned for rework to the {ownerLabel(c.owner)}. See the latest comment in the audit trail: “{full.audit.find((a: any) => /return/i.test(a.action))?.comment}”</div>}
      <div className={`wsgrid${navCollapsed ? ' sp-collapsed' : ''}`}>
        <SectionNav label="Case sections" sections={sections} active={sec} onSelect={setSec} collapsed={navCollapsed} onToggle={() => setNavCollapsed(!navCollapsed)} />
        <div className="stack">
          {dirty && editable && (
            <div className="alert-box warn" style={{ position: 'sticky', top: 76, zIndex: 5, display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Unsaved changes. You can save a draft even if mandatory fields are missing (FR-CASE-026).</span>
              <div className="row"><button className="btn btn-sm" onClick={() => setDraft(init)}>Discard</button><button className="btn btn-sm btn-primary" onClick={save}>Save draft</button></div>
            </div>
          )}
          {!editable && !c.frozen && <div className="alert-box info">Read-only: {c.assigned_to ? `assigned to ${c.assigned_name}` : `waiting in the ${ownerLabel(c.owner)} pool`}.</div>}
          {sec === 'details' && <S.DetailsSection {...props} />}
          {sec === 'customer' && <S.CustomerSection {...props} />}
          {sec === 'source' && <S.SourceSection {...props} />}
          {sec === 'risk' && <S.RiskSection {...props} />}
          {sec === 'txns' && <S.TransactionsSection {...props} />}
          {sec === 'finsum' && <S.FinancialSummarySection {...props} />}
          {sec === 'actions' && <S.MandatoryActionsSection {...props} />}
          {sec === 'parties' && <S.PartiesSection {...props} canEditParties={canWork} />}
          {sec === 'rec' && <S.FoRecommendationSection {...props} />}
          {sec === 'evidence' && <S.EvidenceSection {...props} canWork={canWork} />}
          {sec === 'identity' && !wb && <IdentitySection full={full} canWork={canWork} />}
          {sec === 'checklist' && <S.ChecklistSection {...props} canWork={canWork} />}
          {sec === 'diary' && <S.DiarySection {...props} canWork={canWork} />}
          {sec === 'impact' && <S.FinancialImpactSection {...props} />}
          {sec === 'fpirec' && <S.FpiRecommendationSection {...props} />}
          {sec === 'joint' && <S.JointSection full={full} />}
          {sec === 'report' && <S.ReportSection {...props} />}
          {sec === 'audit' && <S.AuditSection full={full} />}
          {sec === 'diff' && <S.DiffSection full={full} />}
          {sec === 'post' && <S.PostClosureSection full={full} />}
        </div>
        <div className="stack rail">
          <ActionRail full={full} dirty={dirty} save={save} />
          <AiAssist compact surface={c.closed ? 'post-closure' : c.owner === 'FO_MAKER' ? 'case-maker' : c.owner === 'FO_CHECKER' ? 'case-checker' : c.owner === 'FPI_INVESTIGATOR' ? 'investigation' : c.owner === 'FPI_REVIEWER' || c.owner === 'FPI_APPROVER' ? 'review' : 'global'} />
        </div>
      </div>
    </>
  )
}

const TONE: Partial<Record<CaseAction, 'primary' | 'accent' | 'danger'>> = {
  checker_reject: 'danger', checker_return: 'danger', inv_return: 'danger', rev_return: 'danger', app_return: 'danger',
  submit: 'accent', checker_approve: 'accent', inv_submit: 'accent', rev_send_approver: 'accent', app_approve: 'accent', rev_approve_close: 'primary', inv_approve_afs: 'primary', wb_route: 'accent', wb_close: 'accent', reopen: 'primary',
}

/** Actions that close the case and generate the final report. */
const CLOSING: CaseAction[] = ['rev_approve_close', 'app_approve', 'inv_approve_afs', 'wb_close']

function ActionRail({ full, dirty, save }: { full: any; dirty: boolean; save: () => Promise<unknown> }) {
  const me = useMe()
  const act = useAct()
  const nav = useNavigate()
  const users = useApi<any[]>(hasRole(me, 'SUPER_USER', 'MANAGER') ? '/users' : null)
  const c = full.case
  const [pending, setPending] = useState<CaseAction | null>(null)
  const [assignee, setAssignee] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [toggleDisable, setToggleDisable] = useState(false)
  const qc = useQueryClient()
  const toast = useToast()
  // Leave the page before refreshing anything, so the deleted case is never requested again.
  const deleteDraft = async () => {
    try { await api(`/cases/${c.id}`, { method: 'DELETE' }) } catch (e: any) { toast(e.message ?? 'Delete failed', true); return }
    setConfirmDelete(false)
    qc.removeQueries({ queryKey: [getUserId(), `/cases/${c.id}`] })
    nav('/cases')
    toast('Draft deleted')
    void qc.invalidateQueries()
  }
  const v = full.validation
  const [sendFinal, setSendFinal] = useState(false)
  const doTransition = async (action: CaseAction, comment: string) => {
    if (dirty) await save()
    const r = await act(() => api(`/cases/${c.id}/transition`, { method: 'POST', body: { action, comment } }), CASE_ACTION_LABELS[action])
    setPending(null)
    // Closing generates the final report: open the send window straight away, with the teams pre-selected and editable.
    if (r && CLOSING.includes(action)) setSendFinal(true)
  }
  const atMaker = c.owner === 'FO_MAKER' && !c.closed
  const atInv = c.owner === 'FPI_INVESTIGATOR' && c.assigned_to
  return (
    <Card title="Workflow">
      <div className="stack">
        <dl className="kv" style={{ gridTemplateColumns: '92px 1fr', fontSize: 12.5 }}>
          <dt>Desk</dt><dd>{ownerLabel(c.owner)}</dd>
          <dt>Assigned</dt><dd>{c.assigned_name ?? <span className="muted">In pool</span>}</dd>
          <dt>Created by</dt><dd>{full.people.creator} <span className="muted small">({c.origin})</span></dd>
          {full.people.maker && <><dt>Maker</dt><dd>{full.people.maker}</dd></>}
          {full.people.checker && <><dt>Checker</dt><dd>{full.people.checker}</dd></>}
          {full.people.investigator && <><dt>Investigator</dt><dd>{full.people.investigator}</dd></>}
          {full.people.reviewer && <><dt>Reviewer</dt><dd>{full.people.reviewer}</dd></>}
          {full.people.approver && <><dt>Approver</dt><dd>{full.people.approver}</dd></>}
          {full.alert && <><dt>From alert</dt><dd><Link to={`/alerts/${full.alert.id}`} className="mono">{full.alert.id}</Link></dd></>}
          {c.returned_count > 0 && <><dt>Rework loops</dt><dd style={{ color: 'var(--au-red-600)' }}>{c.returned_count}</dd></>}
          {c.routing_note && <><dt>Routing</dt><dd className="small">{c.routing_note}</dd></>}
        </dl>
        {full.qa?.canAutofill && c.assigned_to === me.id && !c.frozen && <AutofillBox full={full} dirty={dirty} save={save} />}
        {full.qa?.checks?.length > 0 && <QaPanel checks={full.qa.checks} />}
        {full.canClaim && <button className="btn btn-accent" onClick={() => act(() => api(`/cases/${c.id}/claim`, { method: 'POST' }), 'Case assigned to you')}>Pick up from {ownerLabel(c.owner)} pool</button>}
        {!c.assigned_to && !full.canClaim && full.claimBlockedReason && c.owner !== 'NONE' && /Separation/.test(full.claimBlockedReason) && <div className="alert-box error small">{full.claimBlockedReason}</div>}
        {atMaker && c.assigned_to === me.id && v.missingMandatory.length > 0 && <div className="alert-box warn small"><div><b>Before submitting:</b> {v.missingMandatory.join(', ')}</div></div>}
        {atInv && c.assigned_to === me.id && (v.financialErrors.length > 0 || !v.hasRecommendation || v.jointPending.INVESTIGATION.length > 0) && (
          <div className="alert-box warn small"><div>{v.financialErrors.map((e: string) => <div key={e}>• {e}</div>)}{!v.hasRecommendation && <div>• Investigator recommendation required</div>}{v.jointPending.INVESTIGATION.length > 0 && <div>• Waiting for co-investigators: {v.jointPending.INVESTIGATION.join(', ')}</div>}</div></div>
        )}
        {c.owner === 'FO_CHECKER' && full.routingPreview && <div className="alert-box info small"><div><b>If approved:</b> {full.routingPreview.explanation}</div></div>}
        {full.actions.length > 0 && <div className="kpi-label">Your actions</div>}
        {full.actions.map((a: CaseAction) => <button key={a} className={`btn btn-${TONE[a] ?? 'primary'}`} style={{ justifyContent: 'center' }} onClick={() => setPending(a)}>{CASE_ACTION_LABELS[a]}</button>)}
        <SendReportBox full={full} />
        {full.canDelete && <button className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(true)}>Delete draft</button>}
        {hasRole(me, 'SUPER_USER', 'MANAGER') && !c.closed && (
          <>
            <div className="hr" />
            <div className="kpi-label">Supervisor</div>
            <Field label={`Assign within ${ownerLabel(c.owner)} desk`}><Select value={assignee} onChange={setAssignee} options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Field>
            <button className="btn btn-sm" disabled={!assignee} onClick={() => act(() => api(`/cases/${c.id}/claim`, { method: 'POST', body: { toUserId: assignee } }), 'Case assigned')}>Assign</button>
          </>
        )}
        {hasRole(me, 'SUPER_USER') && <button className="btn btn-sm btn-danger" onClick={() => setToggleDisable(true)}>{c.disabled ? 'Enable case' : 'Disable case'}</button>}
        {c.closed && <div className="alert-box ok small">Closed {fmtDateTime(c.closed_at)}{c.report_email_at && <> · final report emailed {fmtDateTime(c.report_email_at)}</>}. Net loss {fmtAed(full.data.financialImpact.net)}.</div>}
      </div>
      {confirmDelete && (
        <ConfirmModal title={`Delete draft ${c.id}?`} tone="danger" confirm="Delete draft" onClose={() => setConfirmDelete(false)} onConfirm={deleteDraft}
          message={<>The draft and everything recorded on it are removed permanently. This is only possible because the case has never been submitted or returned (FR-CASE-087).</>} />
      )}
      {toggleDisable && (
        <CommentModal title={c.disabled ? 'Enable case' : 'Disable case'} label="Reason" confirm={c.disabled ? 'Enable case' : 'Disable case'} tone="danger" onClose={() => setToggleDisable(false)}
          onConfirm={async (comment) => { await act(() => api(`/cases/${c.id}/disable`, { method: 'POST', body: { disabled: !c.disabled, comment } }), c.disabled ? 'Case enabled' : 'Case disabled'); setToggleDisable(false) }} />
      )}
      {sendFinal && <SendReportDialog caseId={c.id} closed onClose={() => setSendFinal(false)} />}
      {pending && (
        <CommentModal title={CASE_ACTION_LABELS[pending]} confirm={CASE_ACTION_LABELS[pending]} tone={TONE[pending] ?? 'primary'} initial={full.qa?.drafts?.[pending]} onClose={() => setPending(null)} onConfirm={(cm) => doTransition(pending, cm)}>
          {pending === 'checker_approve' && full.routingPreview && <div className="alert-box info small">{full.routingPreview.explanation}</div>}
          {CLOSING.includes(pending) && <div className="alert-box warn small">The final report will be generated in English and Arabic and saved in the evidence vault, and the case will be closed and frozen. The send window then opens so you can choose who receives the report.</div>}
          {pending === 'app_return' && [c.risk_l1, c.risk_l2].includes('Advance Fee Scam') && <div className="alert-box warn small">Advance Fee Scam: a return goes back to the Fraud Ops Maker (FR-CASE-075).</div>}
          {dirty && <div className="small muted">Your unsaved edits will be saved first.</div>}
        </CommentModal>
      )}
    </Card>
  )
}

/** Auto-filled values and rows nobody has checked yet (the ones highlighted in the sections). */
function uncheckedAuto(full: any) {
  const cur = (path: string) => (path.startsWith('fields.') ? full.case[path.slice(7)] : full.data[path.split('.')[0]]?.[path.split('.')[1]])
  const fields = Object.entries(full.autofill ?? {}).filter(([k, m]: [string, any]) => !m.checkedAt && String(cur(k) ?? '') === String(m.value ?? '')).length
  return fields + [...full.transactions, ...full.parties, ...full.activityLog].filter((r: any) => r.autofilled === 1).length
}

/** "Auto-fill this stage" (rules only): fills what the system already knows; the person then cross-checks. */
function AutofillBox({ full, dirty, save }: { full: any; dirty: boolean; save: () => Promise<unknown> }) {
  const act = useAct()
  const [res, setRes] = useState<any>(null)
  const n = uncheckedAuto(full)
  const who = full.qa.stage === 'MAKER' ? 'Fraud Ops Maker' : 'Investigator'
  const rows = res ? [res.rows.transactions && `${res.rows.transactions} transaction(s)`, res.rows.parties && `${res.rows.parties} part(ies)`, res.rows.diary && `${res.rows.diary} diary draft(s)`].filter(Boolean).join(', ') : ''
  return (
    <div className="autofill-box">
      <button className="btn btn-auto-primary" style={{ justifyContent: 'center' }} onClick={async () => {
        if (dirty) await save()
        const r = await act(() => api(`/cases/${full.case.id}/autofill`, { method: 'POST' }), 'Auto-fill done: check the highlighted values')
        if (r) setRes(r)
      }}>Auto-fill this stage</button>
      <div className="small muted">Fills the {who} fields from the alert, customer, transactions and precautionary steps. Values you entered are kept, and no email is sent.</div>
      {res && <div className="small">Filled {res.filled} field(s){res.kept ? ` · kept ${res.kept} you entered` : ''}{rows ? ` · added ${rows}` : ''}{res.withdrawn ? ` · took back ${res.withdrawn} earlier auto value(s) the rules no longer support` : ''}.{res.manual?.length ? <> Enter manually: {res.manual.join(', ').replace(/\.?$/, '.')}</> : null}</div>}
      {res?.notes?.map((x: string) => <div key={x} className="alert-box warn small">{x}</div>)}
      {n > 0 && <div className="auto-legend small"><span className="auto-swatch" />{n} auto-filled value(s) to check: highlighted in the sections. Edit them or click "Mark as checked".</div>}
    </div>
  )
}

/** Checker / Reviewer / Approver / HR-Governance: what to verify before deciding. */
function QaPanel({ checks }: { checks: { label: string; status: 'ok' | 'warn' | 'info'; detail: string }[] }) {
  return (
    <div className="qa">
      <div className="kpi-label">Checks before you decide</div>
      {checks.map((x) => (
        <div key={x.label} className={`qa-row qa-${x.status}`}>
          <span className="qa-ico">{x.status === 'ok' ? <Icon name="check" small /> : x.status === 'warn' ? '!' : 'i'}</span>
          <div><b>{x.label}</b><div className="small muted">{x.detail}</div></div>
        </div>
      ))}
      <div className="small muted">Your action dialog opens with a drafted comment built from these checks.</div>
    </div>
  )
}
