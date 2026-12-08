import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, useAct, useApi } from '../api'
import { Badge, Card, Drawer, fmtAed, fmtDate, fmtDateTime, Tabs } from './ui'

/** Disposition agent (#4) output for one alert. The LLM only ever saw masked data; everything shown here is real data. */

type Verdict = 'Confirmed Fraud' | 'False Positive' | 'Inconclusive'
const TONE: Record<Verdict, 'red' | 'ok' | 'orange'> = { 'Confirmed Fraud': 'red', 'False Positive': 'ok', Inconclusive: 'orange' }
const STATUS_TEXT: Record<string, string> = {
  queued: 'Queued for analysis', running: 'Analysing…', not_configured: 'Needs API key', masking_unavailable: 'Masking unavailable',
  llm_error: 'LLM error', invalid_output: 'Unusable answer', failed: 'Failed',
}
const STATUS_HELP: Record<string, string> = {
  not_configured: 'The AI agent is ready but has no Anthropic API key yet. Add ANTHROPIC_API_KEY to the server settings, then run the analysis.',
  masking_unavailable: 'The Presidio masking service could not be reached or its check failed, so nothing was sent to the LLM. Try again when the service is running.',
  llm_error: 'The LLM call failed.',
  invalid_output: 'The model answered in a format that could not be validated, so it was discarded. Try again.',
  failed: 'The analysis failed unexpectedly. Try again.',
}

/** Compact badge for the queue's "AI verdict" column. */
export function AiVerdictBadge({ ai }: { ai: { status: string; verdict: Verdict | null; confidence: number | null } | null }) {
  if (!ai) return <span className="muted small">Not analysed</span>
  if (ai.status === 'done' && ai.verdict) return <span className="stack" style={{ gap: 2 }}><Badge tone={TONE[ai.verdict]}>{ai.verdict}</Badge><span className="small muted">{ai.confidence}% confidence</span></span>
  return <span className={`small ${['queued', 'running'].includes(ai.status) ? 'muted' : ''}`} style={ai.status === 'running' || ai.status === 'queued' ? undefined : { color: 'var(--orange-700)' }}>{STATUS_TEXT[ai.status] ?? ai.status}</span>
}
/** Sort / filter / export value for the column. */
export const aiVerdictValue = (ai: any) => (!ai ? 'Not analysed' : ai.status === 'done' ? `${ai.verdict} ${String(ai.confidence).padStart(3, '0')}%` : STATUS_TEXT[ai.status] ?? ai.status)

function useAnalysis(alertId: string) {
  const isBusy = (d: any) => ['queued', 'running'].includes(d?.analysis?.status)
  // Poll only while the background worker is busy with this alert.
  const q = useApi<any>(`/alerts/${alertId}/ai`, { refetchInterval: (query) => (isBusy(query.state.data) ? 4000 : false) })
  return { ...q, busy: isBusy(q.data) }
}

// ---- Short forms: what an analyst needs at a glance, built from the model's existing answer (no extra LLM call). ----

