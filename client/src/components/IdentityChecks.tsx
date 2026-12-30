import { useEffect, useRef, useState } from 'react'
import { api, fileUrl, useAct, useApi } from '../api'
import { Icon } from '../aureon/aureon-ui'
import { useMe } from './Layout'
import { Badge, Card, CommentModal, ErrorBox, Field, fmtDateTime, Loading, Modal, Select, type Tone } from './ui'

type Kind = 'face' | 'signature'
type Result = 'Match' | 'No match' | 'Unclear'
const RESULTS: Result[] = ['Match', 'No match', 'Unclear']
const TONE: Record<Result, Tone> = { Match: 'ok', 'No match': 'bad', Unclear: 'warn' }
const KIND_LABEL: Record<Kind, string> = { face: 'Face', signature: 'Signature' }
type Pictures = { crop: string | null; reference_crop: string | null }

/** Shrinks a picture in the browser to a JPEG that keeps the whole comparison within its size limit. */
async function shrink(file: File, max = 1400, limit = 380 * 1024): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This file is not a picture the browser can open. Use a JPG or PNG.') })
  for (let side = max; ; side = Math.round(side * 0.75)) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
    const cv = document.createElement('canvas')
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k))
    const g = cv.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height) // transparent signatures go on white
    g.drawImage(bmp, 0, 0, cv.width, cv.height)
    const b64 = cv.toDataURL('image/jpeg', 0.9).split(',')[1]
    if (b64.length * 0.75 <= limit || side < 300) return b64
  }
}

/** A stored reference picture. It needs the sign-in token, so it is fetched instead of linked. */
function RefPicture({ caseId, id, alt }: { caseId: string; id: number; alt: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true, made = ''
    fileUrl(`/cases/${caseId}/identity/references/${id}/image`).then((u) => { if (live) { made = u; setUrl(u) } else URL.revokeObjectURL(u) }).catch(() => {})
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [caseId, id])
  return url ? <img className="idc-pic" src={url} alt={alt} /> : <div className="idc-pic idc-empty" aria-label={alt} />
}

function SideBySide({ p, kind }: { p: Pictures; kind: Kind }) {
  return (
    <div className="idc-pair">
      <figure>{p.crop ? <img className="idc-pic lg" src={p.crop} alt={`${KIND_LABEL[kind]} in the document`} /> : <div className="idc-pic lg idc-empty">Nothing found</div>}<figcaption>In the document</figcaption></figure>
      <figure>{p.reference_crop ? <img className="idc-pic lg" src={p.reference_crop} alt={`Reference ${kind}`} /> : <div className="idc-pic lg idc-empty">Not available</div>}<figcaption>Customer's reference</figcaption></figure>
    </div>
  )
}

/** Case section: compare the face or signature in a case document with the customer's approved reference. */
export function IdentitySection({ full, canWork }: { full: any; canWork: boolean }) {
  const c = full.case
  const q = useApi<any>(`/cases/${c.id}/identity`)
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorBox error={q.error} />
  if (!q.data.cif) return <Card title="Identity checks"><div className="muted small">Set the customer (CIF) of this case first. A check compares a document with that customer's own reference.</div></Card>
  return (
    <>
      <References c={c} d={q.data} canWork={canWork} />
      <RunCheck c={c} d={q.data} canWork={canWork} />
    </>
  )
}

