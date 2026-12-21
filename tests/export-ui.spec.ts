import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { test, expect } from './electron.fixture'
import { activateButton } from './button.helpers'
import { captureWindow } from './window-capture.helpers'
import { foregroundTest } from './foreground'
import { choose, expectImportComplete, importPhotos } from './import.helpers'
import { HEIC_CODEC_VERSION } from '../src/shared/photo-formats'
import { defaultExportOptions } from '../src/shared/export'
import { holdBrowseSelections, seedLargeBrowser } from './all-photos.helpers'
import { DEFAULT_BROWSE_QUERY } from '../src/shared/browse'
import type { Page } from '@playwright/test'
import type { ExportPreparation, ExportStart } from '../src/shared/export'

const nativeExportCapture =
  process.platform === 'linux' && Boolean(process.env.WAYLAND_DISPLAY)
    ? foregroundTest(
        'Wayland minimum-size export capture requires a window presented by the compositor.',
      )
    : {}

test('HEIC gain-map import, Custom output proof, export and Last custom use the selected codec', async ({
  irodori,
}, info) => {
  const { app, page } = irodori
  const target = info.outputPath('heic-output')
  await mkdir(target)
  await page.getByLabel('Import photos', { exact: true }).click()
  await choose(app, page, ['assets/tests/images/raster/heic/iso-p3.heic'])
  await expect(
    page.getByRole('checkbox', { name: 'Import iso-p3.heic' }),
  ).toHaveAccessibleDescription(/HDR gain map/)
  await page.getByRole('button', { name: 'Import 1 photos', exact: true }).click()
  await expectImportComplete(page)
  await expect(page.getByTestId('main-preview')).toBeVisible()
  await page.getByLabel('Display details', { exact: true }).click()
  await expect(page.getByLabel('Display diagnostics')).toContainText('ISO HDR gain map · 4.00×')
  expect((await page.evaluate(() => window.irodori.getExportCapabilities())).heic).toMatchObject({
    available: true,
    codec: HEIC_CODEC_VERSION,
  })
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
  }, target)
  await page.getByRole('button', { name: 'Export photo', exact: true }).click()
  await page.getByRole('button', { name: /Custom…/ }).click()
  const dialog = page.getByRole('dialog')
  const format = dialog.getByRole('combobox', { name: 'File format', exact: true })
  await format.selectOption('heic')
  await expect(dialog).toContainText('Custom HEIC export')
  await expect(page.getByTestId('output-proof-filename')).toHaveText('iso-p3.heic')
  await dialog.getByRole('button', { name: 'Preview output' }).click()
  await expect(page.getByTestId('output-proof-metadata')).toContainText('HDR HEIC', {
    timeout: 30000,
  })
  await expect(page.getByTestId('output-proof-viewport')).toHaveAttribute('data-ready', 'true')
  await format.selectOption('jpeg')
  await expect(dialog).toContainText('Preview out of date')
  await format.selectOption('heic')
  await dialog.getByRole('combobox', { name: 'Output', exact: true }).selectOption('sdr')
  await dialog.getByRole('button', { name: 'Update preview' }).click()
  await expect(page.getByTestId('output-proof-metadata')).toContainText('SDR HEIC')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  await expect.poll(() => readdir(target)).toEqual(['iso-p3.heic'])
  const bytes = await readFile(join(target, 'iso-p3.heic'))
  expect(bytes.subarray(4, 12).toString()).toBe('ftypheic')
  expect(bytes.includes('tmap')).toBe(false)
  const restarted = await irodori.restart()
  await restarted.page.getByRole('button', { name: 'Export photo', exact: true }).click()
  await expect(restarted.page.getByRole('dialog')).toContainText('HEIC quality 90')
})

