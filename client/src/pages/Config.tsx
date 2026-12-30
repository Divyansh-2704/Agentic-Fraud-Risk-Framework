import { useEffect, useState } from 'react'
import { api, useAct, useApi } from '../api'
import { hasRole, useMe } from '../components/Layout'
import { Card, Field, Loading, Select } from '../components/ui'

/** Names shown to the user when a setting is saved (never the internal key). */
const CONFIG_LABELS: Record<string, string> = {
  routingRules: 'Case routing table', afsThresholdAed: 'Advance Fee Scam threshold X', slaMinutes: 'Alert SLA', caseSlaDays: 'Case SLA',
  maxReschedules: 'Maximum re-schedules', rescheduleHours: 'Re-schedule delay', historyAlerts: 'Historical alerts shown', txnMonths: 'Transaction history window',
  eddAlertDays: 'EDD notification threshold', archiveDays: 'Archive period', reminderDays: 'Calendar reminder period', holidays: 'Holiday list',
  autoAllocate: 'Auto-allocation', aiAgent: 'AI agent settings', reportTeamEmails: 'Team email addresses', identityChecks: 'Identity check cut-offs',
}

/** Real address of each team a case report can be emailed to; empty keeps the demo address (never delivered). */
function ReportTeamEmails({ cfg, setCfg, isSuper, save }: { cfg: any; setCfg: (c: any) => void; isSuper: boolean; save: () => void }) {
  const q = useApi<{ teams: { id: string; label: string; demo: string }[]; delivery: { on: boolean; from: string | null } }>('/config/report-teams')
  if (!q.data) return null
  const v: Record<string, string> = cfg.reportTeamEmails ?? {}
  return (
    <Card title="Team email addresses for case reports" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={save}>Save</button>}>
      <div className="stack" style={{ gap: 8 }}>
        <div className="small">Real email delivery: {q.data.delivery.on
          ? <b style={{ color: 'var(--au-green-700)' }}>on, sent from {q.data.delivery.from}</b>
          : <b style={{ color: 'var(--au-amber-700)' }}>off: add SMTP_USER and SMTP_PASS (a Gmail app password) to the server's .env and restart the server</b>}</div>
        <div className="form-grid">
          {q.data.teams.map((t) => (
            <Field key={t.id} label={t.label}>
              <input className="input" type="email" disabled={!isSuper} placeholder={`${t.demo} (demo, not delivered)`} value={v[t.id] ?? ''} onChange={(e) => setCfg({ ...cfg, reportTeamEmails: { ...v, [t.id]: e.target.value } })} />
            </Field>
          ))}
        </div>
        <div className="small muted">Used when someone sends a case report to a team. Leave a team empty to keep its demo address, which is only recorded in the Email outbox. Members of Fraud Operations, FP&amp;I and HR / Governance also see the emails sent to their team's address in the Email outbox.</div>
      </div>
    </Card>
  )
}

/** Cut-offs of the face and signature checks on cases, and whether their service is running. */
function IdentityCutOffs({ cfg, setCfg, isSuper, save }: { cfg: any; setCfg: (c: any) => void; isSuper: boolean; save: () => void }) {
  const st = useApi<any>('/config/vision-status')
  const v = cfg.identityChecks
  if (!v) return null
  const set = (kind: string, key: string, n: number) => setCfg({ ...cfg, identityChecks: { ...v, [kind]: { ...v[kind], [key]: n } } })
  return (
    <Card title="Identity checks on cases (face and signature)" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={save}>Save</button>}>
      <div className="stack" style={{ gap: 8 }}>
        <div className="form-grid">
          {(['face', 'signature'] as const).flatMap((k) => [['match', 'Match from'], ['noMatch', 'No match below']].map(([key, label]) => (
            <Field key={k + key} label={`${k === 'face' ? 'Face' : 'Signature'}: ${label}`}><input className="input" type="number" min={0} max={1} step={0.01} disabled={!isSuper} value={v[k][key]} onChange={(e) => set(k, key, Number(e.target.value))} /></Field>
          )))}
        </div>
        <div className="small muted">Similarity from 0 to 1. Scores between the two numbers show as Unclear. A person always confirms the result. Past checks keep the numbers they were run with.</div>
        <div className="small">Face and signature service: {st.isLoading ? 'checking…' : st.data?.ok ? <b style={{ color: 'var(--au-green-700)' }}>running</b> : <b style={{ color: 'var(--au-amber-700)' }}>not reachable: checks cannot run, everything else works</b>}</div>
      </div>
    </Card>
  )
}

