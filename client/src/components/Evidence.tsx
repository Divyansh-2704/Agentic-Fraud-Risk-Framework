import { useRef, useState } from 'react'
import { api, useAct } from '../api'
import { Icon } from '../aureon/aureon-ui'
import { Field, Select } from './ui'

const FOLDERS = ['General', 'Account statements', 'Interview transcripts', 'Recordings', 'Recall requests', 'Police reports', 'Emails', 'Whistleblower']

type Pending = { key: string; file: File; folder: string; checklist: string }

const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const toBase64 = (file: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = rej; r.readAsDataURL(file) })

/**
 * Upload any file type incl. audio / video (FR-ALT-069, FR-CASE-023..025), or link an existing Maktaba document (FR-ALT-071).
 * Picked files wait in a "ready to upload" list, where each can be removed, and go in only on "Upload".
 */
export function EvidenceUpload({ path, checklist }: { path: string; checklist?: { id: string; title: string }[] }) {
  const act = useAct()
  const [folder, setFolder] = useState('General')
  const [cl, setCl] = useState('')
  const [mk, setMk] = useState({ name: '', ref: '' })
  const [pending, setPending] = useState<Pending[]>([])
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const clTitle = (id: string) => checklist?.find((c) => c.id === id)?.title

  const pick = (files: FileList | null) => {
    if (!files?.length) return
    const add = [...files].map((file) => ({ key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 6)}`, file, folder, checklist: cl }))
    setPending((p) => [...p, ...add])
    if (input.current) input.current.value = '' // so the same file can be picked again after removing it
  }
  const remove = (key: string) => setPending((p) => p.filter((x) => x.key !== key))
  const uploadAll = async () => {
    setBusy(true)
    for (const p of pending) {
      const ok = await act(async () => api(path, { method: 'POST', body: { name: p.file.name, mime: p.file.type, base64: await toBase64(p.file), folder: p.folder, checklist_id: p.checklist || undefined } }), `Uploaded ${p.file.name}`)
      if (ok === undefined) break // the error is shown; keep this file and the rest in the list
      remove(p.key)
    }
    setBusy(false)
  }

  return (
    <div className="stack" style={{ marginTop: 12, padding: 12, background: 'var(--au-primary-50)', borderRadius: 8 }}>
      <div className="form-grid">
        <Field label="Folder"><Select value={folder} onChange={setFolder} placeholder="" options={FOLDERS} /></Field>
        {checklist && <Field label="Link to checklist item"><Select value={cl} onChange={setCl} placeholder="None" options={checklist.map((c) => ({ value: c.id, label: `${c.id} · ${c.title}` }))} /></Field>}
        <Field label="Choose files (any format, incl. audio / video)"><input ref={input} type="file" multiple disabled={busy} aria-label="Choose files" onChange={(e) => pick(e.target.files)} /></Field>
      </div>
      {pending.length > 0 && (
        <div className="pending-files" aria-label="Ready to upload">
          <div className="row between">
            <div className="kpi-label">Ready to upload ({pending.length}): check them, remove any wrong file, then upload</div>
          </div>
          <ul>
            {pending.map((p) => (
              <li key={p.key}>
                <span className="pf-name" title={p.file.name}>{p.file.name}</span>
                <span className="small muted">{fmtSize(p.file.size)} · {p.folder}{p.checklist ? ` · ${p.checklist}${clTitle(p.checklist) ? ` ${clTitle(p.checklist)}` : ''}` : ''}</span>
                <button type="button" className="btn btn-sm btn-ghost pf-remove" disabled={busy} aria-label={`Remove ${p.file.name}`} title="Remove from the list" onClick={() => remove(p.key)}><Icon name="trash" small />Remove</button>
              </li>
            ))}
          </ul>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setPending([])}>Clear all</button>
            <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={uploadAll}>{busy ? 'Uploading…' : `Upload ${pending.length} file${pending.length > 1 ? 's' : ''}`}</button>
          </div>
        </div>
      )}
      <div className="row">
        <input className="input" style={{ width: 220 }} placeholder="Maktaba document name" value={mk.name} onChange={(e) => setMk({ ...mk, name: e.target.value })} />
        <input className="input" style={{ width: 160 }} placeholder="Maktaba ref" value={mk.ref} onChange={(e) => setMk({ ...mk, ref: e.target.value })} />
        <button className="btn btn-sm" disabled={!mk.name || !mk.ref} onClick={async () => { await act(() => api(path, { method: 'POST', body: { name: mk.name, maktabaRef: mk.ref, folder, checklist_id: cl || undefined } }), 'Linked from Maktaba'); setMk({ name: '', ref: '' }) }}>Link from Maktaba</button>
      </div>
    </div>
  )
}
