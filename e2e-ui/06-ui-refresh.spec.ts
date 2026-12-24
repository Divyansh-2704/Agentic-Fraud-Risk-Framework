// UI refresh: slimmer Home, Appendix group, collapsible sidebar, one-section-at-a-time alert page,
// bordered pre-populated email buttons, and the super user's Employee activity page.
import { expect, test } from '@playwright/test'
import { alertSection, main, openAs, resetData } from './helpers'

test.beforeAll(async ({ request }) => { await resetData(request) })

const sidebar = (page: import('@playwright/test').Page) => page.locator('aside.sidebar')

test('Home: no golden control rule, reports card, quote lines or roles table', async ({ page }) => {
  await openAs(page, 'u-aisha', '/')
  await expect(main(page)).toContainText('Stage A · Alerts')
  for (const gone of ['Golden control rule', 'Reports & dashboards', 'Who does what', 'This rule fired', 'It is fraud. Who checks it']) {
    await expect(main(page)).not.toContainText(gone)
  }
})

test('Appendix holds the process map and who does what', async ({ page }) => {
  await openAs(page, 'u-aisha', '/')
  const appendix = sidebar(page).locator('.nav-section', { has: page.getByRole('button', { name: 'Appendix' }) })
  await expect(appendix.getByRole('link', { name: 'Process map' })).toBeVisible()
  await expect(appendix.getByRole('link', { name: 'Who does what' })).toBeVisible()
  const overview = sidebar(page).locator('.nav-section', { has: page.getByRole('button', { name: 'Overview' }) })
  await expect(overview.getByRole('link', { name: 'Process map' })).toHaveCount(0)
  await appendix.getByRole('link', { name: 'Who does what' }).click()
  await expect(main(page).getByRole('heading', { name: 'Who does what' })).toBeVisible()
  await expect(main(page)).toContainText('FP&I Reviewer')
})

test('sidebar collapses to icons, groups fold, and both choices are remembered', async ({ page }) => {
  await openAs(page, 'u-aisha', '/')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(page.locator('.shell')).toHaveClass(/nav-collapsed/)
  await expect(sidebar(page).getByRole('link', { name: 'Alert queue' })).toBeVisible() // icon with an accessible name
  await expect(sidebar(page)).not.toContainText('Prevention desk') // no text labels
  await page.reload()
  await expect(page.locator('.shell')).toHaveClass(/nav-collapsed/)
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(sidebar(page)).toContainText('Prevention desk')

  const stageA = sidebar(page).getByRole('button', { name: /Stage A/ })
  await expect(stageA).toHaveAttribute('aria-expanded', 'true')
  await stageA.click()
  await expect(stageA).toHaveAttribute('aria-expanded', 'false')
  await expect(sidebar(page).getByRole('link', { name: 'Prevention desk' })).toHaveCount(0)
  await page.reload()
  await expect(sidebar(page).getByRole('link', { name: 'Prevention desk' })).toHaveCount(0)
  await sidebar(page).getByRole('button', { name: /Stage A/ }).click()
  await expect(sidebar(page).getByRole('link', { name: 'Prevention desk' })).toBeVisible()
})