function References({ c, d, canWork }: { c: any; d: any; canWork: boolean }) {
  const me = useMe()
  const act = useAct()
  const [adding, setAdding] = useState(false)
  const [retiring, setRetiring] = useState<any>(null)
  const open = !c.frozen && !c.disabled
  return (
    <Card title={`Reference photo and signatures of ${d.customer_name ?? 'the customer'}`} actions={canWork && open && <button className="btn btn-sm" onClick={() => setAdding(true)}><Icon name="file-plus" small />Add reference</button>}>
      <div className="stack">
        <div className="small muted">A document is compared only with this customer's approved references. A second person must approve each new one.</div>
        {!d.references.length && <div className="muted small">No references yet.</div>}
        <div className="idc-refs">
          {d.references.map((r: any) => (
            <div key={r.id} className="idc-ref">
              <RefPicture caseId={c.id} id={r.id} alt={`${KIND_LABEL[r.kind as Kind]} reference`} />
              <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}><b>{KIND_LABEL[r.kind as Kind]}</b><Badge tone={r.status === 'Approved' ? 'ok' : 'warn'}>{r.status === 'Pending' ? 'Waiting for approval' : r.status}</Badge></div>
                <div className="small muted">{r.consent_note}</div>
                <div className="small muted">Added by {r.uploaded_by_name}, {fmtDateTime(r.uploaded_at)}{r.approved_by_name && <><br />Approved by {r.approved_by_name}, {fmtDateTime(r.approved_at)}</>}</div>
                <div className="row" style={{ gap: 6 }}>
                  {open && r.status === 'Pending' && r.uploaded_by !== me.id && <button className="btn btn-sm btn-primary" onClick={() => act(() => api(`/cases/${c.id}/identity/references/${r.id}/approve`, { method: 'POST' }), 'Reference approved')}>Approve</button>}
                  {open && (r.status === 'Pending' || canWork) && <button className="btn btn-sm" onClick={() => setRetiring(r)}>{r.status === 'Pending' ? (r.uploaded_by === me.id ? 'Take back' : 'Reject') : 'Retire'}</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {adding && <AddReference c={c} onClose={() => setAdding(false)} />}
      {retiring && (
        <CommentModal title={retiring.status === 'Pending' ? 'Reject this reference?' : 'Retire this reference?'} label="Reason" confirm={retiring.status === 'Pending' ? 'Reject reference' : 'Retire reference'} tone="danger" onClose={() => setRetiring(null)}
          onConfirm={async (reason) => { const ok = await act(() => api(`/cases/${c.id}/identity/references/${retiring.id}/retire`, { method: 'POST', body: { reason } }), 'Reference removed'); if (ok !== undefined) setRetiring(null) }} />
      )}
    </Card>
  )
}

function AddReference({ c, onClose }: { c: any; onClose: () => void }) {
  const act = useAct()
  const [kind, setKind] = useState<Kind>('face')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const ok = await act(async () => api(`/cases/${c.id}/identity/references`, { method: 'POST', body: { kind, consent_note: note, mime: 'image/jpeg', base64: await shrink(file!) } }), 'Reference added. A second person must approve it.')
    setBusy(false)
    if (ok !== undefined) onClose()
  }
  return (
    <Modal title="Add a reference" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!file || !note.trim() || busy} onClick={save}>{busy ? 'Checking the picture…' : 'Add reference'}</button></>}>
      <div className="stack">
        <Field label="Type"><Select value={kind} onChange={(v) => setKind(v as Kind)} placeholder="" options={[{ value: 'face', label: 'Face: one clear, front-facing photo' }, { value: 'signature', label: 'Signature: one specimen on plain paper' }]} /></Field>
        <Field label="Picture (JPG or PNG)"><input type="file" accept="image/*" aria-label="Reference picture" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <Field label="Source and consent" req><textarea className="input" rows={2} value={note} placeholder="e.g. Account opening form, original seen at branch, consent on file" onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

function RunCheck({ c, d, canWork }: { c: any; d: any; canWork: boolean }) {
  const act = useAct()
  const [kind, setKind] = useState<Kind>('face')
  const [doc, setDoc] = useState('')
  const [busy, setBusy] = useState(false)
  const [choices, setChoices] = useState<{ index: number; page: number; crop: string }[] | null>(null)
  const [fresh, setFresh] = useState<{ id: number; p: Pictures } | null>(null)
  const hasRef = d.references.some((r: any) => r.kind === kind && r.status === 'Approved')
  const go = async (pick?: number) => {
    setBusy(true); setChoices(null)
    const r = await act(() => api(`/cases/${c.id}/identity/checks`, { method: 'POST', body: { kind, evidence_id: Number(doc), pick } }))
    setBusy(false)
    if (r?.choose) setChoices(r.choose)
    else if (r?.id) setFresh({ id: r.id, p: { crop: r.crop, reference_crop: r.reference_crop } })
  }
  return (
    <Card title="Identity checks" actions={<Badge tone="outline">Recommend only</Badge>}>
      <div className="stack">
        <div className="small muted">The result is a recommendation from a computer model and can be wrong, most of all for signatures: a good copy can look like a match. Compare the two pictures yourself, then confirm or change it.</div>
        {canWork && (
          <div className="stack" style={{ padding: 12, background: 'var(--au-primary-50)', borderRadius: 8 }}>
            <div className="form-grid">
              <Field label="Compare"><Select value={kind} onChange={(v) => { setKind(v as Kind); setChoices(null) }} placeholder="" options={[{ value: 'face', label: 'Face' }, { value: 'signature', label: 'Signature' }]} /></Field>
              <Field label="Document (picture or PDF)"><Select value={doc} onChange={(v) => { setDoc(v); setChoices(null) }} placeholder={d.evidence.length ? 'Choose a document…' : 'No pictures or PDFs in the evidence vault'} options={d.evidence.map((e: any) => ({ value: String(e.id), label: e.name }))} /></Field>
            </div>
            <div className="row">
              <button className="btn btn-primary" disabled={!doc || !hasRef || busy} onClick={() => go()}>{busy ? 'Comparing…' : 'Run check'}</button>
              {!hasRef && <span className="small muted">This customer has no approved {kind} reference yet.</span>}
            </div>
            {choices && (
              <div className="stack" style={{ gap: 8 }}>
                <b>{choices.length} {kind === 'face' ? 'faces' : 'signatures'} found. Which one should be compared?</b>
                <div className="idc-refs">{choices.map((x) => (
                  <button key={x.index} type="button" className="idc-choice" onClick={() => go(x.index)}><img className="idc-pic" src={x.crop} alt={`${KIND_LABEL[kind]} ${x.index + 1}, page ${x.page}`} /><span className="small">Page {x.page}</span></button>
                ))}</div>
              </div>
            )}
          </div>
        )}
        {!d.checks.length && <div className="muted small">No checks yet.</div>}
        {d.checks.map((k: any) => <CheckRow key={k.id} c={c} k={k} canWork={canWork} pictures={fresh?.id === k.id ? fresh!.p : null} />)}
      </div>
    </Card>
  )
}

function CheckRow({ c, k, canWork, pictures }: { c: any; k: any; canWork: boolean; pictures: Pictures | null }) {
  const act = useAct()
  const [shown, setShown] = useState<Pictures | null>(pictures)
  const [loading, setLoading] = useState(false)
  const [changing, setChanging] = useState(false)
  const [to, setTo] = useState<Result | ''>('')
  const [why, setWhy] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (pictures) { setShown(pictures); box.current?.scrollIntoView({ block: 'nearest' }) } }, [pictures])
  const show = async () => { setLoading(true); const p = await act(() => api<Pictures>(`/cases/${c.id}/identity/checks/${k.id}/pictures`)); if (p) setShown(p); setLoading(false) }
  const review = (outcome: Result, comment?: string) => act(() => api(`/cases/${c.id}/identity/checks/${k.id}/review`, { method: 'POST', body: { outcome, comment } }), 'Result confirmed')
  const final: Result = k.outcome ?? k.result
  return (
    <div className="idc-check" ref={box}>
      <div className="row between">
        <div className="row" style={{ gap: 8 }}><Badge tone={TONE[final]}>{final}</Badge><b>{KIND_LABEL[k.kind as Kind]}</b><span>{k.evidence_name}{k.page > 1 ? `, page ${k.page}` : ''}</span></div>
        <span className="small muted">{k.outcome ? `Confirmed by ${k.reviewer_name}, ${fmtDateTime(k.reviewed_at)}` : 'Waiting for confirmation'}</span>
      </div>
      {k.reason && <div className="small">{k.reason}</div>}
      {k.outcome && k.outcome !== k.result && <div className="small">The model said {k.result}. Changed by {k.reviewer_name}.</div>}
      {k.comment && <div className="small">“{k.comment}”</div>}
      {shown && <SideBySide p={shown} kind={k.kind} />}
      <div className="small muted">
        {k.score !== null && <>Similarity {k.score.toFixed(2)} (match from {k.cut_offs?.match.toFixed(2)}, no match below {k.cut_offs?.noMatch.toFixed(2)}). </>}
        Run by {k.run_by_name}, {fmtDateTime(k.run_at)}.
      </div>
      <div className="row" style={{ gap: 8 }}>
        {!shown && <button className="btn btn-sm" disabled={loading} onClick={show}>{loading ? 'Loading…' : 'Show pictures'}</button>}
        {canWork && !k.outcome && <><button className="btn btn-sm btn-primary" onClick={() => review(k.result)}>Confirm: {k.result}</button><button className="btn btn-sm" onClick={() => setChanging(true)}>Change result</button></>}
        {canWork && k.outcome && (k.in_diary ? <span className="small muted">In the diary</span> : <button className="btn btn-sm" onClick={() => act(() => api(`/cases/${c.id}/identity/checks/${k.id}/diary`, { method: 'POST' }), 'Added to the diary')}>Add to diary</button>)}
      </div>
      {changing && (
        <Modal title="Change the result" onClose={() => setChanging(false)} footer={<><button className="btn" onClick={() => setChanging(false)}>Cancel</button><button className="btn btn-primary" disabled={!to || !why.trim()} onClick={async () => { if (await review(to as Result, why)) setChanging(false) }}>Save result</button></>}>
          <div className="stack">
            <Field label={`The model said ${k.result}. Your result`}><Select value={to} onChange={(v) => setTo(v as Result)} options={RESULTS.filter((r) => r !== k.result)} /></Field>
            <Field label="Why" req><textarea className="input" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
