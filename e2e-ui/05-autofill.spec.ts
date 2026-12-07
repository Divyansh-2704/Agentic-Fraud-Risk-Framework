// Rules-based auto-fill through the screens: the Maker auto-fills, sees the highlighted values, edits one, marks a
// section as checked and submits with the drafted comment; the Checker sees the QA checks and a drafted Approve comment.
import { expect, test } from '@playwright/test'
import { btn, main, openAs, resetData, section, toast } from './helpers'

let caseId = ''
test.beforeAll(async ({ request }) => {
  await resetData(request)
  const H = { headers: { 'X-User': 'u-aisha' } }
  expect((await request.post('/api/alerts/assign', { ...H, data: { ids: ['ALT-TC-A01'] } })).ok()).toBeTruthy()
  expect((await request.post('/api/alerts/ALT-TC-A01/act', { ...H, data: { kind: 'decide', decision: 'Confirmed Fraud', subClass: 'Scam-phishing', rationale: 'Customer confirms transfers were induced by a fake crypto platform.' } })).ok()).toBeTruthy()
  const r = await request.post('/api/alerts/ALT-TC-A01/case', H)
  expect(r.ok()).toBeTruthy()
  caseId = (await r.json()).caseId
})

test('Maker: auto-fill highlights the values, an edit or "Mark as checked" clears the highlight, Submit has a drafted comment', async ({ page }) => {
  await openAs(page, 'u-aisha', `/cases/${caseId}`)
  await btn(page, 'Auto-fill this stage').click()
  await expect(toast(page)).toContainText('Auto-fill done')
  await expect(main(page)).toContainText('auto-filled value(s) to check')
  await expect(main(page).locator('.field.auto').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/autofill-maker-details.png', fullPage: true })

  await section(page, 'Financial summary')
  const lost = main(page).locator('.field', { hasText: 'Amount lost (AED)' })
  await expect(lost).toHaveClass(/auto/)
  await expect(lost.locator('input')).toHaveValue('60500')
  await lost.locator('input').fill('60000')
  await expect(lost).not.toHaveClass(/auto/) // edited by the person: no longer highlighted
  await main(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(toast(page)).toContainText('Saved')

  await section(page, 'Source details')
  await expect(main(page).locator('.field.auto')).not.toHaveCount(0)
  await btn(page, /Mark as checked/).click()
  await expect(toast(page)).toContainText('marked as checked')
  await expect(main(page).locator('.field.auto')).toHaveCount(0)

  await section(page, 'Transaction details')
  await expect(main(page).locator('tr.auto')).toHaveCount(1) // the related transaction it added (the alerted one came with the case)
  await page.screenshot({ path: 'test-results/autofill-maker-txns.png', fullPage: true })

  await btn(page, 'Submit to Fraud Ops Checker').click()
  const modal = page.locator('.modal')
  await expect(modal.locator('textarea')).toHaveValue(/All sections completed and cross-checked: 2 transaction/)
  await modal.locator('.modal-foot').getByRole('button').last().click()
  await expect(modal).toBeHidden()
})

test('Checker: QA checks and a drafted Approve comment', async ({ page }) => {
  await openAs(page, 'u-layla', `/cases/${caseId}`)
  await btn(page, /Pick up from Fraud Ops Checker pool/).click()
  await expect(main(page)).toContainText('Checks before you decide')
  await expect(main(page).locator('.qa-row', { hasText: 'Mandatory fields complete' })).toHaveClass(/qa-ok/)
  await page.screenshot({ path: 'test-results/autofill-checker.png', fullPage: true })
  await btn(page, 'Approve (apply routing rules)').click()
  await expect(page.locator('.modal textarea')).toHaveValue(/Verified case details, 2 transaction/)
  await page.locator('.modal .modal-foot').getByRole('button').last().click()
  await expect(main(page).locator('.page-head h1')).toContainText('Approved for Investigation')
})

test('Investigator: auto-fill fills the financial impact (all validations pass) and drafts diary entries', async ({ page }) => {
  await openAs(page, 'u-rashid', `/cases/${caseId}`)
  await btn(page, /Pick up from FP&I Investigator pool/).click()
  await btn(page, 'Auto-fill this stage').click()
  await expect(toast(page)).toContainText('Auto-fill done')
  await section(page, 'Financial impact')
  await expect(main(page)).toContainText('All financial validations pass.')
  await expect(main(page).locator('.field.auto')).not.toHaveCount(0)
  await page.screenshot({ path: 'test-results/autofill-investigator-impact.png', fullPage: true })
  await section(page, 'Diary of activity log')
  await expect(main(page).locator('.auto-row').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/autofill-investigator-diary.png', fullPage: true })
})