test('missing HEVC support blocks saved HEIC output but leaves JPEG available', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
  const reason = 'HEIC export needs a system HEVC encoder.'
  const fixture = await app.evaluateHandle(
    ({ ipcMain }, options) => {
      const handlers = (
        ipcMain as unknown as {
          _invokeHandlers: Map<string, (...args: unknown[]) => unknown>
        }
      )._invokeHandlers
      const originals = new Map([
        ['export:capabilities', handlers.get('export:capabilities')!],
        ['export:preferences', handlers.get('export:preferences')!],
      ])
      for (const channel of originals.keys()) ipcMain.removeHandler(channel)
      ipcMain.handle('export:capabilities', () => ({
        heic: { available: false, reason: options.reason },
      }))
      ipcMain.handle('export:preferences', () => ({
        lastCustom: options.lastCustom,
        destination: null,
      }))
      return () => {
        for (const [channel, original] of originals) {
          ipcMain.removeHandler(channel)
          ipcMain.handle(channel, original)
        }
      }
    },
    { reason, lastCustom: { ...defaultExportOptions, format: 'heic' } },
  )
  try {
    await page.getByRole('button', { name: 'Export photo', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: /Last custom/ })).toBeDisabled()
    await expect(dialog.getByRole('button', { name: /Maximum quality/ })).toBeEnabled()
    await dialog.getByRole('button', { name: /Custom…/ }).click()
    const format = dialog.getByRole('combobox', { name: 'File format', exact: true })
    await expect(format).toHaveValue('heic')
    await expect(format.getByRole('option', { name: 'HEIC' })).toBeDisabled()
    await expect(dialog.getByText(reason)).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Preview output' })).toBeDisabled()
    const submit = dialog.getByRole('button', { name: 'Export', exact: true })
    await expect(submit).toBeDisabled()
    await format.selectOption('jpeg')
    await expect(submit).toBeEnabled()
  } finally {
    await fixture.evaluate((restore) => restore())
  }
})

async function draftExposure(page: Page, value: number) {
  const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
  await expect(slider).toBeEnabled()
  await slider.evaluate((element, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      element,
      String(value),
    )
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await expect(page.getByRole('spinbutton', { name: 'Exposure value', exact: true })).toHaveValue(
    value.toFixed(2),
  )
}

async function finishExposure(page: Page) {
  await page.getByRole('slider', { name: 'Exposure', exact: true }).evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  })
}

