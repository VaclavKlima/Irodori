import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { test, expect } from './electron.fixture'
import { foregroundTest } from './foreground'
import { captureWindow } from './window-capture.helpers'
import { activateButton } from './button.helpers'
import { importPhotos } from './import.helpers'
import { installRetouchTestProvider } from './retouch-provider.helpers'
import {
  acceptedExport,
  completedTask,
  managedOriginalHashes,
} from './professional-editing-acceptance.helpers'

test.skip(
  process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    process.env.IRODORI_RETOUCH_LINUX !== '1',
  'Requires the Bazzite Retouch development opt-in.',
)
test.use({
  profileSetup: {
    run: async (dir) => {
      await installRetouchTestProvider(dir)
    },
  },
})

test(
  'reviews three native variants and preserves the selected texture through history, frozen export and cold reopen',
  foregroundTest(
    'Wayland must present the native Editor canvas to compare frames and capture the 1100 × 700 window.',
  ),
  async ({ irodori }, info) => {
    test.setTimeout(150000)
    let { page } = irodori
    await importPhotos(irodori.app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
    const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
    const originalHashes = await managedOriginalHashes(irodori.userDataDir, [photo])
    const native = await irodori.app.browserWindow(page)
    await native.evaluate((w) => {
      w.unmaximize()
      w.setContentSize(1100, 700)
    })
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1100, 700])
    await activateButton(page.getByTestId('console-toggle'))
    await expect(page.getByTestId('console-panel')).toBeVisible()
    const state = () => page.evaluate((id) => window.irodori.getEdits(id), photo.id)
    const before = await state()
    const panel = page.getByRole('tabpanel', { name: 'Retouch' })
    await activateButton(page.getByRole('tab', { name: 'Retouch' }))
    await panel.getByRole('checkbox', { name: 'Enable Retouch prototype' }).press('Space')
    // The existing Console handoff only starts the manual Editor draft. All remaining work uses its controls.
    await irodori.app.evaluate(
      ({ BrowserWindow }, proposal) => {
        BrowserWindow.getAllWindows()[0].webContents.send('retouch:proposal', proposal)
      },
      {
        photoId: photo.id,
        expectedRevision: before.revision,
        mode: 'remove',
        prompt: 'Remove the marked area.',
        target: {
          source: { kind: 'rectangle', x: 0.45, y: 0.43, width: 0.08, height: 0.09 },
          strokes: [],
          featherPx: 3,
        },
      },
    )
    await activateButton(panel.getByRole('button', { name: 'Review inputs' }))
    await activateButton(panel.getByRole('button', { name: 'Generate with Codex' }))
    const apply = panel.getByRole('button', { name: 'Apply', exact: true })
    await expect(apply)
      .toBeEnabled({ timeout: 60000 })
      .catch(async (error) => {
        throw new Error((await panel.innerText()).slice(-1100), { cause: error })
      })
    const comparison = page.getByRole('group', { name: 'Repair comparison' })
    const refined = comparison.getByRole('button', { name: 'Refined', exact: true })
    await expect(refined).toBeDisabled()
    const viewport = page.getByTestId('preview-viewport')
    const view = page.getByTestId('main-preview')
    await view.press('1')
    await view.press('ArrowLeft')
    const pan = await viewport.getAttribute('data-pan-x')
    const refine = panel.getByRole('button', { name: 'Refine texture', exact: true })
    await activateButton(refine)
    await expect(refined).toHaveAttribute('aria-pressed', 'true', { timeout: 60000 })
    await expect(apply).toBeEnabled()
    await activateButton(comparison.getByRole('button', { name: 'Original', exact: true }))
    await expect(apply).toBeDisabled()
    await expect(comparison.getByRole('button', { name: 'Original', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await activateButton(comparison.getByRole('button', { name: 'Current fill' }))
    await expect(apply).toBeEnabled()
    await expect(viewport).toHaveAttribute('data-pan-x', pan!)
    await activateButton(panel.getByRole('button', { name: 'Discard refinement' }))
    await expect(refined).toBeDisabled()
    await expect(apply).toBeEnabled()
    expect(await state()).toEqual(before)
    await activateButton(refine)
    await expect(refined).toHaveAttribute('aria-pressed', 'true', { timeout: 60000 })
    await expect(apply).toBeEnabled()
    await expect(viewport).toHaveAttribute('data-scale', '1')
    await expect(viewport).toHaveAttribute('data-pan-x', pan!)
    const bounds = await comparison.boundingBox()
    const toolbar = await page.getByTestId('preview-filename').locator('../..').boundingBox()
    expect(bounds!.y).toBeGreaterThanOrEqual(toolbar!.y + toolbar!.height)
    const canvas = page.getByTestId('retouch-candidate')
    const reviewedHash = await canvas.getAttribute('data-frame-sha256')
    const patch = await canvas.evaluate((node: HTMLCanvasElement) => {
      const view = node.closest<HTMLElement>('[data-pan-x]')!.dataset
      const width = Number(view.imageWidth),
        height = Number(view.imageHeight)
      const left = Math.round(width * 0.49),
        top = Math.round(height * 0.475)
      const scale = Number(view.scale),
        ratio = window.devicePixelRatio
      const x = node.width / 2 + (Number(view.panX) + (left - width / 2) * scale) * ratio
      const y = node.height / 2 + (Number(view.panY) + (top - height / 2) * scale) * ratio
      const edge = Math.round(8 * scale * ratio)
      const data = node
        .getContext('2d')!
        .getImageData(Math.round(x), Math.round(y), edge, edge).data
      const mean = [0, 0, 0]
      for (let i = 0; i < data.length; i += 4)
        for (let c = 0; c < 3; c++) mean[c] += data[i + c] / (edge * edge)
      return { left, top, width, height, mean }
    })
    const visible = await canvas.evaluate((node: HTMLCanvasElement) => {
      const { width, height } = node
      const pixels = node.getContext('2d')!.getImageData(0, 0, width, height).data
      return {
        width,
        height,
        color: pixels.some((v, i) => i % 4 !== 3 && v > 40),
        opaque: pixels.some((v, i) => i % 4 === 3 && v === 255),
      }
    })
    expect(visible).toMatchObject({ color: true, opaque: true })
    expect(visible.width).toBeGreaterThan(200)
    expect(visible.height).toBeGreaterThan(150)
    const screenshot = info.outputPath('three-variants-1100x700.png')
    await captureWindow(irodori.app, page, screenshot)
    await info.attach('three-variants-1100x700', { path: screenshot, contentType: 'image/png' })
    await activateButton(apply)
    await expect(panel.getByRole('list', { name: 'Saved repairs' })).toBeVisible()
    const applied = await state(),
      repair = applied.settings.retouch![0]
    expect(applied.revision).toBe(before.revision + 1)
    const undone = await page.evaluate(
      (s) => window.irodori.undoEdit(s.photoId, s.revision),
      applied,
    )
    expect(undone.settings.retouch ?? []).toHaveLength(0)
    const redo = await page.evaluate((s) => window.irodori.redoEdit(s.photoId, s.revision), undone)
    expect(redo.settings.retouch).toEqual([repair])
    const folder = join(irodori.userDataDir, 'output')
    await mkdir(folder)
    await irodori.app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, folder)
    const job = await page.evaluate(async (id) => {
      const destination = await window.irodori.chooseExportDestination(),
        freeze = await window.irodori.prepareExport([id])
      return window.irodori.startExport({
        preparationId: freeze.id,
        destinationId: destination!.id,
        action: 'high',
      })
    }, photo.id)
    const hide = await page.evaluate(
      (s) =>
        window.irodori.updateRetouch({
          photoId: s.photoId,
          expectedRevision: s.revision,
          repairId: s.settings.retouch![0].id,
          enabled: false,
        }),
      redo,
    )
    expect((await completedTask(page, job)).status).toBe('completed')
    const frozen = acceptedExport(irodori.userDataDir, job)
    expect(frozen.files[0].status).toBe('exported')
    expect(frozen.manifest.pipeline.textureRetouch).toBe('linear-srgb-retouch-texture-v1')
    const jpeg = join(folder, frozen.files[0].outputName!)
    expect(await sharp(jpeg).metadata()).toMatchObject({
      format: 'jpeg',
      width: patch.width,
      height: patch.height,
    })
    const pixels = await sharp(jpeg)
      .extract({ left: patch.left, top: patch.top, width: 8, height: 8 })
      .removeAlpha()
      .raw()
      .toBuffer()
    for (let c = 0; c < 3; c++) {
      let mean = 0
      for (let i = c; i < pixels.length; i += 3) mean += pixels[i] / 64
      expect(Math.abs(mean - patch.mean[c])).toBeLessThanOrEqual(5)
    }
    const texture = frozen.manifest.sources[0].processing.retouch![0].texture!
    expect(texture.sha256).toBe(repair.textureSha256)
    expect(texture.recipe).toMatchObject({ version: 1, donor: [0, 0, 16, 16] })
    expect(
      createHash('sha256')
        .update(await readFile(texture.path))
        .digest('hex'),
    ).toBe(texture.sha256)
    const restored = await page.evaluate(
      (s) => window.irodori.undoEdit(s.photoId, s.revision),
      hide,
    )
    const open = async () => {
      await page.evaluate((id) => window.irodori.setRetouchPhoto(id), photo.id)
      const draft = await page.evaluate(
        ({ s, r }) =>
          window.irodori.prepareRetouch({
            photoId: s.photoId,
            expectedRevision: s.revision,
            repairId: r.id,
            mode: r.mode,
            prompt: r.prompt,
            target: { strokes: [], featherPx: r.targetFeatherPx },
            protect: { strokes: [], featherPx: r.protectFeatherPx },
          }),
        { s: restored, r: repair },
      )
      return page.evaluate(({ id, token }) => window.irodori.previewRetouch(id, token, 'fill'), {
        id: draft.id,
        token: randomUUID(),
      })
    }
    const warm = await open()
    expect(warm.sha256).toBe(reviewedHash)
    await rm(join(irodori.userDataDir, 'folder-library-v1', 'cache', 'retouch-render'), {
      recursive: true,
      force: true,
    })
    ;({ page } = await irodori.restart(true))
    expect((await open()).sha256).toBe(warm.sha256)
    expect(await managedOriginalHashes(irodori.userDataDir, [photo])).toEqual(originalHashes)
  },
)

test('stale texture work and reference previews cannot apply to another revision or photo', async ({
  irodori: { app, page },
}) => {
  test.setTimeout(90000)
  await importPhotos(
    app,
    page,
    ['tests/fixtures/photos/alpine-lake.jpg', 'tests/fixtures/photos/mountain-ridge.jpg'],
    false,
    'keyboard',
  )
  const [photo, other] = (await page.evaluate(() => window.irodori.listPhotos())).photos
  const state = await page.evaluate(async (id) => {
    const s = await window.irodori.getEdits(id)
    await window.irodori.setRetouchPhoto(id)
    await window.irodori.setRetouchEnabled(true)
    return window.irodori.updateEdits(id, { exposureEv: -0.5 }, s.revision)
  }, photo.id)
  const request = {
    photoId: photo.id,
    expectedRevision: state.revision,
    mode: 'remove' as const,
    prompt: '',
    target: {
      source: { kind: 'rectangle' as const, x: 0.36, y: 0.4, width: 0.11, height: 0.12 },
      strokes: [],
      featherPx: 4,
    },
    protect: { strokes: [], featherPx: 0 },
  }
  let draft = await page.evaluate((r) => window.irodori.prepareRetouch(r), request)
  expect(await page.evaluate((id) => window.irodori.generateRetouch(id), draft.id)).toMatchObject({
    phase: 'ready',
  })
  const preview = (variant: 'original' | 'fill' | 'refined') =>
    page.evaluate(({ id, variant, token }) => window.irodori.previewRetouch(id, token, variant), {
      id: draft.id,
      variant,
      token: randomUUID(),
    })
  const apply = (token: string) =>
    page.evaluate(({ id, token }) => window.irodori.applyRetouch(id, token), {
      id: draft.id,
      token,
    })
  const original = await preview('original')
  await expect(apply(original.requestId)).rejects.toThrow('matching')
  const fill = await preview('fill')
  expect(fill.sha256).not.toBe(original.sha256)
  await page.evaluate((id) => window.irodori.refineRetouchTexture(id), draft.id)
  const refined = await preview('refined')
  expect(refined.sha256).not.toBe(fill.sha256)
  await expect(apply(fill.requestId)).rejects.toThrow('matching')
  await page.evaluate((id) => window.irodori.discardRetouchTexture(id), draft.id)
  await expect(apply(refined.requestId)).rejects.toThrow('matching')
  await expect(preview('refined')).rejects.toThrow('unavailable')
  expect((await preview('fill')).sha256).toBe(fill.sha256)
  const navigation = await page.evaluate(
    async ({ id, other }) => {
      const work = window.irodori.refineRetouchTexture(id).then(
        () => false,
        () => true,
      )
      await window.irodori.setRetouchPhoto(other)
      return work
    },
    { id: draft.id, other: other.id },
  )
  expect(navigation).toBe(true)
  await expect(apply(refined.requestId)).rejects.toThrow()
  expect(await page.evaluate((id) => window.irodori.getEdits(id), photo.id)).toEqual(state)

  await page.evaluate((id) => window.irodori.setRetouchPhoto(id), photo.id)
  draft = await page.evaluate((r) => window.irodori.prepareRetouch(r), request)
  await page.evaluate((id) => window.irodori.generateRetouch(id), draft.id)
  await page.evaluate((id) => window.irodori.refineRetouchTexture(id), draft.id)
  expect((await preview('refined')).sha256).toBe(refined.sha256)
  const selected = await preview('fill')
  expect(selected.sha256).toBe(fill.sha256)
  const saved = await apply(selected.requestId)
  const repair = saved.settings.retouch![0]
  expect(repair.textureSha256).toBeUndefined()
  draft = await page.evaluate(
    ({ saved, repair }) =>
      window.irodori.prepareRetouch({
        photoId: saved.photoId,
        expectedRevision: saved.revision,
        repairId: repair.id,
        mode: repair.mode,
        prompt: repair.prompt,
        target: { strokes: [], featherPx: repair.targetFeatherPx },
        protect: { strokes: [], featherPx: repair.protectFeatherPx },
      }),
    { saved, repair },
  )
  const stale = await preview('fill')
  const changed = await page.evaluate(
    (s) => window.irodori.updateEdits(s.photoId, { exposureEv: 0.2 }, s.revision),
    saved,
  )
  await expect(apply(stale.requestId)).rejects.toThrow()
  expect(await page.evaluate((id) => window.irodori.getEdits(id), photo.id)).toEqual(changed)
})
