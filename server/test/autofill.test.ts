// Rules-based case auto-fill: the pure rules, then one case walked from the alert through every stage
// (Maker auto-fill, Checker QA, Investigator auto-fill, Reviewer QA) through the same services the UI calls.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { all, closeDb, get, run } from '../src/db.js'
import { seedAll } from '../src/seed.js'
import * as A from '../src/services/alerts.js'
import { autofillCase, markChecked } from '../src/services/autofill.js'
import * as C from '../src/services/cases.js'
import { getUser } from '../src/services/common.js'
import { AUTOFILL_DEFAULTS, autofillNotes, diaryDrafts, fillable, fraudBeneficiaries, isSystemValue, money, proposeInvestigator, proposeMaker, relatedTransactions, type Facts } from '../src/workflow/autofill.js'
import { validateImpact } from '../src/workflow/financial.js'

const U = (id: string) => getUser(id)!
const emails = async () => Number((await get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox'))!.n)

describe('rules (pure)', () => {
  it('fills blanks, system defaults and untouched auto values, never a value a person entered', () => {
    expect(fillable('', undefined, 'details.description')).toBe(true)
    expect(fillable(0, undefined, 'financialSummary.amountLost')).toBe(true)
    expect(fillable('External', undefined, 'details.source')).toBe(true) // system default
    expect(fillable('Created from alert ALT-1: x', undefined, 'details.description')).toBe(true)
    expect(fillable(500, { value: 500, source: 's', at: 't' }, 'financialSummary.amountLost')).toBe(true) // untouched auto value
    expect(fillable(700, { value: 500, source: 's', at: 't' }, 'financialSummary.amountLost')).toBe(false) // changed by a person
    expect(fillable('Internal', undefined, 'details.source')).toBe(false)
  })

  it('related transactions: debits to the same beneficiary within the window only', () => {
    const t = (id: string, days: number, amount: number, iban: string) => ({ id, date: new Date(Date.UTC(2026, 10, 20 + days)).toISOString(), amount, iban, counterparty: 'X' + iban })
    const alerted = t('A', 0, -100, 'GB1')
    const got = relatedTransactions(alerted, [alerted, t('B', -3, -50, 'GB1'), t('C', -10, -50, 'GB1'), t('D', 1, 80, 'GB1'), t('E', 1, -50, 'AE9')], 7, new Set())
    expect(got.map((x) => x.id)).toEqual(['B'])
  })

  it('investigator financial impact always passes the FR-CASE-045 validations', () => {
    for (const [lost, saved, rec] of [[1000, 0, 0], [5000, 2000, 6000], [0, 3000, 0], [12345.67, 10, 100]]) {
      const f = { c: { entity: 'Retail', risk_l1: 'Mule Account' }, d: { financialSummary: { amountLost: lost, amountSaved: saved, amountRecovered: rec }, recommendation: {} }, alert: null, customer: null, txns: [], balanceBefore: null, preventionSavedAed: 0, preventedCount: 0, recoveredAed: 0, reportable: null, cfg: AUTOFILL_DEFAULTS } as unknown as Facts
      const fi = Object.fromEntries(proposeInvestigator(f).filter((p) => p.path.startsWith('financialImpact.')).map((p) => [p.path.split('.')[1], p.value]))
      expect(validateImpact(fi as any), JSON.stringify(fi)).toEqual([])
    }
  })

  it('a blocked prevention payment counts as saved, not lost', () => {
    const f = { c: {}, d: { precautions: [{ step: 'Lien Amount', vals: { 'Amount (AED)': '2,000' } }] }, alert: { category: 'Prevention', decision: 'Reject', txn_ref: 'T1' }, txns: [{ txn_id: 'T1', amount_aed: 9000, debit: true }, { txn_id: 'T2', amount_aed: 1000, debit: true }], preventionSavedAed: 0, recoveredAed: 0 } as unknown as Facts
    expect(money(f)).toMatchObject({ lost: 1000, saved: 11000 })
  })

  // Regressions from the first live run (case FC-2026-0001: a Mule Account case raised from an "Account takeover" alert).
  const mule = (over: Partial<Facts> = {}) => ({
    c: { id: 'FC-1', origin: 'Alert decision', entity: 'Retail', cif: '1015838', customer_name: 'M. Mahmoud', created_at: '2026-11-22T10:00:00Z', typology: 'Account takeover', risk_l1: 'Mule Account', risk_l2: 'Mule Network', risk_title: 'Recruited mule' },
    d: { precautions: [{ step: 'Victim Customer Contacted', vals: {} }, { step: 'Lien Amount', vals: {} }, { step: 'Case Reported to Police by Email', vals: { Date: '2026-11-21', 'Reference number': 'DXB-123' } }], recommendation: {} },
    alert: { id: 'ALT-57', typology: 'Account takeover', txn_ref: 'T1', alerted_entity_type: 'VICTIM', decision: 'Confirmed Fraud' },
    customer: null, balanceBefore: null, preventionSavedAed: 0, preventedCount: 0, recoveredAed: 0, reportable: null, cfg: AUTOFILL_DEFAULTS,
    txns: [
      { txn_id: 'T1', date: '2026-08-24T01:20:00Z', amount_aed: 48667, type: 'SWIFT transfer', channel: 'Mobile app', beneficiary_name: 'Unknown beneficiary', beneficiary_account: 'GB36BARC5407887781', counterparty_bank: 'Foreign bank', debit: true },
      { txn_id: 'T2', date: '2026-09-17T14:20:00Z', amount_aed: 56043, type: 'Card purchase', channel: 'POS', beneficiary_name: 'ADNOC', beneficiary_account: 'AE2002600016309124530594', counterparty_bank: 'UAE bank', debit: true },
    ],
    ...over,
  }) as unknown as Facts
  const value = (ps: { path: string; value: unknown }[], path: string) => ps.find((p) => p.path === path)?.value

  it('the risk class already on the case wins: source, description and recommendation follow it, not the alert typology', () => {
    const ps = proposeMaker(mule())
    expect(ps.some((p) => p.path.startsWith('fields.risk_'))).toBe(false)
    expect(value(ps, 'recommendation.category')).toBe('Process')
    expect(value(ps, 'recommendation.issue')).toBe('Delayed hold on beneficiary') // Mule Account, not External Fraud
    expect(value(ps, 'details.source')).toBe('External')
    expect(String(value(ps, 'details.description'))).toContain('suspected Mule Account / Mule Network')
  })

  it('a pre-ticked precautionary step with nothing recorded is not evidence; one with a date / reference is', () => {
    const ps = proposeMaker(mule())
    expect(value(ps, 'mandatoryActions.customerContacted')).toBeUndefined()
    expect(value(ps, 'mandatoryActions.reportedToPolice')).toBe(true)
    expect(value(ps, 'mandatoryActions.policeChannel')).toBe('Email')
    expect(value(ps, 'financialSummary.amountSaved')).toBeUndefined() // empty lien
    expect(diaryDrafts(mule(), []).filter((e) => e.description.startsWith('Fraud Ops precautionary action')).map((e) => e.description))
      .toEqual(['Fraud Ops precautionary action: Case Reported to Police by Email (Date: 2026-11-21, Reference number: DXB-123).'])
  })

  it('does not guess fields no system holds (scam method / type, source of compromise, unit / branch)', () => {
    const ps = [...proposeMaker(mule()), ...proposeInvestigator(mule())]
    for (const k of ['sourceDetails.scamMethod', 'sourceDetails.scamType', 'sourceDetails.compromiseSource', 'investigation.unitBranch']) expect(value(ps, k), k).toBeUndefined()
  })

  it('only the alerted payment\'s beneficiary is a fraud beneficiary (not a fuel station on the case)', () => {
    expect(fraudBeneficiaries(mule())).toEqual(['GB36BARC5407887781'])
    expect(fraudBeneficiaries(mule({ alert: null }))).toEqual([])
  })

  it('an alerted payment to a known merchant / biller is not a suspect beneficiary; the person gets a note instead', () => {
    const f = mule({ alert: { id: 'ALT-13', txn_ref: 'T2', created_at: '2026-11-27T14:26:11.238Z' } as any })
    expect(fraudBeneficiaries(f)).toEqual([])
    expect(autofillNotes(f)[0]).toMatch(/ADNOC, a known merchant/)
    expect(autofillNotes(mule())).toEqual([])
  })

  it('the alert time copied into "first fraud" is a system value the transaction time may replace', () => {
    const f = mule({ alert: { id: 'ALT-13', txn_ref: 'T1', created_at: '2026-11-27T14:26:11.238Z' } as any })
    expect(isSystemValue(f, 'sourceDetails.firstFraudAt', '2026-11-27T14:26:11.238Z')).toBe(true)
    expect(isSystemValue(f, 'sourceDetails.firstFraudAt', '2026-11-20T09:00')).toBe(false) // typed by a person
    expect(proposeMaker(f).find((p) => p.path === 'sourceDetails.firstFraudAt')?.value).toBe('2026-08-24T01:20')
  })

  it('a lien is not a near miss: it holds money that already left, so it lowers the potential loss instead', () => {
    // Two transfers that left (60,500) and a recorded lien of 12,000 on the beneficiary account; nothing blocked.
    const f = mule({ d: { precautions: [{ step: 'Lien Amount', vals: { 'Amount (AED)': '12000' } }], financialSummary: { amountLost: 60500, amountSaved: 12000 }, recommendation: {} } } as any)
    const fi = Object.fromEntries(proposeInvestigator(f).filter((p) => p.path.startsWith('financialImpact.')).map((p) => [p.path.split('.')[1], p.value]))
    expect(fi).toMatchObject({ attempted: 60500, successful: 60500, nearMiss: 0, gross: 60500, potential: 48500, exposure: 60500 })
    expect(validateImpact(fi as any)).toEqual([])
  })

  it('related transactions never match on a generic counterparty name', () => {
    const t = (id: string, cp: string, iban: string | null = null) => ({ id, date: '2026-11-20T10:00:00Z', amount: -100, iban, counterparty: cp })
    expect(relatedTransactions(t('A', 'Unknown beneficiary'), [t('B', 'Unknown beneficiary')], 7, new Set())).toEqual([])
    expect(relatedTransactions(t('A', 'Global Invest FX'), [t('B', 'Global Invest FX')], 7, new Set()).map((x) => x.id)).toEqual(['B'])
  })
})

describe('one case through every stage', () => {
  let caseId = ''
  beforeAll(async () => {
    await seedAll()
    const aisha = U('u-aisha')
    await A.assignAlerts(aisha, ['ALT-TC-A01'])
    await A.alertAct(aisha, 'ALT-TC-A01', { kind: 'decide', decision: 'Confirmed Fraud', subClass: 'Scam-phishing', rationale: 'Customer confirms transfers were induced by a fake crypto platform.' })
    caseId = await C.createCaseFromAlert(aisha, 'ALT-TC-A01')
  }, 300_000)
  afterAll(async () => { await closeDb() })

  it('only the person holding the case can auto-fill it', async () => {
    await expect(autofillCase(U('u-omar'), caseId)).rejects.toThrow(/assigned to/)
  })

  it('Maker: fills risk, details, money, actions, related transactions and the beneficiary party, without emails', async () => {
    const before = await emails()
    const r = await autofillCase(U('u-aisha'), caseId)
    expect(r.filled).toBeGreaterThan(15)
    expect(await emails()).toBe(before)
    const full = await C.getCaseFull(U('u-aisha'), caseId)
    expect([full.case.risk_l1, full.case.risk_l2, full.case.risk_title]).toEqual(['Investment Scam', 'Fake Investment', 'Forex platform'])
    expect(full.transactions.map((t: any) => t.txn_id).sort()).toEqual(['TC-8800101-F1', 'TC-8800101-F2'])
    expect(full.transactions.find((t: any) => t.txn_id === 'TC-8800101-F2')!.autofilled).toBe(1)
    expect(full.data.financialSummary.amountLost).toBe(60500)
    expect(full.data.details.description).toContain('ALT-TC-A01')
    expect(full.data.sourceDetails.reportingChannel).toBe('Alert (DSP)')
    expect(full.data.mandatoryActions.fpiNotified).toBe(true)
    expect(full.data.recommendation.category).toBe('People')
    expect(full.parties.some((p: any) => p.kind === 'Third party' && p.autofilled === 1 && p.suspect)).toBe(true)
    expect(full.autofill['financialSummary.amountLost'].source).toMatch(/2 debit transaction/)
    expect((full.data as any).autofill).toBeUndefined() // metadata is not part of the editable data
    expect(full.validation.missingMandatory).toEqual([])
  })

  it('takes back an earlier auto value the rules no longer support, and an auto-added party, if nobody checked them', async () => {
    // Simulate a case filled by an older rule version: a guessed scam method and a merchant added as a suspect.
    const c = (await get('SELECT * FROM cases WHERE id = ?', caseId))!
    const d = JSON.parse(c.data)
    d.sourceDetails.scamMethod = 'Phone call'
    d.autofill['sourceDetails.scamMethod'] = { value: 'Phone call', source: 'old rule', at: 'x' }
    await run('UPDATE cases SET data = ? WHERE id = ?', JSON.stringify(d), caseId)
    await run("INSERT INTO case_parties (case_id, kind, name, ref, details, suspect, blacklist, added_by, autofilled) VALUES (?, 'Third party', 'ADNOC', 'AE2002600016309124530594', '{}', 1, 0, 'system', 1)", caseId)
    const r = await autofillCase(U('u-aisha'), caseId)
    expect(r.withdrawn).toBe(2)
    const full = await C.getCaseFull(U('u-aisha'), caseId)
    expect(full.data.sourceDetails.scamMethod).toBe('')
    expect(full.autofill['sourceDetails.scamMethod']).toBeUndefined()
    expect(full.parties.map((p: any) => p.name)).not.toContain('ADNOC')
  })

  it('never overwrites a value a person changed; marking as checked is recorded', async () => {
    const aisha = U('u-aisha')
    await C.saveCase(aisha, caseId, { data: { details: { source: 'Internal' } } as any })
    await autofillCase(aisha, caseId)
    let full = await C.getCaseFull(aisha, caseId)
    expect(full.data.details.source).toBe('Internal')
    await markChecked(aisha, caseId, { paths: ['financialSummary.amountLost', 'details.source'], rows: ['case_transactions'] })
    full = await C.getCaseFull(aisha, caseId)
    expect(full.autofill['financialSummary.amountLost'].checkedBy).toBe('u-aisha')
    expect(full.autofill['details.source'].checkedBy).toBeUndefined() // changed by the person: nothing to check
    expect(full.transactions.every((t: any) => t.autofilled !== 1)).toBe(true)
  })

  it('Submit logs the auto-fill status; the Checker gets QA checks and a drafted comment', async () => {
    await C.transitionCase(U('u-aisha'), caseId, 'submit', 'Submitted after checking the auto-filled values.')
    const line = await get("SELECT comment FROM audit_trail WHERE case_id = ? AND action = 'Auto-fill status at hand-over'", caseId)
    expect(line?.comment).toMatch(/accepted .*changed by the user/)
    await C.claimCase(U('u-layla'), caseId)
    const full = await C.getCaseFull(U('u-layla'), caseId)
    expect(full.qa.stage).toBe('CHECKER')
    expect(full.qa.canAutofill).toBe(false)
    expect(full.qa.checks.find((c: any) => c.label === 'Mandatory fields complete')?.status).toBe('ok')
    expect(full.qa.checks.find((c: any) => c.label === 'Risk class matches the alert typology')?.status).toBe('ok')
    expect(full.qa.drafts.checker_approve).toMatch(/Verified case details, 2 transaction\(s\)/)
    await C.transitionCase(U('u-layla'), caseId, 'checker_approve', full.qa.drafts.checker_approve)
  })

  it('Investigator: financial impact passes, diary drafts are added (not in the report), STR is flagged', async () => {
    const rashid = U('u-rashid')
    await C.claimCase(rashid, caseId)
    const r = await autofillCase(rashid, caseId)
    expect(r.stage).toBe('INVESTIGATOR')
    const full = await C.getCaseFull(rashid, caseId)
    expect(full.validation.financialErrors).toEqual([])
    expect(full.data.financialImpact.successful).toBe(60500)
    expect(full.data.fpiRecommendation.strRequired).toBe(true) // AED 60,500 > 50,000
    expect(full.data.fpiRecommendation.category).toBe(full.data.recommendation.category)
    const drafts = full.activityLog.filter((l: any) => l.autofilled === 1)
    expect(drafts.length).toBeGreaterThan(1)
    expect(drafts.every((l: any) => !l.include_in_report)).toBe(true)
    // Running it again adds no duplicate diary entries.
    await autofillCase(rashid, caseId)
    expect((await all('SELECT id FROM activity_log WHERE case_id = ? AND autofilled = 1', caseId)).length).toBe(drafts.length)
  })

  it('Reviewer: QA checks cover financials, checklist, diary and evidence, with drafted comments', async () => {
    await C.transitionCase(U('u-rashid'), caseId, 'inv_submit', 'Investigation complete.')
    await C.claimCase(U('u-khalid'), caseId)
    const full = await C.getCaseFull(U('u-khalid'), caseId)
    expect(full.qa.stage).toBe('REVIEWER')
    expect(full.qa.checks.find((c: any) => c.label === 'Financial impact validations')?.status).toBe('ok')
    expect(full.qa.checks.map((c: any) => c.label)).toEqual(expect.arrayContaining(['Checklist completed', 'Diary entries in the final report', 'Evidence attached', 'Investigator recommendation']))
    expect(Object.keys(full.qa.drafts).sort()).toEqual(['rev_approve_close', 'rev_return', 'rev_send_approver'])
    await expect(autofillCase(U('u-khalid'), caseId)).rejects.toThrow(/Nothing to auto-fill/)
  })
})