for (const route of ['ipc', 'mcp'] as const)
  test(`${route} export preparation and start preserve an unrelated active gesture as one Undo entry`, async ({
    irodori,
  }) => {
    test.setTimeout(90000)
    const { app, page } = irodori
    await importPhotos(app, page)
    const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
    const editor = photos[0]
    const target = photos[1]
    await page.getByTestId(`photo-card-${editor.id}`).click()
    await expect(page.getByTestId('preview-filename')).toHaveText(editor.filename)
    const before = await page.evaluate((id) => window.irodori.getEditHistory(id), editor.id)
    const targetBefore = await page.evaluate((id) => window.irodori.getEditHistory(id), target.id)
    const destination = join(irodori.userDataDir, 'exports')
    await mkdir(destination)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, destination)
    const grant = await page.evaluate(() => window.irodori.chooseExportDestination())
    let client: Client | undefined
    let transport: StdioClientTransport | undefined
    try {
      if (route === 'mcp') {
        client = new Client({ name: 'export-gesture-test', version: '1' })
        transport = new StdioClientTransport({
          command: process.execPath,
          args: [resolve('scripts/editor-mcp.mjs')],
          env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: irodori.userDataDir },
        })
        await client.connect(transport)
      }
      await draftExposure(page, 0.5)
      let prepared: ExportPreparation
      if (client) {
        const result = await client.callTool({
          name: 'irodori_prepare_export',
          arguments: { ids: [target.id] },
        })
        expect(result.isError).not.toBe(true)
        prepared = result.structuredContent as unknown as ExportPreparation
      } else prepared = await page.evaluate((id) => window.irodori.prepareExport([id]), target.id)
      expect(prepared.targets).toEqual([
        expect.objectContaining({ photoId: target.id, revision: targetBefore.revision }),
      ])
      expect(await page.evaluate((id) => window.irodori.getEditHistory(id), editor.id)).toEqual(
        before,
      )
      await draftExposure(page, 1)
      const request: ExportStart = {
        preparationId: prepared.id,
        destinationId: grant!.id,
        action: 'high',
      }
      let taskId: string
      if (client) {
        const result = await client.callTool({
          name: 'irodori_start_export',
          arguments: { exportRequest: request },
        })
        expect(result.isError).not.toBe(true)
        taskId = (result.structuredContent as { taskId: string }).taskId
      } else taskId = await page.evaluate((request) => window.irodori.startExport(request), request)
      expect(await page.evaluate((id) => window.irodori.getEditHistory(id), editor.id)).toEqual(
        before,
      )
      await expect(page.getByTestId('preview-filename')).toHaveText(editor.filename)
      await draftExposure(page, 1.5)
      await finishExposure(page)
      await expect
        .poll(() => page.evaluate((id) => window.irodori.getEditHistory(id), editor.id))
        .toMatchObject({
          settings: { exposureEv: 1.5 },
          snapshots: [
            ...before.snapshots,
            expect.objectContaining({ settings: expect.objectContaining({ exposureEv: 1.5 }) }),
          ],
        })
      await expect
        .poll(
          () =>
            page.evaluate(
              async (id) =>
                (await window.irodori.listTasks()).find((task) => task.id === id)?.status,
              taskId,
            ),
          { timeout: 30000 },
        )
        .toBe('completed')
      expect(await page.evaluate((id) => window.irodori.getEditHistory(id), target.id)).toEqual(
        targetBefore,
      )
      const after = await page.evaluate((id) => window.irodori.getEditHistory(id), editor.id)
      await page.evaluate(({ id, revision }) => window.irodori.undoEdit(id, revision), {
        id: editor.id,
        revision: after.revision,
      })
      await expect
        .poll(() => page.evaluate((id) => window.irodori.getEdits(id), editor.id))
        .toMatchObject({ settings: before.settings })
    } finally {
      await client?.close()
      await transport?.close()
    }
  })

test('exporting the edited photo flushes its draft and rejects a preparation made stale by a later gesture', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
  const id = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
  const before = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
  const destination = join(irodori.userDataDir, 'exports')
  await mkdir(destination)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, destination)
  const grant = await page.evaluate(() => window.irodori.chooseExportDestination())
  await draftExposure(page, 0.75)
  const prepared = await page.evaluate((id) => window.irodori.prepareExport([id]), id)
  const first = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
  expect(prepared.targets[0].revision).toBe(first.revision)
  expect(first.settings.exposureEv).toBe(0.75)
  expect(first.snapshots).toHaveLength(before.snapshots.length + 1)
  await finishExposure(page)
  await draftExposure(page, 1.5)
  const rejection = await app.evaluateHandle(() => {
    const expectedErrors: string[] = []
    const originalError = console.error
    console.error = (...args) => {
      if (
        args[0] === "Error occurred in handler for 'export:start':" &&
        args[1] instanceof Error &&
        args[1].message === 'Export targets or edits changed. Open the export chooser again.'
      ) {
        expectedErrors.push(args[1].message)
        return
      }
      originalError(...args)
    }
    return {
      expectedErrors,
      restore: () => {
        console.error = originalError
      },
    }
  })
  try {
    await expect(
      page.evaluate((request) => window.irodori.startExport(request), {
        preparationId: prepared.id,
        destinationId: grant!.id,
        action: 'high' as const,
      }),
    ).rejects.toThrow('edits changed')
    expect(await rejection.evaluate((state) => state.expectedErrors)).toEqual([
      'Export targets or edits changed. Open the export chooser again.',
    ])
  } finally {
    await rejection.evaluate((state) => state.restore())
    await rejection.dispose()
  }
  const second = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
  expect(second.settings.exposureEv).toBe(1.5)
  expect(second.snapshots).toHaveLength(before.snapshots.length + 2)
  expect(
    (await page.evaluate(() => window.irodori.listTasks())).some((task) => task.kind === 'export'),
  ).toBe(false)
  expect(await readdir(destination)).toEqual([])
})

