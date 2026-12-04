import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'
import sharp from 'sharp'
import { agentTools } from '../src/main/agent/policy'
import type { DepthDraft, DepthAction, DepthTarget, DepthView } from '../src/shared/depth-blur'
import { expect, test } from './electron.fixture'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { agentCliFixture, runAgentHook } from './agent-cli.helpers'
import { importPhotos } from './import.helpers'
import { activateButton } from './button.helpers'
import { acceptedExport, completedTask } from './professional-editing-acceptance.helpers'
import {
  depthPresentationInfo,
  depthWindowReference,
  observeDepthPixels,
  observeDepthRequests,
  observeDepthWindow,
} from './depth-blur-feedback.helpers'
import { hdrJpegFixture } from './hdr-jpeg.helpers'
import { foregroundTest } from './foreground'

test.use({
  profileSetup: {
    run: async (dir) => {
      await mkdir(join(dir, 'agent'), { recursive: true })
      const executable = await agentCliFixture(dir, '0.170.0')
      await writeFile(
        join(dir, 'agent', 'conversation.json'),
        JSON.stringify({ executable, id: null }),
      )
    },
  },
})
const photoRoot = 'assets/tests/images/raster/wikimedia/object-selection/originals/'
const target = (s: DepthDraft): DepthTarget => ({
  photoId: s.photoId,
  expectedRevision: s.expectedRevision,
  draftId: s.draftId,
  gridIdentity: s.gridIdentity,
  generation: s.generation,
})
test('draws and replays brushed pixels through the Editor and managed Console, saves one edit, reopens and exports', async ({
  irodori,
}, testInfo) => {
  test.setTimeout(180000)
  const { app, userDataDir } = irodori
  let { page } = irodori
  await importPhotos(
    app,
    page,
    [photoRoot + 'Two_andeanflamingo_june2003_arp.jpg'],
    true,
    'keyboard',
  )
  const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
  await minimumAdjustmentWindow(app, page)
  await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
  const panel = page.getByRole('region', { name: 'Depth Blur' }),
    surface = page.getByTestId('depth-surface')
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  await activateButton(button('Generate depth map'))
  await activateButton(button('Cancel'))
  await expect(button('Generate depth map')).toBeEnabled()
  expect(
    (await page.evaluate((id) => window.irodori.getEdits(id), photo.id)).settings.depthBlur,
  ).toBeUndefined()
  await activateButton(button('Generate depth map'))
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
  const map = surface.getByRole('img'),
    box = (await map.boundingBox())!
  const [inspector, consolePanel, viewportBox] = await Promise.all([
    page.getByTestId('inspector-scroll').boundingBox(),
    page.getByTestId('console-panel').boundingBox(),
    surface.boundingBox(),
  ])
  expect(box.x + box.width).toBeLessThanOrEqual(viewportBox!.x + viewportBox!.width + 1)
  expect(box.y + box.height).toBeLessThanOrEqual(viewportBox!.y + viewportBox!.height + 1)
  expect(box.x).toBeGreaterThanOrEqual(viewportBox!.x - 1)
  expect(box.y).toBeGreaterThanOrEqual(viewportBox!.y - 1)
  expect(viewportBox!.x + viewportBox!.width).toBeLessThanOrEqual(inspector!.x)
  expect(inspector!.x + inspector!.width).toBeLessThanOrEqual(1100)
  expect(viewportBox!.y + viewportBox!.height).toBeLessThanOrEqual(consolePanel!.y)
  expect(consolePanel!.y + consolePanel!.height).toBeLessThanOrEqual(700)
  const scale = box.width / 1558
  const draw = async (points: number[][]) => {
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
    for (const [i, [x, y]] of points.entries()) {
      const position = { x: box.x + x * scale, y: box.y + y * scale }
      const hit = await page.evaluate(
        ({ x, y }) =>
          document.elementFromPoint(x, y)?.closest('[data-testid]')?.getAttribute('data-testid'),
        position,
      )
      expect(hit).toBe('depth-surface')
      await page.mouse.move(position.x, position.y)
      if (!i) await page.mouse.down()
    }
    await page.mouse.up()
  }
  await surface.focus()
  await surface.press('Space')
  await surface.press('Shift+ArrowRight')
  await surface.press('Space')
  await expect(button('Undo stroke')).toBeEnabled()
  await activateButton(button('Undo stroke'))
  await expect(button('Undo stroke')).toBeDisabled()
  await draw([
    [435, 945],
    [449, 955],
    [470, 962],
    [492, 974],
  ])
  await expect(button('Undo stroke')).toBeEnabled()
  await panel.getByLabel('Brush mode').selectOption('subtract')
  await draw([
    [452, 965],
    [463, 966],
  ])
  await surface.focus()
  await surface.press('Control+z')
  await expect(button('Redo stroke')).toBeEnabled()
  await activateButton(button('Redo stroke'))
  const bg = panel.getByRole('spinbutton', { name: 'Background blur value' })
  await bg.fill('80')
  await bg.press('Enter')
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
  const viewport = page.getByTestId('preview-viewport')
  const initialScale = await viewport.getAttribute('data-scale')
  await activateButton(button('Photo'))
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await expect(viewport).toHaveAttribute('data-resolution', 'full')
  await expect(surface.getByRole('img')).toHaveCount(0)
  await expect(viewport).toHaveAttribute('data-scale', initialScale!)
  await page.getByLabel('Preview zoom').selectOption('1')
  await expect(viewport).toHaveAttribute('data-scale', '1')
  await activateButton(button('Overlay'))
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await expect(viewport).toHaveAttribute('data-scale', '1')
  await activateButton(button('Map'))
  await page.getByLabel('Preview zoom').selectOption('fit')
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  const current = () =>
    page.evaluate(async (id) => {
      const s = await window.irodori.getEdits(id)
      return window.irodori.openDepthBlur(id, s.revision, crypto.randomUUID())
    }, photo.id)
  const manual = await current()
  expect(manual.controls.background).toBe(80)
  const region = { x: 361, y: 870, width: 290, height: 170 }
  const inspect = (s: DepthDraft, action: DepthAction) =>
    page.evaluate(({ s, action }) => window.irodori.editDepthBlur(s, action), {
      s: target(s),
      action,
    })
  const images: Record<string, string> = {}
  for (const view of ['map', 'overlay', 'photo'] as const) {
    images[view] = (
      await inspect(manual, { kind: 'inspect', view, bounds: region, maxEdge: 290 })
    ).image!.data
    expect((await sharp(Buffer.from(images[view], 'base64')).metadata()).width).toBe(290)
  }
  const point = { x: 458, y: 958 }
  const value = (await inspect(manual, { kind: 'sample', point })).depth
  await testInfo.attach('flamingo-native-photo', {
    body: Buffer.from(images.photo, 'base64'),
    contentType: 'image/png',
  })
  await testInfo.attach('flamingo-native-map', {
    body: Buffer.from(images.map, 'base64'),
    contentType: 'image/png',
  })
  await activateButton(button('Apply'))
  await expect(button('Edit depth map')).toBeVisible()
  const saved = await page.evaluate((id) => window.irodori.getEdits(id), photo.id)
  expect(saved.settings.depthBlur!.strokes.map((s) => s.mode)).toEqual(['add', 'subtract'])
  expect(saved.revision).toBe(manual.expectedRevision + 1)
  const version = await page.evaluate(
    (s) =>
      window.irodori.createEditCheckpoint({
        photoId: s.photoId,
        expectedRevision: s.revision,
        name: 'Feet',
      }),
    saved,
  )
  const undone = await page.evaluate((s) => window.irodori.undoEdit(s.photoId, s.revision), saved)
  expect(undone.settings.depthBlur).toBeUndefined()
  await activateButton(page.getByRole('button', { name: 'Connect Codex', exact: true }))
  const connectionPath = join(userDataDir, 'agent/workspace/fixture-connection.json')
  await expect
    .poll(() =>
      readFile(connectionPath, 'utf8').then(
        () => true,
        () => false,
      ),
    )
    .toBe(true)
  const { session, connection } = JSON.parse(await readFile(connectionPath, 'utf8'))
  const env = {
    IRODORI_AGENT_CONNECTION: JSON.stringify(connection),
    IRODORI_AGENT_REQUEST: join(userDataDir, 'agent/workspace/request.json'),
    IRODORI_AGENT_TOOLS: JSON.stringify(agentTools),
  }
  const hook = JSON.parse(
    await runAgentHook(env, {
      hook_event_name: 'UserPromptSubmit',
      session_id: session,
      turn_id: 'depth',
      prompt: 'Correct and apply the depth map on the active photograph.',
    }),
  )
  const { requestId } = JSON.parse(hook.hookSpecificOutput.additionalContext.split('\n')[1])
  const client = new Client({ name: 'depth-editor-acceptance', version: '1' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve('out/main/editor-mcp.js')],
      env: { ...(process.env as Record<string, string>), ...env },
    }),
  )
  const call = async (name: string, args: Record<string, unknown>, refused = false) => {
    const r = CallToolResultSchema.parse(
      await client.callTool({ name, arguments: { ...args, requestId } }),
    )
    expect(!!r.isError, JSON.stringify(r.content[0]).slice(0, 400)).toBe(refused)
    return r
  }
  try {
    let agent = (
      await call('irodori_open_depth_blur', {
        photoId: photo.id,
        expectedRevision: undone.revision,
      })
    ).structuredContent as unknown as DepthDraft
    for (const stroke of saved.settings.depthBlur!.strokes) {
      const args = { ...target(agent), stroke }
      const next = await call('irodori_draw_depth_stroke', args)
      agent = next.structuredContent!.draft as DepthDraft
      expect(
        (
          await call('irodori_draw_depth_stroke', {
            ...args,
            stroke: Object.fromEntries(Object.entries(stroke).reverse()),
          })
        ).structuredContent!.draft,
      ).toEqual(agent)
      await call('irodori_draw_depth_stroke', { ...args, gridIdentity: '0'.repeat(64) }, true)
    }
    const edit = async (action: DepthAction) =>
      call('irodori_edit_depth_blur', { ...target(agent), action })
    agent = (await edit({ kind: 'controls', controls: manual.controls })).structuredContent!
      .draft as DepthDraft
    for (const mode of ['sampled', 'restore'] as const) {
      const args = {
        ...target(agent),
        stroke: {
          id: randomUUID(),
          mode,
          size: 5,
          feather: 25,
          strength: 100,
          ...(mode === 'sampled' ? { sampled: 95 } : {}),
          points: [point],
        },
      }
      agent = (await call('irodori_draw_depth_stroke', args)).structuredContent!.draft as DepthDraft
      agent = (await edit({ kind: 'undo' })).structuredContent!.draft as DepthDraft
      agent = (await edit({ kind: 'redo' })).structuredContent!.draft as DepthDraft
      agent = (await edit({ kind: 'undo' })).structuredContent!.draft as DepthDraft
    }
    agent = (await edit({ kind: 'focus', point })).structuredContent!.draft as DepthDraft
    agent = (await edit({ kind: 'controls', controls: manual.controls })).structuredContent!
      .draft as DepthDraft
    expect((await edit({ kind: 'sample', point })).structuredContent!.depth).toBe(value)
    for (const view of ['map', 'photo', 'overlay'] as const) {
      const r = await call('irodori_inspect_depth_blur', {
        ...target(agent),
        view,
        bounds: region,
        maxEdge: 290,
      })
      expect(r.content.find((b) => b.type === 'image')?.data === images[view]).toBe(true)
    }
    agent = (await edit({ kind: 'show', view: 'overlay' })).structuredContent!.draft as DepthDraft
    await expect(panel.getByText('Console is editing this depth map.')).toBeVisible()
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
    await edit({ kind: 'apply' })
  } finally {
    await client.close()
  }
  const confirmed = await page.evaluate((id) => window.irodori.getEdits(id), photo.id)
  expect(confirmed.settings.depthBlur).toEqual(saved.settings.depthBlur)
  const portable = new DatabaseSync(
    testInfo.outputPath('import-destination', 'Irodori.settings.sqlite'),
    { readOnly: true },
  )
  try {
    const rows = portable
      .prepare('SELECT pixels FROM depth_bases WHERE hash = ?')
      .all(confirmed.settings.depthBlur!.base.hash)
    expect(rows).toHaveLength(1)
    expect(
      createHash('sha256')
        .update(rows[0].pixels as Uint8Array)
        .digest('hex'),
    ).toBe(confirmed.settings.depthBlur!.base.hash)
  } finally {
    portable.close()
  }
  const folder = join(userDataDir, 'output')
  await mkdir(folder)
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, folder)
  const job = await page.evaluate(async (id) => {
    const dest = await window.irodori.chooseExportDestination(),
      prep = await window.irodori.prepareExport([id])
    return window.irodori.startExport({
      preparationId: prep.id,
      destinationId: dest!.id,
      action: 'high',
    })
  }, photo.id)
  expect((await completedTask(page, job)).status).toBe('completed')
  const { files, manifest } = acceptedExport(userDataDir, job)
  expect(manifest.sources[0].processing.depthBlur!.edit).toEqual(saved.settings.depthBlur)
  expect((await sharp(join(folder, files[0].outputName!)).metadata()).width).toBe(1558)
  ;({ page } = await irodori.restart(true))
  const reopened = await current()
  expect(
    (await inspect(reopened, { kind: 'inspect', view: 'photo', bounds: region, maxEdge: 290 }))
      .image!.data === images.photo,
  ).toBe(true)
  await inspect(reopened, { kind: 'cancel' })
  expect(
    (
      await page.evaluate(({ id, v }) => window.irodori.getEditCheckpoint(id, v), {
        id: photo.id,
        v: version.id,
      })
    ).settings.depthBlur,
  ).toEqual(saved.settings.depthBlur)
})

