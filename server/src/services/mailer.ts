// Real email delivery over SMTP (Gmail by default). Settings come from .env, never from the database:
//   SMTP_USER  the mailbox that sends, e.g. name@gmail.com
//   SMTP_PASS  its password; for Gmail an app password (Google account > Security > 2-Step Verification > App passwords)
//   SMTP_HOST / SMTP_PORT  optional, default smtp.gmail.com:465
//   MAIL_FROM_NAME  optional sender name shown to recipients
// Without SMTP_USER and SMTP_PASS nothing is delivered: emails stay in the in-app outbox, as before.
import nodemailer from 'nodemailer'
import type Mail from 'nodemailer/lib/mailer'

/** Addresses on reserved demo domains (RFC 2606) belong to the seeded demo users and teams: never delivered. */
export const isDemoAddress = (a: string) => /@(?:[^@]+\.)?(?:example|test|invalid|localhost)$/i.test(a.trim())
/** A plain email address (no display name). Deliberately strict: what a person types into the report dialog. */
export const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
export const isEmail = (a: string) => a.length <= 254 && EMAIL_RE.test(a)

interface Settings { host: string; port: number; user: string; pass: string; fromName: string }
function settings(): Settings | null {
  const user = process.env.SMTP_USER?.trim(), pass = process.env.SMTP_PASS?.replace(/\s+/g, '') // Google shows app passwords in groups of 4
  if (!user || !pass) return null
  return { host: process.env.SMTP_HOST?.trim() || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT) || 465, user, pass, fromName: process.env.MAIL_FROM_NAME?.trim() || 'Agentic Fraud Risk Framework' }
}

type Transport = { sendMail(m: Parameters<Mail['sendMail']>[0]): Promise<{ messageId?: string; accepted?: unknown[]; rejected?: unknown[] }> }
let testTransport: Transport | null = null
/** Tests replace the SMTP server with an in-memory transport (null restores the real one). */
export function setTestTransport(t: Transport | null) { testTransport = t }

/** Whether real delivery is on, and the address emails come from. */
export function mailSetup(): { on: boolean; from: string | null } {
  if (testTransport) return { on: true, from: 'test-sender@mail.test.local' }
  const s = settings()
  return { on: !!s, from: s?.user ?? null }
}

let smtp: { key: string; t: Transport } | null = null
function transport(): Transport | null {
  if (testTransport) return testTransport
  const s = settings()
  if (!s) return null
  const key = `${s.host}:${s.port}:${s.user}:${s.pass}`
  if (smtp?.key !== key) {
    smtp = { key, t: nodemailer.createTransport({ host: s.host, port: s.port, secure: s.port === 465, auth: { user: s.user, pass: s.pass }, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000 }) }
  }
  return smtp.t
}

/** A delivery error in words a user can act on (never includes the password). */
function explain(e: any): string {
  const code = String(e?.code ?? ''), text = String(e?.response ?? e?.message ?? e)
  if (code === 'EAUTH' || /535|534|Username and Password not accepted/i.test(text)) return 'The mail server refused the login. Check SMTP_USER and SMTP_PASS (for Gmail: an app password) in .env.'
  if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS', 'ECONNREFUSED'].includes(code)) return `Could not reach the mail server (${code}). Check the internet connection and SMTP_HOST / SMTP_PORT.`
  return text.replace(/\s+/g, ' ').slice(0, 300)
}

export interface Outgoing { to: string[]; cc?: string[]; replyTo?: string; senderName: string; subject: string; body: string; attachments: { name: string; data: Buffer; mime: string }[] }
export interface DeliveryResult { messageId: string | null; sent: string[]; failed: { address: string; error: string }[] }

/** Sends one email to all `to` and `cc` addresses. Never throws: every address comes back as sent or failed. */
export async function deliver(m: Outgoing): Promise<DeliveryResult> {
  const everyone = [...m.to, ...(m.cc ?? [])]
  const t = transport()
  if (!t || !m.to.length) return { messageId: null, sent: [], failed: everyone.map((address) => ({ address, error: !t ? 'Email delivery is not set up.' : 'No recipient to send to.' })) }
  const from = mailSetup().from!
  const name = (process.env.MAIL_FROM_NAME?.trim() || `${m.senderName} via Agentic Fraud Risk Framework`).replace(/["\r\n]/g, '')
  try {
    const info = await t.sendMail({
      from: { name, address: from }, to: m.to, cc: m.cc?.length ? m.cc : undefined, replyTo: m.replyTo, subject: m.subject, text: m.body,
      attachments: m.attachments.map((a) => ({ filename: a.name, content: a.data, contentType: a.mime })),
    })
    const addr = (x: unknown) => String(typeof x === 'object' && x ? (x as any).address : x).toLowerCase()
    const rejected = new Set((info.rejected ?? []).map(addr))
    return {
      messageId: info.messageId ?? null,
      sent: everyone.filter((a) => !rejected.has(a.toLowerCase())),
      failed: everyone.filter((a) => rejected.has(a.toLowerCase())).map((address) => ({ address, error: 'The mail server refused this address.' })),
    }
  } catch (e) {
    const error = explain(e)
    console.error('Email delivery failed:', error)
    return { messageId: null, sent: [], failed: everyone.map((address) => ({ address, error })) }
  }
}
