import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import type { IrodoriApi, Photo } from '../src/shared/contracts'
import type { PreviewPresentation } from '../src/shared/preview-diagnostics'
import { activateButton } from './button.helpers'
import { expect, test } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { foregroundTest } from './foreground'
import { holdFullPreview } from './full-preview.helpers'
import { choose, expectImportComplete, importPhotos } from './import.helpers'
import { navigateInspector, openInspectorTool } from './inspector.helpers'

// Match main's explicit Wayland backend selection; other platforms retain background coverage.
const nativeCapture =
  process.platform === 'linux' && Boolean(process.env.WAYLAND_DISPLAY)
    ? foregroundTest(
        'Hidden Wayland capturePage stays pending even with stayHidden and stayAwake; these real captures require a native window presented by the compositor.',
      )
    : {}

async function resizeWindow(app: ElectronApplication, page: Page, width: number, height: number) {
  await setEditorContentSize(app, page, width, height, true)
}

/** Capture through the launcher's hidden-safe native path without showing the window. */
async function captureWindow(app: ElectronApplication, page: Page, path: string) {
  const window = await app.browserWindow(page)
  const png = await window.evaluate(async (browserWindow) => {
    const image = await browserWindow.capturePage(undefined, {
      stayHidden: true,
      stayAwake: true,
    })
    if (image.isEmpty()) throw new Error('Workspace capture returned an empty native image.')
    return image.toPNG().toString('base64')
  })
  const bytes = Buffer.from(png, 'base64')
  if (!bytes.byteLength) throw new Error('Workspace capture returned an empty PNG.')
  await writeFile(path, bytes)
}

async function expectInsideWindow(locator: Locator, width: number, height: number) {
  await expect(locator).toBeVisible()
  // xterm fits in a ResizeObserver after the native window has resized.
  await expect(async () => {
    const bounds = await locator.boundingBox()
    expect(bounds).not.toBeNull()
    if (!bounds) throw new Error('The visible element must have layout bounds.')
    expect(bounds.width).toBeGreaterThan(0)
    expect(bounds.height).toBeGreaterThan(0)
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.y).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(height + 1)
  }).toPass({ timeout: 7500 })
}

async function expectCompactFooter(page: Page, width: number, height: number) {
  const footer = page.getByTestId('preview-footer')
  for (const id of ['preview-footer', 'preview-view-controls', 'zoom-controls'])
    await expectInsideWindow(page.getByTestId(id), width, height)
  await expect(async () => {
    const layout = await footer.evaluate((element) => ({
      bounds: element.getBoundingClientRect().toJSON(),
      children: Array.from(element.children)
        .map((child) => child.getBoundingClientRect().toJSON())
        .filter((bounds) => bounds.width && bounds.height),
      overflow: element.scrollWidth > element.clientWidth,
    }))
    expect(layout.overflow).toBe(false)
    for (const [index, bounds] of layout.children.entries()) {
      expect(bounds.x).toBeGreaterThanOrEqual(layout.bounds.x)
      expect(bounds.y).toBeGreaterThanOrEqual(layout.bounds.y)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(layout.bounds.x + layout.bounds.width + 1)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(
        layout.bounds.y + layout.bounds.height + 1,
      )
      for (const other of layout.children.slice(0, index))
        expect(
          bounds.left >= other.right - 1 ||
            other.left >= bounds.right - 1 ||
            bounds.top >= other.bottom - 1 ||
            other.top >= bounds.bottom - 1,
        ).toBe(true)
    }
  }).toPass({ timeout: 7500 })
}

async function expectViewportSize(page: Page, width: number, height: number) {
  await expect(async () => {
    const bounds = await page.getByTestId('preview-viewport').boundingBox()
    expect(bounds!.width).toBeGreaterThanOrEqual(width - 1)
    expect(bounds!.height).toBeGreaterThanOrEqual(height - 1)
  }).toPass({ timeout: 7500 })
}

