import { openPreviewOptions } from './preview-options.helpers'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { PREVIEW_VERSION } from '../src/main/full-previews'
import { expect, test } from './electron.fixture'
import { choose, expectImportComplete, importPhotos } from './import.helpers'

interface HandoffGates {
  releaseFrame(): void
  releaseWorking(): void
}

async function openMinimumConsole(app: ElectronApplication, page: Page) {
  const nativeWindow = await app.browserWindow(page)
  await nativeWindow.evaluate((window) => {
    window.unmaximize()
    window.setContentSize(1100, 700)
  })
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1100, 700])
  if ((await page.getByTestId('console-toggle').getAttribute('aria-expanded')) !== 'true')
    await page.getByTestId('console-toggle').click()
}

async function expectCompactFooter(page: Page) {
  const controls = page.getByTestId('preview-view-controls')
  await expect(controls.getByTestId('preview-resolution')).toBeVisible()
  await expect(async () => {
    const [footer, navigation, view, status] = await Promise.all(
      ['preview-footer', 'group-navigation', 'preview-view-controls', 'preview-resolution'].map(
        (id) => page.getByTestId(id).boundingBox(),
      ),
    )
    if (!footer || !navigation || !view || !status)
      throw new Error(
        'The floating footer, navigation, view controls and status must have layout bounds.',
      )
    expect(footer.height).toBe(26)
    expect(footer.x).toBeGreaterThanOrEqual(0)
    expect(footer.y).toBeGreaterThanOrEqual(0)
    expect(footer.x + footer.width).toBeLessThanOrEqual(1100)
    expect(footer.y + footer.height).toBeLessThanOrEqual(700)
    expect(navigation.x + navigation.width).toBeLessThanOrEqual(view.x)
    for (const bounds of [navigation, view]) {
      expect(bounds.x).toBeGreaterThanOrEqual(footer.x)
      expect(bounds.y).toBeGreaterThanOrEqual(footer.y)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(footer.x + footer.width)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(footer.y + footer.height)
    }
    expect(status.x).toBeGreaterThanOrEqual(view.x)
    expect(status.y).toBeGreaterThanOrEqual(view.y)
    expect(status.x + status.width).toBeLessThanOrEqual(view.x + view.width)
    expect(status.y + status.height).toBeLessThanOrEqual(view.y + view.height)
    for (const element of [page.getByTestId('preview-footer'), controls])
      expect(await element.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  }).toPass()
}

async function tabToRetry(page: Page, retry: Locator) {
  await openPreviewOptions(page)
  await page.getByRole('combobox', { name: 'Preview display mode' }).focus()
  for (let step = 0; step < 24; step++) {
    await page.keyboard.press('Tab')
    if (await retry.evaluate((element) => element === document.activeElement)) break
  }
  await expect(retry).toBeFocused()
}

test('opens cached photos with only a matching blurred placeholder, including after reload', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page)
  const viewport = page.getByTestId('preview-viewport')
  // Both photos must have validated warm frames before rejecting further bitmap fetches.
  await page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }).click()
  await expect(viewport).toHaveAttribute('data-resolution', 'full')
  await page.getByRole('button', { name: 'Select mountain-ridge.jpg', exact: true }).click()
  await expect(viewport).toHaveAttribute('data-resolution', 'full')
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('preview:request')
    ipcMain.handle('preview:request', () => ({ error: 'Unexpected full-preview generation' }))
  })
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = async (...args) => {
      if (String(args[0]).includes('/full/')) throw new Error('Unexpected reload of a warm bitmap')
      return original(...args)
    }
  })
  await page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }).click()
  await expect(viewport).toHaveAttribute('data-resolution', 'full')
  await expect(page.getByTestId('main-preview')).toBeVisible()
  await expect(page.getByTestId('preview-placeholder')).toHaveCount(0)
  // Reload drops the bounded bitmap cache while preserving the leased disk cache.
  await page.addInitScript(() => {
    const original = window.fetch
    function gate() {
      let release!: () => void
      const promise = new Promise<void>((resolve) => {
        release = resolve
      })
      return { promise, release }
    }
    const frame = gate()
    const working = gate()
    Object.assign(window, {
      releaseFrame: frame.release,
      releaseWorking: working.release,
    } satisfies HandoffGates)
    window.fetch = async (...args) => {
      const url = String(args[0])
      if (url.includes('/full/')) await frame.promise
      if (url.includes('/linear/')) await working.promise
      return original(...args)
    }
  })
  await page.reload()
  const canvas = page.getByTestId('main-preview')
  const loading = page.getByText('Loading preview…', { exact: true })
  try {
    await expect(viewport).toHaveAttribute('data-resolution', 'placeholder')
    const placeholder = page.getByTestId('preview-placeholder')
    await expect(placeholder).toBeVisible()
    const placeholderUrl = (await placeholder.getAttribute('src'))!
    expect(placeholderUrl).toContain(`/placeholder/${PREVIEW_VERSION}/`)
    await expect(page.getByTestId('main-preview')).not.toBeVisible()
    await expect(viewport.locator('img[src*="/preview"]')).toHaveCount(0)
    await expect(placeholder).toHaveJSProperty('complete', true)
    await expect(loading).toBeHidden()
    await page.evaluate(() => (window as unknown as HandoffGates).releaseFrame())
    await expect(viewport).toHaveAttribute('data-resolution', 'full')
    await expect(canvas).toHaveAttribute(
      'data-src',
      placeholderUrl.replace('/placeholder/', '/full/'),
    )
    await expect(canvas).toHaveAttribute('data-backend', 'canvas2d')
    await expect(canvas).toHaveAttribute('data-presentation-serial', /[1-9]/)
    await expect(canvas).toBeVisible()
    await expect(placeholder).toHaveCount(0)
    await expect
      .poll(() =>
        page.evaluate(
          async () =>
            (await window.irodori.getPreviewDiagnostics()).presentation?.timings.firstUsefulMs,
        ),
      )
      .toBeGreaterThan(0)
    expect(
      await page.evaluate(
        async () =>
          (await window.irodori.getPreviewDiagnostics()).presentation?.timings.nativeEditingReadyMs,
      ),
    ).toBeUndefined()
    await page.evaluate(() => (window as unknown as HandoffGates).releaseWorking())
    await expect(canvas).toHaveAttribute('data-backend', 'webgl2')
    await expect(canvas).toHaveAttribute('data-presentation-serial', /[1-9]/)
    await expect(canvas).toBeVisible()
  } finally {
    await page.evaluate(() => {
      const gates = window as unknown as HandoffGates
      gates.releaseFrame()
      gates.releaseWorking()
    })
  }
})