test('global shutdown still commits a draft before the library is reopened', async ({
  irodori,
}) => {
  await importPhotos(irodori.app, irodori.page, ['tests/fixtures/photos/alpine-lake.jpg'])
  const id = (await irodori.page.evaluate(() => window.irodori.listPhotos())).photos[0].id
  const before = await irodori.page.evaluate((id) => window.irodori.getEditHistory(id), id)
  await draftExposure(irodori.page, 1.25)
  const { page } = await irodori.restart()
  const after = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
  expect(after.settings.exposureEv).toBe(1.25)
  expect(after.snapshots).toHaveLength(before.snapshots.length + 1)
})

test('an active export permits a new file import while preserving the current photo and selection', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page)
  const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
  await page.getByTestId(`photo-card-${photos[0].id}`).click()
  await page.getByTestId(`photo-card-${photos[1].id}`).click({ modifiers: ['ControlOrMeta'] })
  await expect(page.getByTestId('preview-filename')).toHaveText(photos[1].filename)
  for (const photo of photos)
    await expect(page.getByTestId(`photo-card-${photo.id}`)).toHaveAttribute(
      'aria-selected',
      'true',
    )
  const destination = join(irodori.userDataDir, 'exports')
  await mkdir(destination)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, destination)
  // Hold only the real export worker's initial IPC message. Admission, source
  // validation, cancellation, scanning and both background jobs remain production code.
  const hold = await app.evaluateHandle(() => {
    const children = process.getBuiltinModule(
      'child_process',
    ) as typeof import('node:child_process')
    const original = children.fork
    const pending: (() => void)[] = []
    let held = true,
      calls = 0
    children.fork = ((...args: Parameters<typeof children.fork>) => {
      const child = original(...args)
      if (String(args[0]).endsWith('export-worker.js')) {
        const send = child.send
        child.send = ((...message: unknown[]) => {
          if (!held) return Reflect.apply(send, child, message) as boolean
          calls++
          pending.push(() => {
            if (child.connected && !child.killed) Reflect.apply(send, child, message)
          })
          return true
        }) as typeof child.send
      }
      return child
    }) as typeof children.fork
    process.getBuiltinModule('module').syncBuiltinESMExports()
    const release = () => {
      held = false
      for (const send of pending.splice(0)) send()
    }
    return {
      get calls() {
        return calls
      },
      release,
      restore: () => {
        release()
        children.fork = original
        process.getBuiltinModule('module').syncBuiltinESMExports()
      },
    }
  })
  try {
    await page.getByRole('button', { name: 'Export photo', exact: true }).click()
    const chooser = page.getByRole('dialog', { name: 'Export photos', exact: true })
    await chooser.getByRole('button', { name: 'Change folder…' }).click()
    await chooser.getByRole('button', { name: /High quality/ }).click()
    await expect.poll(() => hold.evaluate((gate) => gate.calls)).toBeGreaterThan(0)
    const exportId = await page.evaluate(
      async () =>
        (await window.irodori.listTasks()).find(
          (task) => task.kind === 'export' && task.status === 'running',
        )!.id,
    )
    await page.getByRole('button', { name: 'Close task details', exact: true }).click()
    await page.getByRole('button', { name: 'Import photos', exact: true }).click()
    await choose(app, page, ['tests/fixtures/photos/forest-light.jpg'])
    await expect(page.getByTestId('import-status')).toContainText('Ready to import', {
      timeout: 30000,
    })
    await expect(page.getByTestId('import-status')).toContainText('1 awaiting checks')
    const previousImports = await page.evaluate(async () =>
      (await window.irodori.listTasks())
        .filter((task) => task.kind === 'import')
        .map((task) => task.id),
    )
    await page.getByRole('button', { name: 'Import 1 photos', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const importId = await page.evaluate(
      async (previous) =>
        (await window.irodori.listTasks()).find(
          (task) => task.kind === 'import' && !previous.includes(task.id),
        )!.id,
      previousImports,
    )
    await expect(page.getByTestId('preview-filename')).toHaveText(photos[1].filename)
    for (const photo of photos)
      await expect(page.getByTestId(`photo-card-${photo.id}`)).toHaveAttribute(
        'aria-selected',
        'true',
      )
    await hold.evaluate((gate) => gate.release())
    await expect
      .poll(
        () =>
          page.evaluate(
            async (ids) =>
              Object.fromEntries(
                (await window.irodori.listTasks())
                  .filter((task) => ids.includes(task.id))
                  .map((task) => [task.id, task.status]),
              ),
            [exportId, importId],
          ),
        { timeout: 30000 },
      )
      .toEqual({ [exportId]: 'completed', [importId]: 'completed' })
    expect((await page.evaluate(() => window.irodori.listPhotos())).total).toBe(3)
    await expect(page.getByTestId('preview-filename')).toHaveText(photos[1].filename)
    for (const photo of photos)
      await expect(page.getByTestId(`photo-card-${photo.id}`)).toHaveAttribute(
        'aria-selected',
        'true',
      )
    expect((await readdir(destination)).sort()).toEqual(['alpine-lake.jpg', 'mountain-ridge.jpg'])
    expect(await readdir(join(irodori.userDataDir, 'folder-library-v1', 'staging'))).toEqual([])
    expect(
      await readdir(join(irodori.userDataDir, 'folder-library-v1', 'export-work', exportId)).catch(
        (error) => {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
          throw error
        },
      ),
    ).toEqual([])
  } finally {
    await hold.evaluate((gate) => gate.restore())
    await hold.dispose()
  }
})

