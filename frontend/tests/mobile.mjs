import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright-core'

const URL = process.env.ALTERIS_VALIDATION_URL
if (!URL) throw new Error('Provide ALTERIS_VALIDATION_URL for the isolated synthetic test.')
const browser = await webkit.launch()
try {
  const page = await browser.newPage({ ...devices['iPhone 14'] })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => sessionStorage.setItem('alteris:intro', '1'))
  await page.goto(URL)
  await page.getByRole('heading', { name: 'Synthetic QA', exact: true }).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('heading', { name: 'General', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Avatar', exact: true }).click()
  await page.getByLabel('Render target').waitFor()
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Hide conversation panel' }).click()
  await page.getByRole('button', { name: 'Show conversation panel' }).click()
  await page.getByRole('button', { name: 'Start call' }).click()
  await page.getByRole('img', { name: 'Animated reconstructed face' }).count()
  const renders = await page.locator('.fps-label').first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false)
  const status = await page.locator('.rendered-avatar [role=status]').textContent({ timeout: 1000 }).catch(() => '')
  await page.getByRole('button', { name: 'End call' }).click()
  assert.deepEqual(errors, [])
  console.info('WebKit iPhone emulation: mobile layout, settings, conversation panel and call controls passed.')
  if (!renders) throw new Error('The reconstructed avatar did not report rendered frames in this WebKit environment. ' + status)
  console.info('WebKit iPhone emulation: the reconstructed avatar rendered.')
} finally {
  await browser.close()
}