test('paints a feathered depth stroke live, keeps it through release, and pans the full overlay without another request', async ({
  irodori: { app, page },
}, info) => {
  test.setTimeout(100000)
  await importPhotos(
    app,
    page,
    [photoRoot + 'Two_andeanflamingo_june2003_arp.jpg'],
    true,
    'keyboard',
  )
  const pixels = await observeDepthPixels(page),
    requests = await observeDepthRequests(app)
  try {
    // At 100% the flamingo must extend beyond the viewport in order to exercise panning.
    await setEditorContentSize(app, page, 1440, 900)
    await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
    const panel = page.getByRole('region', { name: 'Depth Blur' }),
      surface = page.getByTestId('depth-surface')
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    await activateButton(button('Generate depth map'))
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60000 })
    await page.getByLabel('Preview zoom').selectOption('4')
    const viewport = page.getByTestId('preview-viewport')
    await expect(viewport).toHaveAttribute('data-scale', '4')
    const box = (await surface.getByRole('img').boundingBox())!
    const raster = await pixels.evaluate((p) => p.size())
    const density = raster.width / box.width
    const midX = Math.floor(raster.width / 2),
      midY = Math.floor(raster.height / 2)
    const height = Math.ceil(45 * density)
    const row = () =>
      pixels.evaluate((p, a) => p.read(a.x, a.y, 1, a.height), { x: midX, y: midY, height })
    const before = await row()
    const palette: string[] = JSON.parse(
      await readFile('assets/app/depth-blur/viridis.json', 'utf8'),
    )
    const colors = palette.map((color) =>
      [0, 2, 4].map((start) => parseInt(color.slice(start, start + 2), 16)),
    )
    const indices = (rgba: number[]) =>
      Array.from({ length: rgba.length / 4 }, (_, i) => {
        const at = colors.findIndex((c) => c.every((v, j) => v === rgba[i * 4 + j]))
        expect(at, 'Depth map pixel must carry an actual Viridis color').toBeGreaterThanOrEqual(0)
        return at
      })
    const base = indices(before)
    const sign = base[0] < 128 ? 1 : -1
    await panel.getByLabel('Brush mode').selectOption(sign === 1 ? 'add' : 'subtract')
    for (const [label, n] of [
      ['Size (px)', 20],
      ['Feather', 100],
      ['Strength', 40],
    ] as const) {
      const field = panel.getByRole('spinbutton', { name: label + ' value' })
      await field.fill(String(n))
      await field.press('Enter')
    }
    const cx = box.x + (midX + 0.5) / density,
      cy = box.y + (midY + 0.5) / density
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 16, cy, { steps: 4 })
    const painted = await row(),
      curve = indices(painted).map((v, i) => sign * (v - base[i]))
    const half = Math.round(20 * density),
      edge = Math.round(40 * density)
    expect(curve[0]).toBeGreaterThan(95)
    expect(curve[half]).toBeGreaterThan(42)
    expect(curve[half]).toBeLessThan(60)
    expect(Math.abs(curve[edge])).toBeLessThanOrEqual(1)
    expect(new Set(curve.slice(0, edge)).size).toBeGreaterThan(18)
    await requests.evaluate((r) => r.arm())
    await page.mouse.up()
    await expect.poll(() => requests.evaluate((r) => r.held('draw'))).toBe(true)
    await expect(surface).toHaveAttribute('data-ready', 'true')
    await expect(surface.getByRole('status')).toHaveCount(0)
    expect(await row()).toEqual(painted)
    const readSecond = () =>
      pixels.evaluate((p, at) => p.read(at.x, at.y, 1, 1), {
        x: midX,
        y: midY - Math.round(80 * density),
      })
    const secondBefore = await readSecond()
    await page.mouse.move(cx, cy - 80)
    await page.mouse.down()
    await page.mouse.up()
    const secondPainted = await readSecond()
    expect(secondPainted).not.toEqual(secondBefore)
    expect((await requests.evaluate((r) => r.counts())).draw).toBe(1)
    await requests.evaluate((r) => r.release('draw'))
    await expect.poll(() => requests.evaluate((r) => r.held('depth:surface'))).toBe(true)
    await expect.poll(() => requests.evaluate((r) => r.counts().draw)).toBe(2)
    await expect(surface.getByRole('img')).toBeVisible()
    expect(await row()).toEqual(painted)
    await requests.evaluate((r) => r.finish())
    await activateButton(button('Undo stroke'))
    await expect.poll(readSecond).toEqual(secondBefore)
    expect(await row()).toEqual(painted)
    await activateButton(button('Undo stroke'))
    await expect.poll(row).toEqual(before)
    await activateButton(button('Redo stroke'))
    await expect.poll(row).toEqual(painted)

    await page.getByLabel('Preview zoom').selectOption('1')
    await activateButton(button('Overlay'))
    await expect(surface).toHaveAttribute('data-depth-view', 'overlay')
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
    const counters = await requests.evaluate((r) => r.counts())
    const output = await pixels.evaluate((p) => p.size())
    const right = output.width - 60,
      middle = Math.floor(output.height / 2)
    const strip = (x: number) =>
      pixels.evaluate((p, args) => p.read(args.x, args.y, 8, 8), { x, y: middle })
    const overlap = await strip(right)
    const main = page.getByTestId('main-preview')
    const startX = Number(await viewport.getAttribute('data-pan-x'))
    await main.press('Shift+ArrowRight')
    await expect(viewport).toHaveAttribute('data-pan-x', String(startX - 120))
    const panPixels = Math.round(120 * density)
    await expect.poll(() => strip(right - panPixels)).toEqual(overlap)
    const revealed = await strip(right)
    expect(revealed).not.toEqual(overlap)
    await expect(surface.getByRole('status')).toHaveCount(0)
    expect(await requests.evaluate((r) => r.counts())).toEqual(counters)
    expect(counters['depth:overlay-photo']).toBe(1)
    expect(counters.inspect ?? 0).toBe(0)

    // Compare the newly exposed area with a separate native inspection of the same photo coordinates.
    const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
    const draft = await page.evaluate(
      async (id) =>
        window.irodori.openDepthBlur(
          id,
          (await window.irodori.getEdits(id)).revision,
          crypto.randomUUID(),
        ),
      photo.id,
    )
    const originX = (draft.width - box.width) / 2 - (startX - 120)
    const originY =
      (draft.height - box.height) / 2 - Number(await viewport.getAttribute('data-pan-y'))
    const bounds = {
      x: Math.round(originX + right / density),
      y: Math.round(originY + middle / density),
      width: 8,
      height: 8,
    }
    const proof = await page.evaluate(
      async ({ draft, bounds }) =>
        (
          await window.irodori.editDepthBlur(draft, {
            kind: 'inspect',
            view: 'overlay',
            bounds,
            maxEdge: 8,
          })
        ).image!.data,
      { draft: target(draft), bounds },
    )
    const ref = await sharp(Buffer.from(proof, 'base64')).removeAlpha().raw().toBuffer()
    const nativePixels = await pixels.evaluate((p, a) => p.nativePatch(a.x, a.y, a.density), {
      x: (bounds.x - originX) * density,
      y: (bounds.y - originY) * density,
      density,
    })
    for (let c = 0; c < 3; c++) {
      const channelMean = (data: Uint8Array | number[], stride: number) =>
        Array.from({ length: 64 }, (_, i) => data[i * stride + c]).reduce((a, b) => a + b, 0) / 64
      expect(Math.abs(channelMean(ref, 3) - channelMean(nativePixels, 4))).toBeLessThan(4)
    }
    // Exercise the production middle-button capture path without asking the desktop for pointer lock.
    await viewport.evaluate((node) => {
      Object.defineProperty(node, 'requestPointerLock', {
        configurable: true,
        value: () => Promise.reject(new DOMException('Testing captured pan', 'NotAllowedError')),
      })
    })
    const afterProof = await requests.evaluate((r) => r.counts())
    await page.mouse.move(cx, cy)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(cx - 72, cy, { steps: 3 })
    await expect(viewport).toHaveAttribute('data-pan-x', String(startX - 192))
    await expect.poll(() => strip(right - Math.round(72 * density))).toEqual(revealed)
    await page.mouse.up({ button: 'middle' })
    expect(await requests.evaluate((r) => r.counts())).toEqual(afterProof)
    const display = await page.context().newCDPSession(page)
    try {
      const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      await display.send('Emulation.setDeviceMetricsOverride', {
        ...size,
        deviceScaleFactor: 2,
        mobile: false,
      })
      await expect
        .poll(() =>
          surface.locator('canvas').evaluate((node) => {
            const canvas = node as HTMLCanvasElement
            return [canvas.width, canvas.height].every(
              (px, i) => Math.abs(px - 2 * [canvas.clientWidth, canvas.clientHeight][i]) <= 1,
            )
          }),
        )
        .toBe(true)
      expect(await requests.evaluate((r) => r.counts())).toEqual(afterProof)
    } finally {
      await display.send('Emulation.clearDeviceMetricsOverride')
      await display.detach()
    }
    const feedbackPath = info.outputPath('depth-feedback.json')
    await writeFile(
      feedbackPath,
      JSON.stringify({
        adapter: output.adapter,
        featherLevels: new Set(curve.slice(0, edge)).size,
        overlayPhotoRequests: counters['depth:overlay-photo'],
        panInspectionRequests: counters.inspect ?? 0,
      }),
    )
    await info.attach('depth-feedback', { path: feedbackPath, contentType: 'application/json' })
    await activateButton(button('Cancel'))
    await expect(surface).toHaveCount(0)
  } finally {
    await requests.evaluate((r) => r.close())
    await pixels.evaluate((p) => p.close())
  }
})