// Delay the trusted handler, keeping actual cache, worker and protocol behavior behind the gate.
import { holdFullPreview } from './full-preview.helpers'

test('shows an error without camera JPEG fallback, retries, and repairs corrupt RGBA frames', async ({
  irodori,
}) => {
  const { app, page } = irodori
  const gate = await holdFullPreview(app)
  const liveError = 'Working preview generation failed while preparing live adjustments. '.repeat(8)
  const liveGate = await app.evaluateHandle(({ ipcMain }, liveError) => {
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    )._invokeHandlers
    const editing = handlers.get('preview:editing')!
    let fail = true
    ipcMain.removeHandler('preview:editing')
    ipcMain.handle('preview:editing', (...args) => (fail ? { error: liveError } : editing(...args)))
    return {
      succeed: () => {
        fail = false
      },
    }
  }, liveError)
  try {
    await gate.evaluate((control) => control.fail())
    // Inject failure without holding import completion behind a foreground preview lease.
    await gate.evaluate((control) => control.release())
    await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'], false)
    await expect(page.getByTestId('preview-resolution')).toContainText(
      'Full resolution unavailable',
    )
    await expect(page.getByTestId('main-preview')).not.toBeVisible()
    await expect(page.getByTestId('preview-viewport').locator('img')).toHaveCount(0)
    await gate.evaluate((control) => control.succeed())
    await page
      .getByTestId('preview-resolution')
      .getByRole('button', { name: 'Retry', exact: true })
      .click()
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
    await expect(page.getByRole('combobox', { name: 'Preview zoom' })).toHaveValue('fit')
    await openMinimumConsole(app, page)
    const status = page.getByTestId('preview-resolution')
    await expect(status).toContainText('Live preview unavailable')
    const retryLive = status.getByRole('button', { name: 'Retry live preview', exact: true })
    await expect(retryLive).toHaveAccessibleDescription('Live adjustments could not be prepared.')
    await expect(status).toHaveAttribute('title', 'Live adjustments could not be prepared.')
    await expectCompactFooter(page)
    await liveGate.evaluate((control) => control.succeed())
    await tabToRetry(page, retryLive)
    await page.keyboard.press('Enter')
    await expect(status).toHaveText('Full resolution')
    const url = new URL((await page.getByTestId('main-preview').getAttribute('data-src'))!)
    const [id, , version, revision] = url.pathname.slice(1).split('/')
    const cacheFile = join(
      irodori.userDataDir,
      'folder-library-v1',
      'cache',
      'previews',
      version,
      `${id}-${revision}`,
      'full.rgba',
    )
    // Same length bypasses the inexpensive file-size check and exercises the frame integrity check.
    const bytes = await readFile(cacheFile)
    await writeFile(cacheFile, Buffer.alloc(bytes.length))
    await app.evaluate(async ({ session }) => session.defaultSession.clearCache())
    await page.reload()
    await expect(page.getByTestId('preview-resolution')).toContainText(
      'Full resolution unavailable',
    )
    await expect(page.getByTestId('main-preview')).not.toBeVisible()
    await page
      .getByTestId('preview-resolution')
      .getByRole('button', { name: 'Retry', exact: true })
      .click()
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
    expect(await page.getByTestId('main-preview').getAttribute('data-src')).not.toBe(url.toString())
    // A broken quick preview must not prevent a valid full-resolution image from loading.
    await writeFile(
      join(irodori.userDataDir, 'folder-library-v1', 'cache', 'browsing', id, 'preview.jpg'),
      'Invalid JPEG',
    )
    await app.evaluate(async ({ session }) => session.defaultSession.clearCache())
    await page.reload()
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
    await expect(page.getByTestId('main-preview')).toBeVisible()
  } finally {
    await gate.evaluate((control) => control.release())
    await gate.dispose()
    await liveGate.dispose()
  }
})

