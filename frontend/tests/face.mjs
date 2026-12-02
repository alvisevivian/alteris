import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.ALTERIS_VALIDATION_URL
if (!url) throw new Error('Provide an isolated ALTERIS_VALIDATION_URL containing the Synthetic QA profile and approved Standard face.')
const browser = await chromium.launch(process.env.CHROMIUM_PATH
  ? { executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
  : { channel: 'msedge' })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await page.getByRole('heading', { name: 'Synthetic QA', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Face Studio', exact: true }).click()
  const jaw = page.getByRole('slider', { name: 'Jaw width' })
  const before = Number(await jaw.inputValue())
  await jaw.press(before >= 1 ? 'ArrowLeft' : 'ArrowRight')
  const after = await jaw.inputValue()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  assert.equal(Number(await jaw.inputValue()), before)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  assert.equal(await jaw.inputValue(), after)
  await page.getByRole('checkbox', { name: 'Landmarks', exact: true }).check()
  assert.equal(await page.locator('svg[aria-label="Reconstructed mesh inspector"] circle').count(), 478)
  await page.getByRole('button', { name: 'Side', exact: true }).click()
  assert(await page.locator('svg[aria-label="Reconstructed mesh inspector"] polygon').count() > 0)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await page.locator('.fps-label').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Save as new face' }).click()
  await page.getByRole('button', { name: 'Approve avatar', exact: true }).click()
  await page.getByRole('button', { name: 'Approved', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Start call' }).click()
  await page.locator('.stage .fps-label').waitFor()
  console.log('Standard call viewport:', await page.locator('.stage .fps-label').innerText())
  await page.getByRole('button', { name: 'End call' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole('link', { name: 'Voice Studio' }).click()
  await page.getByLabel('Speech model').waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