test('keeps the full pre-blur SDR overlay photograph for Sony RAW and a reopened authored gain-map JPEG', async ({
  irodori: { app, page },
}, info) => {
  test.setTimeout(120000)
  const dir = info.outputPath('inputs')
  await mkdir(dir)
  const chart = await hdrJpegFixture(dir)
  await importPhotos(
    app,
    page,
    [chart.path, resolve('assets/tests/images/raw/sony-zv-1a/fog-dogs/originals/DSC03280.ARW')],
    false,
    'keyboard',
  )
  const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
  expect(photos).toHaveLength(2)
  for (const photo of photos) {
    const id = photo.id
    const open = () =>
      page.evaluate(
        async (id) =>
          window.irodori.openDepthBlur(
            id,
            (await window.irodori.getEdits(id)).revision,
            crypto.randomUUID(),
          ),
        id,
      )
    const edit = (s: DepthDraft, action: DepthAction) =>
      page.evaluate(({ s, action }) => window.irodori.editDepthBlur(s, action), {
        s: target(s),
        action,
      })
    let draft = await open()
    draft = (await edit(draft, { kind: 'show', view: 'overlay' })).draft!
    const freezePhoto = (s: DepthDraft, read: boolean) =>
      page.evaluate(
        async ({ s, read }) => {
          const token = crypto.randomUUID()
          try {
            const photo = await window.irodori.requestDepthBlurOverlayPhoto(s, token, {
              ramBytes: 0,
              vramBytes: 0,
            })
            if (photo.width !== s.width || photo.height !== s.height)
              throw new Error('Overlay source dimensions changed')
            let pixel: number[] = []
            if (read) {
              const start = 4 * (Math.floor(s.height / 2) * s.width + Math.floor(s.width / 2))
              const response = await fetch(photo.url, {
                headers: { Range: `bytes=${start}-${start + 3}` },
              })
              if (!response.ok) throw new Error('SDR overlay photo bytes are unavailable')
              const bytes = new Uint8Array(await response.arrayBuffer())
              pixel = Array.from(
                response.status === 206 ? bytes.slice(0, 3) : bytes.slice(start, start + 3),
              )
            }
            return { hash: photo.sha256, pixel }
          } finally {
            await window.irodori.releaseFullPreview(token)
          }
        },
        { s, read },
      )
    const before = await freezePhoto(draft, true)
    const center = {
      x: Math.floor(draft.width / 2),
      y: Math.floor(draft.height / 2),
      width: 1,
      height: 1,
    }
    const reference = (
      await edit(draft, { kind: 'inspect', view: 'photo', bounds: center, maxEdge: 1 })
    ).image!
    const expected = await sharp(Buffer.from(reference.data, 'base64'))
      .removeAlpha()
      .raw()
      .toBuffer()
    for (let c = 0; c < 3; c++)
      expect(Math.abs(before.pixel[c] - expected[c])).toBeLessThanOrEqual(2)
    if (draft.width === chart.width) {
      for (const channel of before.pixel) expect(Math.abs(channel - 170)).toBeLessThanOrEqual(3)
      draft = (
        await edit(draft, {
          kind: 'controls',
          controls: { ...draft.controls, foreground: 75, background: 100 },
        })
      ).draft!
      await edit(draft, { kind: 'apply' })
      draft = await open()
      draft = (await edit(draft, { kind: 'show', view: 'overlay' })).draft!
      expect((await freezePhoto(draft, false)).hash).toBe(before.hash)
    }
    await edit(draft, { kind: 'cancel' })
  }
})