/** Cut text to one line's worth at a word boundary; the full text goes in the tooltip. */
function clip(s: string, max: number) {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`
}
const Short = ({ text, max }: { text: string; max: number }) => <span title={text.length > max ? text : undefined}>{clip(text, max)}</span>
const firstSentence = (s: string) => (s ?? '').split(/(?<=[.!?])\s+/)[0] ?? ''

/** The one-line reason: the strongest evidence item that points the way of the verdict (evidence comes strongest first). */
export function keyReason(r: any, verdict: string): string {
  const want = verdict === 'Confirmed Fraud' ? 'supports_fraud' : verdict === 'False Positive' ? 'supports_false_positive' : null
  const ev: any[] = r?.evidence ?? []
  return (want && ev.find((e) => e.direction === want)?.finding) || ev[0]?.finding || firstSentence(r?.summary)
}
/** Up to two flag chips: red flags for fraud, mitigating factors for a false positive, one of each when inconclusive. */
export function topFlags(r: any, verdict: string): { text: string; fraud: boolean }[] {
  const red = (r?.red_flags ?? []).map((text: string) => ({ text, fraud: true }))
  const mit = (r?.mitigating_factors ?? []).map((text: string) => ({ text, fraud: false }))
  if (verdict === 'Confirmed Fraud') return red.slice(0, 2)
  if (verdict === 'False Positive') return mit.slice(0, 2)
  return [...red.slice(0, 1), ...mit.slice(0, 1)]
}
const Flag = ({ f }: { f: { text: string; fraud: boolean } }) => (
  <span className={`ai-flag ${f.fraud ? 'fraud' : 'fp'}`} title={f.text}>{f.fraud ? '▲' : '▼'} {clip(f.text, 38)}</span>
)

/** Analyst's decision next to the AI verdict, with a mark where they differ. */
function AnalystDecision({ alert, verdict }: { alert: any; verdict: string }) {
  if (!alert.decision) return <span className="muted">Pending</span>
  const same = alert.decision === verdict
  return (
    <span className="stack" style={{ gap: 3 }}>
      <span>{alert.decision}{alert.sub_class ? <span className="small muted"> / {alert.sub_class}</span> : null}</span>
      {verdict === 'Inconclusive' ? <span className="small muted">AI was inconclusive</span>
        : same ? <span className="ai-match ok">✓ Agrees with AI</span> : <span className="ai-match diff">⚠ Differs from AI</span>}
    </span>
  )
}

function Confidence({ value, tone }: { value: number; tone: string }) {
  const colour = tone === 'red' ? 'var(--red)' : tone === 'ok' ? 'var(--ok)' : 'var(--orange-700)'
  return (
    <div title={`${value}% confidence`}>
      <div className="row between small"><span className="muted">Confidence</span><b>{value}%</b></div>
      <div style={{ height: 6, background: 'var(--grey-50)', borderRadius: 3, overflow: 'hidden', marginTop: 3 }}><div style={{ width: `${value}%`, height: '100%', background: colour }} /></div>
    </div>
  )
}

function RunButton({ alertId, label, primary }: { alertId: string; label: string; primary?: boolean }) {
  const act = useAct()
  const [busy, setBusy] = useState(false)
  return (
    <button className={`btn btn-sm ${primary ? 'btn-primary' : ''}`} disabled={busy}
      onClick={async () => { setBusy(true); await act(() => api(`/alerts/${alertId}/ai/analyse`, { method: 'POST' }), 'AI analysis finished'); setBusy(false) }}>
      {busy ? 'Analysing… (up to a minute)' : label}
    </button>
  )
}

/** Right-rail summary on the alert page: verdict, confidence and the one-line reason; the rest is one click away. */
export function AiVerdictRail({ alertId }: { alertId: string }) {
  const q = useAnalysis(alertId)
  const [open, setOpen] = useState(false)
  const a = q.data?.analysis
  const state = q.data?.state
  const r = a?.status === 'done' ? a.result : null
  const on = !state || state.enabled
  return (
    <div className="ai-slot" aria-label="AI analysis">
      <h4><span aria-hidden>✦</span> AI analysis <span className="badge badge-orange">Recommend only</span></h4>
      {q.isLoading ? <p>Loading…</p> : r ? (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          <div className="row between"><Badge tone={TONE[a.verdict as Verdict]}>{a.verdict}</Badge>{r.suggested_sub_classification && <span className="small muted">{r.suggested_sub_classification}</span>}</div>
          <Confidence value={a.confidence} tone={TONE[a.verdict as Verdict]} />
          <p className="ai-reason"><Short text={keyReason(r, a.verdict)} max={110} /></p>
          {r.guardrail_notes?.length > 0 && <div className="small" style={{ color: 'var(--orange-700)' }} title={r.guardrail_notes.join('\n')}>⚠ {clip(r.guardrail_notes[0], 70)}</div>}
          {!on && <div className="small muted">The AI agent is switched off in Configuration; this is the last analysis.</div>}
          <div className="row between">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(true)}>Full analysis</button>
            {on && <RunButton alertId={alertId} label="Re-analyse" />}
          </div>
        </div>
      ) : !on ? <p>The AI agent is switched off in Configuration.</p> : (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          <p style={{ margin: 0 }}>{!a ? 'This alert has not been analysed yet.' : STATUS_TEXT[a.status] ?? a.status}{a?.status === 'running' && <> · started {fmtDateTime(a.started_at)}</>}</p>
          {a?.error && <p className="small" style={{ margin: 0, color: 'var(--orange-700)' }}>{a.status === 'llm_error' || !STATUS_HELP[a.status] ? a.error : STATUS_HELP[a.status]}</p>}
          {!q.busy && <RunButton alertId={alertId} label="Analyse now" primary />}
        </div>
      )}
      <p style={{ marginBottom: 0, marginTop: 10 }}>Personal data is masked with Presidio before it reaches the model. You decide.</p>
      {open && r && <AiAnalysisDrawer alertId={alertId} a={a} onClose={() => setOpen(false)} />}
    </div>
  )
}

const DIR: Record<string, { label: string; short: string; tone: 'red' | 'ok' | 'grey'; icon: string }> = {
  supports_fraud: { label: 'Points to fraud', short: 'Fraud', tone: 'red', icon: '▲' },
  supports_false_positive: { label: 'Points to false positive', short: 'False positive', tone: 'ok', icon: '▼' },
  neutral: { label: 'Context', short: 'Context', tone: 'grey', icon: '•' },
}

function Source({ s }: { s: string }) {
  const m = s.match(/\b(ALT|FC|WB)-[A-Z0-9-]+\b/)
  if (m) return <Link to={m[1] === 'ALT' ? `/alerts/${m[0]}` : `/cases/${m[0]}`} className="badge badge-outline mono">{s}</Link>
  return <code className="badge badge-outline">{s}</code>
}

function List({ title, items, empty }: { title: string; items: string[]; empty?: string }) {
  if (!items?.length) return empty ? <div><div className="kpi-label" style={{ marginBottom: 4 }}>{title}</div><div className="small muted">{empty}</div></div> : null
  return <div><div className="kpi-label" style={{ marginBottom: 4 }}>{title}</div><ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
}

const KEY_EVIDENCE = 4

/**
 * The AI analysis section of the alert page, kept short on purpose: one table row with what an analyst needs to decide
 * (verdict, fraud type, the key reason, customer, amount, analyst, analyst vs AI), then the strongest evidence as one line
 * each. Everything else (all evidence with sources, flags, gaps, next steps, draft rationale, the masked model input)
 * opens in a side drawer.
 */
export function AiVerdictCard({ alert, fallback = null }: { alert: any; fallback?: ReactNode }) {
  const q = useAnalysis(alert.id)
  const [open, setOpen] = useState(false)
  const a = q.data?.analysis
  if (!a || a.status !== 'done') return <>{fallback}</>
  const r = a.result
  const ev: any[] = r.evidence ?? []
  const flags = topFlags(r, a.verdict)
  return (
    <Card id="ai" title={<span>✦ AI analysis</span>}
      actions={<button type="button" className="btn btn-sm btn-primary" onClick={() => setOpen(true)}>View full analysis</button>}>
      {/* Two bands of four columns so the whole row fits the middle column without sideways scrolling. */}
      <table className="tbl ai-table ai-facts" aria-label="AI analysis summary">
        <tbody>
          <tr className="ai-head"><th scope="col">Alert ID</th><th scope="col">Alert details</th><th scope="col">Fraud type</th><th scope="col">AI verdict</th></tr>
          <tr>
            <td className="mono">{alert.id}</td>
            <td><Short text={alert.rule_name ?? ''} max={40} /><div className="small muted">{alert.alert_type} · {fmtDate(alert.created_at)}</div></td>
            <td>{r.suggested_sub_classification || alert.typology || '–'}{r.suggested_sub_classification && alert.typology && <div className="small muted">Alert: {alert.typology}</div>}</td>
            <td><Badge tone={TONE[a.verdict as Verdict]}>{a.verdict}</Badge><div className="small muted">{a.confidence}% confidence</div></td>
          </tr>
          <tr className="ai-head"><th scope="col">Customer</th><th scope="col">Amount</th><th scope="col">Analyst</th><th scope="col">Analyst decision</th></tr>
          <tr>
            <td>{alert.customer_name}<div className="small muted mono">{alert.cif}</div></td>
            <td><b>{fmtAed(alert.txn_amount)}</b></td>
            <td>{alert.assigned_name ?? <span className="muted">Unassigned</span>}</td>
            <td><AnalystDecision alert={alert} verdict={a.verdict} /></td>
          </tr>
          <tr className="ai-details-row">
            <td colSpan={4}>
              <div className="kpi-label" style={{ marginBottom: 3 }}>Details: why the AI says {a.verdict.toLowerCase()}</div>
              <div className="ai-reason-inline"><Short text={keyReason(r, a.verdict)} max={140} /></div>
              {flags.length > 0 && <div style={{ marginTop: 4 }}>{flags.map((f, i) => <Flag key={i} f={f} />)}</div>}
            </td>
          </tr>
        </tbody>
      </table>
      {r.guardrail_notes?.length > 0 && <div className="alert-box warn" style={{ marginTop: 10 }}><div title={r.guardrail_notes.join('\n')}>⚠ {clip(r.guardrail_notes[0], 140)}</div></div>}
      <div className="kpi-label" style={{ margin: '14px 0 6px' }}>Key evidence (strongest first)</div>
      <div className="table-wrap">
        <table className="tbl ai-table" aria-label="Key evidence">
          <thead><tr><th>Finding</th><th>Points to</th></tr></thead>
          <tbody>
            {ev.slice(0, KEY_EVIDENCE).map((e, i) => (
              <tr key={i}>
                <td><Short text={e.finding} max={100} />{!e.verified && <> <Badge tone="orange">Source not found</Badge></>}</td>
                <td style={{ minWidth: 90 }}><span className={`ai-dir ${DIR[e.direction]?.tone ?? 'grey'}`}>{DIR[e.direction]?.icon} {DIR[e.direction]?.short ?? e.direction}</span><div className="small muted">{e.weight}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row between small" style={{ marginTop: 10 }}>
        <span className="muted">{a.model} · analysed {fmtDateTime(a.finished_at)} · personal data masked before the call</span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(true)}>{ev.length > KEY_EVIDENCE ? `All ${ev.length} evidence points, flags and rationale →` : 'Flags, next steps and rationale →'}</button>
      </div>
      {open && <AiAnalysisDrawer alertId={alert.id} a={a} onClose={() => setOpen(false)} />}
    </Card>
  )
}

/** The complete analysis, one tab at a time, in a drawer over the page. */
function AiAnalysisDrawer({ alertId, a, onClose }: { alertId: string; a: any; onClose: () => void }) {
  const r = a.result
  const [tab, setTab] = useState('evidence')
  const [seen, setSeen] = useState('in')
  const [copied, setCopied] = useState(false)
  const masked = Object.entries(a.mask_stats ?? {}).filter(([k]) => k !== 'engine').reduce((s, [, v]) => s + Number(v), 0)
  const ev: any[] = r.evidence ?? []
  return (
    <Drawer label="Full AI analysis" onClose={onClose}
      title={<span className="row" style={{ gap: 8 }}><span className="mono">{alertId}</span><Badge tone={TONE[a.verdict as Verdict]}>{a.verdict}</Badge><span className="small muted">{a.confidence}%</span></span>}>
      <p style={{ marginTop: 0 }}>{r.summary}</p>
      {r.model_note && <div className="alert-box info" style={{ marginBottom: 10 }}><div>{r.model_note}</div></div>}
      {r.guardrail_notes?.length > 0 && <div className="alert-box warn" style={{ marginBottom: 10 }}><div>{r.guardrail_notes.map((n: string, i: number) => <div key={i}>{n}</div>)}</div></div>}
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'evidence', label: `Evidence (${ev.length})` }, { id: 'flags', label: 'Flags & gaps' }, { id: 'steps', label: 'Next steps' },
        { id: 'rationale', label: 'Draft rationale' }, { id: 'model', label: 'What the model saw' },
      ]} />
      <div style={{ marginTop: 12 }}>
        {tab === 'evidence' && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="small muted">Check each point against the records.</div>
            {ev.map((e, i) => (
              <div key={i} className={`ai-ev ${DIR[e.direction]?.tone ?? 'grey'}`}>
                <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                  <Badge tone={DIR[e.direction]?.tone ?? 'grey'}>{DIR[e.direction]?.icon} {DIR[e.direction]?.label ?? e.direction}</Badge>
                  <span className="small muted">{e.weight}</span>
                  {!e.verified && <Badge tone="orange">Source not found in the data</Badge>}
                </div>
                <div style={{ fontSize: 13.5 }}>{e.finding}</div>
                <div className="row" style={{ gap: 4, marginTop: 6 }}><span className="small muted">Sources:</span>{e.sources.map((s: string, j: number) => <Source key={j} s={s} />)}</div>
              </div>
            ))}
          </div>
        )}
        {tab === 'flags' && (
          <div className="stack">
            <List title="Red flags" items={r.red_flags} empty="None listed." />
            <List title="Mitigating factors" items={r.mitigating_factors} empty="None listed." />
            <List title="Missing information" items={r.missing_information} empty="Nothing missing." />
          </div>
        )}
        {tab === 'steps' && <List title="Recommended next steps" items={r.recommended_next_steps} empty="No steps suggested." />}
        {tab === 'rationale' && (
          <div>
            <div className="row between"><div className="kpi-label">Draft rationale{r.suggested_sub_classification ? ` · suggested sub-classification: ${r.suggested_sub_classification}` : ''}</div>
              <button className="btn btn-sm btn-ghost" onClick={async () => { try { await navigator.clipboard.writeText(r.draft_rationale); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* ignore */ } }}>{copied ? 'Copied' : 'Copy'}</button></div>
            <div className="small" style={{ background: 'var(--blue-50)', borderRadius: 6, padding: '8px 10px', marginTop: 4 }}>{r.draft_rationale}</div>
          </div>
        )}
        {tab === 'model' && (
          <div>
            <p className="small muted" style={{ marginTop: 0 }}>Exactly what was sent to and received from the LLM. Placeholders such as &lt;PERSON_1&gt; were swapped back to real values only inside this application.</p>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className={`btn btn-sm ${seen === 'in' ? 'btn-primary' : ''}`} onClick={() => setSeen('in')}>Sent to the model</button>
              <button type="button" className={`btn btn-sm ${seen === 'out' ? 'btn-primary' : ''}`} onClick={() => setSeen('out')}>Model's answer</button>
            </div>
            <pre className="mono small" style={{ whiteSpace: 'pre-wrap', maxHeight: 480, overflow: 'auto', marginBottom: 0 }}>{JSON.stringify(seen === 'in' ? a.masked_input : a.masked_output, null, 2)}</pre>
          </div>
        )}
      </div>
      <div className="small muted" style={{ marginTop: 14 }}>
        {a.model} · {a.prompt_version} · analysed {fmtDateTime(a.finished_at)}{a.duration_ms ? ` in ${Math.round(a.duration_ms / 1000)} s` : ''} · {masked} personal-data values masked with {a.mask_stats?.engine ?? 'Presidio'} before the call. The model never saw real customer data.
      </div>
    </Drawer>
  )
}
