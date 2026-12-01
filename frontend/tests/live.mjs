import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const URL = process.env.ALTERIS_VALIDATION_URL
const audio = process.env.ALTERIS_VALIDATION_AUDIO
if (!URL || !audio) throw new Error('Provide ALTERIS_VALIDATION_URL and ALTERIS_VALIDATION_AUDIO for the isolated synthetic test.')
const browser = await chromium.launch({ channel: 'msedge', args: [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--use-file-for-fake-audio-capture=' + audio,
] })
try {
  const page = await browser.newPage({ permissions: ['microphone', 'camera'], viewport: { width: 1200, height: 850 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => sessionStorage.setItem('alteris:intro', '1'))
  await page.goto(URL)
  await page.getByRole('heading', { name: 'Synthetic QA', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Start call' }).click()
  await page.getByText(/30\s*FPS/).waitFor({ timeout: 10000 })
  await page.getByRole('button', { name: 'Turn camera on' }).click()
  await page.waitForFunction(() => document.querySelector('.self-view')?.readyState >= 2)
  await page.getByRole('button', { name: 'Turn camera off' }).click()
  await page.getByRole('button', { name: 'Record from microphone' }).click()
  await page.getByRole('button', { name: 'Stop microphone recording' }).waitFor()
  await page.waitForTimeout(6500)
  await page.getByRole('button', { name: 'Stop microphone recording' }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await page.waitForFunction(() => document.querySelector('textarea[aria-label=Message]')?.value.includes('synthetic voice'),
    undefined, { timeout: 45000 })
  assert.match(await message.inputValue(), /synthetic voice/)
  await message.fill('Reply with exactly this sentence: The local audio and avatar are both active.')
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await page.waitForFunction(() => {
    const player = document.querySelector('.shell > audio')
    return player && !player.paused && player.currentTime > .1
  }, undefined, { timeout: 85000 })
  await page.getByRole('button', { name: 'Stop response' }).click()
  await page.waitForFunction(() => document.querySelector('.shell > audio')?.paused)
  await page.getByRole('button', { name: 'Mute playback' }).click()
  await page.getByRole('button', { name: 'Unmute playback' }).click()
  await page.getByRole('button', { name: 'End call' }).click()
  await page.getByRole('button', { name: 'Start call' }).waitFor()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('heading', { name: 'General', exact: true }).waitFor()
  for (const [section, label] of [['Intelligence','Intelligence'], ['Audio','Voice and audio'], ['Avatar','Avatar and rendering'], ['Performance','Performance'], ['Models','Models and storage'], ['Diagnostics','Diagnostics'], ['Advanced','Advanced']]) {
    await page.getByRole('button', { name: section, exact: true }).click()
    await page.getByRole('heading', { name: label, exact: true }).waitFor()
    if (section === 'Diagnostics') {
      const audioLatency = page.getByText('Send to first audio', { exact: true }).locator('..')
      await audioLatency.waitFor()
      const observed = await audioLatency.textContent()
      assert.match(observed, /\d+ ms/)
      console.info(observed)
    }
  }
  await page.getByRole('button', { name: 'View recent logs' }).click()
  await page.locator('.log-view').waitFor()
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  const backdrop = await page.locator('body').evaluate(body => getComputedStyle(body).backgroundColor)
  assert.equal(backdrop, 'rgb(247, 248, 251)')
  assert.deepEqual(errors, [])
  console.info('Verified in Edge: avatar at 30 FPS, synthetic camera and microphone, local STT, streamed reply, generated audio playback and interruption, mute and end call, light contrast and 390px layout.')
} finally {
  await browser.close()
}
