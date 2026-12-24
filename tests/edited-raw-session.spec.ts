import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { defaultExportOptions } from '../src/shared/export'
import { expect, test } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { foregroundTest } from './foreground'
import { assertHdrMemory, readHdrMemory } from './hdr-memory-policy.helpers'
import { importPhotos } from './import.helpers'
import { openInspectorTool } from './inspector.helpers'
import { workingSet } from './photo-feedback.helpers'
import {
  acceptanceHash,
  acceptedExport,
  completedTask,
} from './professional-editing-acceptance.helpers'

// Explicit long-running target. Distinct filenames exercise the real catalog,
// not a claim that the repository contains 104 different camera originals.
async function corpus(directory: string, count: number) {
  const inputs = ['tests/fixtures/sony-zv1.ARW']
  for (const root of [
    'tests/fixtures/research-sony/originals',
    'assets/tests/images/raw/sony-zv-1a/carpet-high-iso/originals',
    'assets/tests/images/raw/sony-zv-1a/fog-dogs/originals',
    'assets/tests/images/raw/sony-zv-1a/forest-bracket/originals',
    'assets/tests/images/raw/sony-zv-1a/white-balance-functional/originals',
  ]) {
    const names = (await readdir(root)).filter((name) => name.endsWith('.ARW')).sort()
    inputs.push(...names.map((name) => join(root, name)))
  }
  await mkdir(directory)
  const hashes = new Set<string>()
  const files: string[] = []
  for (let i = 0; i < count; i++) {
    const input = inputs[i % inputs.length]
    if (i < inputs.length) hashes.add(await acceptanceHash(input))
    const file = join(directory, `session-${String(i).padStart(3, '0')}.ARW`)
    await copyFile(input, file, constants.COPYFILE_FICLONE)
    files.push(file)
  }
  return { files, unique: hashes.size }
}

