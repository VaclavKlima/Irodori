import { registeredFixtureSource } from './folder-storage.helpers'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { test, expect } from './electron.fixture'
import type { ElectronApplication, Page } from '@playwright/test'
import { setEditorContentSize } from './editor-window-size.helpers'
import { activateButton } from './button.helpers'
import { importPhotos } from './import.helpers'
import { acceptedExport, completedTask } from './professional-editing-acceptance.helpers'
import { identityCrop } from '../src/shared/crop'
import { initialSettings, type EditHistory } from '../src/shared/edits'
import { noLensSettings } from '../src/shared/lens'
import { neutralMaskColor, neutralMaskEdge, neutralMaskLight } from '../src/shared/masks'
import {
  inspectPortableFolder,
  newPortablePhotoId,
  openPortableFolder,
} from '../src/main/portable-folder'
import { defaultExportOptions, type ExportPreparation } from '../src/shared/export'

function gpuBudget(page: Page, vramMiB: number | null) {
  return page.evaluate(
    (vramMiB) => window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB }),
    vramMiB,
  )
}

async function openOversizedFolder(app: ElectronApplication, page: Page, scale: number) {
  const directory = test.info().outputPath('previous-build'),
    filename = 'masked.jpg'
  await mkdir(directory, { recursive: true })
  const source = join(directory, filename)
  await sharp({ create: { width: 3440, height: 1440, channels: 3, background: '#70859a' } })
    .jpeg()
    .toFile(source)
  const original = await readFile(source)
  const native = initialSettings(noLensSettings)
  native.crop = { ...identityCrop, width: 0.82, centerX: 0.59 }
  native.maskStack = [
    {
      id: randomUUID(),
      name: 'Surface',
      enabled: true,
      inverted: true,
      head: null,
      edge: neutralMaskEdge,
      light: neutralMaskLight,
      color: neutralMaskColor,
      texture: -60,
    },
  ]
  const oversized = { ...native, upscaling: { ...native.upscaling, scale } }
  const photoId = newPortablePhotoId()
  const history: EditHistory = {
    photoId,
    settings: oversized,
    revision: 1,
    cursor: 1,
    canUndo: true,
    canRedo: false,
    snapshots: [native, oversized].map((settings) => ({
      settings,
      createdAt: new Date().toISOString(),
    })),
  }
  // A structurally valid saved scale can exceed the current device or working-grid limits.
  inspectPortableFolder(directory, true)
  const { db } = openPortableFolder(directory, true)
  try {
    db.prepare(
      'INSERT INTO photos (id, filename, source_hash, generation, revision_token) VALUES (?,?,?,?,?)',
    ).run(
      photoId,
      filename,
      createHash('sha256').update(original).digest('hex'),
      2,
      newPortablePhotoId(),
    )
    db.prepare('INSERT INTO edits (id, data) VALUES (?,?)').run(photoId, JSON.stringify(history))
  } finally {
    db.close()
  }
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
  }, directory)
  await activateButton(
    page.getByTestId('empty-library').getByRole('button', { name: 'Open Folder' }),
  )
  return { source, original, native }
}

test('Undo recovers a previously saved oversized JPEG on opening its folder', async ({
  irodori: { app, page },
}) => {
  test.setTimeout(90000)
  await gpuBudget(page, 512)
  const { source, original, native } = await openOversizedFolder(app, page, 2)
  const failure = page.getByTestId('preview-viewport').getByRole('alert')
  await expect(failure).toContainText(/5640 × 2880 preview with masked Texture.*512 MiB/, {
    timeout: 60000,
  })
  await activateButton(page.getByRole('tab', { name: 'Upscaling' }))
  const panel = page.getByRole('tabpanel', { name: 'Upscaling' })
  await expect(panel.getByLabel('Width (px)')).toHaveValue('5640')
  await activateButton(page.getByRole('button', { name: 'Undo', exact: true }))
  const canvas = page.getByTestId('main-preview')
  await expect(canvas).toHaveAttribute('data-prepared-mask-state', 'ready', { timeout: 60000 })
  await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-image-width', '2820')
  await expect(failure).toHaveCount(0)
  await expect(panel.getByLabel('Scale (×)')).toHaveValue('1')
  const recovered = await page.evaluate(async () => {
    const [photo] = (await window.irodori.listPhotos()).photos
    return window.irodori.getEditHistory(photo.id)
  })
  expect(recovered.settings).toEqual(native)
  expect(recovered.snapshots).toHaveLength(2)
  expect(recovered.canRedo).toBe(true)
  expect(await readFile(source)).toEqual(original)
})

