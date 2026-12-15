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

test('every step has Generate report; the checker sends the interim report to chosen teams, who open the attachment', async ({ page }) => {
  await openAs(page, 'u-layla', '/cases/FC-TC-C12')
  const r = await clickDownload(page, () => btn(page, 'Generate report (.docx)').click())
  expect(isDocx(r.path)).toBe(true)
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
  await modal.getByLabel(/^Subject/).fill('Please review FC-TC-C12')
  await modal.getByRole('button', { name: 'Send report' }).click()
  await expect(modal).toBeHidden()
  await expect(main(page)).toContainText(/Report sent .* to fpi\.team@auronova\.example; compliance@auronova\.example/)

  await openAs(page, 'u-rashid', '/outbox')
  await main(page).getByText('Please review FC-TC-C12').click()
  const a = await clickDownload(page, () => modal.getByRole('button', { name: /Interim Report/ }).click())
  expect(a.name).toContain('FC-TC-C12 Interim Report')
  expect(isDocx(a.path)).toBe(true)
  await openAs(page, 'u-rashid', '/cases/FC-TC-C12')
  await expect(btn(page, 'Generate report (.docx)')).toBeVisible()
  await expect(btn(page, /Send report/)).toBeHidden() // Rashid did not complete the step
})

test('closing: the approver chooses who gets the final report', async ({ page }) => {
  await openAs(page, 'u-mariam', '/cases/FC-TC-D06')
  await btn(page, /^Pick up from/).click()
  await actWithComment(page, 'Approve (final report + close)', 'Approved.')
  await expectHeaderStatus(page, 'Final report generated and closed')
  await expect(main(page)).toContainText('The report has not been emailed yet.')
  await btn(page, 'Send report to teams').click()
  const modal = page.locator('.modal')
  for (const t of [/^FP&I/, /^Fraud Operations/, /^Business unit/]) await expect(modal.getByLabel(t)).toBeChecked()
  await expect(modal.getByLabel(/^Compliance/)).not.toBeChecked()
  await modal.getByRole('button', { name: 'Send report' }).click()
  await expect(main(page)).toContainText('final report emailed')
})

test('whistleblower: a team that cannot view the case needs the confirmed warning', async ({ page }) => {
  await openAs(page, 'u-priya', '/cases/WB-TC-E03')
  await expect(btn(page, 'Generate report (.docx)')).toBeVisible()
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
  await send.click()
  await expect(toast(page)).toContainText('Report sent')
  await page.getByRole('navigation', { name: 'Case sections' }).getByRole('button', { name: /^Audit trail/ }).click()
  await expect(main(page)).toContainText('Confidentiality warning confirmed by Priya Menon for: Fraud Operations, Business unit')
})