test('switches Blur views on a Sony RAW without presenting a stale HDR frame', async ({
  irodori: { app, page },
}, info) => {
  test.setTimeout(180_000)
  // The resident full-size RAW and depth inference share the Editor's GPU budget.
  await page.evaluate(() =>
    window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 4096 }),
  )
  await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'], false, 'keyboard')
  const canvas = page.getByTestId('main-preview')
  const viewport = page.getByTestId('preview-viewport')
  const source = 'data-presented-source-identity'
  const hash = /:[a-f0-9]{64}$/
  await expect(canvas).toHaveAttribute(source, hash, { timeout: 60_000 })
  const original = (await canvas.getAttribute(source))!
  const display = await page.evaluate(() => window.irodori.getDisplayState())
  info.annotations.push({
    type: 'presentation',
    description: `${display.mode} · ${display.colorSpace}`,
  })
  const failures = await viewport.evaluateHandle((element) => {
    const messages = new Set<string>()
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.attributeName === 'data-presentation-error') {
          const reason = (record.target as HTMLElement).dataset.presentationError || record.oldValue
          if (reason) messages.add(reason)
        }
      }
      element
        .querySelectorAll('[role="alert"]')
        .forEach((alert) => messages.add(alert.textContent!))
    })
    observer.observe(element, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['data-presentation-error', 'role'],
    })
    return { messages: () => [...messages], close: () => observer.disconnect() }
  })
  const requests = await observeDepthRequests(app)
  const pixels = await observeDepthPixels(page)
  const centerPatch = () =>
    pixels.evaluate((p) => {
      const { width, height } = p.size()
      return p.read(Math.floor(width / 2), Math.floor(height / 2), 4, 4)
    })
  try {
    await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
    const panel = page.getByRole('region', { name: 'Depth Blur' })
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    const surface = page.getByTestId('depth-surface')
    const show = async (view: 'Photo' | 'Map' | 'Overlay') => {
      const choice = button(view)
      await activateButton(choice)
      await expect(choice).toHaveAttribute('aria-pressed', 'true')
    }
    await activateButton(button('Generate depth map'))
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
    await page.getByLabel('Preview zoom').selectOption('1')
    await surface.press('Space')
    await surface.press('Space')
    await expect(button('Undo stroke')).toBeEnabled()
    const blur = panel.getByRole('spinbutton', { name: 'Background blur value' })
    await blur.fill('80')
    await blur.press('Enter')

    await show('Photo')
    await expect(canvas).not.toHaveAttribute(source, original)
    await expect(canvas).toHaveAttribute(source, hash, { timeout: 60_000 })
    const blurred = (await canvas.getAttribute(source))!
    expect(blurred.match(hash)![0]).not.toBe(original.match(hash)![0])
    await show('Map')
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
    await expect(surface.getByRole('img', { name: 'Depth Blur map preview' })).toBeVisible()
    await expect(canvas).toHaveAttribute(source, original, { timeout: 60_000 })
    const mapPixels = await centerPatch()
    await show('Photo')
    await expect(canvas).toHaveAttribute(source, blurred, { timeout: 60_000 })
    await show('Overlay')
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
    await expect(surface.getByRole('img', { name: 'Depth Blur overlay preview' })).toBeVisible()
    await expect(canvas).toHaveAttribute(source, original, { timeout: 60_000 })
    const overlayPixels = await centerPatch()
    expect(overlayPixels).not.toEqual(mapPixels)

    await requests.evaluate((r) => r.arm(['depth:frame']))
    await show('Photo')
    await expect
      .poll(() => requests.evaluate((r) => r.held('depth:frame')), { timeout: 60_000 })
      .toBe(true)
    await expect(surface).toHaveAttribute('data-depth-view', 'overlay')
    await expect(surface).toHaveAttribute('data-ready', 'false')
    await expect(viewport).toHaveAttribute('data-loading', 'false')
    await show('Map')
    await show('Overlay')
    await requests.evaluate((r) => r.finish())
    await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
    await expect(surface.getByRole('img', { name: 'Depth Blur overlay preview' })).toBeVisible()
    await expect(canvas).toHaveAttribute(source, original, { timeout: 60_000 })
    expect(await centerPatch()).toEqual(overlayPixels)
    await expect(viewport).toHaveAttribute('data-scale', '1')
    await expect(blur).toHaveValue('80')
    await expect(button('Undo stroke')).toBeEnabled()
    expect(await failures.evaluate((f) => f.messages())).toEqual([])
  } finally {
    await requests.evaluate((r) => r.close())
    await failures.evaluate((f) => f.close())
    await pixels.evaluate((p) => p.close())
  }
})

