import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import type { ElectronApplication, Page } from '@playwright/test'
import { retouchGenerationAvailable } from '../src/main/retouch/provider'
import { activateButton } from './button.helpers'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { acceptedExport, completedTask } from './professional-editing-acceptance.helpers'
import { installRetouchTestProvider } from './retouch-provider.helpers'

test.skip(
  !retouchGenerationAvailable(process.env.IRODORI_RETOUCH_LINUX === '1'),
  'Requires Apple Silicon or the Linux x64 Retouch development opt-in.',
)

async function review(app: ElectronApplication, page: Page, directory: string) {
  const width = 512,
    height = 384
  const raw = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const grain = Math.sin(x * 0.17 + y * 0.045) + Math.cos(y * 0.12) + 0.4 * Math.sin(x * 0.64)
      raw.set([Math.round(72 + 13 * grain), Math.round(32 + 7 * grain), 1], (y * width + x) * 3)
    }
  }
  const file = join(directory, 'dark-texture.png')
  await sharp(raw, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(file)
  await importPhotos(app, page, [file], true, 'keyboard')
  const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
  const state = await page.evaluate((id) => window.irodori.getEdits(id), photo.id)
  const panel = page.getByRole('tabpanel', { name: 'Retouch' })
  await activateButton(page.getByRole('tab', { name: 'Retouch' }))
  await panel.getByRole('checkbox', { name: 'Enable Retouch prototype' }).press('Space')
  await app.evaluate(
    ({ BrowserWindow }, proposal) => {
      BrowserWindow.getAllWindows()[0].webContents.send('retouch:proposal', proposal)
    },
    {
      photoId: photo.id,
      expectedRevision: state.revision,
      mode: 'remove',
      prompt: '',
      target: {
        source: { kind: 'rectangle', x: 0.18, y: 0.38, width: 0.64, height: 0.25 },
        strokes: [],
        featherPx: 0,
      },
    },
  )
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  await activateButton(button('Review inputs'))
  await activateButton(button('Generate with Codex'))
  const apply = button('Apply')
  await expect(apply).toBeEnabled({ timeout: 60000 })
  return {
    panel,
    apply,
    match: button('Match surrounding color'),
    native: button('Compare native seam match'),
    canvas: page.getByTestId('retouch-candidate'),
    photo,
    state,
    raw,
    width,
    height,
  }
}