test('starts the built desktop application with its isolated preload bridge', async ({
  irodori,
}) => {
  const { app, page } = irodori
  const packageInfo = JSON.parse(await readFile('package.json', 'utf8')) as { version: string }
  await expect(page).toHaveTitle('Irodori — Personal photo editing')
  await expect(page.getByText('Irodori', { exact: true })).toBeVisible()
  await expect(page.getByText('Personal photo editing', { exact: true })).toHaveCount(0)
  const navigation = page.getByRole('navigation', { name: 'Workspaces' })
  await expect(navigation.getByRole('button', { name: 'Editor', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  for (const name of ['Editor', 'Library'])
    await expect(navigation.getByRole('button', { name, exact: true }).locator('svg')).toHaveCount(
      1,
    )
  expect(page.url()).toMatch(/^file:\/\//)
  expect(app.windows()).toHaveLength(1)

  const nativeInfo = await app.evaluate(({ app }) => {
    return {
      version: app.getVersion(),
      name: app.getName(),
      platform: process.platform,
      userData: app.getPath('userData'),
      sessionData: app.getPath('sessionData'),
      noSandbox: app.commandLine.hasSwitch('no-sandbox'),
      debugPort: app.commandLine.getSwitchValue('remote-debugging-port'),
    }
  })
  expect(nativeInfo).toMatchObject({
    version: packageInfo.version,
    name: 'Irodori',
    userData: await realpath(irodori.userDataDir),
    sessionData: await realpath(irodori.userDataDir),
    noSandbox: false,
  })
  // Playwright owns an ephemeral debugging endpoint; the fixed MCP port is development-only.
  expect(nativeInfo.debugPort).not.toBe('9222')
  const bridge = await page.evaluate(async () => {
    const irodori = (window as unknown as { irodori: IrodoriApi }).irodori
    return {
      info: await irodori.getAppInfo(),
      keys: Object.keys(irodori),
      // The isolated editor has no selected RAW and cannot authorize a draft.
      inactiveFit: await irodori.editFit(crypto.randomUUID(), {
        serial: 1,
        revision: 1,
        exposureEv: 1,
        whiteBalance: { mode: 'as-shot' },
      }),
      hasRequire: 'require' in window,
      hasProcess: 'process' in window,
    }
  })
  expect(bridge).toEqual({
    info: { version: nativeInfo.version, platform: nativeInfo.platform },
    inactiveFit: null,
    keys: [
      'getAgentSession',
      'connectAgent',
      'chooseAgentExecutable',
      'writeAgentInput',
      'pasteAgentInput',
      'copyAgentSelection',
      'openAgentSignInLink',
      'openAgentSignIn',
      'copyAgentSignInLink',
      'resizeAgent',
      'interruptAgent',
      'acknowledgeAgentOutput',
      'onAgentState',
      'onAgentOutput',
      'onAgentContextQuery',
      'onAgentNavigation',
      'getResourceSettings',
      'setResourceSettings',
      'getResourcePolicy',
      'onImageResourceQuery',
      'getExportCapabilities',
      'getExportPreferences',
      'chooseExportDestination',
      'prepareExport',
      'disposeExportPreparation',
      'requestOutputProof',
      'cancelOutputProof',
      'releaseOutputProof',
      'startExport',
      'getExportResults',
      'showExportFolder',
      'getCollectionPolicy',
      'getWorkspaceState',
      'saveWorkspaceState',
      'onFlushWorkspace',
      'getGallerySummary',
      'getGalleryChunk',
      'getReviewSummary',
      'getReviewChunk',
      'locateReviewCandidate',
      'getBrowseSummary',
      'getBrowseChunk',
      'locateBrowsePhoto',
      'getBrowseRange',
      'getBrowseSection',
      'openDepthBlur',
      'editDepthBlur',
      'getDepthBlurSurface',
      'requestDepthBlurOverlayPhoto',
      'requestDepthBlurFrame',
      'releaseDepthBlur',
      'getRetouchStatus',
      'setRetouchEnabled',
      'setRetouchPhoto',
      'prepareRetouch',
      'generateRetouch',
      'setRetouchColorMatch',
      'cancelRetouch',
      'refineRetouchTexture',
      'discardRetouchTexture',
      'previewRetouch',
      'applyRetouch',
      'updateRetouch',
      'onRetouchProgress',
      'onRetouchProposal',
      'reportForegroundActivity',
      'getPhotoActionsContext',
      'listStacks',
      'getPhotoStack',
      'getStackMembers',
      'getStackSnapshot',
      'groupPhotos',
      'ungroupStack',
      'removeFromStack',
      'setStackCover',
      'setStackExpanded',
      'listGallery',
      'locateGalleryPhoto',
      'getGalleryRange',
      'groupCaptureSequences',
      'getActiveMergeReview',
      'getMergeDiagnostics',
      'createMergeReview',
      'updateMergeReview',
      'requestMergePreview',
      'chooseMergeDestination',
      'startMerge',
      'disposeMergeReview',
      'getMergeProvenance',
      'getPreviewDiagnostics',
      'reportPreviewPresentation',
      'getDisplayState',
      'refreshPreviewDisplay',
      'setPreviewPreference',
      'reportDisplayCapabilities',
      'onDisplayState',
      'onDisplayRefresh',
      'onWindowBlur',
      'getEditClipboard',
      'listEditCheckpoints',
      'getEditCheckpoint',
      'createEditCheckpoint',
      'renameEditCheckpoint',
      'deleteEditCheckpoint',
      'restoreEditCheckpoint',
      'prepareEditComparison',
      'requestEditComparisonFrame',
      'getEditComparisonPreview',
      'disposeEditComparison',
      'listPresets',
      'getPreset',
      'createPreset',
      'updatePreset',
      'deletePreset',
      'preparePresetApplication',
      'startPresetApplication',
      'disposePresetPreparation',
      'copyEdits',
      'preparePasteEdits',
      'disposePastePreparation',
      'startPasteEdits',
      'getEditApplicationResults',
      'onFlushEdits',
      'getPhotoStatistics',
      'getEdits',
      'getEditRecipe',
      'getEditCapabilities',
      'getEditingGuidance',
      'getPhotoPresentationContext',
      'getPhotoDiagnostics',
      'cancelPhotoDiagnostics',
      'getMaskPreview',
      'sampleCurveTone',
      'getCropContext',
      'getPreviewContext',
      'proposeWhiteBalance',
      'getPhotoPixel',
      'getObjectSelectionContext',
      'createObjectSelection',
      'acceptObjectSelection',
      'cancelObjectSelection',
      'prepareMaskCoverage',
      'cancelMaskCoverage',
      'getMaskContext',
      'sampleMaskRange',
      'mutateMasks',
      'cancelUpscaling',
      'updateEdits',
      'getEditHistory',
      'undoEdit',
      'redoEdit',
      'getLensSettings',
      'updateLensSettings',
      'getAppInfo',
      'startDesktopUpdates',
      'onDesktopUpdates',
      'checkForUpdates',
      'setAutomaticUpdates',
      'dismissUpdate',
      'openUpdateLink',
      'actOnUpdate',
      'getPerformanceSample',
      'getEditSaveStatus',
      'dismissEditSaveFailure',
      'listPhotos',
      'getEditedView',
      'saveEditedView',
      'prepareIdleView',
      'requestHdrPreview',
      'requestEditingPreview',
      'requestComparisonPreview',
      'requestCropPreview',
      'requestFullPreview',
      'releaseFullPreview',
      'updateFitViewport',
      'editFit',
      'onInteractiveFit',
      'onHdrFirstSurface',
      'releaseHdrFirstSurface',
      'getHdrMaskBackend',
      'renderHdrMask',
      'cancelHdrMask',
      'releaseHdrMask',
      'requestCachedFullPreview',
      'deletePhotos',
      'listTasks',
      'cancelTask',
      'dismissTask',
      'getTaskErrors',
      'listImportDevices',
      'chooseDevice',
      'requestReviewThumbnails',
      'openPhotoSources',
      'listPhotoFolders',
      'getFolderStatistics',
      'prepareFolderRemoval',
      'removePhotoFolder',
      'refreshPhotoFolders',
      'locatePhotoFolder',
      'setFolderWatching',
      'chooseImportDestination',
      'chooseSource',
      'getReview',
      'selectCandidates',
      'setImportOnlyMissing',
      'setImportVerificationMode',
      'importSelected',
      'cancelImport',
      'disposeImport',
      'onLibraryEvent',
    ],
    hasRequire: false,
    hasProcess: false,
  })
  await expect(page.getByTestId('app-version')).toContainText(nativeInfo.version)
  await expect(page.getByTestId('empty-library')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import photos', exact: true })).toBeEnabled()
  expect(await page.evaluate(() => window.irodori.listPhotos())).toEqual({ photos: [], total: 0 })
  await resizeWindow(app, page, 1100, 700)
  await activateButton(page.getByTestId('console-toggle'))
  await expectInsideWindow(page.getByTestId('empty-library'), 1100, 700)
  await expectCompactFooter(page, 1100, 700)
  await expect(page.getByTestId('preview-metadata')).toHaveCount(0)
  await expect(page.getByTestId('preview-resolution')).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Preview zoom' })).toBeDisabled()
})

test(
  'shares the title bar with native controls in both workspaces',
  foregroundTest('Measure native title bar insets in maximized and restored windows.'),
  async ({ irodori: { app, page } }) => {
    const native = await app.browserWindow(page)
    const navigation = page.getByRole('navigation', { name: 'Workspaces' })
    const header = page.locator('header').filter({ has: navigation })
    const settings = header.getByRole('button', { name: 'Settings' })
    const exportButton = header.getByRole('button', { name: 'Export photo' })
    const expectTitleBar = async () => {
      const current = navigation.locator('button[aria-current="page"]')
      const inactive = navigation.locator('button:not([aria-current])')
      await expect(header).toHaveCSS('height', '48px')
      await expect(header).toHaveCSS('-webkit-app-region', 'drag')
      await expect(navigation).toHaveCSS('-webkit-app-region', 'no-drag')
      await expect(settings).toHaveCSS('-webkit-app-region', 'no-drag')
      await expect(current).toHaveCSS('height', '48px')
      await expect(current).toHaveCSS('font-size', '12px')
      await expect(current).toHaveCSS('border-width', '0px')
      await expect(current).toHaveCSS('box-shadow', 'rgb(231, 199, 92) 0px -2px 0px 0px inset')
      await expect(inactive).toHaveCSS('box-shadow', 'none')
      await expect(inactive.locator('svg')).toHaveCSS('color', 'rgb(192, 192, 192)')
      await expect(async () => {
        const area = await page.evaluate(() => {
          const { windowControlsOverlay } = navigator as Navigator & {
            windowControlsOverlay: { getTitlebarAreaRect(): DOMRect }
          }
          const { left, right, height } = windowControlsOverlay.getTitlebarAreaRect()
          return { left, right, height, windowWidth: innerWidth }
        })
        expect(area.height).toBe(48)
        expect(area.right - area.left).toBeLessThan(area.windowWidth)
        const logo = (await header.locator('img').boundingBox())!
        const tabs = (await navigation.boundingBox())!
        const start = (await settings.boundingBox())!
        const end = (await exportButton.boundingBox())!
        expect(logo.x).toBeGreaterThanOrEqual(area.left + 16)
        expect(tabs.x - logo.x).toBeLessThan(140)
        expect(start.x - tabs.x - tabs.width).toBeGreaterThan(160)
        expect(end.x + end.width).toBeLessThanOrEqual(area.right - 16)
      }).toPass({ timeout: 5000 })

      // The first row outside the overlay must be brighter than the gutter
      // across the entire window, including directly below the native buttons.
      const strip = await page.screenshot({
        clip: { x: 0, y: 48, width: await page.evaluate(() => innerWidth), height: 3 },
        scale: 'css',
      })
      const { data, info } = await sharp(strip).removeAlpha().greyscale().raw().toBuffer({
        resolveWithObject: true,
      })
      expect(Math.min(...data.subarray(0, info.width))).toBeGreaterThan(
        Math.max(...data.subarray(2 * info.width)),
      )
    }

    await expect.poll(() => native.evaluate((window) => window.isMaximized())).toBe(true)
    await expectTitleBar()
    await resizeWindow(app, page, 1100, 700)
    await activateButton(page.getByTestId('console-toggle'))
    const library = navigation.getByRole('button', { name: 'Library' })
    await activateButton(library, 'pointer')
    await expect(library).toHaveAttribute('aria-current', 'page')
    await expectTitleBar()
    for (const [name, role] of [
      ['Actions', 'menu'],
      ['More open options', 'menu'],
      ['Import photos', 'dialog'],
    ] as const) {
      await activateButton(header.getByRole('button', { name, exact: true }), 'pointer')
      const popup = page.getByRole(role)
      await expectInsideWindow(popup, 1100, 700)
      expect((await popup.boundingBox())!.y).toBeGreaterThanOrEqual(48)
      await page.keyboard.press('Escape')
      await expect(popup).toBeHidden()
    }
    await activateButton(navigation.getByRole('button', { name: 'Editor' }))
    await expect(page.getByTestId('workspace')).toBeVisible()
  },
)

test(
  'compact metadata handles missing fields, long names and merged photos while panels scroll independently',
  nativeCapture,
  async ({ irodori }, info) => {
    const { app, page } = irodori
    const longCamera = 'Long camera name '.repeat(18),
      longLens = 'Long lens name '.repeat(22)
    const longFilename = `${'A photograph with a long descriptive filename '.repeat(4)}.jpg`
    const cases: {
      filename: string
      displayFilename?: string
      metadata: Partial<Photo>
      equipment: string[]
      exposure: string[]
    }[] = [
      {
        filename: 'alpine-lake.jpg',
        metadata: {
          camera: 'Camera body',
          lens: 'Zoom lens',
          shutter: '1/250 s',
          aperture: 'f/2.8',
          iso: '100',
        },
        equipment: ['Camera body', 'Zoom lens'],
        exposure: ['1/250 s', 'f/2.8', 'ISO 100'],
      },
      {
        filename: 'mountain-ridge.jpg',
        metadata: { lens: 'Prime lens', aperture: 'f/8' },
        equipment: ['Prime lens'],
        exposure: ['f/8'],
      },
      { filename: 'forest-light.jpg', metadata: {}, equipment: [], exposure: [] },
      {
        filename: 'coastal-dunes.jpg',
        displayFilename: longFilename,
        metadata: {
          camera: longCamera,
          lens: longLens,
          shutter: '1/8000 s',
          aperture: 'f/22',
          iso: '12800',
        },
        equipment: [longCamera, longLens],
        exposure: ['1/8000 s', 'f/22', 'ISO 12800'],
      },
      {
        filename: 'quiet-valley.jpg',
        metadata: {
          assetKind: 'derived',
          camera: 'Merge camera',
          shutter: '1/60 s',
          aperture: 'f/4',
          iso: '400',
        },
        equipment: ['Merge camera'],
        exposure: ['Merged photo'],
      },
    ]
    // Inject presentation metadata only; the real imports, edit service and preview remain in this isolated profile.
    await app.evaluate(({ ipcMain }, cases) => {
      const handlers = (
        ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
      )._invokeHandlers
      const photoMetadata = (photo: Photo) => {
        const entry = cases.find((c) => c.filename === photo.filename)
        return {
          ...photo,
          filename: entry?.displayFilename ?? photo.filename,
          camera: undefined,
          lens: undefined,
          shutter: undefined,
          aperture: undefined,
          iso: undefined,
          ...entry?.metadata,
        }
      }
      for (const channel of [
        'gallery:list',
        'gallery:chunk',
        'gallery:locate',
        'gallery:summary',
      ]) {
        const original = handlers.get(channel)!
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, async (...args) => {
          type Presentation = { photo?: Photo; entries?: { photo: Photo }[]; total: number }
          const envelope = (await original(...args)) as Presentation & {
            result?: Presentation | null
            stale?: boolean
          }
          const wrapped = channel === 'gallery:chunk' || channel === 'gallery:locate'
          const result = wrapped ? envelope.result : envelope
          if (!result) return envelope
          const updated = {
            ...result,
            total: result.total ? 1234567 : 0,
            ...(result.photo ? { photo: photoMetadata(result.photo) } : {}),
            ...(result.entries
              ? {
                  entries: result.entries.map((entry: { photo: Photo }) => ({
                    ...entry,
                    photo: photoMetadata(entry.photo),
                  })),
                }
              : {}),
          }
          return wrapped ? { ...envelope, result: updated } : updated
        })
      }
    }, cases)
    await importPhotos(
      app,
      page,
      cases.map((c) => `tests/fixtures/photos/${c.filename}`),
    )
    await resizeWindow(app, page, 1100, 700)
    await activateButton(page.getByTestId('console-toggle'))
    const metadata = page.getByTestId('preview-metadata')
    await navigateInspector(page, 'Lens corrections')
    const lens = page.getByRole('button', {
      name: 'Lens corrections',
      exact: true,
      includeHidden: true,
    })
    await expect(lens).toHaveAttribute('aria-expanded', 'true')
    await openInspectorTool(page, 'Metadata')
    for (const c of cases) {
      const filename = c.displayFilename ?? c.filename
      await activateButton(page.getByRole('button', { name: `Select ${filename}`, exact: true }))
      await expect(page.getByTestId('preview-filename')).toHaveText(filename)
      await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready')
      await expect(lens).toHaveAttribute('aria-expanded', 'true')
      await metadata.scrollIntoViewIfNeeded()
      await expectInsideWindow(page.getByTestId('inspector-scroll'), 1100, 700)
      await expect(metadata.getByTestId('preview-equipment').locator('span')).toHaveText(
        c.equipment,
      )
      await expect(metadata.getByTestId('preview-exposure').locator('span')).toHaveText(c.exposure)
      if (!c.equipment.length && !c.exposure.length)
        await expect(metadata).toHaveText('Metadata unavailable')
      if (c.filename === 'coastal-dunes.jpg') {
        await expect(page.getByTestId('preview-filename')).toHaveAttribute('title', longFilename)
        expect(
          await page.getByTestId('preview-filename').evaluate((e) => e.scrollWidth > e.clientWidth),
        ).toBe(true)
        for (const name of c.equipment) {
          const field = metadata.getByText(name, { exact: true })
          await expect(field).toHaveAttribute('title', name)
          expect(await field.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
        }
        await captureWindow(app, page, info.outputPath('compact-metadata-1100-console.png'))
      }
      expect(await metadata.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
      await expect(page.getByTestId('group-navigation')).toContainText('of 1234567')
      await expectCompactFooter(page, 1100, 700)
    }
    const rail = page.getByRole('tablist', { name: 'Editing groups' })
    expect(await rail.getByRole('tab').allTextContents()).toEqual([
      'Light',
      'Color',
      'Masks',
      'Retouch',
      'Blur',
      'Detail',
      'Geometry',
      'Upscaling',
      'Presets',
      'Versions',
      'Info',
    ])
    await expect(page.getByRole('tab', { name: 'Info', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const scrolling = await page.evaluate(() => {
      const inspector = document.querySelector<HTMLElement>('[data-testid="inspector-scroll"]')!
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid="photo-library"] *'),
      )
      const libraryScroll = candidates.find((e) => getComputedStyle(e).overflowY === 'auto')!
      const preview = document.querySelector<HTMLElement>('[data-testid="preview-viewport"]')!
      const before = preview.getBoundingClientRect().toJSON()
      const libraryTop = libraryScroll.scrollTop
      inspector.scrollTop = inspector.scrollHeight
      const inspectorTop = inspector.scrollTop
      libraryScroll.scrollTop = libraryScroll.scrollHeight
      return {
        libraryTop,
        inspectorTop,
        inspectorAfter: inspector.scrollTop,
        libraryAfter: libraryScroll.scrollTop,
        before,
        after: preview.getBoundingClientRect().toJSON(),
      }
    })
    expect(scrolling.inspectorTop).toBeGreaterThan(0)
    expect(scrolling.inspectorAfter).toBe(scrolling.inspectorTop)
    expect(scrolling.libraryAfter).toBeGreaterThan(scrolling.libraryTop)
    expect(scrolling.after).toEqual(scrolling.before)
    await activateButton(page.getByTestId('console-toggle'))
    await metadata.scrollIntoViewIfNeeded()
    await expectInsideWindow(page.getByTestId('inspector-scroll'), 1100, 700)
    await activateButton(page.getByTestId('console-toggle'))
    await metadata.scrollIntoViewIfNeeded()
    await expectInsideWindow(page.getByTestId('inspector-scroll'), 1100, 700)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.reload()
    await navigateInspector(page, 'Lens corrections')
    await expect(
      page.getByRole('button', { name: 'Lens corrections', exact: true }),
    ).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByTestId('lens-corrections')).toBeVisible()
  },
)

for (const [width, height, canvasWidth, canvasHeight, consoleCanvasHeight] of [
  [1100, 700, 474, 583, 403],
  [1280, 800, 622, 679, 463],
  [1440, 900, 782, 779, 563],
  [1920, 1080, 1262, 959, 743],
]) {
  test(
    `keeps the workspace and console usable at ${width} × ${height}`,
    nativeCapture,
    async ({ irodori }, testInfo) => {
      const { app, page } = irodori
      await importPhotos(app, page)
      await resizeWindow(app, page, width, height)
      for (const id of ['photo-library', 'workspace', 'adjustments-panel', 'console-toggle']) {
        await expectInsideWindow(page.getByTestId(id), width, height)
      }
      await expect(page.getByTestId('console-toggle')).toHaveAttribute('aria-expanded', 'false')
      await expect(page.getByTestId('console-panel')).toBeHidden()
      await expectViewportSize(page, canvasWidth, canvasHeight)
      await expectCompactFooter(page, width, height)
      await captureWindow(app, page, testInfo.outputPath(`workspace-${width}x${height}.png`))

      await activateButton(page.getByTestId('console-toggle'))
      await expect(page.getByTestId('console-toggle')).toHaveAttribute('aria-expanded', 'true')
      await expectInsideWindow(page.getByTestId('console-panel'), width, height)
      await expect(page.getByTestId('console-panel')).toContainText(/disconnected/i)
      await expect(page.getByTestId('console-panel').locator('.xterm')).toBeVisible()
      await expect(page.getByTestId('main-preview')).toBeVisible()
      await expectViewportSize(page, canvasWidth, consoleCanvasHeight)
      await expectCompactFooter(page, width, height)

      await resizeWindow(app, page, 1100, 700)
      for (const id of ['photo-library', 'workspace', 'adjustments-panel', 'console-panel']) {
        await expectInsideWindow(page.getByTestId(id), 1100, 700)
      }
      await expectInsideWindow(
        page.getByTestId('console-panel').locator('.xterm-screen'),
        1100,
        700,
      )
      await expectViewportSize(page, 474, 403)
      await resizeWindow(app, page, width, height)
      await expectInsideWindow(
        page.getByTestId('console-panel').locator('.xterm-screen'),
        width,
        height,
      )
      await captureWindow(app, page, testInfo.outputPath(`console-${width}x${height}.png`))

      await activateButton(page.getByTestId('console-toggle'))
      await expect(page.getByTestId('console-panel')).toBeHidden()
      await expect(page.getByTestId('console-toggle')).toHaveAttribute('aria-expanded', 'false')
      await expectViewportSize(page, canvasWidth, canvasHeight)
      const overflow = await page.evaluate(() => ({
        horizontal: document.documentElement.scrollWidth > innerWidth,
        vertical: document.documentElement.scrollHeight > innerHeight,
      }))
      expect(overflow).toEqual({ horizontal: false, vertical: false })
    },
  )
}

test('keeps loading, errors and keyboard retry inside the compact footer', async ({ irodori }) => {
  const { app, page } = irodori
  await resizeWindow(app, page, 1100, 700)
  await activateButton(page.getByTestId('console-toggle'))
  const gate = await holdFullPreview(app)
  try {
    await gate.evaluate((control) => control.fail())
    await activateButton(page.getByRole('button', { name: 'Import photos', exact: true }))
    await choose(app, page, ['tests/fixtures/photos/alpine-lake.jpg'], 'photos', 'keyboard')
    await expect(page.getByTestId('import-status')).toContainText('Ready to import')
    await activateButton(page.getByRole('button', { name: 'Import 1 photos', exact: true }))
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const status = page.getByTestId('preview-resolution')
    await expect(status).toContainText('Loading full resolution…')
    await expect(status).toHaveAttribute('title', 'Loading the full-resolution image.')
    await expectViewportSize(page, 474, 403)
    await expectCompactFooter(page, 1100, 700)
    // Release before waiting for import completion: the held preview owns foreground admission.
    await gate.evaluate((control) => control.release())
    await expectImportComplete(page)
    await expect(status).toContainText('Full resolution unavailable')
    await expect(status).toHaveAttribute('aria-description', 'Preview generation timed out.')
    await expectCompactFooter(page, 1100, 700)
    await expectViewportSize(page, 474, 403)
    await gate.evaluate((control) => control.succeed())
    const retry = status.getByRole('button', { name: 'Retry', exact: true })
    await retry.focus()
    await expect(retry).toBeFocused()
    await retry.press('Enter')
    await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-resolution', 'full')
    await expect(status).toHaveAttribute('title', /1920 × 1280 · sRGB · Original preserved/)
    await expectCompactFooter(page, 1100, 700)
  } finally {
    await gate.evaluate((control) => control.release())
    await gate.dispose()
  }
})

test('display details describe only a matching presented frame and fit at minimum size', async ({
  irodori,
}) => {
  const { app, page } = irodori
  await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'])
  await resizeWindow(app, page, 1100, 700)
  await activateButton(page.getByTestId('console-toggle'))
  const { photos } = await page.evaluate(() => window.irodori.listPhotos())
  const target = await page.evaluate(() => window.irodori.getDisplayState())
  const display = page.getByRole('combobox', { name: 'Preview display mode' })
  await expect(display.locator('option:checked')).toHaveText('Auto · SDR')
  const summary = page.getByLabel('Display details')
  await summary.press('Enter')
  const popover = summary.locator('..').locator(':scope > div')
  const cases: {
    label: string
    frame: string
    presentation: Partial<PreviewPresentation>
  }[] = [
    { label: 'SDR', frame: 'sRGB · 8-bit', presentation: { backend: 'legacy' } },
    {
      label: 'HDR',
      frame: 'display-p3 · Float32',
      presentation: { backend: 'webgpu-hdr', mode: 'hdr' },
    },
    {
      label: 'SDR fallback',
      frame: 'sRGB · 8-bit',
      presentation: { backend: 'canvas2d-hdr-sdr' },
    },
    {
      label: 'Loading',
      frame: 'Preparing',
      presentation: { backend: 'webgpu-hdr', stage: 'loading' },
    },
    {
      label: 'Unavailable',
      frame: 'Unavailable',
      presentation: { backend: 'webgpu-hdr', stage: 'failed' },
    },
    { label: 'Loading', frame: 'Preparing', presentation: { photoId: 'another-photo' } },
    { label: 'Loading', frame: 'Preparing', presentation: { targetGeneration: -1 } },
  ]
  for (const [index, c] of cases.entries()) {
    const generation = target.generation + 1000 + index
    // Presentation contract fixtures test labels without processing HDR or claiming hardware support.
    // Their generation is separate from main's real target, so normal frame reports cannot replace them.
    await app.evaluate(
      ({ BrowserWindow }, state) =>
        BrowserWindow.getAllWindows()[0].webContents.send('display:state', state),
      {
        ...target,
        generation,
        requested: 'hdr' as const,
        mode: 'hdr' as const,
        colorSpace: 'display-p3' as const,
        peak: 8,
        presentation: {
          photoId: photos[0].id,
          revision: 0,
          targetGeneration: generation,
          backend: 'legacy' as const,
          mode: 'sdr' as const,
          stage: 'presented' as const,
          reason: 'Presentation fixture.',
          timings: {},
          ...c.presentation,
        },
      },
    )
    await expect(display.locator('option:checked')).toHaveText(
      c.label === 'HDR' ? 'HDR' : `HDR · ${c.label}`,
    )
    await expect(summary).toHaveAccessibleDescription(c.label)
    await expect(popover.getByText(`Frame: ${c.frame}`, { exact: true })).toBeVisible()
    await expectInsideWindow(popover, 1100, 700)
    await expectInsideWindow(page.getByTestId('preview-filename'), 1100, 700)
    await expectCompactFooter(page, 1100, 700)
  }
  await summary.press('Enter')
  await expect(popover).toBeHidden()
})

test('supports visible keyboard focus, photo selection, and adjustment groups', async ({
  irodori,
}) => {
  const { page } = irodori
  await importPhotos(irodori.app, page)
  // Parallel preparation can publish either fixture first; keyboard order follows the gallery.
  const photos = page.locator('[data-testid^="photo-card-"]')
  await expect(photos).toHaveCount(2)
  const firstPhoto = photos.nth(0)
  const secondPhoto = photos.nth(1)
  await firstPhoto.click()
  const editorGrid = page.getByTestId('editor-photo-scroll')
  await editorGrid.focus()
  await page.keyboard.press('ArrowDown')
  await expect(secondPhoto).toHaveAttribute('data-focused', 'true')
  await expect(editorGrid).toBeFocused()
  const focusStyle = await editorGrid.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      focusVisible: element.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
    }
  })
  expect(focusStyle.focusVisible).toBe(true)
  expect(focusStyle.outlineStyle).not.toBe('none')
  expect(focusStyle.outlineWidth).toBeGreaterThan(0)
  await expect(secondPhoto).toHaveAttribute('aria-pressed', 'true')

  const lightGroup = page.getByRole('button', { name: 'Light', exact: true })
  await lightGroup.click()
  await expect(lightGroup).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('slider', { name: 'Exposure', exact: true })).toBeHidden()
  await lightGroup.press('Enter')
  await expect(lightGroup).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('slider', { name: 'Exposure', exact: true })).toBeVisible()
})

test('histogram shows compact preparation failures inside the section', async ({ irodori }) => {
  const held = await irodori.app.evaluateHandle(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    )._invokeHandlers
    const original = handlers.get('preview:editing')!
    ipcMain.removeHandler('preview:editing')
    ipcMain.handle('preview:editing', () => ({ error: 'Preparation failed for test.' }))
    return {
      restore: () => {
        ipcMain.removeHandler('preview:editing')
        ipcMain.handle('preview:editing', original)
      },
    }
  })
  await expect(irodori.page.locator('#histogram').getByRole('status')).toHaveText(
    'Preparing histogram…',
  )
  await importPhotos(irodori.app, irodori.page)
  await expect(irodori.page.locator('#histogram').getByRole('status')).toHaveText(
    'Histogram unavailable',
  )
  await expect(irodori.page.locator('#histogram').getByRole('status')).toHaveAttribute(
    'title',
    'Live adjustments could not be prepared.',
  )
  await expect(irodori.page.getByRole('slider', { name: 'Histogram tonal value' })).toBeVisible()
  await expect(irodori.page.getByRole('button', { name: 'Inspect center pixel' })).toHaveCount(0)
  await expect(irodori.page.locator('#histogram details')).toHaveCount(0)
  await held.evaluate((gate) => gate.restore())
  await held.dispose()
  await irodori.page.addInitScript(() => {
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (String(url).includes('analysis-worker'))
          this.addEventListener('message', (event) => {
            if (!event.data.statistics) return
            event.stopImmediatePropagation()
            this.dispatchEvent(
              new MessageEvent('message', {
                data: {
                  generation: event.data.generation,
                  identity: event.data.identity,
                  error: 'Analysis failed for test.',
                  done: true,
                },
              }),
            )
          })
      }
    }
  })
  await irodori.page.reload()
  await expect(irodori.page.locator('#histogram').getByRole('status')).toHaveText(
    'Histogram unavailable',
  )
  await expect(irodori.page.locator('#histogram').getByRole('status')).toHaveAttribute(
    'title',
    'Analysis failed for test.',
  )
})