/** Parameterised rules (routing table FR-CASE-035, the "X" threshold, SLAs, re-schedule limits, etc.). */
export function ConfigPage() {
  const me = useMe()
  const act = useAct()
  const q = useApi<any>('/config')
  const ai = useApi<any>('/ai/status')
  const [cfg, setCfg] = useState<any>(null)
  useEffect(() => { if (q.data) setCfg(structuredClone(q.data)) }, [q.data])
  if (q.isLoading || !cfg) return <Loading />
  const isSuper = hasRole(me, 'SUPER_USER')
  const fpiCan = isSuper || hasRole(me, 'FPI_APPROVER', 'FPI_REVIEWER')
  const save = (key: string) => act(() => api(`/config/${key}`, { method: 'PUT', body: { value: cfg[key] } }), `${CONFIG_LABELS[key] ?? key} saved`)
  const num = (key: string, label: string, can = isSuper) => (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <Field label={label}><input className="input" type="number" style={{ width: 160 }} disabled={!can} value={cfg[key] ?? ''} onChange={(e) => setCfg({ ...cfg, [key]: Number(e.target.value) })} /></Field>
      {can && <button className="btn btn-sm" onClick={() => save(key)}>Save</button>}
    </div>
  )
  return (
    <>
      <div className="page-head"><div><div className="crumbs">Admin</div><h1>Configuration</h1><p>Business parameters the BRD requires to be configurable. FP&amp;I can change the routing rules and the Advance Fee Scam threshold "X". Everything else belongs to the super user. In production, changes go through IT change management.</p></div></div>
      <div className="stack">
        <Card title="Case routing on Checker approval (FR-CASE-035)" actions={fpiCan && <button className="btn btn-sm btn-primary" onClick={() => save('routingRules')}>Save routing table</button>}>
          <table className="tbl">
            <thead><tr><th>Rule</th><th>When Risk Category L1/L2 is…</th><th>Action</th><th>Email to (each team gets only its own cases)</th></tr></thead>
            <tbody>
              {cfg.routingRules.map((r: any, i: number) => (
                <tr key={r.id}>
                  <td><b>{r.id}</b><div className="small muted">{r.label}</div></td>
                  <td><input className="input" disabled={!fpiCan || !r.categories.length} value={r.categories.join(', ') || 'All other cases'} onChange={(e) => { const rr = [...cfg.routingRules]; rr[i] = { ...r, categories: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }; setCfg({ ...cfg, routingRules: rr }) }} /></td>
                  <td style={{ width: 210 }}><Select disabled={!fpiCan} value={r.action} placeholder="" onChange={(v) => { const rr = [...cfg.routingRules]; rr[i] = { ...r, action: v }; setCfg({ ...cfg, routingRules: rr }) }} options={[{ value: 'close_email', label: 'Close + email team' }, { value: 'close', label: 'Close' }, { value: 'threshold', label: 'Close if ≤ X, else investigate' }, { value: 'investigate', label: 'FP&I Investigator pool' }]} /></td>
                  <td>{r.action === 'close_email' && r.emailByCategory
                    ? <div className="stack" style={{ gap: 4 }}>{Object.entries(r.emailByCategory as Record<string, string>).map(([cat, to]) => (
                        <label key={cat} className="row small" style={{ gap: 6, flexWrap: 'nowrap' }}><span style={{ width: 120 }}>{cat}</span><input className="input" disabled={!fpiCan} value={to} onChange={(e) => { const rr = [...cfg.routingRules]; rr[i] = { ...r, emailByCategory: { ...r.emailByCategory, [cat]: e.target.value } }; setCfg({ ...cfg, routingRules: rr }) }} /></label>
                      ))}</div>
                    : <input className="input" disabled={!fpiCan || r.action !== 'close_email'} value={r.emailTo ?? ''} onChange={(e) => { const rr = [...cfg.routingRules]; rr[i] = { ...r, emailTo: e.target.value }; setCfg({ ...cfg, routingRules: rr }) }} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 12 }}>{num('afsThresholdAed', 'Advance Fee Scam threshold "X" (AED)', fpiCan)}</div>
        </Card>
        <div className="grid g2">
          <Card title="Alert SLA (minutes, FR-ALT-064)" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={() => save('slaMinutes')}>Save</button>}>
            <div className="form-grid">{Object.entries(cfg.slaMinutes).map(([k, v]) => <Field key={k} label={k}><input className="input" type="number" disabled={!isSuper} value={v as number} onChange={(e) => setCfg({ ...cfg, slaMinutes: { ...cfg.slaMinutes, [k]: Number(e.target.value) } })} /></Field>)}</div>
          </Card>
          <Card title="Case SLA (days by complexity)" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={() => save('caseSlaDays')}>Save</button>}>
            <div className="form-grid">{Object.entries(cfg.caseSlaDays).map(([k, v]) => <Field key={k} label={k}><input className="input" type="number" disabled={!isSuper} value={v as number} onChange={(e) => setCfg({ ...cfg, caseSlaDays: { ...cfg.caseSlaDays, [k]: Number(e.target.value) } })} /></Field>)}</div>
          </Card>
        </div>
        <Card title="Limits & windows">
          <div className="grid g3">
            {num('maxReschedules', 'Max re-schedules per alert')}
            {num('rescheduleHours', 'Re-schedule delay (hours)')}
            {num('historyAlerts', 'Historical alerts shown in workspace')}
            {num('txnMonths', 'Transaction history (months)')}
            {num('eddAlertDays', 'Notify when EDD open (days)')}
            {num('archiveDays', 'Archive to history after (days)')}
            {num('reminderDays', 'Calendar reminder (days before)')}
          </div>
        </Card>
        <div className="grid g2">
          <Card title="Scenario → department and complexity (FR-ALT-04, 08, 09)">
            <table className="tbl"><thead><tr><th>Scenario</th><th>Department</th><th>Complexity</th></tr></thead>
              <tbody>{Object.entries(cfg.scenarios).map(([k, v]: any) => <tr key={k}><td className="mono">{k}</td><td>{v.dept}</td><td>{v.complexity} ({v.complexity === 'High' ? 'L2' : 'L1'})</td></tr>)}</tbody></table>
          </Card>
          <Card title="Alert type → pre-filled precautionary steps (FR-ALT-021)">
            <table className="tbl"><tbody>{Object.entries(cfg.precautionMapping).map(([k, v]: any) => <tr key={k}><td style={{ width: 170 }}><b>{k === '*' ? 'Default' : k}</b></td><td className="small">{v.join(' · ')}</td></tr>)}</tbody></table>
          </Card>
        </div>
        <div className="grid g2">
          <Card title="Alert allocation on arrival (FR-ALT-047/048)" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={() => save('autoAllocate')}>Save</button>}>
            <div className="stack" style={{ gap: 6 }}>
              {(['prevention', 'detection'] as const).map((k) => (
                <label key={k} className="check"><input type="checkbox" disabled={!isSuper} checked={!!cfg.autoAllocate?.[k]} onChange={(e) => setCfg({ ...cfg, autoAllocate: { ...cfg.autoAllocate, [k]: e.target.checked } })} /> Auto-allocate {k} alerts when they arrive</label>
              ))}
              <div className="small muted">Balanced rules: the analyst with the fewest open alerts first, then the fewest of the same priority, then the lowest total risk score, then the fewest of the same fraud typology. Alerts of one customer stay with one analyst. An alert is unassigned only when someone sends it back to the common queue. Managers can redistribute unstarted alerts with Rebalance workload on the alert queue.</div>
            </div>
          </Card>
          <Card title="AI disposition agent" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={() => save('aiAgent')}>Save</button>}>
            {(() => {
              const v = { enabled: true, autoAnalyse: true, model: 'claude-opus-5-5', effort: 'medium', ...(cfg.aiAgent ?? {}) }
              const set = (patch: object) => setCfg({ ...cfg, aiAgent: { ...v, ...patch } })
              const st = ai.data
              return (
                <div className="stack" style={{ gap: 8 }}>
                  <label className="check"><input type="checkbox" disabled={!isSuper} checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> AI agent switched on</label>
                  <label className="check"><input type="checkbox" disabled={!isSuper} checked={v.autoAnalyse} onChange={(e) => set({ autoAnalyse: e.target.checked })} /> Analyse every new alert when it arrives</label>
                  <div className="row" style={{ alignItems: 'flex-end' }}>
                    <Field label="Claude model"><input className="input" style={{ width: 280 }} list="ai-models" disabled={!isSuper} value={v.model} onChange={(e) => set({ model: e.target.value.trim() })} /></Field>
                    <datalist id="ai-models">{['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'].map((m) => <option key={m} value={m} />)}</datalist>
                    <Field label="Effort (thinking depth)"><Select disabled={!isSuper} value={v.effort} placeholder="" onChange={(x) => set({ effort: x })} options={['low', 'medium', 'high', 'xhigh', 'max'].map((x) => ({ value: x, label: x }))} /></Field>
                  </div>
                  <div className="small muted">Calls go to the Anthropic API with the masked data only. If the model declines a request, the API's refusal fallback answers instead (Opus / Sonnet 5.5).</div>
                  {st && <div className="small">
                    <div>API key: {st.state.configured ? <b style={{ color: 'var(--au-green-700)' }}>set</b> : <b style={{ color: 'var(--au-amber-700)' }}>missing: add ANTHROPIC_API_KEY to the server settings</b>}</div>
                    <div>Presidio masking service: {st.masking.ok ? <b style={{ color: 'var(--au-green-700)' }}>running ({st.masking.spacy_model})</b> : <b style={{ color: 'var(--au-amber-700)' }}>not reachable: nothing is sent to the LLM until it runs</b>}</div>
                  </div>}
                </div>
              )
            })()}
          </Card>
        </div>
        <IdentityCutOffs cfg={cfg} setCfg={setCfg} isSuper={isSuper} save={() => save('identityChecks')} />
        <ReportTeamEmails cfg={cfg} setCfg={setCfg} isSuper={isSuper} save={() => save('reportTeamEmails')} />
        <Card title="Holidays excluded from TAT (FR-CASE-0142)" actions={isSuper && <button className="btn btn-sm btn-primary" onClick={() => save('holidays')}>Save</button>}>
          <input className="input" disabled={!isSuper} value={cfg.holidays.join(', ')} onChange={(e) => setCfg({ ...cfg, holidays: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
          <div className="small muted" style={{ marginTop: 6 }}>Format YYYY-MM-DD, comma separated. Saturday and Sunday are always excluded.</div>
        </Card>
      </div>
    </>
  )
}
