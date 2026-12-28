// Sign-in: each user signs in with the shared demo password, the user menu signs out, and only the System
// Administrator gets "View as" (with a way back).
import { expect, test } from '@playwright/test'
import { main, openAs, signedInAs } from './helpers'

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo@2026'

test('a wrong password is refused; the right one opens Home; Sign out returns to the sign-in page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Fraud Risk Framework' })).toBeVisible()
  await page.getByLabel('User').selectOption('u-mariam')
  await page.getByLabel('Password', { exact: true }).fill('not-the-password')
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(page.getByRole('alert')).toContainText('The user or password is not right.')

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(main(page)).toBeVisible()
  expect(await signedInAs(page)).toBe('u-mariam')

  await page.getByRole('button', { name: /Open the user menu/ }).click()
  await expect(page.getByRole('menu')).not.toContainText('View as')
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
  expect(await signedInAs(page)).toBeNull()
})

test('the System Administrator can view as another user and come back', async ({ page }) => {
  await openAs(page, 'u-super', '/')
  await page.getByRole('button', { name: /Open the user menu/ }).click()
  await page.getByRole('menuitemradio', { name: /Aisha Rahman/ }).click()
  await expect(page.getByRole('button', { name: /Signed in as Aisha Rahman/ })).toBeVisible()
  expect(await signedInAs(page)).toBe('u-aisha')

  await page.getByRole('button', { name: /Open the user menu/ }).click()
  await page.getByRole('menuitem', { name: /Back to System Administrator/ }).click()
  await expect(page.getByRole('button', { name: /Signed in as System Administrator/ })).toBeVisible()
})
