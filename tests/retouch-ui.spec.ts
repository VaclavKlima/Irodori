import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { retouchGenerationAvailable } from '../src/main/retouch/provider'
import { test, expect } from './electron.fixture'
import { activateButton } from './button.helpers'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { openPreviewOptions } from './preview-options.helpers'
import { installRetouchTestProvider } from './retouch-provider.helpers'

test.skip(
  !retouchGenerationAvailable(process.env.IRODORI_RETOUCH_LINUX === '1'),
  'Requires Apple Silicon or the Linux x64 Retouch development opt-in.',
)

/** SDR with texture review has Original / Current fill / Refined; RAW has Current edit / Candidate. */
async function compareAtSamePan(page: Page, panel: Locator, pan: string) {
  const viewport = page.getByTestId('preview-viewport')
  const candidate = page.getByTestId('retouch-candidate')
  const selector = page.getByRole('group', { name: 'Repair comparison' })
  const original = selector.getByRole('button', { name: 'Original', exact: true })
  if (await original.isVisible()) {
    const fill = selector.getByRole('button', { name: 'Current fill', exact: true })
    const hash = await candidate.getAttribute('data-frame-sha256')
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    await activateButton(original)
    await expect(original).toHaveAttribute('aria-pressed', 'true')
    await expect(candidate).not.toHaveAttribute('data-frame-sha256', hash!)
    await expect(viewport).toHaveAttribute('data-pan-x', pan)
    await activateButton(fill)
    await expect(fill).toHaveAttribute('aria-pressed', 'true')
    await expect(candidate).toHaveAttribute('data-frame-sha256', hash!)
  } else {
    await activateButton(panel.getByRole('button', { name: 'Current edit' }))
    await expect(candidate).toBeHidden()
    await expect(viewport).toHaveAttribute('data-pan-x', pan)
    await activateButton(panel.getByRole('button', { name: 'Candidate' }))
  }
  await expect(candidate).toBeVisible()
  await expect(viewport).toHaveAttribute('data-pan-x', pan)
}

test.use({
  profileSetup: {
    run: async (dir) => {
      await installRetouchTestProvider(dir, 'valid')
    },
  },
})

