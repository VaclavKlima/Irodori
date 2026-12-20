import { expect, test } from '@playwright/test'
import { execFileSync, fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import sharp from 'sharp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import {
  assertTestWindowPolicy,
  launchPackagedTestElectron,
} from '../scripts/electron-test-launch.mjs'
import maskReference from '../native/irodori-cpu-render/mask-reference.json' with { type: 'json' }
import rawSources from '../vendor/libraw/sources.json' with { type: 'json' }
import type {
  PreviewResult,
  PreviewWorkerRequest,
  PreviewWorkerResponse,
} from '../src/main/preview-types'
import { validatePrimary } from '../src/main/export/jpeg'
import { defaultExportOptions, type ExportOptions } from '../src/shared/export'
import { agentCliFixture } from './agent-cli.helpers'
import { readGainJpeg } from './export-reference'
import { registeredFixtureSource } from './folder-storage.helpers'
import { foregroundTest, requiresForeground } from './foreground'
import { importPhotos } from './import.helpers'
import { completedTask } from './professional-editing-acceptance.helpers'
import { captureWindow } from './window-capture.helpers'
import { navigateInspector } from './inspector.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { verifySplitDrag } from './split-divider.helpers'
import { skyModelNotice } from '../src/shared/sky-model-license'

const executable =
  process.env.IRODORI_PACKAGED_EXECUTABLE ??
  resolve(
    process.platform === 'darwin'
      ? `dist/Irodori-darwin-${process.arch}/Irodori.app/Contents/MacOS/Irodori`
      : `dist/Irodori-linux-${process.arch}/irodori`,
  )

function productionModules(directory: string) {
  return execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], {
    cwd: directory,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .map((path) => relative(directory, path))
    .filter(Boolean)
    .sort()
}