for (const [label, file] of [
  ['Sony RAW', 'tests/fixtures/sony-zv1.ARW'],
  ['SDR photograph', photoRoot + 'Two_andeanflamingo_june2003_arp.jpg'],
]) {
  test(
    `switches directly between composited Blur views on the ${label}`,
    foregroundTest('Sample the native window compositor throughout the GPU canvas handoff.'),
    async ({ irodori: { app, page } }, info) => {
      test.setTimeout(180_000)
      await page.evaluate(() =>
        window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 4096 }),
      )
      await importPhotos(app, page, [file], false, 'keyboard')
      await setEditorContentSize(app, page, 1440, 900)
      const main = page.getByTestId('main-preview')
      const viewport = page.getByTestId('preview-viewport')
      const surface = page.getByTestId('depth-surface')
      const panel = page.getByRole('region', { name: 'Depth Blur' })
      const button = (name: string) => panel.getByRole('button', { name, exact: true })
      const choose = async (view: DepthView) => {
        const choice = button(view[0].toUpperCase() + view.slice(1))
        await activateButton(choice)
        await expect(choice).toHaveAttribute('aria-pressed', 'true')
      }
      const presented = async (view: DepthView) => {
        await expect(surface).toHaveAttribute('data-depth-view', view, { timeout: 60_000 })
        await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
        await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60_000 })
        await expect(main).toBeVisible()
      }
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60_000 })
      await page.getByLabel('Preview zoom').selectOption('1')
      await main.press('ArrowRight')
      await main.press('ArrowDown')
      await expect(viewport).toHaveAttribute('data-pan-x', '-40')
      await expect(viewport).toHaveAttribute('data-pan-y', '-40')
      await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
      const requests = await observeDepthRequests(app)
      const frames = await observeDepthWindow(app, page)
      const hold = (channels: string[]) => requests.evaluate((r, names) => r.arm(names), channels)
      const held = (channel: string) =>
        expect
          .poll(() => requests.evaluate((r, name) => r.held(name), channel), { timeout: 60_000 })
          .toBe(true)
      const release = (channel: string) => requests.evaluate((r, name) => r.release(name), channel)
      const fresh = async () => {
        const count = await frames.evaluate((f) => f.count())
        await expect.poll(() => frames.evaluate((f) => f.count())).toBeGreaterThanOrEqual(count + 3)
        return frames.evaluate((f) => f.latest())
      }
      const distance = (a: number[], b: number[]) =>
        Math.max(...a.map((value, i) => Math.abs(value - b[i])))
      const stillShowing = async (expected: number[]) => {
        await fresh()
        const changes = await frames.evaluate((f) => f.changes())
        expect(
          Math.max(...changes.map((frame) => distance(frame, expected))),
          'Pixels while preparation is held',
        ).toBeLessThanOrEqual(2)
      }
      const finish = async (view: DepthView, from: number[], reference?: number[]) => {
        await presented(view)
        const to = await fresh()
        if (reference)
          expect(distance(to, reference), `Settled ${view} pixels`).toBeLessThanOrEqual(2)
        expect(
          distance(from, to),
          'The sampled region distinguishes the two views',
        ).toBeGreaterThan(12)
        const changes = await frames.evaluate((f) => f.changes())
        const sequence = changes
          .map((frame) =>
            distance(frame, from) <= 2
              ? 'previous'
              : distance(frame, to) <= 2
                ? view
                : 'unexpected',
          )
          .filter((value, i, all) => !i || value !== all[i - 1])
        expect(sequence, `Composited frames on the way to ${view}`).toEqual(['previous', view])
        return to
      }
      const start = () => frames.evaluate((f) => f.reset())
      try {
        // Generate opens Map. Hold its first upload so the first Map selection from Photo is cold.
        await hold(['depth:surface'])
        await activateButton(button('Generate depth map'))
        await held('depth:surface')
        const blur = panel.getByRole('spinbutton', { name: 'Background blur value' })
        await blur.fill('80')
        await blur.press('Enter')
        await choose('photo')
        await presented('photo')
        const photo = await fresh()
        expect((await requests.evaluate((r) => r.counts()))['depth:overlay-photo'] ?? 0).toBe(0)
        await start()
        await choose('map')
        await surface.press('Space')
        await surface.press('Space')
        await expect(button('Undo stroke')).toBeDisabled()
        await stillShowing(photo)
        await release('depth:surface')
        const rect = await frames.evaluate((f) => f.rect)
        const firstMap = await finish('map', photo)
        const mapReference = await depthWindowReference(app, page, 'map', rect)
        expect(
          distance(firstMap, mapReference),
          'Composited Map and independent depth inspection',
        ).toBeLessThanOrEqual(10)

        await surface.press('Space')
        await surface.press('Shift+ArrowRight')
        await surface.press('Space')
        await expect(button('Undo stroke')).toBeEnabled()
        await button('Undo stroke').focus()
        const map = await fresh()
        await start()
        await hold(['depth:frame'])
        await choose('photo')
        await held('depth:frame')
        await stillShowing(map)
        await release('depth:frame')
        const editedPhoto = await finish('photo', map)

        await start()
        await hold(['depth:surface', 'depth:overlay-photo'])
        await choose('overlay')
        await held('depth:overlay-photo')
        await held('depth:surface')
        await release('depth:surface')
        await stillShowing(editedPhoto)
        await release('depth:overlay-photo')
        const overlay = await finish('overlay', editedPhoto)
        expect(distance(map, overlay)).toBeGreaterThan(12)
        const overlayReference = await depthWindowReference(app, page, 'overlay', rect)
        expect(
          distance(overlay, overlayReference),
          'Composited Overlay and independent depth inspection',
        ).toBeLessThanOrEqual(10)

        for (const [view, from, to] of [
          ['photo', overlay, editedPhoto],
          ['map', editedPhoto, map],
          ['overlay', map, overlay],
          ['photo', overlay, editedPhoto],
          ['overlay', editedPhoto, overlay],
          ['photo', overlay, editedPhoto],
        ] as const) {
          await start()
          await choose(view)
          await finish(view, from, to)
        }

        await start()
        await hold(['depth:surface'])
        await choose('map')
        await held('depth:surface')
        await choose('overlay')
        await stillShowing(editedPhoto)
        await release('depth:surface')
        await finish('overlay', editedPhoto, overlay)
        // A second click must also win before the first show action is acknowledged.
        await start()
        await hold(['show'])
        await choose('map')
        await held('show')
        await choose('photo')
        await stillShowing(overlay)
        await release('show')
        await finish('photo', overlay, editedPhoto)
        await start()
        await choose('overlay')
        await finish('overlay', editedPhoto, overlay)
        await expect(viewport).toHaveAttribute('data-scale', '1')
        await expect(viewport).toHaveAttribute('data-pan-x', '-40')
        await expect(viewport).toHaveAttribute('data-pan-y', '-40')
        await expect(blur).toHaveValue('80')
        expect((await requests.evaluate((r) => r.counts()))['depth:overlay-photo']).toBe(1)
        await activateButton(button('Undo stroke'))
        await expect(button('Undo stroke')).toBeDisabled()
        await expect(button('Redo stroke')).toBeEnabled()
        info.annotations.push({
          type: 'presentation',
          description: await depthPresentationInfo(page),
        })
        const display = await page.evaluate(() => window.irodori.getDisplayState())
        info.annotations.push({
          type: 'compositor',
          description: `${await frames.evaluate((f) => f.count())} window samples, ${display.mode} ${display.colorSpace}`,
        })
      } finally {
        await frames.evaluate((f) => f.close())
        await requests.evaluate((r) => r.close())
      }
    },
  )
}