test(
  'reviews and applies a repair with the keyboard at minimum size with Console open',
  foregroundTest('Native minimum window sizing and keyboard focus require the foreground window.'),
  async ({ irodori }, testInfo) => {
    const { app, page } = irodori
    await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
    const photo = page.getByTestId('main-preview')
    await expect(photo).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    await minimumAdjustmentWindow(app, page)
    const rail = page.getByRole('tablist', { name: 'Editing groups' })
    const masks = rail.getByRole('tab', { name: 'Masks' })
    await activateButton(masks)
    await masks.press('ArrowDown')
    const tab = rail.getByRole('tab', { name: 'Retouch' })
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(tab).toBeFocused()
    const panel = page.getByRole('tabpanel', { name: 'Retouch' })
    const preference = panel.getByRole('checkbox', { name: 'Enable Retouch prototype' })
    await expect(preference).not.toBeChecked()
    await preference.press('Space')
    await expect(preference).toBeChecked()

    await activateButton(panel.getByRole('button', { name: 'Brush', exact: true }))
    const viewport = page.getByTestId('preview-viewport')
    await expect(photo).toBeFocused()
    await expect(viewport).toHaveAttribute('data-retouch-brush', 'true')
    await photo.press('Space')
    await photo.press('Shift+ArrowRight')
    await photo.press('Space')
    await expect(page.getByTestId('retouch-target-overlay')).toHaveAttribute(
      'data-coverage-id',
      'target',
    )
    await activateButton(panel.getByRole('button', { name: 'Protect', exact: true }))
    await expect(panel.getByRole('button', { name: 'Paint', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await photo.focus()
    await photo.press('Shift+ArrowLeft')
    await photo.press('Shift+ArrowLeft')
    await photo.press('Shift+ArrowLeft')
    await photo.press('Space')
    await photo.press('Space')
    await expect(page.getByTestId('retouch-protect-overlay')).toHaveAttribute(
      'data-coverage-id',
      'protect',
    )
    const feather = panel.getByRole('spinbutton', { name: 'Feather value', exact: true })
    await feather.fill('2')
    await feather.press('Enter')
    await expect(feather).toHaveValue('2.0')

    await activateButton(panel.getByRole('button', { name: 'Fill', exact: true }))
    const prompt = panel.getByRole('textbox', { name: 'Fill prompt' })
    await prompt.fill('Fill the brushed area with a warm ochre texture.')
    await activateButton(panel.getByRole('button', { name: 'Review inputs' }))
    const inputs = panel.getByRole('group', { name: 'Codex inputs' })
    await expect(inputs.getByRole('img')).toHaveCount(2)
    for (const image of await inputs.getByRole('img').all()) {
      await expect
        .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0)
    }
    await expect(panel.getByText('Codex allowance', { exact: false })).toBeVisible()
    await expect(
      panel.getByText('Repaired detail may look softer at 100%.', { exact: false }),
    ).toHaveCount(0)
    const scroller = page.getByTestId('inspector-scroll')
    const browser = page.getByTestId('editor-photo-scroll')
    const browserOffset = await browser.evaluate((node) => node.scrollTop)
    await scroller.evaluate((node) => {
      node.scrollTop = node.scrollHeight
    })
    await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
    expect(await browser.evaluate((node) => node.scrollTop)).toBe(browserOffset)
    await expect(page.getByTestId('console-panel')).toBeVisible()
    await testInfo.attach('approved-inputs', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })

    const generate = panel.getByRole('button', { name: 'Generate with Codex' })
    await expect(generate).toBeFocused()
    await activateButton(generate)
    const apply = panel.getByRole('button', { name: 'Apply', exact: true })
    await expect(apply).toBeEnabled({ timeout: 60000 })
    await expect(apply).toBeFocused()
    const candidate = page.getByTestId('retouch-candidate')
    await expect(candidate).toBeVisible()
    await expect(viewport).toHaveAttribute('data-mode', 'fit')
    await photo.press('1')
    await expect(viewport).toHaveAttribute('data-scale', '1')
    await photo.press('ArrowLeft')
    const position = await viewport.getAttribute('data-pan-x')
    expect(Number(position)).toBeGreaterThan(0)
    await compareAtSamePan(page, panel, position!)
    await testInfo.attach('candidate-100-percent', {
      body: await viewport.screenshot(),
      contentType: 'image/png',
    })

    await activateButton(apply)
    const repairs = panel.getByRole('list', { name: 'Saved repairs' })
    await expect(repairs.getByRole('button', { name: 'Fill', exact: true })).toBeVisible()
    await activateButton(page.getByRole('button', { name: 'Undo', exact: true }))
    await expect(repairs).toHaveCount(0)
    await activateButton(page.getByRole('button', { name: 'Redo', exact: true }))
    await expect(repairs.getByRole('button', { name: 'Fill', exact: true })).toBeVisible()
    await preference.press('Space')
    await expect(preference).not.toBeChecked()
    await expect(repairs.getByRole('button', { name: 'Fill', exact: true })).toBeVisible()
    await activateButton(repairs.getByRole('button', { name: 'Fill', exact: true }))
    await expect(panel.getByRole('button', { name: 'Save refinement', exact: true })).toBeEnabled({
      timeout: 60000,
    })
    await expect(
      panel.getByRole('button', { name: 'Generate with Codex', exact: true }),
    ).toHaveCount(0)
  },
)

test('reviews a scaled Sony RAW repair in SDR and applies it to the HDR edit', async ({
  irodori: { app, page },
}, testInfo) => {
  test.setTimeout(120000)
  await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'], false)
  await openPreviewOptions(page)
  const mode = page.getByLabel('Preview display mode')
  await mode.selectOption('sdr')
  await expect
    .poll(() => page.evaluate(() => window.irodori.getDisplayState()))
    .toMatchObject({
      mode: 'sdr',
      requested: 'sdr',
    })
  await page.getByLabel('Display details', { exact: true }).press('Escape')
  const photo = page.getByTestId('main-preview')
  await expect(photo).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
  await expect(photo).toHaveAttribute('data-backend', 'webgpu-hdr')
  const { id } = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
  const previous = await page.evaluate((id) => window.irodori.getEdits(id), id)
  expect(previous.settings.processing).toBe('hdr-v1')
  await activateButton(page.getByRole('tab', { name: 'Retouch', exact: true }))
  const panel = page.getByRole('tabpanel', { name: 'Retouch' })
  await panel.getByRole('checkbox', { name: 'Enable Retouch prototype' }).press('Space')
  await expect(
    panel.getByText('Review uses SDR. Apply saves the repair in the HDR edit.'),
  ).toBeVisible()

  await activateButton(panel.getByRole('button', { name: 'Brush', exact: true }))
  const brushSize = panel.getByRole('spinbutton', { name: 'Brush size value', exact: true })
  await brushSize.fill('65')
  await brushSize.press('Enter')
  await expect(brushSize).toHaveValue('65.0')
  await photo.focus()
  await photo.press('Space')
  await photo.press('Space')
  await activateButton(panel.getByRole('button', { name: 'Review inputs' }))
  const inputs = panel.getByRole('group', { name: 'Codex inputs' })
  await expect(inputs.getByRole('img')).toHaveCount(2, { timeout: 60000 })
  for (const image of await inputs.getByRole('img').all()) {
    await expect
      .poll(() =>
        image.evaluate((node: HTMLImageElement) => [node.naturalWidth, node.naturalHeight]),
      )
      .toEqual([1024, 1024])
  }
  const disclosure = panel.getByText('Repaired detail may look softer at 100%.', { exact: false })
  await expect(disclosure).toBeVisible()
  const generate = panel.getByRole('button', { name: 'Generate with Codex' })
  await expect(generate).toHaveAccessibleDescription(/crop and guide to 1024 × 1024 px/)
  await testInfo.attach('scaled-raw-input-review', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  await activateButton(generate)
  const apply = panel.getByRole('button', { name: 'Apply', exact: true })
  await expect(apply).toBeEnabled({ timeout: 60000 })

  const viewport = page.getByTestId('preview-viewport')
  const candidate = page.getByTestId('retouch-candidate')
  await expect(candidate).toBeVisible()
  await photo.press('1')
  await expect(viewport).toHaveAttribute('data-scale', '1')
  await photo.press('ArrowLeft')
  const pan = await viewport.getAttribute('data-pan-x')
  expect(Number(pan)).toBeGreaterThan(0)
  await expect
    .poll(() =>
      photo.evaluate((node: HTMLCanvasElement) => JSON.parse(node.dataset.presentedView ?? 'null')),
    )
    .toMatchObject({ scale: 1, x: Number(pan) })
  await compareAtSamePan(page, panel, pan!)
  // Fit leaves a letterbox above this landscape. The 100% draw fills the candidate canvas.
  await expect
    .poll(() =>
      candidate.evaluate(
        (node: HTMLCanvasElement) => node.getContext('2d')?.getImageData(0, 0, 1, 1).data[3],
      ),
    )
    .toBe(255)
  await testInfo.attach('sony-raw-sdr-review', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  await activateButton(apply)
  await expect(panel.getByRole('list', { name: 'Saved repairs' })).toBeVisible()
  const accepted = await page.evaluate((id) => window.irodori.getEdits(id), id)
  expect(accepted.revision).toBe(previous.revision + 1)
  expect(accepted.settings.processing).toBe('hdr-v1')
  expect(accepted.settings.retouch).toHaveLength(1)
  const [repair] = accepted.settings.retouch!
  expect(repair.providerSide).toBe(1024)
  expect(repair.bounds.size).toBeGreaterThan(2048)
  expect(repair.bounds.size).toBeLessThanOrEqual(3072)
  await expect(photo).toHaveAttribute('data-frame-geometry-revision', String(accepted.revision), {
    timeout: 60000,
  })
  await expect(photo).toHaveAttribute('data-backend', 'webgpu-hdr')
})

test.describe('color match', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        await installRetouchTestProvider(dir, 'shifted-context')
      },
    },
  })

  test('matches a fresh candidate by default, can turn it off, and keeps the result when reopened', async ({
    irodori: { app, page, userDataDir },
  }, testInfo) => {
    await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
    await setEditorContentSize(app, page, 1440, 900)
    const photo = page.getByTestId('main-preview')
    await expect(photo).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    const { id } = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
    const before = await page.evaluate((id) => window.irodori.getEdits(id), id)
    await activateButton(page.getByRole('tab', { name: 'Retouch', exact: true }))
    const panel = page.getByRole('tabpanel', { name: 'Retouch' })
    await panel.getByRole('checkbox', { name: 'Enable Retouch prototype' }).press('Space')
    await activateButton(panel.getByRole('button', { name: 'Brush', exact: true }))
    const size = panel.getByRole('spinbutton', { name: 'Brush size value', exact: true })
    await size.fill('26')
    await size.press('Enter')
    await expect(size).toHaveValue('26.0')
    await photo.focus()
    await photo.press('Space')
    await photo.press('Space')
    const match = panel.getByRole('button', { name: 'Match surrounding color' })
    await expect(match).toHaveCount(0)
    await activateButton(panel.getByRole('button', { name: 'Review inputs' }))
    await activateButton(panel.getByRole('button', { name: 'Generate with Codex' }))
    const apply = panel.getByRole('button', { name: 'Apply', exact: true })
    await expect(apply).toBeEnabled({ timeout: 60000 })
    await expect(match).toHaveAttribute('aria-pressed', 'true')

    const viewport = page.getByTestId('preview-viewport')
    const candidate = page.getByTestId('retouch-candidate')
    await photo.press('1')
    await expect(viewport).toHaveAttribute('data-scale', '1')
    await photo.press('ArrowLeft')
    const pan = await viewport.getAttribute('data-pan-x')
    expect(Number(pan)).toBeGreaterThan(0)
    await expect
      .poll(() =>
        photo.evaluate((node: HTMLCanvasElement) =>
          JSON.parse(node.dataset.presentedView ?? 'null'),
        ),
      )
      .toMatchObject({ scale: 1, x: Number(pan) })
    const samples = () =>
      candidate.evaluate((canvas: HTMLCanvasElement) =>
        Array.from(
          canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 8, 8).data,
        ),
      )
    const matched = await samples()
    await expect(viewport).toHaveAttribute('data-pan-x', pan!)
    await testInfo.attach('matched-candidate-100-percent', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
    await compareAtSamePan(page, panel, pan!)

    await activateButton(match)
    await expect(match).toHaveAttribute('aria-pressed', 'false')
    await expect(apply).toBeEnabled()
    expect(await samples()).not.toEqual(matched)
    await activateButton(match)
    await expect(match).toHaveAttribute('aria-pressed', 'true')
    await expect(apply).toBeEnabled()
    expect(await samples()).toEqual(matched)
    expect((await page.evaluate((id) => window.irodori.getEdits(id), id)).revision).toBe(
      before.revision,
    )
    await activateButton(apply)
    const repairs = panel.getByRole('list', { name: 'Saved repairs' })
    const saved = repairs.getByRole('button', { name: 'Remove', exact: true })
    await expect(saved).toBeVisible()
    expect((await page.evaluate((id) => window.irodori.getEdits(id), id)).revision).toBe(
      before.revision + 1,
    )
    await activateButton(saved)
    await expect(panel.getByRole('button', { name: 'Save refinement' })).toBeEnabled({
      timeout: 60000,
    })
    await expect(panel.getByText('Surrounding color matched.', { exact: true })).toBeVisible()
    await expect(match).toHaveCount(0)
    const calls = await readFile(join(userDataDir, 'agent', 'retouch-codex-calls.txt'), 'utf8')
    expect(calls.split('\n').filter((call) => call === 'turn/start')).toHaveLength(1)
  })
})