test('chooser reuses the destination, picker cancellation changes no preferences and retained results show counts', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
  const destination = join(irodori.userDataDir, 'exports')
  await mkdir(destination)
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  await page.getByRole('button', { name: 'Export photo', exact: true }).click()
  const chooser = page.getByRole('dialog', { name: 'Export photos', exact: true })
  await expect(chooser).toContainText('1 photo · 0 HDR · 1 SDR')
  await expect(chooser.getByRole('button', { name: /Last custom/ })).toBeDisabled()
  await chooser.getByRole('button', { name: /High quality/ }).click()
  await expect(chooser).toBeVisible()
  expect((await page.evaluate(() => window.irodori.getExportPreferences())).destination).toBeNull()
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, destination)
  await chooser.getByRole('button', { name: 'Change folder…' }).click()
  await expect(chooser).toContainText(destination)
  await chooser.getByRole('button', { name: /High quality/ }).click()
  await expect(chooser).toHaveCount(0)
  await expect(page.getByTestId('task-details')).toContainText(
    '1 exported · 0 skipped · 0 failed',
    { timeout: 20000 },
  )
  await expect(page.getByRole('button', { name: 'Show in folder', exact: true })).toBeVisible()
  await expect.poll(() => readdir(destination)).toEqual(['alpine-lake.jpg'])
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => {
      throw new Error('Remembered destination must avoid the picker.')
    }
  })
  await page.getByRole('button', { name: 'Export photo', exact: true }).click()
  await chooser.getByRole('button', { name: /Maximum quality/ }).click()
  await expect.poll(() => readdir(destination)).toEqual(['alpine-lake (2).jpg', 'alpine-lake.jpg'])
})