test('a saved scale beyond the pixel cap leaves the panel available to reset', async ({
  irodori: { app, page },
}) => {
  const { native } = await openOversizedFolder(app, page, 4)
  await activateButton(page.getByRole('tab', { name: 'Upscaling' }))
  const panel = page.getByRole('tabpanel', { name: 'Upscaling' })
  await expect(panel.getByRole('alert')).toContainText('33,554,432-pixel')
  await expect(panel.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await activateButton(panel.getByRole('button', { name: 'Reset to 1×' }))
  await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-image-width', '2820')
  const history = await page.evaluate(async () => {
    const [photo] = (await window.irodori.listPhotos()).photos
    return window.irodori.getEditHistory(photo.id)
  })
  expect(history.settings).toEqual(native)
  expect(history.snapshots.map((s) => s.settings.upscaling.scale)).toEqual([1, 4, 1])
})

test('a cropped JPEG keeps its preview after an oversized masked Texture edit and can reset without crop dimensions', async ({
  irodori: { app, page },
}) => {
  test.setTimeout(120000)
  await gpuBudget(page, 512)
  const source = test.info().outputPath('masked-crop.jpg')
  await sharp({ create: { width: 3440, height: 1440, channels: 3, background: '#8c7953' } })
    .jpeg()
    .toFile(source)
  await importPhotos(app, page, [source], true, 'keyboard')
  const id = await page.evaluate(
    async (crop) => {
      const photo = (await window.irodori.listPhotos()).photos[0]
      const edited = await window.irodori.updateEdits(photo.id, { crop }, 0)
      const texture = crypto.randomUUID(),
        light = crypto.randomUUID()
      await window.irodori.mutateMasks(photo.id, edited.revision, {
        operations: [
          {
            kind: 'create',
            id: texture,
            name: 'Texture',
            gradient: { kind: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
          },
          { kind: 'update', id: texture, texture: -60 },
          {
            kind: 'create',
            id: light,
            name: 'Light',
            gradient: { kind: 'linear', start: { x: 0, y: 1 }, end: { x: 1, y: 0 } },
          },
          { kind: 'update', id: light, light: { exposureEv: 0.2 } },
        ],
      })
      return photo.id
    },
    { ...identityCrop, width: 0.82, centerX: 0.59 },
  )
  await activateButton(page.getByRole('tab', { name: 'Upscaling' }))
  const panel = page.getByRole('tabpanel', { name: 'Upscaling' })
  const scale = panel.getByLabel('Scale (×)')
  const canvas = page.getByTestId('main-preview')
  const viewport = page.getByTestId('preview-viewport')
  await expect(scale).toBeEnabled()
  await expect(canvas).toHaveAttribute('data-prepared-mask-state', 'ready', { timeout: 60000 })
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
  const before = await history()
  await scale.fill('2')
  await activateButton(panel.getByRole('button', { name: 'Apply' }))
  await expect(panel.getByRole('alert')).toContainText(
    /5640 × 2880 preview with masked Texture.*512 MiB/,
  )
  expect(await history()).toEqual(before)
  await expect(viewport).toHaveAttribute('data-image-width', '2820')
  await expect(viewport).toHaveAttribute('data-resolution', 'full')
  await expect(page.getByTestId('preview-gpu-error')).toHaveCount(0)
  await scale.fill('1.5')
  // The GPU worker also needs room for its ordered Texture pass while the old preview is live.
  await gpuBudget(page, 2048)
  // The next revision's dimensions read fails after the working-size edit succeeds.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('crop:context')
    ipcMain.handle('crop:context', () => ({ error: 'Crop dimensions unavailable for this check.' }))
  })
  await activateButton(panel.getByRole('button', { name: 'Apply' }))
  await expect(panel.getByRole('alert')).toContainText('Crop dimensions unavailable', {
    timeout: 60000,
  })
  await expect(viewport).toHaveAttribute('data-image-width', '4230', { timeout: 60000 })
  await expect(viewport).toHaveAttribute('data-image-height', '2160')
  await expect(canvas).toHaveAttribute('data-prepared-mask-state', 'ready', { timeout: 60000 })
  await expect(viewport).toHaveAttribute('data-resolution', 'full')
  await expect(page.getByTestId('preview-gpu-error')).toHaveCount(0)
  await activateButton(panel.getByRole('button', { name: 'Reset to 1×' }))
  await expect(viewport).toHaveAttribute('data-image-width', '2820', { timeout: 60000 })
  await expect(canvas).toHaveAttribute('data-prepared-mask-state', 'ready', { timeout: 60000 })
  const reset = await history()
  expect(
    reset.snapshots
      .slice(before.snapshots.length)
      .map((snapshot) => snapshot.settings.upscaling.scale),
  ).toEqual([1.5, 1])
  expect(reset.settings.maskStack).toEqual(before.settings.maskStack)
})