test('alert page: each section opens on its own, actions stay visible, list collapses', async ({ page }) => {
  await openAs(page, 'u-aisha', '/alerts/ALT-TC-A01')
  const customer = main(page).locator('#customer')
  await expect(customer).toBeHidden()
  await expect(main(page).locator('#ai')).toBeVisible() // opens on AI analysis
  await expect(main(page).locator('.rail')).toContainText('Actions')
  await alertSection(page, 'Customer')
  await expect(customer).toBeVisible()
  await expect(main(page).locator('#txns')).toBeHidden()
  await alertSection(page, 'Transactions')
  await expect(main(page).locator('#txns')).toBeVisible()
  await expect(customer).toBeHidden()
  await expect(main(page).locator('#ai')).toBeHidden()
  await expect(main(page).locator('.rail')).toContainText('Actions')

  const nav = page.getByRole('navigation', { name: 'Alert sections' })
  await nav.getByRole('button', { name: 'Sections' }).click()
  await expect(nav.getByRole('button', { name: /^Customer/ })).toHaveCount(0)
  await expect(main(page).locator('#txns')).toBeVisible() // the open section stays
  await nav.getByRole('button', { name: 'Show sections' }).click()
  await expect(nav.getByRole('button', { name: /^Customer/ })).toBeVisible()

  // Group headings are labels with a divider; they fold their group, but never hide the open section.
  const customerGroup = nav.getByRole('button', { name: 'Group: Customer' })
  await expect(customerGroup).toHaveAttribute('aria-expanded', 'true')
  await alertSection(page, 'Customer')
  await customerGroup.click()
  await expect(customerGroup).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: /^Previous alerts/ })).toHaveCount(0)
  await expect(nav.getByRole('button', { name: /^Customer/ })).toBeVisible() // the open section stays listed
  await expect(customer).toBeVisible()
  await page.reload()
  await expect(nav.getByRole('button', { name: 'Group: Customer' })).toHaveAttribute('aria-expanded', 'false')
  await nav.getByRole('button', { name: 'Group: Customer' }).click()
  await expect(nav.getByRole('button', { name: /^Previous alerts/ })).toBeVisible()
})

test('pre-populated email buttons are bordered and stand out', async ({ page, request }) => {
  await request.post('/api/alerts/assign', { headers: { 'X-User': 'u-aisha' }, data: { ids: ['ALT-TC-A03'] } })
  await openAs(page, 'u-aisha', '/alerts/ALT-TC-A03')
  const email = main(page).locator('.btn-email').first()
  await expect(email).toBeVisible()
  const style = await email.evaluate((el) => { const s = getComputedStyle(el); return { width: parseFloat(s.borderTopWidth), color: s.borderTopColor } })
  expect(style.width).toBeGreaterThanOrEqual(2)
  expect(style.color).toBe('rgb(37, 99, 235)') // Aureon primary-600
})

test('employee activity is hidden from non-admins', async ({ page }) => {
  await openAs(page, 'u-hassan', '/')
  await expect(sidebar(page).getByRole('link', { name: 'Employee activity' })).toHaveCount(0)
  await openAs(page, 'u-hassan', '/admin/activity')
  await expect(main(page)).toContainText('Only a super user can see employee activity.')
})

test('employee activity: pick an employee, see records, timeline, emails, a full trail, and export', async ({ page }) => {
  await openAs(page, 'u-super', '/')
  await sidebar(page).getByRole('link', { name: 'Employee activity' }).click()
  await page.getByRole('button', { name: 'Open activity for Omar Haddad' }).click()
  await expect(main(page)).toContainText('Omar Haddad')
  await expect(main(page).getByText('Open alerts', { exact: true })).toBeVisible()
  await expect(main(page).getByRole('tab', { name: /Alerts & cases/ })).toBeVisible()

  const firstRow = main(page).locator('table tbody tr').first()
  await expect(firstRow).toBeVisible()
  await firstRow.click()
  const modal = page.locator('.modal')
  await expect(modal).toContainText('audit trail')
  await expect(modal.locator('li.mine').first()).toBeVisible() // Omar's own steps are highlighted
  await page.keyboard.press('Escape')

  await main(page).getByRole('tab', { name: 'Timeline' }).click()
  await expect(main(page)).toContainText('Every action by this employee')
  await expect(main(page).locator('table tbody tr').first()).toBeVisible()
  await main(page).getByRole('tab', { name: /Emails sent/ }).click()
  await expect(main(page)).toContainText('System emails triggered')

  const download = page.waitForEvent('download')
  await main(page).getByRole('button', { name: 'Export to Excel' }).click()
  expect((await download).suggestedFilename()).toMatch(/^activity-Omar-Haddad-\d{4}-\d{2}-\d{2}\.xlsx$/)

  await main(page).getByRole('button', { name: 'Change employee' }).click()
  await expect(page.getByRole('button', { name: 'Open activity for Aisha Rahman' })).toBeVisible()
})
