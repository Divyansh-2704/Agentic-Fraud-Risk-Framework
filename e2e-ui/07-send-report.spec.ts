// Case report at every step: generate it, then send it to chosen teams with the drafted email (and the whistleblower warning).
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { actWithComment, btn, expectHeaderStatus, main, openAs, resetData, toast } from './helpers'

test.beforeAll(async ({ request }) => { await resetData(request) })

const isDocx = (path: string) => readFileSync(path).subarray(0, 2).toString() === 'PK'
async function clickDownload(page: Page, click: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()])
  return { name: d.suggestedFilename(), path: await d.path() }
}

test('every step has the English and Arabic report; the checker sends both to chosen teams and typed addresses, who open them', async ({ page }) => {
  await openAs(page, 'u-layla', '/cases/FC-TC-C12')
  const en = await clickDownload(page, () => btn(page, 'Report (English)').click())
  const ar = await clickDownload(page, () => btn(page, 'Report (Arabic)').click())
  expect([en.name, ar.name]).toEqual(['FC-TC-C12-interim-report-english.docx', 'FC-TC-C12-interim-report-arabic.docx'])
  expect(isDocx(en.path) && isDocx(ar.path)).toBe(true)
  await btn(page, /^Pick up from/).click()
  await expect(btn(page, 'Send report to teams')).toBeHidden() // the step is not completed yet
  await actWithComment(page, 'Approve (apply routing rules)', 'Verified by checker.')
  await expectHeaderStatus(page, 'Approved for Investigation')

  await btn(page, 'Send report to teams').click()
  const modal = page.locator('.modal')
  await expect(modal.getByLabel(/^FP&I/)).toBeChecked() // next team suggested
  await expect(modal.getByLabel(/^Message/)).toHaveValue(/Last step: Checker approved by Layla Nasser/)
  await modal.getByLabel(/^FP&I/).uncheck()
  await expect(modal.getByRole('button', { name: 'Send report' })).toBeDisabled() // needs a recipient
  await modal.getByLabel(/^FP&I/).check()
  await modal.getByLabel(/^Compliance/).check()
  await expect(modal).toContainText('Real email delivery is off') // the UI test server has no mail settings
  // Addresses typed by hand: a pasted list is split; an invalid entry stays in the box with a message.
  const typed = modal.getByLabel('Add email addresses')
  await typed.fill('Ext.Reviewer@Partner.com, not-an-email')
  await typed.press('Enter')
  await expect(modal.locator('.email-chip')).toHaveText(['ext.reviewer@partner.com×'])
  await expect(modal.getByRole('alert')).toContainText('Not a valid email address: not-an-email')
  await expect(typed).toHaveValue('not-an-email')
  await typed.fill('')
  await modal.getByLabel(/^Subject/).fill('Please review FC-TC-C12')
  await expect(modal).toContainText('FC-TC-C12 Interim Report (Approved for Investigation) - English.docx and FC-TC-C12 Interim Report (Approved for Investigation) - Arabic.docx')
  await modal.getByRole('button', { name: 'Send report' }).click()
  await expect(modal).toBeHidden()
  await expect(main(page)).toContainText(/Report sent .* to fpi\.team@auronova\.example; compliance@auronova\.example; ext\.reviewer@partner\.com/)

  await openAs(page, 'u-rashid', '/outbox')
  await main(page).getByText('Please review FC-TC-C12').click()
  const files = []
  for (const name of [/English\.docx/, /Arabic\.docx/]) files.push(await clickDownload(page, () => modal.getByRole('button', { name }).click()))
  expect(files.map((f) => f.name)).toEqual(['FC-TC-C12 Interim Report (Approved for Investigation) - English.docx', 'FC-TC-C12 Interim Report (Approved for Investigation) - Arabic.docx'])
  expect(files.every((f) => isDocx(f.path))).toBe(true)
  const recipients = modal.getByLabel('Recipients and delivery')
  await expect(recipients.locator('tr', { hasText: 'ext.reviewer@partner.com' })).toContainText('Typed address')
  await expect(recipients.locator('tr', { hasText: 'ext.reviewer@partner.com' })).toContainText('Not sent')
  await expect(recipients.locator('tr', { hasText: 'fpi.team@auronova.example' })).toContainText('Demo address')
  await openAs(page, 'u-rashid', '/cases/FC-TC-C12')
  await expect(btn(page, 'Report (English)')).toBeVisible()
  await expect(btn(page, /Send report/)).toBeHidden() // Rashid did not complete the step
})

test('closing: the approver chooses who gets the final report', async ({ page }) => {
  await openAs(page, 'u-mariam', '/cases/FC-TC-D06')
  await btn(page, /^Pick up from/).click()
  await actWithComment(page, 'Approve (final report + close)', 'Approved.')
  // closing opens the send window by itself, teams pre-selected and editable, both Word files attached
  const modal = page.locator('.modal')
  await expect(modal).toContainText('Case closed: send the final report')
  await expect(modal).toContainText('English.docx')
  await expect(modal).toContainText('Arabic.docx')
  await modal.getByRole('button', { name: 'Not now' }).click()
  await expectHeaderStatus(page, 'Final report generated and closed')
  await expect(main(page)).toContainText('The report has not been emailed yet.')
  await btn(page, 'Send report to teams').click()
  for (const t of [/^FP&I/, /^Fraud Operations/, /^Business unit/]) await expect(modal.getByLabel(t)).toBeChecked()
  await expect(modal.getByLabel(/^Compliance/)).not.toBeChecked()
  await modal.getByRole('button', { name: 'Send report' }).click()
  await expect(main(page)).toContainText('final report emailed')
})

test('whistleblower: a team that cannot view the case needs the confirmed warning', async ({ page }) => {
  await openAs(page, 'u-priya', '/cases/WB-TC-E03')
  await expect(btn(page, 'Report (Arabic)')).toBeVisible()
  await actWithComment(page, 'Route to HR / Governance', 'To HR.')
  await btn(page, 'Send report to teams').click()
  const modal = page.locator('.modal'), send = modal.getByRole('button', { name: 'Send report' })
  await expect(modal.getByLabel(/^HR \/ Governance/)).toBeChecked()
  await expect(send).toBeEnabled()
  await modal.getByLabel(/^Fraud Operations/).check()
  await expect(modal.getByRole('alert')).toContainText('Confidential whistleblower case')
  await expect(send).toBeDisabled()
  await modal.getByLabel(/^I confirm/).check()
  await modal.getByLabel(/^Business unit/).check() // a changed selection must be confirmed again
  await expect(send).toBeDisabled()
  await modal.getByLabel(/^I confirm/).check()
  await modal.getByLabel('Add email addresses').fill('counsel@lawfirm.ae') // a typed address needs the confirmation too
  await modal.getByLabel('Add email addresses').press('Enter')
  await expect(modal.getByRole('alert')).toContainText('counsel@lawfirm.ae cannot open this case')
  await expect(send).toBeDisabled()
  await modal.getByLabel(/^I confirm/).check()
  await send.click()
  await expect(toast(page)).toContainText('Report sent')
  await page.getByRole('navigation', { name: 'Case sections' }).getByRole('button', { name: /^Audit trail/ }).click()
  await expect(main(page)).toContainText('Confidentiality warning confirmed by Priya Menon for: Fraud Operations, Business unit, counsel@lawfirm.ae')
})