test(
  'Custom is keyboard-accessible at minimum size, persists only on acceptance, and Last custom survives restart',
  nativeExportCapture,
  async ({ irodori }) => {
    let { app, page } = irodori
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
    const destination = join(irodori.userDataDir, 'exports')
    await mkdir(destination)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, destination)
    const nativeWindow = await app.browserWindow(page)
    await nativeWindow.evaluate((w) => {
      w.unmaximize()
      w.setContentSize(1100, 700)
    })
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1100, 700])
    await activateButton(page.getByTestId('console-toggle'))
    await expect(page.getByTestId('console-panel')).toBeVisible()
    await activateButton(page.getByRole('button', { name: 'Export photo', exact: true }))
    await activateButton(page.getByRole('button', { name: /Custom…/ }))
    const custom = page.getByRole('dialog', { name: 'Custom JPEG export' })
    await expect(custom).toBeVisible()
    const sharpening = custom.getByRole('combobox', { name: 'Output sharpening', exact: true })
    await expect(sharpening).toHaveValue('off')
    await sharpening.selectOption('high')
    await custom.getByRole('combobox', { name: 'Output', exact: true }).selectOption('hdr')
    await expect(custom).toContainText('1 photo does not support HDR JPEG')
    await expect(custom.getByRole('button', { name: 'Export', exact: true })).toBeDisabled()
    await custom.getByRole('combobox', { name: 'Output', exact: true }).selectOption('sdr')
    await custom.getByRole('spinbutton', { name: 'JPEG quality value' }).fill('84')
    await custom.getByRole('spinbutton', { name: 'JPEG quality value' }).press('Escape')
    await expect(custom.getByRole('spinbutton', { name: 'JPEG quality value' })).toHaveValue('90')
    await custom.getByRole('spinbutton', { name: 'JPEG quality value' }).fill('84')
    await custom.getByRole('spinbutton', { name: 'JPEG quality value' }).press('Enter')
    await custom.getByRole('combobox', { name: 'Names', exact: true }).selectOption('sequence')
    await custom.getByLabel('Prefix', { exact: true }).fill('Trip-')
    await custom.getByRole('combobox', { name: 'Size', exact: true }).selectOption('longest')
    await custom.getByLabel('Longest edge (px)').fill('101')
    await activateButton(custom.getByRole('button', { name: 'Cancel', exact: true }))
    expect((await page.evaluate(() => window.irodori.getExportPreferences())).lastCustom).toBeNull()
    await activateButton(page.getByRole('button', { name: 'Export photo', exact: true }))
    await activateButton(page.getByRole('button', { name: /Custom…/ }))
    await expect(sharpening).toHaveValue('off')
    await sharpening.selectOption('low')
    await custom.getByRole('combobox', { name: 'Size', exact: true }).selectOption('longest')
    await custom.getByLabel('Longest edge (px)').fill('101')
    await custom.getByRole('spinbutton', { name: 'JPEG quality value' }).fill('83')
    await custom.getByRole('spinbutton', { name: 'JPEG quality value' }).press('Enter')
    await custom.getByRole('combobox', { name: 'Metadata', exact: true }).selectOption('none')
    await captureWindow(app, page, test.info().outputPath('export-custom-1100.png'))
    const box = await custom.boundingBox()
    expect(box!.height).toBeLessThanOrEqual(660)
    await activateButton(custom.getByRole('button', { name: 'Export', exact: true }))
    await expect(custom).toHaveCount(0)
    await expect.poll(() => readdir(destination)).toEqual(['alpine-lake.jpg'])
    ;({ app, page } = await irodori.restart())
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => {
        throw new Error('Unexpected picker after restart.')
      }
    })
    await activateButton(page.getByRole('button', { name: 'Export photo', exact: true }))
    await expect(page.getByRole('dialog')).toContainText('JPEG quality 83')
    await activateButton(page.getByRole('button', { name: /Custom…/ }))
    const reopened = page.getByRole('dialog', { name: 'Custom JPEG export' })
    await expect(
      reopened.getByRole('combobox', { name: 'Output sharpening', exact: true }),
    ).toHaveValue('low')
    await expect(reopened.getByRole('combobox', { name: 'Size', exact: true })).toHaveValue(
      'longest',
    )
    await activateButton(reopened.getByRole('button', { name: 'Back', exact: true }))
    await activateButton(page.getByRole('button', { name: /Last custom/ }))
    await expect.poll(() => readdir(destination)).toHaveLength(2)
    expect(
      (await page.evaluate(() => window.irodori.getExportPreferences())).lastCustom,
    ).toMatchObject({
      quality: 83,
      metadata: 'none',
      outputSharpening: 'low',
    })
  },
)