test(
  'extended Sony RAW session with masks, Depth, local agent, zoom and concurrent export',
  foregroundTest('Exercise physical RAW presentation over a sustained interactive session.'),
  async ({ irodori }, info) => {
    test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon acceptance')
    const smoke = process.env.IRODORI_SESSION_SMOKE === '1'
    test.setTimeout(smoke ? 360_000 : 3_000_000)
    const { app, page, userDataDir } = irodori
    const { files, unique } = await corpus(info.outputPath('session'), smoke ? 6 : 104)
    await setEditorContentSize(app, page, 1440, 900)
    await page.evaluate(async () => {
      await window.irodori.setResourceSettings({ version: 1, ramMiB: null, vramMiB: 6144 })
      await window.irodori.setPreviewPreference('sdr')
    })
    await importPhotos(app, page, files, false, 'renderer', 360_000)
    const photos = await page.evaluate(async () => {
      const { photos, total } = await window.irodori.listPhotos()
      while (photos.length < total) {
        const next = await window.irodori.listPhotos(photos.length)
        if (!next.photos.length) throw Error('Missing catalog page')
        photos.push(...next.photos)
      }
      return photos.map(({ id, filename }) => ({ id, filename }))
    })
    expect(photos).toHaveLength(files.length)
    const client = new Client({ name: 'irodori-raw-session', version: '1' })
    const main = page.getByTestId('main-preview')
    const viewport = page.getByTestId('preview-viewport')
    const zoom = page.getByLabel('Preview zoom', { exact: true })
    const next = page.getByRole('button', { name: 'Next photo', exact: true })
    const prev = page.getByRole('button', { name: 'Previous photo', exact: true })
    const ready = async (id: string, revision: number) => {
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
      await expect(main).toHaveAttribute('data-quality', 'normal', { timeout: 60000 })
      await expect(main).toHaveAttribute('data-presented-settings-revision', String(revision), {
        timeout: 60000,
      })
      await expect
        .poll(() =>
          main.evaluate(
            (c, id) =>
              !!c.dataset.presentedSourceIdentity?.includes(`/${id}/`) &&
              c.dataset.requestedSerial === c.dataset.completedEditSerial &&
              c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
            id,
          ),
        )
        .toBe(true)
      const memory = await main.evaluate(readHdrMemory)
      assertHdrMemory(memory)
      return memory
    }
    const edit = async (
      id: string,
      revision: number,
      tool: string,
      args: Record<string, unknown>,
    ) => {
      const result = await client.callTool({
        name: `irodori_${tool}`,
        arguments: { photoId: id, expectedRevision: revision, ...args },
      })
      expect(result.isError, JSON.stringify(result.content).slice(0, 200)).not.toBe(true)
      expect(
        await page.evaluate(async (id) => (await window.irodori.getEdits(id)).revision, id),
      ).toBe(revision + 1)
      return revision + 1
    }
    const exportPath = join(userDataDir, 'session-export')
    await mkdir(exportPath)
    await app.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
    }, exportPath)
    const destination = await page.evaluate(() => window.irodori.chooseExportDestination())
    const memory = await workingSet(irodori)
    const seen = new Set<string>()
    const samples: { at: number; workingKiB: number; managedRam: number; managedGpu: number }[] = []
    let visits = 0,
      depth = 0,
      masked = 0,
      agent = 0,
      zooms = 0,
      forward = true
    let exportJob: string | undefined
    let checkpoint: string | undefined
    let historyAfterSession
    const start = performance.now()
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [resolve('scripts/editor-mcp.mjs')],
          env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: userDataDir },
        }),
      )
      await openInspectorTool(page, 'Light')
      do {
        await expect(main).toHaveAttribute('aria-label', /\.ARW$/, { timeout: 60000 })
        const filename = await main.getAttribute('aria-label')
        const { id } = photos.find((p) => p.filename === filename)!
        const state = await page.evaluate((id) => window.irodori.getEdits(id), id)
        let revision = state.revision
        let bytes = await ready(id, revision)
        seen.add(id)
        if (visits % 20 === 0) {
          if (!state.settings.depthBlur) {
            await page.evaluate(
              async ({ id, revision }) => {
                let draft = await window.irodori.openDepthBlur(id, revision, crypto.randomUUID())
                draft = (
                  await window.irodori.editDepthBlur(draft, {
                    kind: 'controls',
                    controls: { ...draft.controls, far: 28, near: 76, background: 16 },
                  })
                ).draft!
                draft = (
                  await window.irodori.editDepthBlur(draft, {
                    kind: 'draw',
                    stroke: {
                      id: crypto.randomUUID(),
                      mode: 'sampled',
                      sampled: 42,
                      size: 500,
                      strength: 100,
                      feather: 40,
                      points: [{ x: draft.width * 0.35, y: draft.height * 0.6 }],
                    },
                  })
                ).draft!
                await window.irodori.editDepthBlur(draft, { kind: 'apply' })
              },
              { id, revision },
            )
            depth++
            await ready(id, ++revision)
          }
          if (!state.settings.maskStack.length) {
            const operations = Array.from({ length: 12 }, (_, i) => {
              const mask = randomUUID()
              return [
                {
                  kind: 'create',
                  id: mask,
                  name: `Region ${i + 1}`,
                  gradient: {
                    kind: 'linear',
                    start: { x: 0.08 + 0.04 * i, y: 0.1 },
                    end: { x: 0.7, y: 0.9 },
                  },
                },
                {
                  kind: 'update',
                  id: mask,
                  light: { exposureEv: i % 2 ? 0.15 : -0.12 },
                  texture: i === 3 ? 10 : 0,
                },
              ]
            }).flat()
            revision = await edit(id, revision, 'mutate_masks', { maskMutation: { operations } })
            masked++
            await ready(id, revision)
          }
          const contrast = state.settings.contrast === 8 ? -7 : 8
          revision = await edit(id, revision, 'update_edits', { patch: { contrast } })
          agent++
          await ready(id, revision)
          const input = page.getByRole('spinbutton', { name: 'Exposure value' })
          await input.fill(state.settings.exposureEv === 0.5 ? '-0.5' : '0.5')
          await input.press('Enter')
          bytes = await ready(id, ++revision)
          const history = await page.evaluate((id) => window.irodori.getEditHistory(id), id)
          expect(history.settings.maskStack).toHaveLength(12)
          expect(history.settings.depthBlur).toBeDefined()
          expect(history.settings.contrast).toBe(contrast)
          checkpoint ??= id
          if (!exportJob) {
            const preparation = await page.evaluate(
              (ids) => window.irodori.prepareExport(ids),
              photos
                .filter((p) => p.id !== id)
                .slice(0, 4)
                .map((p) => p.id),
            )
            exportJob = await page.evaluate((request) => window.irodori.startExport(request), {
              preparationId: preparation.id,
              destinationId: destination!.id,
              action: 'custom' as const,
              options: {
                ...defaultExportOptions,
                output: 'sdr' as const,
                quality: 100,
                metadata: 'none' as const,
              },
            })
          }
        }
        if (visits % 6 === 0) {
          await zoom.selectOption('1')
          await expect(viewport).toHaveAttribute('data-scale', '1')
          const before = await viewport.getAttribute('data-pan-x')
          await main.press('ArrowRight')
          await expect.poll(() => viewport.getAttribute('data-pan-x')).not.toBe(before)
          await zoom.selectOption('fit')
          await ready(id, revision)
          zooms++
        }
        if (visits % 10 === 0) {
          const workingKiB = await app.evaluate(({ app }) =>
            app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
          )
          samples.push({
            at: Math.round(performance.now() - start),
            workingKiB,
            managedRam: bytes.allocatedRamBytes,
            managedGpu: bytes.allocatedGpuBytes,
          })
        }
        visits++
        if (smoke && visits >= 3) break
        await wait(1000)
        if (!(await (forward ? next : prev).isEnabled())) forward = !forward
        await (forward ? next : prev).click()
        await expect(main).not.toHaveAttribute('aria-label', filename!)
      } while (performance.now() - start < 30 * 60_000)
      expect(seen.size).toBeGreaterThanOrEqual(smoke ? 3 : 100)
      const task = await completedTask(page, exportJob!)
      expect(task.status).toBe('completed')
      const { files: results } = acceptedExport(userDataDir, exportJob!)
      expect(results).toHaveLength(4)
      const exports = await Promise.all(
        results.map((f) => acceptanceHash(join(exportPath, f.outputName!))),
      )
      historyAfterSession = await page.evaluate(
        (id) => window.irodori.getEditHistory(id),
        checkpoint!,
      )
      info.annotations.push({
        type: 'sony-session',
        description: JSON.stringify({
          smoke,
          files: files.length,
          unique,
          visits,
          seen: seen.size,
          depth,
          masked,
          agent,
          zooms,
          samples,
          exports,
          peakKiB: await memory.evaluate((stop) => stop()),
          elapsed: performance.now() - start,
        }),
      })
    } finally {
      await client.close()
      await memory.dispose()
    }
    const restarted = await irodori.restart()
    expect(
      await restarted.page.evaluate((id) => window.irodori.getEditHistory(id), checkpoint!),
    ).toEqual(historyAfterSession)
  },
)