test.describe('correction supported by the surrounding texture', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        await installRetouchTestProvider(dir, 'shifted-context')
      },
    },
  })
  test('switches both matches on the same fill and saves the displayed result through Undo, restart and SDR export', async ({
    irodori,
  }) => {
    test.setTimeout(90000)
    const { app, userDataDir } = irodori
    let { page } = irodori
    const { apply, match, native, canvas, photo, state, raw, width, height } = await review(
      app,
      page,
      userDataDir,
    )
    const hash = () => canvas.getAttribute('data-frame-sha256')
    await expect(match).toHaveAttribute('aria-pressed', 'true')
    const standard = await hash()
    expect(standard).toMatch(/^[a-f0-9]{64}$/)
    await activateButton(match)
    await expect(apply).toBeEnabled()
    const unmatched = await hash()
    expect(unmatched).not.toBe(standard)
    await activateButton(native)
    await expect(native).toHaveAttribute('aria-pressed', 'true')
    await expect(apply).toBeEnabled()
    const nativeHash = await hash()
    expect(nativeHash).not.toBe(unmatched)
    await activateButton(native)
    await expect(native).toHaveAttribute('aria-pressed', 'false')
    await expect(canvas).toHaveAttribute('data-frame-sha256', unmatched!)
    await activateButton(match)
    await expect(canvas).toHaveAttribute('data-frame-sha256', standard!)
    await activateButton(native)
    await expect(canvas).toHaveAttribute('data-frame-sha256', nativeHash!)
    await activateButton(native)
    await expect(match).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas).toHaveAttribute('data-frame-sha256', standard!)
    const turns = async () =>
      (await readFile(join(userDataDir, 'agent', 'retouch-codex-calls.txt'), 'utf8'))
        .split('\n')
        .filter((line) => line === 'turn/start').length
    expect(await turns()).toBe(1)
    if (process.platform === 'linux') {
      await activateButton(page.getByRole('button', { name: 'Refine texture' }))
      const refined = page.getByRole('button', { name: 'Refined', exact: true })
      await expect(refined).toHaveAttribute('aria-pressed', 'true', { timeout: 60000 })
      await expect(apply).toBeEnabled()
      const textureHash = await hash()
      expect(textureHash).not.toBe(standard)
      await activateButton(native)
      await expect(canvas).toHaveAttribute('data-frame-sha256', nativeHash!)
      await activateButton(native)
      await expect(refined).toHaveAttribute('aria-pressed', 'true')
      await expect(canvas).toHaveAttribute('data-frame-sha256', textureHash!)
      await activateButton(page.getByRole('button', { name: 'Discard refinement' }))
      await expect(canvas).toHaveAttribute('data-frame-sha256', standard!)
      expect(await turns()).toBe(2)
    }
    expect(await page.evaluate((id) => window.irodori.getEdits(id), photo.id)).toEqual(state)
    await activateButton(apply)
    await expect(page.getByRole('list', { name: 'Saved repairs' })).toBeVisible()
    const saved = await page.evaluate((id) => window.irodori.getEdits(id), photo.id)
    expect(saved.revision).toBe(state.revision + 1)
    const [repair] = saved.settings.retouch!
    expect(repair.colorMatch?.version).toBe('retouch-sdr-seam-v1')
    const undone = await page.evaluate((s) => window.irodori.undoEdit(s.photoId, s.revision), saved)
    expect(undone.settings.retouch ?? []).toHaveLength(0)
    const redone = await page.evaluate(
      (s) => window.irodori.redoEdit(s.photoId, s.revision),
      undone,
    )
    expect(redone.settings.retouch).toEqual([repair])
    const folder = join(userDataDir, 'export')
    await mkdir(folder)
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, folder)
    const job = await page.evaluate(async (id) => {
      const dest = await window.irodori.chooseExportDestination()
      const prep = await window.irodori.prepareExport([id])
      return window.irodori.startExport({
        preparationId: prep.id,
        destinationId: dest!.id,
        action: 'high',
      })
    }, photo.id)
    expect((await completedTask(page, job)).status).toBe('completed')
    const { files, manifest } = acceptedExport(userDataDir, job)
    expect(manifest.sources[0].processing.retouch![0].colorMatch).toEqual(repair.colorMatch)
    const output = await sharp(join(folder, files[0].outputName!))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(output.info).toMatchObject({ width, height, channels: 3 })
    // The provider altered this dark channel by over 25 code values. Its original
    // level in the interior is an independent check on the frozen JPEG pixels.
    let total = 0
    for (let y = 165; y < 215; y++)
      for (let x = 141; x < 361; x++) {
        const i = 3 * (y * width + x) + 2
        total += Math.abs(output.data[i] - raw[i])
      }
    expect(total / (50 * 220)).toBeLessThan(3)
    ;({ page } = await irodori.restart(true))
    const reopened = await page.evaluate(
      async ({ s, r }) => {
        await window.irodori.setRetouchPhoto(s.photoId)
        const empty = { strokes: [], featherPx: 0 }
        const draft = await window.irodori.prepareRetouch({
          photoId: s.photoId,
          expectedRevision: s.revision,
          repairId: r.id,
          mode: r.mode,
          prompt: r.prompt,
          target: empty,
          protect: empty,
        })
        return (await window.irodori.previewRetouch(draft.id, crypto.randomUUID())).sha256
      },
      { s: redone, r: repair },
    )
    expect(reopened).toBe(standard)
    expect(await turns()).toBe(process.platform === 'linux' ? 2 : 1)
  })
})

test.describe('insufficient color evidence', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        await installRetouchTestProvider(dir)
      },
    },
  })
  test('one current message explains the refusal and the reviewed fill remains available', async ({
    irodori: { app, page, userDataDir },
  }) => {
    const { panel, apply, match, native, canvas } = await review(app, page, userDataDir)
    const previous = await canvas.getAttribute('data-frame-sha256')
    const automatic = panel.getByText(
      'No reliable color correction was found in the surrounding pixels.',
      { exact: true },
    )
    await expect(automatic).toBeVisible()
    await activateButton(native)
    await expect(panel.getByRole('alert')).toContainText('previous preview is still active')
    await expect(automatic).toHaveCount(0)
    await activateButton(match)
    await expect(panel.getByRole('alert')).toHaveCount(1)
    await expect(automatic).toBeVisible()
    await expect(canvas).toHaveAttribute('data-frame-sha256', previous!)
    await expect(apply).toBeEnabled()
  })
})