test(
  'packaged application starts offline, imports RAW, exports mask edits and reopens its HDR JPEG and HEIC after restart',
  foregroundTest(
    'Actual host-native packaged startup and desktop identity require the original packaged main entry in the foreground.',
  ),
  // eslint-disable-next-line no-empty-pattern -- This test launches the packaged executable through the shared launcher.
  async ({}, info) => {
    requiresForeground(test, 'Packaged startup uses the original production entry.')
    test.setTimeout(180000)
    test.skip(
      !(await access(executable).then(
        () => true,
        () => false,
      )),
      'Build the host-native application with npm run package:desktop first.',
    )
    const profile = await mkdtemp(join(tmpdir(), 'irodori-package-test-'))
    let session: Awaited<ReturnType<typeof launchPackagedTestElectron>> | undefined
    let nativeStderr: Buffer = Buffer.alloc(0)
    const retainStderr = (part: Buffer) => {
      nativeStderr = Buffer.concat([nativeStderr, part.subarray(-65536)]).subarray(-65536)
    }
    try {
      session = await launchPackagedTestElectron({
        executablePath: executable,
        userDataDir: profile,
        artifacts: info.outputPath('startup'),
      })
      session.child.stderr?.on('data', retainStderr)
      const { app } = session,
        page = await app.firstWindow()
      await expect(page.getByTestId('workspace')).toBeVisible()
      const fonts = await page.evaluate(async () => {
        const loaded = await document.fonts.load('600 12px Lato')
        return loaded.map((face) => ({
          family: face.family,
          weight: face.weight,
          status: face.status,
        }))
      })
      expect(fonts).toEqual(
        expect.arrayContaining([{ family: 'Lato', weight: '600', status: 'loaded' }]),
      )
      expect(page.url().startsWith('file:')).toBe(true)
      const runtime = await app.evaluate(({ app, BrowserWindow }) => ({
        root: app.getAppPath(),
        packaged: app.isPackaged,
        name: app.getName(),
        version: app.getVersion(),
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        v8: process.versions.v8,
        security: (
          BrowserWindow.getAllWindows()[0].webContents as unknown as {
            getLastWebPreferences: () => Record<string, unknown>
          }
        ).getLastWebPreferences(),
      }))
      expect(runtime.packaged).toBe(true)
      expect(runtime.name).toBe('Irodori')
      expect(runtime).toMatchObject({
        electron: maskReference.electron,
        chromium: maskReference.chromium,
        v8: maskReference.v8,
      })
      expect(runtime.security).toMatchObject({
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      })
      expect(runtime.root).toContain(
        join(process.platform === 'darwin' ? 'Resources' : 'resources', 'app'),
      )
      for (const name of ['LICENSE', 'NOTICE'])
        expect(await readFile(join(runtime.root, name), 'utf8')).toBe(await readFile(name, 'utf8'))
      expect((await readdir(join(runtime.root, 'out/main/heic'))).sort()).toEqual([
        'LICENSE-MIT',
        'SHA256SUMS',
        'irodori-heic',
      ])
      expect(
        (await page.evaluate(() => window.irodori.getExportCapabilities())).heic,
      ).toMatchObject({
        available: true,
        codec: 'heic-system-v1',
      })
      for (const path of [
        'out/main/preview-worker.js',
        'out/main/catalog-worker.js',
        'out/main/export-worker.js',
        'out/main/merge-worker.js',
        'out/main/object-selection-worker.js',
        'out/main/mask-edge-worker.js',
        'out/main/object-selection-model/manifest.json',
        'node_modules/sharp/package.json',
        'node_modules/webgpu/package.json',
        'node_modules/onnxruntime-node/package.json',
      ])
        await access(join(runtime.root, path))
      expect(
        JSON.parse(
          await readFile(join(runtime.root, 'node_modules/onnxruntime-node/package.json'), 'utf8'),
        ).version,
      ).toBe('1.31.1')
      const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
      expect(runtime.version).toBe(lock.packages[''].version)
      const sourceRoot = join(runtime.root, 'sources/libraw')
      for (const source of [rawSources.libraw, rawSources.wrapper]) {
        expect(
          createHash('sha256')
            .update(await readFile(join(sourceRoot, 'vendor/libraw/sources', source.archive)))
            .digest('hex'),
        ).toBe(source.sha256)
      }
      for (const file of [
        'scripts/native-raw/build-linux.mjs',
        'vendor/libraw/rebuild.sh',
        ...rawSources.nativeHostFiles.map((name) => `native/raw-source/${name}`),
      ]) {
        expect(await readFile(join(sourceRoot, file), 'utf8')).toBe(await readFile(file, 'utf8'))
      }
      const shipped = productionModules(runtime.root)
      expect(shipped).toEqual(productionModules(process.cwd()))
      const onnxBinaries = join(runtime.root, 'node_modules/onnxruntime-node/bin/napi-v6')
      expect(await readdir(onnxBinaries)).toEqual([process.platform])
      expect(await readdir(join(onnxBinaries, process.platform))).toEqual([process.arch])
      for (const file of [
        'onnxruntime/LICENSE',
        'onnxruntime/ThirdPartyNotices.txt',
        'sharp-libvips/GPL-3.0.txt',
        'sharp-libvips/LGPL-3.0.txt',
        'sharp-libvips/THIRD-PARTY-NOTICES.md',
      ]) {
        expect(await readFile(join(runtime.root, 'licenses/desktop-runtime', file), 'utf8')).toBe(
          await readFile(join('assets/app/licenses/desktop-runtime', file), 'utf8'),
        )
      }
      for (const path of shipped) {
        expect(
          JSON.parse(await readFile(join(runtime.root, path, 'package.json'), 'utf8')).version,
          path,
        ).toBe(lock.packages[path].version)
      }
      const nativeHost =
        (process.platform === 'linux' && process.arch === 'x64') ||
        (process.platform === 'darwin' && process.arch === 'arm64')
      expect(await readdir(join(runtime.root, 'out/main/ultrahdr/native'))).toEqual(
        nativeHost ? [`${process.platform}-${process.arch}`] : [],
      )
      if (nativeHost)
        expect(await page.evaluate(() => window.irodori.getHdrMaskBackend())).toBe('native')
      for (const path of ['tests', 'assets/tests', 'node_modules/electron', 'app.asar'])
        expect(
          await access(join(runtime.root, path)).then(
            () => true,
            () => false,
          ),
        ).toBe(false)
      const rendererAssets = await readdir(join(runtime.root, 'out/renderer/assets'))
      expect(rendererAssets.some((name) => /^(?:hdr-)?presentation-worker-/.test(name))).toBe(false)
      expect(
        rendererAssets.some((name) =>
          /native-cpu-client|hdr-cpu-presenter|^(?:native-mask-parity|mask-portability|mask-photo-portability)-/.test(
            name,
          ),
        ),
      ).toBe(false)
      await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'])
      const photo = (await page.evaluate(() => window.irodori.listPhotos())).photos[0]
      expect(photo).toMatchObject({ camera: 'ZV-1', previewSource: 'embedded' })
      const original = await readFile('tests/fixtures/sony-zv1.ARW')
      const source = registeredFixtureSource(join(profile, 'folder-library-v1'), photo.id)
      expect((await readFile(source)).equals(original)).toBe(true)

      const comparison = page.getByRole('group', { name: 'Preview comparison' })
      await comparison.getByRole('button', { name: 'Split', exact: true }).click()
      await verifySplitDrag(app, page)
      await comparison.getByRole('button', { name: 'After', exact: true }).click()
      await expect(page.getByTestId('main-preview')).toHaveAttribute('data-comparison', 'after')

      // Reopen the output from an external photo folder, never from the app's private profile.
      const destination = info.outputPath('package-exports')
      await mkdir(destination)
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, destination)
      const grant = await page.evaluate(() => window.irodori.chooseExportDestination())
      expect(grant?.available).toBe(true)
      const exportedFile = async (job: string) => {
        expect(await completedTask(page, job)).toMatchObject({
          status: 'completed',
          export: { exported: 1, failed: 0 },
        })
        const { results } = await page.evaluate((id) => window.irodori.getExportResults(id), job)
        expect(results).toHaveLength(1)
        expect(results[0]).toMatchObject({ status: 'exported', photoId: photo.id })
        return join(destination, results[0].outputName!)
      }
      const publish = async (options: ExportOptions) => {
        const job = await page.evaluate(
          async ({ id, destinationId, options }) => {
            const preparation = await window.irodori.prepareExport([id])
            return window.irodori.startExport({
              preparationId: preparation.id,
              destinationId,
              action: 'custom',
              options,
            })
          },
          { id: photo.id, destinationId: grant!.id, options },
        )
        return exportedFile(job)
      }
      const exportQ100FromEditor = async (action: 'maximum' | 'custom') => {
        const exportIds = () =>
          page.evaluate(async () =>
            (await window.irodori.listTasks()).filter((t) => t.kind === 'export').map((t) => t.id),
          )
        const previous = new Set(await exportIds())
        await page.getByRole('button', { name: 'Export photo', exact: true }).click()
        const chooser = page.getByRole('dialog', { name: 'Export photos', exact: true })
        if (action === 'maximum')
          await chooser.getByRole('button', { name: /Maximum quality/ }).click()
        else {
          await chooser.getByRole('button', { name: /Custom…/ }).click()
          const custom = page.getByRole('dialog', { name: 'Custom JPEG export' })
          await custom.getByRole('combobox', { name: 'Output', exact: true }).selectOption('hdr')
          const quality = custom.getByRole('spinbutton', { name: 'JPEG quality value' })
          await quality.fill('100')
          await quality.press('Enter')
          await custom.getByRole('button', { name: 'Export', exact: true }).click()
        }
        await expect(page.getByRole('dialog')).toHaveCount(0)
        const jobs = (await exportIds()).filter((id) => !previous.has(id))
        expect(jobs).toHaveLength(1)
        return exportedFile(jobs[0])
      }
      const maximum = await exportQ100FromEditor('maximum')
      const maximumBytes = await readFile(maximum)
      const fingerprint = createHash('sha256').update(maximumBytes).digest('hex')
      const customHdr = await exportQ100FromEditor('custom')
      expect(maximumBytes.equals(await readFile(customHdr)), 'Maximum and explicit HDR Q100').toBe(
        true,
      )
      const directSdr = await publish({ ...defaultExportOptions, output: 'sdr', quality: 100 })
      validatePrimary(maximumBytes, await readFile(directSdr))
      const heic = await publish({
        ...defaultExportOptions,
        format: 'heic',
        output: 'hdr',
        size: { mode: 'longest', edge: 1201 },
      })
      expect(heic).toMatch(/\.heic$/)
      expect(await sharp(heic).metadata()).toMatchObject({
        format: 'heif',
        compression: 'hevc',
        width: 1201,
        height: 802,
      })
      const { metadata, gain } = readGainJpeg(maximumBytes)
      expect(metadata.sdrOffset).toEqual([1 / 64, 1 / 64, 1 / 64])
      expect(metadata.hdrOffset).toEqual(metadata.sdrOffset)
      expect(metadata.alternateHeadroom).toBeGreaterThan(0)
      for (const bytes of [maximumBytes, gain])
        expect(await sharp(bytes).metadata()).toMatchObject({
          width: 5422,
          height: 3622,
          channels: 3,
        })

      // Q100 above uses the ordinary package policy. The separate full-RAW
      // object model needs more than the Automatic 2 GiB unknown-GPU budget.
      const beforeSelection = await page.evaluate(() => window.irodori.getResourceSettings())
      const needsSelectionBudget = beforeSelection.policy.vram.basis === 'automatic-unknown-gpu'
      if (needsSelectionBudget) {
        const selected = await page.evaluate(
          (settings) => window.irodori.setResourceSettings({ ...settings, vramMiB: 4096 }),
          beforeSelection.settings,
        )
        expect(selected.policy.vram.effectiveBytes).toBe(4096 * 1024 ** 2)
      }
      const selection = await page.evaluate(async (photoId) => {
        const context = await window.irodori.getObjectSelectionContext(photoId, 0)
        const proposal = await window.irodori.createObjectSelection({
          photoId,
          expectedRevision: 0,
          gridIdentity: context.gridIdentity,
          prompts: {
            box: [0.2, 0.15, 0.85, 0.8],
            positivePoints: [[0.5, 0.5]],
            negativePoints: [],
          },
        })
        return {
          proposalId: proposal.id,
          maskId: proposal.mask.id,
          modelIdentity: proposal.modelIdentity,
          width: context.geometry.canonicalWidth,
          height: context.geometry.canonicalHeight,
          base: proposal.mask.base && {
            hash: proposal.mask.base.hash,
            width: proposal.mask.base.width,
            height: proposal.mask.base.height,
          },
        }
      }, photo.id)
      expect(selection.modelIdentity).toBe('sam2.1-hiera-tiny-f32-labels-v1')
      expect(selection.base).toMatchObject({ width: selection.width, height: selection.height })
      expect(selection.base?.hash).toMatch(/^[a-f0-9]{64}$/)
      const accepted = await page.evaluate(
        (request) => window.irodori.acceptObjectSelection(request),
        { photoId: photo.id, proposalId: selection.proposalId, expectedRevision: 0 },
      )
      expect(accepted.revision).toBe(1)
      const edited = await page.evaluate(
        ({ photoId, maskId, revision }) =>
          window.irodori.mutateMasks(photoId, revision, {
            operations: [
              {
                kind: 'update',
                id: maskId,
                edge: { featherPx: 2, shiftPx: 1 },
                light: { exposureEv: 0.25 },
                color: {
                  vibrance: 12,
                  colorMixer: { ranges: { blue: { luminance: -20 } } },
                  colorGrading: { tones: { highlights: { hue: 35, saturation: 8 } } },
                },
              },
            ],
          }),
        { photoId: photo.id, maskId: selection.maskId, revision: accepted.revision },
      )
      expect(edited.revision).toBe(2)
      expect(edited.settings.maskStack[0]).toMatchObject({
        id: selection.maskId,
        base: selection.base,
        edge: { featherPx: 2, shiftPx: 1 },
        light: { exposureEv: 0.25 },
        color: {
          vibrance: 12,
          colorMixer: { ranges: { blue: { luminance: -20 } } },
          colorGrading: { tones: { highlights: { hue: 35, saturation: 8 } } },
        },
      })
      const coverage = await page.evaluate(
        async ({ photoId, maskId, revision }) => {
          const prepared = await window.irodori.prepareMaskCoverage({
            photoId,
            revision,
            maskIds: [maskId],
          })
          const asset = prepared.coverages[maskId]
          return {
            width: asset.width,
            height: asset.height,
            hash: asset.hash,
            key: asset.key,
            encodedBytes:
              (asset.pngBase64.length / 4) * 3 -
              (asset.pngBase64.endsWith('==') ? 2 : asset.pngBase64.endsWith('=') ? 1 : 0),
          }
        },
        { photoId: photo.id, maskId: selection.maskId, revision: edited.revision },
      )
      expect(coverage).toMatchObject({ width: selection.width, height: selection.height })
      expect(coverage.hash).toMatch(/^[a-f0-9]{64}$/)
      expect(coverage.encodedBytes).toBeGreaterThan(0)
      const savedHistory = await page.evaluate(async (photoId) => {
        const { revision, settings, cursor, snapshots, canUndo, canRedo } =
          await window.irodori.getEditHistory(photoId)
        return { revision, settings, cursor, snapshots, canUndo, canRedo }
      }, photo.id)
      expect(savedHistory.snapshots).toHaveLength(3)
      await info.attach('packaged-object-selection-and-mask-edges', {
        contentType: 'application/json',
        body: JSON.stringify({ ...selection, revision: edited.revision, coverage }),
      })
      const editedSdr = await publish({
        ...defaultExportOptions,
        output: 'sdr',
        size: { mode: 'longest', edge: 320 },
        metadata: 'none',
      })
      const exported = await sharp(editedSdr).metadata()
      expect(exported.format).toBe('jpeg')
      expect(Math.max(exported.width!, exported.height!)).toBe(320)
      if (needsSelectionBudget)
        await page.evaluate(
          (settings) => window.irodori.setResourceSettings(settings),
          beforeSelection.settings,
        )
      await page.getByTestId('console-toggle').click()
      await setEditorContentSize(app, page, 1100, 700)
      await captureWindow(app, page, info.outputPath('packaged-minimum.png'))
      await navigateInspector(page, 'Masks')
      await page.getByRole('button', { name: 'Create mask', exact: true }).click()
      const chooser = page.getByRole('menu', { name: 'Create mask', exact: true })
      const sky = chooser.getByRole('menuitem', { name: 'Select Sky', exact: true })
      await expect(sky).toBeEnabled()
      await expect(sky).toHaveAccessibleDescription(skyModelNotice)
      await expect(sky.getByText(skyModelNotice, { exact: true })).toBeInViewport({ ratio: 1 })
      await expect(
        chooser.getByRole('menuitem', { name: 'Select Background', exact: true }),
      ).not.toHaveAccessibleDescription(/noncommercial/i)
      await captureWindow(app, page, info.outputPath('packaged-select-sky-terms.png'))
      await page.keyboard.press('Escape')
      // Start the packaged PTY worker with a local stand-in, never a user's CLI or account.
      const fixture = await agentCliFixture(
        profile,
        '0.174.0',
        {},
        {
          featureDefaults: { daemon_updates: true, in_app_updates: true },
          ignoredFeatures: ['daemon_updates'],
        },
      )
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, fixture)
      expect(await page.evaluate(() => window.irodori.chooseAgentExecutable())).toBe(true)
      await page.getByRole('button', { name: 'Connect Codex', exact: true }).click()
      await expect(page.locator('.xterm-rows')).toContainText('IRODORI TEST CODEX')
      await page.getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(page.locator('.xterm-rows')).toContainText('INTERRUPTED')

      // Exercise the exact shipped Node binary, dependencies and worker with explicit decoder fallback.
      const platform = process.platform === 'win32' ? 'win' : process.platform
      const nodePackage = `node_modules/node-${platform}-${process.arch}`
      const binary = join(runtime.root, nodePackage, 'bin/node')
      const workerNode = execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim()
      expect(workerNode).toBe(`v${lock.packages[nodePackage].version}`)
      const engineVersion = execFileSync(
        binary,
        [
          '--input-type=module',
          '-e',
          "import {LibRaw} from '@irodori/libraw-wasm'; await LibRaw.initialize(); console.log(LibRaw.version())",
        ],
        { cwd: runtime.root, encoding: 'utf8' },
      ).trim()
      expect(engineVersion).toBe(`${rawSources.libraw.version}-Release`)
      const output = info.outputPath('fallback')
      await mkdir(output, { recursive: true })
      const child = fork(join(runtime.root, 'out/main/preview-worker.js'), [], {
        execPath: binary,
        execArgv: [],
        cwd: output,
        env: { ...process.env, NODE_OPTIONS: '' },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      })
      child.stdout?.resume()
      child.stderr?.resume()
      const exited = once(child, 'exit')
      try {
        const response = await new Promise<PreviewResult>((accept, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Packaged RAW fallback timed out.')),
            45000,
          )
          child.once('error', reject)
          child.on('message', (message: PreviewWorkerResponse) => {
            if (message.type === 'result') {
              clearTimeout(timer)
              accept(message.result as PreviewResult)
            } else if (message.type === 'error') {
              clearTimeout(timer)
              reject(new Error(message.error))
            }
          })
          child.send({
            type: 'process',
            path: resolve('tests/fixtures/sony-zv1.ARW'),
            output,
            importMode: 'fallback',
          } satisfies PreviewWorkerRequest)
        })
        expect(response).toMatchObject({ source: 'decoded', metadata: { camera: 'ZV-1' } })
        expect(response.metadata.width).toBeGreaterThan(5000)
        const manifest = JSON.parse(
          await readFile('assets/app/icons/generated/manifest.json', 'utf8'),
        ) as { files: { file: string; sha256: string }[] }
        if (process.platform === 'darwin')
          expect(
            createHash('sha256')
              .update(await readFile(join(dirname(runtime.root), 'electron.icns')))
              .digest('hex'),
          ).toBe(manifest.files.find((f) => f.file === 'irodori.icns')!.sha256)
      } finally {
        const kill = setTimeout(() => child.kill('SIGKILL'), 3000)
        try {
          if (child.connected) child.send({ type: 'close' })
          else child.kill()
          await exited
        } finally {
          clearTimeout(kill)
        }
      }
      await app.close()
      await assertTestWindowPolicy(session.evidenceFile)
      session = undefined
      session = await launchPackagedTestElectron({
        executablePath: executable,
        userDataDir: profile,
        artifacts: info.outputPath('restart'),
      })
      session.child.stderr?.on('data', retainStderr)
      const restarted = await session.app.firstWindow()
      await expect(restarted.getByTestId('preview-filename')).toHaveText(photo.filename)
      await expect(restarted.getByTestId('console-panel')).toBeVisible()
      expect(
        (await restarted.evaluate(() => window.irodori.getResourceSettings())).settings,
      ).toEqual(beforeSelection.settings)
      expect((await restarted.evaluate(() => window.irodori.listPhotos())).total).toBe(1)
      expect(
        await restarted.evaluate((id) => window.irodori.getEditHistory(id), photo.id),
      ).toMatchObject(savedHistory)
      expect((await readdir(join(runtime.root, 'node_modules'))).includes('@electron')).toBe(false)
      const restartedApp = session.app
      async function reopenHdr(file: string, fingerprint: string) {
        await restartedApp.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, file)
        await restarted.getByRole('button', { name: 'More open options' }).click()
        await restarted.getByRole('menuitem', { name: 'Open Files…' }).click()
        await expect
          .poll(() =>
            restarted.evaluate(
              async (hash) =>
                (await window.irodori.listPhotos()).photos.some((p) => p.sourceSha256 === hash),
              fingerprint,
            ),
          )
          .toBe(true)
        const reopened = (await restarted.evaluate(() => window.irodori.listPhotos())).photos.find(
          (p) => p.sourceSha256 === fingerprint,
        )
        expect(reopened).toBeDefined()
        expect(registeredFixtureSource(join(profile, 'folder-library-v1'), reopened!.id)).toBe(file)
        // Opening another file in the same folder keeps the JPEG active.
        if (file === heic) await restarted.getByTestId(`photo-card-${reopened!.id}`).click()
        // Registration precedes the Editor's source switch. Do not start a
        // competing cold statistics request until this exact photo is presented.
        await expect
          .poll(
            () =>
              restarted.evaluate(
                async () => (await window.irodori.getPreviewDiagnostics()).presentation,
              ),
            { timeout: 60000 },
          )
          .toMatchObject({ photoId: reopened!.id, revision: 0, stage: 'presented' })
        const stats = await restarted.evaluate(
          (id) => window.irodori.getPhotoStatistics(id, 0, { domain: 'content-hdr' }),
          reopened!.id,
        )
        expect(stats.content).toMatchObject({ rendering: 'authored', referenceWhiteNits: 203 })
        expect(stats.aboveWhite).toBeGreaterThan(0)
        return stats
      }
      const stats = await reopenHdr(maximum, fingerprint)
      const heicStats = await reopenHdr(
        heic,
        createHash('sha256')
          .update(await readFile(heic))
          .digest('hex'),
      )
      expect((await readFile(source)).equals(original)).toBe(true)
      // Exercise the shipped stdio server with its bundled Node, not the checkout's MCP script.
      const client = new Client({ name: 'packaged-editor-test', version: '1' })
      const transport = new StdioClientTransport({
        command: binary,
        args: [join(runtime.root, 'out/main/editor-mcp.js')],
        cwd: runtime.root,
        env: { IRODORI_PROFILE: profile },
      })
      try {
        await client.connect(transport)
        const { tools } = await client.listTools()
        expect(tools.map((tool) => tool.name)).toContain('irodori_get_edits')
        expect(
          tools.find((tool) => tool.name === 'irodori_create_object_selection')?.inputSchema
            .properties?.selection,
        ).toMatchObject({ description: skyModelNotice })
        const edits = await client.callTool({
          name: 'irodori_get_edits',
          arguments: { photoId: photo.id },
        })
        expect(edits.isError).not.toBe(true)
        expect(edits.structuredContent).toMatchObject({
          revision: savedHistory.revision,
          settings: savedHistory.settings,
        })
      } finally {
        await client.close()
        await transport.close()
      }
      await info.attach('packaged-maximum-quality', {
        contentType: 'application/json',
        body: JSON.stringify({
          workerNode,
          productionModuleCount: shipped.length,
          bytes: maximumBytes.length,
          fingerprint,
          metadata,
          aboveWhite: stats.aboveWhite,
          heicAboveWhite: heicStats.aboveWhite,
          exportPolicy: beforeSelection.policy,
          selectionGpuMiB: needsSelectionBudget ? 4096 : beforeSelection.settings.vramMiB,
        }),
      })
    } finally {
      try {
        if (session) {
          await session.app.close().catch(() => undefined)
          await assertTestWindowPolicy(session.evidenceFile)
          if (session.child.exitCode === null) session.child.kill('SIGKILL')
        }
        await rm(profile, { recursive: true, force: true })
        expect(
          await access(profile).then(
            () => true,
            () => false,
          ),
        ).toBe(false)
      } finally {
        await info.attach('packaged-main-stderr', {
          body: nativeStderr,
          contentType: 'text/plain',
        })
      }
    }
  },
)
