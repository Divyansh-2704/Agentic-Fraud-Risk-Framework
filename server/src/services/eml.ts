// Builds a standard email file (.eml, RFC 5322 / MIME) that Outlook and other mail clients can open.
import { randomUUID } from 'node:crypto'

export interface EmlMessage {
  from: string; to: string[]; cc?: string[]; subject: string; body: string; date: string
  attachment?: { name: string; mime: string; data: Buffer }
}

const b64Lines = (b: Buffer) => b.toString('base64').replace(/.{76}/g, '$&\r\n')
/** Header text: line breaks are removed (no header injection); non-ASCII text is sent as RFC 2047 encoded words. */
function headerText(s: string) {
  const clean = s.replace(/[\r\n]+/g, ' ').trim()
  if (/^[\x20-\x7e]*$/.test(clean)) return clean
  const words: string[] = []
  let cur = ''
  for (const ch of clean) { // at most 45 bytes per word keeps each encoded word under the 75-character limit
    if (Buffer.byteLength(cur + ch) > 45) { words.push(cur); cur = '' }
    cur += ch
  }
  return [...words, cur].map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ')
}

export function buildEml(m: EmlMessage): Buffer {
  const boundary = `=_${randomUUID()}`
  const text = b64Lines(Buffer.from(m.body.replace(/\r?\n/g, '\r\n')))
  const lines = [
    `From: ${headerText(m.from)}`, `To: ${headerText(m.to.join(', '))}`, ...(m.cc?.length ? [`Cc: ${headerText(m.cc.join(', '))}`] : []),
    `Subject: ${headerText(m.subject)}`, `Date: ${new Date(m.date).toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomUUID()}@auronova.example>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', text,
  ]
  if (m.attachment) {
    const name = m.attachment.name.replace(/[^\x20-\x7e]|["\\]/g, '_')
    lines.push(`--${boundary}`, `Content-Type: ${m.attachment.mime}; name="${name}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${name}"`, '', b64Lines(m.attachment.data))
  }
  lines.push(`--${boundary}--`, '')
  return Buffer.from(lines.join('\r\n'))
}