test('Retry honors the presenting GPU budget for a 4650 × 2494 masked JPEG', async ({
  irodori,
}) => {
  test.setTimeout(240000)
  let { page } = irodori
  const { app } = irodori,
    width = 3440,
    height = 1440
  const source = test.info().outputPath('surface.jpg'),
    pixels = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const level = ((x >> 2) ^ (y >> 2)) & 3,
        at = (y * width + x) * 3
      pixels[at] = 56 + level * 38
      pixels[at + 1] = 68 + level * 30
      pixels[at + 2] = 72 + level * 20
    }
  await sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 95 })
    .toFile(source)
  const original = createHash('sha256')
    .update(await readFile(source))
    .digest('hex')
  await gpuBudget(page, 512)
  await importPhotos(app, page, [source], true, 'keyboard')
  const id = await page.evaluate(
    async (crop) => {
      const [photo] = (await window.irodori.listPhotos()).photos
      const cropped = await window.irodori.updateEdits(photo.id, { crop }, 0)
      await window.irodori.mutateMasks(photo.id, cropped.revision, {
        operations: [-65, 6, 9].flatMap((texture, index) => {
          const id = crypto.randomUUID()
          return [
            {
              kind: 'create' as const,
              id,
              name: `Texture ${index + 1}`,
              gradient: {
                kind: 'radial' as const,
                center: { x: 0.5 + index * 0.004, y: 0.5 },
                radiusX: 0.02,
                radiusY: 0.04,
                rotation: 0,
                feather: 10,
              },
            },
            { kind: 'update' as const, id, texture },
          ]
        }),
      })
      return photo.id
    },
    { ...identityCrop, width: 2325 / width, height: 1247 / height },
  )
  const ready = async (w: number, h: number) => {
    const viewport = page.getByTestId('preview-viewport')
    await expect(viewport).toHaveAttribute('data-image-width', String(w), { timeout: 60000 })
    await expect(viewport).toHaveAttribute('data-image-height', String(h))
    await expect(page.getByTestId('main-preview')).toHaveAttribute(
      'data-prepared-mask-state',
      'ready',
      { timeout: 60000 },
    )
    await expect(page.getByTestId('preview-gpu-error')).toHaveCount(0)
  }
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
  await ready(2325, 1247)
  const before = await history()
  await activateButton(page.getByRole('tab', { name: 'Upscaling' }))
  const panel = page.getByRole('tabpanel', { name: 'Upscaling' })
  await panel.getByLabel('Scale (×)').fill('2')
  await activateButton(panel.getByRole('button', { name: 'Apply' }))
  await expect(panel.getByRole('alert')).toContainText(
    /4650 × 2494 preview with masked Texture.*remains of the 512 MiB/,
  )
  expect(await history()).toEqual(before)
  await ready(2325, 1247)
  const automatic = (await gpuBudget(page, null)).policy
  const canvas = page.getByTestId('main-preview')
  test.info().annotations.push(
    { type: 'raster-automatic-budget', description: JSON.stringify(automatic) },
    {
      type: 'gpu-adapter',
      description: await canvas.evaluate((element) => {
        const gl = (element as HTMLCanvasElement).getContext('webgl2')!
        const debug = gl.getExtension('WEBGL_debug_renderer_info')
        return String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
      }),
    },
  )
  let mode = 'automatic'
  if (automatic.vram.effectiveBytes <= 512 * 1024 ** 2) {
    // On the 512 MiB integrated GPU, even an explicit 2 GiB request must not
    // borrow capacity from the discrete GPU. The prior 1× edit stays usable.
    const refusedRetry = async (effectiveBytes: number) => {
      await activateButton(panel.getByRole('button', { name: 'Retry' }))
      await expect(panel.getByRole('alert')).toContainText(
        `of the ${effectiveBytes / 1024 ** 2} MiB GPU memory budget`,
      )
      expect(await history()).toEqual(before)
      await ready(2325, 1247)
    }
    await refusedRetry(automatic.vram.effectiveBytes)
    const custom = (await gpuBudget(page, 2048)).policy.vram
    if (custom.effectiveBytes <= 512 * 1024 ** 2) {
      expect(custom.capacityClamped).toBe(true)
      await refusedRetry(custom.effectiveBytes)
      test.info().annotations.push({
        type: 'raster-device-result',
        description:
          'Insufficient capacity; verified refusal and recovery, not an enlarged output.',
      })
      return
    }
    mode = 'custom'
  }
  await activateButton(panel.getByRole('button', { name: 'Retry' }))
  await ready(4650, 2494)
  const upscaled = await history()
  expect(upscaled.settings).toEqual({
    ...before.settings,
    upscaling: { ...before.settings.upscaling, scale: 2 },
  })
  expect(upscaled.snapshots).toHaveLength(before.snapshots.length + 1)
  const applied = JSON.parse((await canvas.getAttribute('data-resource-policy'))!)
  expect(applied.vram.mode).toBe(mode)
  expect(applied.vram.effectiveBytes).toBeGreaterThan(512 * 1024 ** 2)
  await page.getByRole('combobox', { name: 'Preview zoom' }).selectOption('1')
  await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-scale', '1')
  await expect
    .poll(async () => JSON.parse((await canvas.getAttribute('data-presented-view')) ?? '{}').scale)
    .toBe(1)
  const samples = () =>
    canvas.evaluate((element) => {
      const gl = (element as HTMLCanvasElement).getContext('webgl2')!
      const view = JSON.parse(element.dataset.presentedView!) as {
        x: number
        y: number
        scale: number
      }
      const { width, height } = element.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      return [0, -235].map((offset) => {
        const bytes = new Uint8Array(16 * 16 * 4)
        gl.readPixels(
          Math.floor((width / 2 + view.x + offset * view.scale) * dpr),
          Math.floor((height / 2 - view.y) * dpr),
          16,
          16,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          bytes,
        )
        return [...bytes]
      })
    })
  const after = await samples()
  await canvas.press('\\')
  await expect(canvas).toHaveAttribute('data-comparison', 'before')
  await expect(canvas).toHaveAttribute('data-comparison-loading', 'false')
  const neutral = await samples()
  expect(after[0]).not.toEqual(neutral[0]) // Texture changes the chart inside the radial masks.
  expect(
    Buffer.from(after[1]).equals(Buffer.from(neutral[1])),
    'native pixels outside the radial masks',
  ).toBe(true)
  await canvas.press('\\')
  await activateButton(page.getByRole('button', { name: 'Undo', exact: true }))
  await ready(2325, 1247)
  await gpuBudget(page, 2048)
  await activateButton(page.getByRole('button', { name: 'Redo', exact: true }))
  await ready(4650, 2494)
  expect(JSON.parse((await canvas.getAttribute('data-resource-policy'))!).vram).toMatchObject({
    mode: 'custom',
    requestedMiB: 2048,
  })
  const destination = join(irodori.userDataDir, 'exports')
  await mkdir(destination)
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, destination)
  const job = await page.evaluate(async (id) => {
    const grant = await window.irodori.chooseExportDestination(),
      prep = await window.irodori.prepareExport([id])
    return window.irodori.startExport({
      preparationId: prep.id,
      destinationId: grant!.id,
      action: 'high',
    })
  }, id)
  expect(await completedTask(page, job)).toMatchObject({
    status: 'completed',
    export: { exported: 1, failed: 0 },
  })
  const { files } = acceptedExport(irodori.userDataDir, job)
  expect(await sharp(join(destination, files[0].outputName!)).metadata()).toMatchObject({
    width: 4650,
    height: 2494,
  })
  ;({ page } = await irodori.restart())
  await ready(4650, 2494)
  expect((await history()).settings).toEqual(upscaled.settings)
  for (const path of [
    source,
    registeredFixtureSource(join(irodori.userDataDir, 'folder-library-v1'), id),
  ])
    expect(
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
    ).toBe(original)
})

