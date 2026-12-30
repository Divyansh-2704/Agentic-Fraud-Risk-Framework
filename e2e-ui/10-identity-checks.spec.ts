// Identity checks on a case through the screens (the comparison service is a mock, see vision-mock.mjs):
// add a reference, approve it as a second person, run a check, confirm or change it, add it to the diary.
import { expect, test } from '@playwright/test'
import { btn, main, openAs, resetData, section, toast } from './helpers'

const CASE = 'FC-TC-D04'
const MOCK = `http://127.0.0.1:${process.env.VISION_MOCK_PORT ?? 5156}`
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

test.beforeAll(async ({ request }) => { await resetData(request); await request.get(`${MOCK}/set/1`) })

test('a new reference waits for a second person', async ({ page }) => {
  await openAs(page, 'u-rashid', `/cases/${CASE}`)
  await section(page, 'Identity checks')
  await expect(main(page).locator('.idc-ref')).toHaveCount(3)
  await expect(main(page).locator('img.idc-pic')).toHaveCount(3) // the stored pictures load
  await btn(page, 'Add reference').click()
  const modal = page.locator('.modal')
  await modal.locator('select').selectOption('signature')
  await modal.getByLabel('Reference picture').setInputFiles({ name: 'specimen.png', mimeType: 'image/png', buffer: PNG })
  await expect(modal.getByRole('button', { name: 'Add reference' })).toBeDisabled() // the source is required
  await modal.locator('textarea').fill('Account opening form, original seen at branch')
  await modal.getByRole('button', { name: 'Add reference' }).click()
  await expect(toast(page)).toContainText('A second person must approve it')
  const added = main(page).locator('.idc-ref', { hasText: 'Waiting for approval' })
  await expect(added.getByRole('button', { name: 'Approve' })).toHaveCount(0)

  await openAs(page, 'u-khalid', `/cases/${CASE}`)
  await section(page, 'Identity checks')
  await added.getByRole('button', { name: 'Approve' }).click()
  await expect(toast(page)).toContainText('Reference approved')
  await expect(added).toHaveCount(0)
  await expect(btn(page, 'Run check')).toHaveCount(0) // not working on this case: read-only
})

test('run a check, compare the pictures, confirm and add to the diary', async ({ page }) => {
  await openAs(page, 'u-rashid', `/cases/${CASE}`)
  await section(page, 'Identity checks')
  const doc = main(page).locator('.field', { hasText: 'Document (picture or PDF)' }).locator('select')
  await doc.selectOption({ label: 'Selfie from the customer (demo).jpg' })
  await btn(page, 'Run check').click()
  const check = main(page).locator('.idc-check').first()
  await expect(check).toContainText('Match')
  await expect(check).toContainText('Waiting for confirmation')
  await expect(check.locator('.idc-pair img')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/identity-check.png', fullPage: true })
  await check.getByRole('button', { name: 'Confirm: Match' }).click()
  await expect(check).toContainText('Confirmed by Rashid Al Mansoori')
  await check.getByRole('button', { name: 'Add to diary' }).click()
  await expect(check).toContainText('In the diary')
  await section(page, 'Diary of activity log')
  await expect(main(page)).toContainText('The face matches the reference (confirmed by Rashid Al Mansoori).')
  await section(page, 'Audit trail')
  await expect(main(page)).toContainText('Identity check (face) confirmed: Match')
})

test('several faces: the user picks one, and can change the result with a reason', async ({ page, request }) => {
  await request.get(`${MOCK}/set/2`)
  await openAs(page, 'u-rashid', `/cases/${CASE}`)
  await section(page, 'Identity checks')
  await main(page).locator('.field', { hasText: 'Document (picture or PDF)' }).locator('select').selectOption({ label: 'Selfie, other person (demo).jpg' })
  await btn(page, 'Run check').click()
  await expect(main(page)).toContainText('2 faces found. Which one should be compared?')
  await main(page).locator('.idc-choice').nth(1).click()
  const check = main(page).locator('.idc-check').first()
  await expect(check).toContainText('No match')
  await check.getByRole('button', { name: 'Change result' }).click()
  const modal = page.locator('.modal')
  await modal.locator('select').selectOption('Unclear')
  await expect(modal.getByRole('button', { name: 'Save result' })).toBeDisabled()
  await modal.locator('textarea').fill('Face partly covered.')
  await modal.getByRole('button', { name: 'Save result' }).click()
  await expect(check).toContainText('The model said No match. Changed by Rashid Al Mansoori.')
  await request.get(`${MOCK}/set/1`)
})

test('configuration: cut-offs are validated and the service status is shown', async ({ page }) => {
  await openAs(page, 'u-super', '/config')
  const card = main(page).locator('.card', { hasText: 'Identity checks on cases' })
  await expect(card).toContainText('Face and signature service: running')
  const field = card.locator('.field', { hasText: 'Face: Match from' }).locator('input')
  await field.fill('0.1')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(toast(page)).toContainText('cannot be above')
  await field.fill('0.45')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(toast(page)).toContainText('Identity check cut-offs saved')
})

test('whistleblower cases have no identity checks', async ({ page }) => {
  await openAs(page, 'u-rashid', '/cases/WB-TC-E04')
  await expect(page.getByRole('navigation', { name: 'Case sections' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Case sections' }).getByRole('button', { name: /^Identity checks/ })).toHaveCount(0)
})