test('header export awaits pending ranges and includes unloaded photos hidden by a later Library filter', async ({
  irodori,
}) => {
  test.setTimeout(90000)
  await seedLargeBrowser(irodori.app, irodori.page, 125)
  const { app, page } = await irodori.restart()
  await page
    .getByRole('navigation', { name: 'Workspaces' })
    .getByRole('button', { name: 'Library', exact: true })
    .click()
  const references = await page.evaluate(
    (query) => window.irodori.getBrowseSection(query, '2026-10-04'),
    DEFAULT_BROWSE_QUERY,
  )
  await page.getByTestId(`browse-photo-${references[0].id}`).click()
  const hold = await holdBrowseSelections(app)
  try {
    await page.getByTestId(`browse-photo-${references[2].id}`).click({ modifiers: ['Shift'] })
    await expect.poll(() => hold.evaluate((h) => h.calls.length)).toBe(1)
    await page.getByRole('checkbox', { name: 'Select 4 October 2026', exact: true }).click()
    await page.getByRole('searchbox', { name: 'Search photos' }).fill(references.at(-1)!.filename)
    await expect(page.getByTestId('browse-selection-count')).toContainText('1 matching')
    await page.getByRole('button', { name: 'Export photo', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await hold.evaluate((h) => h.calls[0].release())
    await expect.poll(() => hold.evaluate((h) => h.calls.length)).toBe(2)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await hold.evaluate((h) => h.calls[1].release())
    await expect(page.getByRole('dialog')).toContainText('125 photos · 0 HDR · 125 SDR')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByTestId(`browse-photo-${references.at(-1)!.id}`).click({ button: 'right' })
    await expect(
      page.getByRole('menuitem', { name: 'Export this photo…', exact: true }),
    ).toBeVisible()
    await page.getByRole('menuitem', { name: 'Export this photo…', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('1 photo · 0 HDR · 1 SDR')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  } finally {
    await hold.evaluate((h) => h.restore())
    await hold.dispose()
  }
})

test('editing MCP shares export validation, opaque destination grants and retained job results', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
  const destination = join(irodori.userDataDir, 'exports')
  await mkdir(destination)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, destination)
  const grant = await page.evaluate(() => window.irodori.chooseExportDestination())
  const id = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
  const client = new Client({ name: 'export-test', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('scripts/editor-mcp.mjs')],
    env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: irodori.userDataDir },
  })
  try {
    await client.connect(transport)
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args })
      expect(result.isError).not.toBe(true)
      return result.structuredContent as Record<string, unknown>
    }
    expect(await call('irodori_get_export_capabilities')).toMatchObject({
      format: 'jpeg',
      hdr: 'iso-21496-1',
    })
    const preparation = await call('irodori_prepare_export', { ids: [id] })
    const rejected = await client.callTool({
      name: 'irodori_start_export',
      arguments: {
        exportRequest: {
          preparationId: preparation.id,
          destinationId: '/arbitrary/path',
          action: 'high',
        },
      },
    })
    expect(rejected.isError).toBe(true)
    const result = await call('irodori_start_export', {
      exportRequest: { preparationId: preparation.id, destinationId: grant!.id, action: 'high' },
    })
    await expect
      .poll(
        async () => (await call('irodori_get_export_results', { taskId: result.taskId })).results,
      )
      .toMatchObject([{ photoId: id, status: 'exported', outputName: 'alpine-lake.jpg' }])
    expect((await readFile(join(destination, 'alpine-lake.jpg'))).byteLength).toBeGreaterThan(100)
  } finally {
    await client.close()
    await transport.close()
  }
})