test('accepts only the current photo after rapid navigation and permits imports while detail is pending', async ({
  irodori,
}, info) => {
  const { app, page } = irodori
  await importPhotos(app, page)
  await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
  const gate = await holdFullPreview(app)
  const cached = await app.evaluateHandle(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    )._invokeHandlers
    const original = handlers.get('preview:cached')!
    ipcMain.removeHandler('preview:cached')
    ipcMain.handle('preview:cached', () => ({ preview: null }))
    return {
      restore: () => {
        ipcMain.removeHandler('preview:cached')
        ipcMain.handle('preview:cached', original)
      },
    }
  })
  try {
    for (const filename of ['mountain-ridge.jpg', 'alpine-lake.jpg', 'mountain-ridge.jpg'])
      await page.getByRole('button', { name: `Select ${filename}`, exact: true }).click()
    await page.getByRole('button', { name: 'Import photos', exact: true }).click()
    await choose(app, page, ['tests/fixtures/photos/forest-light.jpg'])
    await expect(page.getByTestId('import-status')).toContainText('Ready to import')
    await page.getByRole('button', { name: 'Import 1 photos', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByTestId('task-progress')).toContainText('Importing')
    await expect(page.getByTestId('preview-filename')).toHaveText('mountain-ridge.jpg')
    await gate.evaluate((control) => control.release())
    await expectImportComplete(page)
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
    const { photos } = await page.evaluate(() => window.irodori.listPhotos())
    expect(photos).toHaveLength(3)
    const selected = photos.find((photo) => photo.filename === 'mountain-ridge.jpg')!
    await expect(page.getByTestId('main-preview')).toHaveAttribute(
      'data-src',
      new RegExp(`/${selected.id}/full/`),
    )
    const nativeWindow = await app.browserWindow(page)
    await nativeWindow.evaluate((window) => {
      window.unmaximize()
      window.setContentSize(1100, 700)
    })
    await page.getByTestId('console-toggle').click()
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1100, 700])
    const status = await page.getByTestId('preview-resolution').boundingBox()
    expect(status!.x + status!.width).toBeLessThan(1100)
    expect(status!.y + status!.height).toBeLessThan(700)
    await page.screenshot({ path: info.outputPath('full-preview-1100x700.png') })
  } finally {
    await gate.evaluate((control) => control.release())
    await gate.dispose()
    await cached.evaluate((control) => control.restore())
    await cached.dispose()
  }
})
