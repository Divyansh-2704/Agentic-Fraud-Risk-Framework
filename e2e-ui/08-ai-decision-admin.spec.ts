// The AI analysis section (verdict banner + evidence list, no tables), Approve / Reject AI decision filling the Final
// decision form, and the Test scenarios page being for the System Administrator only.
// The UI test server has the AI agent switched off, so the analysis is written straight into the test database.
import { expect, test } from '@playwright/test'
import pg from 'pg'
import { alertSection, apiAs, main, openAs, resetData, toast } from './helpers'

const ALERT = 'ALT-TC-A02' // velocity alert on legitimate bill payments, unassigned, "Yet to start"
const result = {
  verdict: 'False Positive', confidence: 86, summary: 'Payments to known billers in one session.', suggested_sub_classification: 'Valid alert-non fraud',
  evidence: [
    { finding: 'All nine payees are utilities, the landlord and a school the customer has paid before.', direction: 'supports_false_positive', weight: 'strong', sources: [ALERT], verified: true },
    { finding: 'Nine transfers within one hour exceeded the velocity rule.', direction: 'supports_fraud', weight: 'moderate', sources: [ALERT], verified: true },
    { finding: 'No new device or beneficiary was added.', direction: 'supports_false_positive', weight: 'moderate', sources: [ALERT], verified: true },
  ],
  red_flags: ['Nine transfers in one hour'], mitigating_factors: ['Known billers only'], missing_information: [], recommended_next_steps: ['Close as false positive'],
  draft_rationale: 'The customer paid rent, DEWA and school fees to known billers in one session; no new device or payee.', guardrail_notes: [],
}

test.beforeAll(async ({ request }) => {
  await resetData(request)
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL })
  await db.connect()
  try {
    await db.query(`INSERT INTO ai_analyses (alert_id, status, verdict, confidence, model, prompt_version, result, masked_input, masked_output, mask_stats, requested_at, finished_at)
      VALUES ($1, 'done', 'False Positive', 86, 'claude-opus-5-5', 'test', $2, '{}', '{}', '{"engine":"presidio"}', now()::text, now()::text)
      ON CONFLICT (alert_id) DO UPDATE SET status = 'done', verdict = excluded.verdict, confidence = excluded.confidence, result = excluded.result`, [ALERT, JSON.stringify(result)])
  } finally { await db.end() }
})

test('the AI analysis reads as a verdict banner and an evidence list; Approve / Reject fill the Final decision', async ({ page, request }) => {
  await openAs(page, 'u-aisha', `/alerts/${ALERT}`)
  const ai = main(page).locator('#ai')
  await expect(ai.getByLabel('AI verdict')).toContainText('False Positive')
  await expect(ai.getByLabel('AI verdict')).toContainText('86% confidence')
  await expect(ai.getByLabel('AI verdict')).toContainText('Why: All nine payees are utilities')
  await expect(ai.locator('table')).toHaveCount(0) // no tables any more
  await expect(ai.getByLabel('Key evidence').locator('li')).toHaveCount(3)
  await expect(ai.getByLabel('Alert facts')).toContainText('Meera Pillai')
  await expect(ai.getByRole('button', { name: /Approve AI decision/ })).toHaveCount(0) // not her alert yet

  const rail = page.locator('.rail')
  await rail.getByRole('button', { name: 'Assign to me' }).click()
  await expect(toast(page)).toContainText('Alert assigned to you')
  const decision = rail.getByLabel(/^Decision/), sub = rail.getByLabel(/^Sub-classification/), why = rail.getByLabel(/^Rationale/)

  await ai.getByRole('button', { name: /Approve AI decision/ }).click()
  await expect(decision).toHaveValue('False Positive')
  await expect(sub).toHaveValue('Valid alert-non fraud')
  await expect(why).toHaveValue(result.draft_rationale)
  await expect(rail).toContainText('Filled from the AI analysis')

  await ai.getByRole('button', { name: /Reject AI decision/ }).click()
  await expect(decision).toHaveValue('Confirmed Fraud')
  await expect(sub).toHaveValue('')
  await expect(why).toHaveValue('')
  await expect(rail.getByRole('button', { name: 'Submit decision' })).toBeDisabled() // the analyst completes the form

  await ai.getByRole('button', { name: /Approve AI decision/ }).click()
  await rail.getByRole('button', { name: 'Submit decision' }).click()
  await expect(toast(page)).toContainText('Decision recorded')
  await expect(ai.getByLabel('Alert facts')).toContainText('Agrees with AI')
  await expect(ai.getByRole('button', { name: /Approve AI decision/ })).toHaveCount(0) // closed
  const ws = await apiAs(request, 'u-aisha', `/alerts/${ALERT}`)
  expect(ws.events.find((e: any) => e.action === 'AI recommendation approved')?.comment).toContain('The final decision (False Positive) agrees with the AI.')
  await alertSection(page, 'Activity')
  await expect(main(page)).toContainText('AI recommendation approved')
})

test('Test scenarios: only the System Administrator sees the page; it has no Type column', async ({ page }) => {
  await openAs(page, 'u-aisha', '/')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('Test scenarios')).toHaveCount(0)
  await openAs(page, 'u-aisha', '/scenarios')
  await expect(main(page)).toContainText('available to the System Administrator only')

  await openAs(page, 'u-super', '/scenarios')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('Test scenarios')).toBeVisible()
  const head = main(page).locator('thead').first()
  await expect(head).toContainText('Scenario')
  await expect(head).not.toContainText('Type')
  for (const kind of ['Happy path', 'Control check', 'Edge case', 'Alternate path', 'End-to-end']) await expect(main(page).getByText(kind, { exact: true })).toHaveCount(0)
})