test('Editor working size is keyboard-accessible and shared with Custom maxima, quick presets and MCP through restart', async ({
  irodori,
}) => {
  test.setTimeout(60000)
  const { app } = irodori
  let { page } = irodori
  const source = test.info().outputPath('portrait.png'),
    original = await sharp({
      create: { width: 17, height: 11, channels: 3, background: { r: 80, g: 120, b: 160 } },
    })
      .withMetadata({ orientation: 6 })
      .png()
      .toBuffer()
  await sharp(original).withMetadata({ orientation: 6 }).toFile(source)
  const originalBytes = await readFile(source)
  await importPhotos(app, page, [source], true, 'keyboard')
  const id = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id,
    context = await page.evaluate((id) => window.irodori.getCropContext(id, 0), id)
  expect(context.source).toEqual({ width: 11, height: 17 })
  await page.evaluate(({ id, crop }) => window.irodori.updateEdits(id, { crop }, 0), {
    id,
    crop: { ...identityCrop, width: 9 / 11, height: 15 / 17 },
  })
  const destination = join(irodori.userDataDir, 'exports')
  await mkdir(destination)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, destination)
  await setEditorContentSize(app, page, 1100, 700)
  await activateButton(page.getByTestId('console-toggle'))
  const rail = page.getByRole('tablist', { name: 'Editing groups' })
  const geometryTab = rail.getByRole('tab', { name: 'Geometry' })
  await geometryTab.focus()
  await geometryTab.press('ArrowDown')
  const upscale = page.getByRole('tabpanel', { name: 'Upscaling' })
  const widthInput = upscale.getByLabel('Width (px)')
  await expect(widthInput).toBeEnabled()
  await widthInput.fill('18')
  await expect(upscale.getByLabel('Height (px)')).toHaveValue('30')
  await expect(upscale.getByLabel('Scale (×)')).toHaveValue('2')
  await widthInput.press('Enter')
  await expect
    .poll(() =>
      page.evaluate(async (id) => (await window.irodori.getEdits(id)).settings.upscaling.scale, id),
    )
    .toBe(2)
  await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-image-width', '18')
  const viewport = page.getByTestId('preview-viewport')
  const canvas = page.getByTestId('main-preview')
  await page.getByRole('combobox', { name: 'Preview zoom' }).selectOption('1')
  await expect(viewport).toHaveAttribute('data-scale', '1')
  await expect(viewport).toHaveAttribute('data-image-height', '30')
  await expect(canvas).toHaveAttribute('data-editing', 'ready')
  const compare = page.getByRole('button', { name: 'Split', exact: true })
  await activateButton(compare)
  await expect(compare).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas).toHaveAttribute('data-comparison', 'split')
  await expect(canvas).toHaveAttribute('data-comparison-loading', 'false')
  await expect(viewport).toHaveAttribute('data-image-width', '18')
  await activateButton(page.getByRole('button', { name: 'After', exact: true }))
  await expect(canvas).toHaveAttribute('data-comparison', 'after')
  const tab = rail.getByRole('tab', { name: 'Upscaling' })
  expect(await tab.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  const before = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
  async function custom() {
    await activateButton(page.getByRole('button', { name: 'Export photo', exact: true }))
    await activateButton(page.getByRole('button', { name: /Custom…/ }))
    return page.getByRole('dialog', { name: 'Custom JPEG export' })
  }
  let dialog = await custom()
  await dialog.getByRole('combobox', { name: 'Size', exact: true }).selectOption('longest')
  await dialog.getByLabel('Maximum longest edge (px)').fill('30')
  await expect(dialog.getByRole('checkbox', { name: 'Allow enlargement' })).toHaveCount(0)
  await dialog.getByRole('combobox', { name: 'Size', exact: true }).selectOption('fit')
  await dialog.getByLabel('Width (px)', { exact: true }).fill('20')
  await dialog.getByLabel('Height (px)', { exact: true }).fill('30')
  await activateButton(dialog.getByRole('button', { name: 'Cancel', exact: true }))
  expect((await page.evaluate(() => window.irodori.getExportPreferences())).lastCustom).toBeNull()
  dialog = await custom()
  await expect(dialog.getByRole('combobox', { name: 'Size', exact: true })).toHaveValue('original')
  await expect(dialog.getByRole('checkbox', { name: 'Allow enlargement' })).toHaveCount(0)
  await dialog.getByRole('combobox', { name: 'Size', exact: true }).selectOption('longest')
  await dialog.getByLabel('Maximum longest edge (px)').fill('30')
  await dialog.getByLabel('Optional suffix', { exact: true }).fill('-enlarged')
  await dialog.getByRole('combobox', { name: 'Metadata', exact: true }).selectOption('none')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await activateButton(dialog.getByRole('button', { name: 'Export', exact: true }))
  await expect(dialog).toHaveCount(0)
  async function finished() {
    await expect
      .poll(() => page.evaluate(() => window.irodori.listTasks()))
      .toEqual(
        expect.arrayContaining([expect.objectContaining({ kind: 'export', status: 'completed' })]),
      )
    const tasks = await page.evaluate(() => window.irodori.listTasks())
    expect(
      tasks.filter((task) => task.kind === 'export').every((task) => task.status === 'completed'),
    ).toBe(true)
  }
  await finished()
  const preferences = await page.evaluate(() => window.irodori.getExportPreferences())
  expect(preferences.lastCustom!.size).toEqual({
    mode: 'longest',
    edge: 30,
    method: 'lanczos3',
  })
  expect(await sharp(join(destination, 'portrait-enlarged.jpg')).metadata()).toMatchObject({
    width: 18,
    height: 30,
  })
  ;({ page } = await irodori.restart())
  expect(await page.evaluate(() => window.irodori.getExportPreferences())).toEqual(preferences)
  const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve('scripts/editor-mcp.mjs')],
      env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: irodori.userDataDir },
    }),
    client = new Client({ name: 'enlargement-test', version: '1' })
  try {
    await client.connect(transport)
    const context = await client.callTool({
      name: 'irodori_get_preview_context',
      arguments: { photoId: id, expectedRevision: before.revision },
    })
    expect(context.isError, JSON.stringify(context.content)).not.toBe(true)
    expect(context.structuredContent).toMatchObject({ width: 18, height: 30 })
    const preview = await client.callTool({
      name: 'irodori_get_photo_preview',
      arguments: {
        photoId: id,
        expectedRevision: before.revision,
        inspection: {
          region: {
            units: 'pixels',
            gridIdentity: (context.structuredContent as { gridIdentity: string }).gridIdentity,
            x: 11,
            y: 17,
            width: 4,
            height: 5,
          },
          resolutionPercent: 100,
          comparison: 'pair',
          encoding: { format: 'png' },
        },
      },
    })
    expect(preview.isError, JSON.stringify(preview.content).slice(0, 600)).not.toBe(true)
    const members = (
      preview.structuredContent as {
        members: { nativeGrid: { width: number; height: number }; width: number; height: number }[]
      }
    ).members
    expect(members).toHaveLength(2)
    for (const member of members)
      expect(member).toMatchObject({ nativeGrid: { width: 18, height: 30 }, width: 4, height: 5 })
    const caps = await client.callTool({ name: 'irodori_get_export_capabilities', arguments: {} })
    expect(caps.isError).not.toBe(true)
    expect(caps.structuredContent).toMatchObject({
      resize: { methods: ['lanczos3'], sizing: 'maximum-within-working-size' },
    })
    for (const action of ['last-custom', 'custom', 'high'] as const) {
      const prepared = await client.callTool({
        name: 'irodori_prepare_export',
        arguments: { ids: [id] },
      })
      expect(prepared.isError).not.toBe(true)
      const result = await client.callTool({
        name: 'irodori_start_export',
        arguments: {
          exportRequest: {
            preparationId: (prepared.structuredContent as unknown as ExportPreparation).id,
            destinationId: preferences.destination!.id,
            action,
            ...(action === 'custom'
              ? {
                  options: {
                    ...defaultExportOptions,
                    metadata: 'none',
                    size: { mode: 'longest', edge: 30 },
                    names: { mode: 'original', suffix: '-legacy' },
                  },
                }
              : {}),
          },
        },
      })
      expect(result.isError).not.toBe(true)
      const taskId = (result.structuredContent as { taskId: string }).taskId
      await expect
        .poll(() =>
          page.evaluate(
            async (id) => (await window.irodori.listTasks()).find((task) => task.id === id)?.status,
            taskId,
          ),
        )
        .toBe('completed')
    }
    expect(await sharp(join(destination, 'portrait-enlarged (2).jpg')).metadata()).toMatchObject({
      width: 18,
      height: 30,
    })
    for (const name of ['portrait-legacy.jpg', 'portrait.jpg'])
      expect(await sharp(join(destination, name)).metadata()).toMatchObject({
        width: 18,
        height: 30,
      })
    expect(
      (await page.evaluate(() => window.irodori.getExportPreferences())).lastCustom!.size,
    ).toEqual({ mode: 'longest', edge: 30 })
    dialog = await custom()
    await expect(dialog.getByRole('checkbox', { name: 'Allow enlargement' })).toHaveCount(0)
    await activateButton(dialog.getByRole('button', { name: 'Cancel', exact: true }))
    expect(await page.evaluate((id) => window.irodori.getEditHistory(id), id)).toEqual(before)
    expect(await readFile(source)).toEqual(originalBytes)
    expect(
      await readFile(registeredFixtureSource(join(irodori.userDataDir, 'folder-library-v1'), id)),
    ).toEqual(originalBytes)
  } finally {
    await client.close()
    await transport.close()
  }
})
