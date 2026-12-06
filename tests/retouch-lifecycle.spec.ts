import { registeredFixtureSource } from './folder-storage.helpers'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'
import type { Page } from '@playwright/test'
import sharp from 'sharp'
import { agentTools } from '../src/main/agent/policy'
import { defaultExportOptions } from '../src/shared/export'
import { HDR_RETOUCH_RENDER_VERSION } from '../src/shared/retouch-render'
import { readGainJpeg } from './export-reference'
import { identityCrop } from '../src/shared/crop'
import { maskOutputPoint } from '../src/shared/mask-geometry'
import type { PrepareRetouchRequest, RetouchCoverageDraft } from '../src/shared/retouch'
import { retouchGenerationAvailable } from '../src/main/retouch/provider'
import { agentCliFixture, runAgentHook } from './agent-cli.helpers'
import { activateButton } from './button.helpers'
import { test, expect } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { acceptedExport, completedTask } from './professional-editing-acceptance.helpers'
import { installRetouchTestProvider } from './retouch-provider.helpers'

const fixture = 'tests/fixtures/photos/alpine-lake.jpg'
const rectangle = (x: number, y: number, width: number, height: number): RetouchCoverageDraft => ({
  source: { kind: 'rectangle', x, y, width, height },
  strokes: [],
  featherPx: 2,
})
const empty = { strokes: [], featherPx: 0 }
const readState = (page: Page, id: string) => page.evaluate((id) => window.irodori.getEdits(id), id)
const prepare = (page: Page, request: PrepareRetouchRequest) =>
  page.evaluate((request) => window.irodori.prepareRetouch(request), request)

test.skip(
  !retouchGenerationAvailable(process.env.IRODORI_RETOUCH_LINUX === '1'),
  'Requires Apple Silicon or the Linux x64 Retouch development opt-in.',
)

test.describe('Console Retouch uses the reviewed selection and rendered candidate', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        const { executable: provider } = await installRetouchTestProvider(dir)
        const console = await agentCliFixture(dir, '0.170.0')
        const dispatcher = join(dir, 'agent', 'console-retouch-fixture')
        // The Console carries its connection token. The isolated Retouch App Server
        // has a different environment and must use the image-generation fixture.
        const quote = (path: string) => `'${path.replaceAll("'", "'\"'\"'")}'`
        await writeFile(
          dispatcher,
          `#!/bin/sh
if [ -n "$IRODORI_AGENT_CONNECTION" ]; then
  exec ${quote(console)} "$@"
fi
exec ${quote(provider)} "$@"
`,
          { mode: 0o700 },
        )
        await writeFile(
          join(dir, 'agent', 'conversation.json'),
          JSON.stringify({ id: null, executable: dispatcher }),
        )
      },
    },
  })

  for (const source of [
    { path: fixture, filename: 'alpine-lake.jpg', dynamicRange: 'sdr' },
    { path: 'tests/fixtures/sony-zv1.ARW', filename: 'sony-zv1.ARW', dynamicRange: 'hdr' },
  ] as const)
    test(`verifies both images before generating and applying one undoable repair on ${source.dynamicRange.toUpperCase()}`, async ({
      irodori: { app, page, userDataDir },
    }) => {
      test.setTimeout(120_000)
      const hdr = source.dynamicRange === 'hdr'
      if (hdr) await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
      await importPhotos(
        app,
        page,
        [source.path, 'tests/fixtures/photos/mountain-ridge.jpg'],
        true,
        'keyboard',
      )
      const photos = (await page.evaluate(() => window.irodori.listPhotos())).photos
      const active = photos.find(({ filename }) => filename === source.filename)!
      const other = photos.find(({ id }) => id !== active.id)!
      await activateButton(
        page.getByRole('button', { name: `Select ${active.filename}`, exact: true }),
      )
      await page.evaluate(async (id) => {
        await window.irodori.setRetouchPhoto(id)
        await window.irodori.setRetouchEnabled(true)
      }, active.id)
      await activateButton(page.getByTestId('console-toggle'))
      await activateButton(page.getByRole('button', { name: 'Connect Codex', exact: true }))
      await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
      const connectionFile = join(userDataDir, 'agent/workspace/fixture-connection.json')
      await expect
        .poll(async () => readFile(connectionFile, 'utf8').catch(() => ''))
        .toContain('"connection"')
      const { session, connection } = JSON.parse(await readFile(connectionFile, 'utf8')) as {
        session: string
        connection: object
      }
      const env = {
        IRODORI_AGENT_CONNECTION: JSON.stringify(connection),
        IRODORI_AGENT_REQUEST: join(userDataDir, 'agent/workspace/request.json'),
        IRODORI_AGENT_TOOLS: JSON.stringify(agentTools),
      }
      const hook = JSON.parse(
        await runAgentHook(env, {
          hook_event_name: 'UserPromptSubmit',
          session_id: session,
          turn_id: 'retouch',
          prompt:
            'Retouch the marked part of the active photo. Fill it with amber stones, verify the selection and result, and apply it.',
        }),
      ) as { hookSpecificOutput: { additionalContext: string } }
      const context = JSON.parse(hook.hookSpecificOutput.additionalContext.split('\n')[1]) as {
        requestId: string
        active: { photoId: string; revision: number }
      }
      const before = await readState(page, active.id)
      const photo = { photoId: active.id, expectedRevision: before.revision }
      if (hdr)
        expect(before).toMatchObject({ hdrEligible: true, settings: { processing: 'hdr-v1' } })
      expect(context.active).toEqual({ photoId: active.id, revision: before.revision })
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [resolve('out/main/editor-mcp.js')],
        env: { ...(process.env as Record<string, string>), ...env },
      })
      const client = new Client({ name: 'console-retouch-test', version: '1' })
      const providerLog = () =>
        readFile(join(userDataDir, 'agent', 'retouch-codex-calls.txt'), 'utf8').catch(() => '')
      const providerCalls = async () =>
        (await providerLog()).split('\n').filter((line) => line === 'turn/start')
      const call = async (name: string, args: Record<string, unknown> = {}) =>
        CallToolResultSchema.parse(
          await client.callTool({
            name,
            arguments: { requestId: context.requestId, ...photo, ...args },
          }),
        )
      const images = (result: ReturnType<typeof CallToolResultSchema.parse>) => {
        const members = result.content.filter((item) => item.type === 'image')
        expect(members).toHaveLength(2)
        return members.map((item) => {
          expect(item.mimeType).toBe('image/png')
          return Buffer.from(item.data, 'base64')
        })
      }
      const checked = async (name: string, args: Record<string, unknown>) => {
        const result = await call(name, args)
        expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
        return result
      }
      const refused = async (name: string, args: Record<string, unknown>) => {
        const result = await call(name, args)
        expect(result.isError, JSON.stringify(result.content)).toBe(true)
      }
      const erasedPoint = { x: 0.41, y: 0.46 }
      const paintedPoint = { x: 0.513, y: 0.41 }
      const protectPaint = { x: 0.482, y: 0.46 }
      const alignmentGuides = [{ from: { x: 0.31, y: 0.46 }, to: { x: 0.61, y: 0.46 } }]
      const selection = {
        target: { kind: 'rectangle', x: 0.375, y: 0.375, width: 0.125, height: 0.125 },
        protect: { kind: 'rectangle', x: 0.4375, y: 0.4375, width: 0.03125, height: 0.03125 },
        targetStrokes: [
          { mode: 'subtract', radius: 0.014, feather: 0, points: [erasedPoint] },
          { mode: 'add', radius: 0.017, feather: 0, points: [paintedPoint] },
        ],
        protectStrokes: [{ mode: 'add', radius: 0.012, feather: 0, points: [protectPaint] }],
        targetFeatherPx: 8,
        protectFeatherPx: 6,
        mode: 'fill' as const,
        prompt: 'Fill the marked area with amber stones.',
      }
      const selectionReview = {
        coversTarget: true,
        protectsSurroundings: true,
        observation:
          'The guide shows the paint extension, erased gap, protected areas and alignment line.',
      }
      const candidateReview = {
        matchesIntent: true,
        edgesBlend: true,
        protectsSurroundings: true,
        observation: 'The generated patch replaces the chosen area and keeps the protected center.',
      }
      try {
        await client.connect(transport)
        await refused('irodori_prepare_retouch', { ...selection, photoId: other.id })

        const editorDraft = await prepare(page, {
          ...photo,
          mode: selection.mode,
          prompt: selection.prompt,
          target: rectangle(0.6, 0.6, 0.05, 0.05),
          protect: empty,
        })
        await refused('irodori_prepare_retouch', selection)
        await page.evaluate((id) => window.irodori.cancelRetouch(id), editorDraft.id)

        await refused('irodori_prepare_retouch', {
          ...selection,
          alignmentGuides: [{ from: erasedPoint, to: erasedPoint }],
        })
        const initial = await checked('irodori_prepare_retouch', selection)
        const [initialContext, initialGuidePng] = images(initial)
        const selected = await checked('irodori_prepare_retouch', { ...selection, alignmentGuides })
        expect(selected.structuredContent).toMatchObject({
          id: expect.any(String),
          members: [{ label: 'context' }, { label: 'guide' }],
        })
        const {
          id: retouchId,
          providerSide,
          bounds,
        } = selected.structuredContent as {
          id: string
          providerSide: number
          bounds: { x: number; y: number; size: number }
        }
        const [contextPng, guidePng] = images(selected)
        expect(contextPng.equals(initialContext)).toBe(true)
        expect(guidePng.equals(initialGuidePng)).toBe(false)
        for (const channel of ['red', 'green'] as const) {
          const [beforeChannel, afterChannel] = await Promise.all(
            [initialGuidePng, guidePng].map((png) =>
              sharp(png).extractChannel(channel).raw().toBuffer(),
            ),
          )
          expect(afterChannel.equals(beforeChannel)).toBe(true)
        }
        expect(await sharp(contextPng).metadata()).toMatchObject({
          width: providerSide,
          height: providerSide,
        })
        const guide = await sharp(guidePng).raw().toBuffer()
        expect(guide.some((value, index) => index % 3 === 2 && value > guide[index - 2])).toBe(
          false,
        )
        const pixelOffset = (x: number, y: number, width: number) => (y * width + x) * 3
        const { geometry } = await page.evaluate(
          ({ photoId, expectedRevision }) =>
            window.irodori.getMaskContext(photoId, expectedRevision),
          photo,
        )
        const guidePoint = ({ x, y }: { x: number; y: number }) => {
          const guideX = Math.floor(
            ((x * geometry.canonicalWidth - bounds.x) * providerSide) / bounds.size,
          )
          const guideY = Math.floor(
            ((y * geometry.canonicalHeight - bounds.y) * providerSide) / bounds.size,
          )
          const offset = pixelOffset(guideX, guideY, providerSide)
          return [guide[offset], guide[offset + 1], guide[offset + 2]]
        }
        expect(guidePoint(erasedPoint)).toEqual([0, 0, 0])
        expect(guidePoint(paintedPoint)).toEqual([255, 0, 0])
        expect(guidePoint(protectPaint)).toEqual([0, 255, 0])
        expect(guidePoint({ x: 0.369, y: 0.46 })).toEqual([0, 0, 0])
        expect(guidePoint({ x: 0.39, y: 0.46 })[2]).toBeGreaterThan(0)
        const [targetEdge] = guidePoint({ x: 0.375, y: 0.42 })
        const [, protectEdge] = guidePoint({ x: 0.45, y: 0.4375 })
        for (const edge of [targetEdge, protectEdge]) {
          expect(edge).toBeGreaterThan(0)
          expect(edge).toBeLessThan(255)
        }
        expect(await readState(page, active.id)).toEqual(before)
        expect(JSON.stringify(selected.structuredContent)).not.toContain(
          contextPng.toString('base64'),
        )
        await refused('irodori_generate_retouch', {
          retouchId: initial.structuredContent!.id,
          selectionReview,
        })
        await refused('irodori_generate_retouch', {
          retouchId,
          selectionReview: { ...selectionReview, coversTarget: false },
        })
        expect(await providerCalls()).toHaveLength(0)
        expect(
          (await checked('irodori_generate_retouch', { retouchId, selectionReview }))
            .structuredContent,
        ).toMatchObject({ phase: 'ready' })
        expect(await providerLog()).toContain(
          'approved-guide ' + createHash('sha256').update(guidePng).digest('hex'),
        )
        expect(await providerLog()).toContain('alignment-instructions')
        await refused('irodori_generate_retouch', { retouchId, selectionReview })
        await refused('irodori_apply_retouch', {
          retouchId,
          reviewToken: randomUUID(),
          candidateReview,
        })
        await refused('irodori_inspect_retouch', {
          retouchId,
          region: { x: 16, y: 16, width: 32, height: 32 },
        })
        const review = await checked('irodori_inspect_retouch', { retouchId })
        const { reviewToken, region } = review.structuredContent as {
          reviewToken: string
          region: { x: number; y: number; width: number; height: number }
        }
        if (!hdr)
          expect(region).toEqual({
            x: bounds.x,
            y: bounds.y,
            width: bounds.size,
            height: bounds.size,
          })
        expect(review.structuredContent).toMatchObject({
          reviewToken: expect.any(String),
          members: [
            {
              label: 'current',
              width: region.width,
              height: region.height,
              sourceDynamicRange: source.dynamicRange,
              effectiveRendition: 'sdr',
            },
            {
              label: 'candidate',
              width: region.width,
              height: region.height,
              sourceDynamicRange: source.dynamicRange,
              effectiveRendition: 'sdr',
            },
          ],
        })
        const [originalPixels, patchedPixels] = await Promise.all(
          images(review).map(async (png) => {
            const { data, info } = await sharp(png)
              .removeAlpha()
              .raw()
              .toBuffer({ resolveWithObject: true })
            expect(info).toMatchObject({ width: region.width, height: region.height, channels: 3 })
            return data
          }),
        )
        const pixel = (point: { x: number; y: number }) => {
          const output = maskOutputPoint(point, geometry)!
          const x = Math.floor(output.x) - region.x
          const y = Math.floor(output.y) - region.y
          expect(x).toBeGreaterThanOrEqual(0)
          expect(x).toBeLessThan(region.width)
          expect(y).toBeGreaterThanOrEqual(0)
          expect(y).toBeLessThan(region.height)
          const offset = pixelOffset(x, y, region.width)
          return [originalPixels, patchedPixels].map((data) => data.subarray(offset, offset + 3))
        }
        for (const point of [
          { x: 0.36, y: 0.35 },
          { x: 0.45, y: 0.455 },
          erasedPoint,
          protectPaint,
        ]) {
          const [current, candidate] = pixel(point)
          expect(candidate).toEqual(current)
        }
        const [changedBefore, changedAfter] = pixel(paintedPoint)
        expect(changedAfter).not.toEqual(changedBefore)
        await refused('irodori_apply_retouch', {
          retouchId,
          reviewToken,
          candidateReview: { ...candidateReview, edgesBlend: false },
        })
        expect(await readState(page, active.id)).toEqual(before)
        const applied = await checked('irodori_apply_retouch', {
          retouchId,
          reviewToken,
          candidateReview,
        })
        expect(applied.structuredContent).toMatchObject({
          photoId: active.id,
          revision: before.revision + 1,
        })
        const saved = await readState(page, active.id)
        expect(saved.settings.retouch).toHaveLength(1)
        expect(saved.settings.retouch![0]).toMatchObject({
          targetFeatherPx: 8,
          protectFeatherPx: 6,
        })
        if (hdr) {
          const repair = saved.settings.retouch![0]
          expect(saved.settings.processing).toBe('hdr-v1')
          expect(repair.hdr).toMatchObject({ version: HDR_RETOUCH_RENDER_VERSION })
          const folder = join(userDataDir, 'console-retouch-exports')
          await mkdir(folder)
          await app.evaluate(({ dialog }, path) => {
            dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
          }, folder)
          const exportId = await page.evaluate(
            async ({ id, options }) => {
              const grant = await window.irodori.chooseExportDestination()
              const preparation = await window.irodori.prepareExport([id])
              return window.irodori.startExport({
                preparationId: preparation.id,
                destinationId: grant!.id,
                action: 'custom',
                options,
              })
            },
            {
              id: active.id,
              options: {
                ...defaultExportOptions,
                output: 'hdr' as const,
                size: { mode: 'longest' as const, edge: 512 },
                metadata: 'none' as const,
              },
            },
          )
          expect(await completedTask(page, exportId)).toMatchObject({
            status: 'completed',
            export: { exported: 1, failed: 0 },
          })
          const { files, manifest } = acceptedExport(userDataDir, exportId)
          expect(manifest.pipeline.hdrRetouch).toBe(HDR_RETOUCH_RENDER_VERSION)
          expect(manifest.sources[0].processing.retouch?.[0]).toMatchObject({
            hdr: repair.hdr,
            bounds: repair.bounds,
          })
          expect(readGainJpeg(await readFile(join(folder, files[0].outputName!)))).toBeTruthy()
        }
        await refused('irodori_apply_retouch', {
          retouchId,
          reviewToken,
          expectedRevision: saved.revision,
          candidateReview,
        })
        const undone = await page.evaluate(
          ({ photoId, revision }) => window.irodori.undoEdit(photoId, revision),
          saved,
        )
        expect(undone.settings).toEqual(before.settings)
        expect(await providerCalls()).toHaveLength(1)
      } finally {
        await client.close()
        await transport.close()
      }
    })
})

test.describe('Retouch persists the reviewed pixels', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        await installRetouchTestProvider(dir)
      },
    },
  })

  test('Generate, matching preview, history, frozen SDR export, saved version and cold restart', async ({
    irodori,
  }) => {
    test.setTimeout(90_000)
    let { page } = irodori
    await importPhotos(irodori.app, page, [fixture])
    const photoId = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
    const maskId = randomUUID()
    const initial = await readState(page, photoId)
    const before = await page.evaluate(
      ({ photoId, revision, maskId }) =>
        window.irodori.mutateMasks(photoId, revision, {
          operations: [
            { kind: 'create', id: maskId, name: 'Original adjustment mask' },
            {
              kind: 'stroke',
              id: maskId,
              stroke: {
                mode: 'add',
                radius: 0.075,
                feather: 0.3,
                points: [{ x: 0.4, y: 0.42 }],
              },
            },
          ],
        }),
      { photoId, revision: initial.revision, maskId },
    )
    await page.evaluate(async (id) => {
      await window.irodori.setRetouchPhoto(id)
      await window.irodori.setRetouchEnabled(true)
    }, photoId)
    const request: PrepareRetouchRequest = {
      photoId,
      expectedRevision: before.revision,
      target: { source: { kind: 'mask', id: maskId }, strokes: [], featherPx: 2 },
      protect: rectangle(0.36, 0.38, 0.04, 0.05),
      mode: 'fill',
      prompt: 'Replace the marked area with amber stones.',
    }
    const draft = await prepare(page, request)
    expect(draft.hasCandidate).toBe(false)
    expect(draft.contextPng).toMatch(/^data:image\/png;base64,/)
    expect(draft.guidePng).toMatch(/^data:image\/png;base64,/)
    const token = randomUUID()
    await expect(
      page.evaluate(({ id, token }) => window.irodori.applyRetouch(id, token), {
        id: draft.id,
        token,
      }),
    ).rejects.toThrow('matching Retouch preview')
    const interrupted = await page.evaluate(async (id) => {
      let cancellation: Promise<void> | undefined
      const unsubscribe = window.irodori.onRetouchProgress((event) => {
        if (event.id === id && event.phase === 'matching')
          cancellation = window.irodori.cancelRetouch(id, 'generation')
      })
      try {
        const result = await window.irodori.generateRetouch(id)
        await cancellation
        return result
      } finally {
        unsubscribe()
      }
    }, draft.id)
    expect(interrupted).toEqual({ phase: 'cancelled' })
    await expect(
      page.evaluate(({ id, token }) => window.irodori.previewRetouch(id, token), {
        id: draft.id,
        token,
      }),
    ).rejects.toThrow('Generate or open a Retouch candidate')
    const generation = await page.evaluate((id) => window.irodori.generateRetouch(id), draft.id)
    expect(generation).toMatchObject({
      phase: 'ready',
      colorMatched: false,
      message: 'No reliable color correction was found in the surrounding pixels.',
    })
    await page.evaluate((id) => window.irodori.cancelRetouch(id, 'generation'), draft.id)
    const preview = await page.evaluate(
      ({ id, token }) => window.irodori.previewRetouch(id, token),
      { id: draft.id, token },
    )
    expect(preview).toMatchObject({ photoId, requestId: token, settingsRevision: before.revision })
    expect(await readState(page, photoId)).toEqual(before)
    const applied = await page.evaluate(({ id, token }) => window.irodori.applyRetouch(id, token), {
      id: draft.id,
      token,
    })
    expect(applied.revision).toBe(before.revision + 1)
    expect(applied.settings.maskStack).toEqual(before.settings.maskStack)
    const repair = applied.settings.retouch![0]
    expect(repair).toMatchObject({ name: 'Fill', enabled: true, bounds: draft.bounds })
    const checkpoint = await page.evaluate(
      (state) =>
        window.irodori.createEditCheckpoint({
          photoId: state.photoId,
          expectedRevision: state.revision,
          name: 'Retouch fixture',
        }),
      applied,
    )
    const history = await page.evaluate(async (state) => {
      const undo = await window.irodori.undoEdit(state.photoId, state.revision)
      const redo = await window.irodori.redoEdit(state.photoId, undo.revision)
      return { undo, redo }
    }, applied)
    expect(history.undo.settings.retouch ?? []).toHaveLength(0)
    expect(history.redo.settings.retouch).toEqual([repair])

    const destination = join(irodori.userDataDir, 'exports')
    await mkdir(destination)
    await irodori.app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, destination)
    const exportId = await page.evaluate(async (id) => {
      const destination = await window.irodori.chooseExportDestination()
      const prepared = await window.irodori.prepareExport([id])
      return window.irodori.startExport({
        preparationId: prepared.id,
        destinationId: destination!.id,
        action: 'high',
      })
    }, photoId)
    const hidden = await page.evaluate(
      ({ photoId, expectedRevision, repairId }) =>
        window.irodori.updateRetouch({ photoId, expectedRevision, repairId, enabled: false }),
      { photoId, expectedRevision: history.redo.revision, repairId: repair.id },
    )
    expect((await completedTask(page, exportId)).status).toBe('completed')
    const exportResult = acceptedExport(irodori.userDataDir, exportId)
    const frozen = exportResult.manifest.sources[0].processing.retouch![0]
    expect(frozen.bounds).toEqual(draft.bounds)
    const patch = await readFile(frozen.patch.path)
    expect(createHash('sha256').update(patch).digest('hex')).toBe(frozen.patch.sha256)
    expect(exportResult.manifest.pipeline.retouch).toBe('linear-srgb-retouch-v1')
    expect(exportResult.files[0].status).toBe('exported')

    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toBeVisible()
    const hiddenRequest = await canvas.getAttribute('data-preview-request-id')
    expect(hiddenRequest).toBeTruthy()
    const restored = await page.evaluate(
      ({ photoId, checkpoint, revision }) =>
        window.irodori.restoreEditCheckpoint({
          photoId,
          checkpointId: checkpoint.id,
          expectedCheckpointRevision: checkpoint.revision,
          expectedRevision: revision,
        }),
      { photoId, checkpoint, revision: hidden.revision },
    )
    expect(restored.settings.retouch).toEqual([repair])
    await expect(canvas).not.toHaveAttribute('data-preview-request-id', hiddenRequest!)
    // A changed request ID is not a presented frame. Wait for the restored
    // repair's geometry before asking the service to apply a crop against it.
    await expect(canvas).toHaveAttribute(
      'data-frame-geometry-revision',
      String(restored.revision),
      {
        timeout: 60_000,
      },
    )
    await expect(canvas).toHaveAttribute('data-editing', 'ready')
    await expect(canvas).toBeVisible()
    const cropped = await page.evaluate(
      ({ photoId, revision, crop }) => window.irodori.updateEdits(photoId, { crop }, revision),
      {
        photoId,
        revision: restored.revision,
        crop: { ...identityCrop, angle: 2, width: 0.8, height: 0.8 },
      },
    )
    await page.evaluate(() => window.irodori.setRetouchEnabled(false))
    await rm(join(irodori.userDataDir, 'folder-library-v1', 'cache', 'retouch-render'), {
      recursive: true,
      force: true,
    })
    ;({ page } = await irodori.restart(true))
    expect(await readState(page, photoId)).toEqual(cropped)
    await page.evaluate((id) => window.irodori.setRetouchPhoto(id), photoId)
    expect(
      await page.evaluate(({ id, revision }) => window.irodori.getRetouchStatus(id, revision), {
        id: photoId,
        revision: cropped.revision,
      }),
    ).toMatchObject({ available: true, enabled: false })
    const reopening = await prepare(page, {
      photoId,
      expectedRevision: cropped.revision,
      repairId: repair.id,
      target: { strokes: [], featherPx: repair.targetFeatherPx },
      protect: { strokes: [], featherPx: repair.protectFeatherPx },
      mode: repair.mode,
      prompt: repair.prompt,
    })
    expect(reopening).toMatchObject({
      hasCandidate: true,
      canColorMatch: false,
      colorMatched: false,
      bounds: repair.bounds,
    })
    await expect(
      page.evaluate((id) => window.irodori.setRetouchColorMatch(id, true), reopening.id),
    ).rejects.toThrow('Generate a new Retouch candidate')
    const reopenedToken = randomUUID()
    const reopened = await page.evaluate(
      ({ id, token }) => window.irodori.previewRetouch(id, token),
      { id: reopening.id, token: reopenedToken },
    )
    expect(reopened.crop?.width).toBeLessThan(preview.width)
    expect(reopened.maskGeometry?.canonicalWidth).toBe(preview.width)
    const refined = await page.evaluate(({ id, token }) => window.irodori.applyRetouch(id, token), {
      id: reopening.id,
      token: reopenedToken,
    })
    expect(refined.revision).toBe(cropped.revision + 1)
    expect(refined.settings.retouch?.[0].id).toBe(repair.id)
    expect(
      (await readFile(join(irodori.userDataDir, 'agent', 'retouch-codex-calls.txt'), 'utf8')).match(
        /turn\/start/g,
      ),
    ).toHaveLength(2)
  })
})

test.describe('Retouch color match persists', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        await installRetouchTestProvider(dir, 'shifted-context')
      },
    },
  })

  test('Sony RAW keeps a scaled color match and HDR output through restart', async ({
    irodori,
  }) => {
    test.setTimeout(120_000)
    const raw = 'tests/fixtures/sony-zv1.ARW'
    const sourceSha256 = createHash('sha256')
      .update(await readFile(raw))
      .digest('hex')
    let { page } = irodori
    await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
    await importPhotos(irodori.app, page, [raw])
    const photoId = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
    const before = await readState(page, photoId)
    expect(before).toMatchObject({ hdrEligible: true, settings: { processing: 'hdr-v1' } })
    const status = await page.evaluate(
      async ({ id, revision }) => {
        await window.irodori.setRetouchPhoto(id)
        await window.irodori.setRetouchEnabled(true)
        return window.irodori.getRetouchStatus(id, revision)
      },
      { id: photoId, revision: before.revision },
    )
    expect(status).toMatchObject({ source: 'sony-raw-hdr', available: true, enabled: true })
    const draft = await prepare(page, {
      photoId,
      expectedRevision: before.revision,
      target: rectangle(0.36, 0.25, 0.4, 0.22),
      protect: rectangle(0.66, 0.37, 0.015, 0.017),
      mode: 'remove',
      prompt: 'Remove the marked reflection.',
    })
    expect(draft.bounds.size).toBeGreaterThan(2_127)
    expect(draft.bounds.size).toBeLessThanOrEqual(3_072)
    expect(draft.providerSide).toBe(1_024)
    for (const dataUrl of [draft.contextPng, draft.guidePng]) {
      const encoded = Buffer.from(dataUrl.split(',')[1], 'base64')
      expect(await sharp(encoded).metadata()).toMatchObject({ width: 1024, height: 1024 })
    }
    await page.evaluate((id) => window.irodori.generateRetouch(id), draft.id)
    const token = randomUUID()
    const preview = await page.evaluate(
      ({ id, token }) => window.irodori.previewRetouch(id, token),
      { id: draft.id, token },
    )
    expect(preview).toMatchObject({
      photoId,
      requestId: token,
      settingsRevision: before.revision,
      format: 'rgba8-srgb',
    })
    await page.evaluate((id) => window.irodori.setRetouchColorMatch(id, false), draft.id)
    await expect(
      page.evaluate(({ id, token }) => window.irodori.applyRetouch(id, token), {
        id: draft.id,
        token,
      }),
    ).rejects.toThrow('matching Retouch preview')
    const unmatchedToken = randomUUID()
    const unmatchedPreview = await page.evaluate(
      ({ id, token }) => window.irodori.previewRetouch(id, token),
      { id: draft.id, token: unmatchedToken },
    )
    expect(unmatchedPreview.sha256).not.toBe(preview.sha256)
    await page.evaluate((id) => window.irodori.setRetouchColorMatch(id, true), draft.id)
    const matchedToken = randomUUID()
    const matchedPreview = await page.evaluate(
      ({ id, token }) => window.irodori.previewRetouch(id, token),
      { id: draft.id, token: matchedToken },
    )
    expect(matchedPreview.sha256).toBe(preview.sha256)
    const applied = await page.evaluate(({ id, token }) => window.irodori.applyRetouch(id, token), {
      id: draft.id,
      token: matchedToken,
    })
    const repair = applied.settings.retouch![0]
    expect(repair.providerSide).toBe(draft.providerSide)
    expect(repair.colorMatch?.version).toBe('retouch-color-match-v1')
    expect(repair.colorMatch).toMatchObject({
      anchors: expect.arrayContaining([expect.any(Object)]),
    })
    expect(repair.hdr).toEqual({ version: HDR_RETOUCH_RENDER_VERSION, peak: expect.any(Number) })
    expect(applied.settings.processing).toBe('hdr-v1')
    const restoredStates = await page.evaluate(
      async ({ id, revision }) => {
        const undone = await window.irodori.undoEdit(id, revision)
        return { undone, redone: await window.irodori.redoEdit(id, undone.revision) }
      },
      { id: photoId, revision: applied.revision },
    )
    expect(restoredStates.undone.settings.retouch ?? []).toHaveLength(0)
    expect(restoredStates.redone.settings.retouch).toEqual([repair])

    const restarted = await irodori.restart(true)
    page = restarted.page
    expect(await readState(page, photoId)).toEqual(restoredStates.redone)
    const folder = join(irodori.userDataDir, 'raw-retouch-exports')
    await mkdir(folder)
    const { app } = restarted
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, folder)
    const grant = await page.evaluate(() => window.irodori.chooseExportDestination())
    for (const output of ['sdr', 'hdr'] as const) {
      const job = await page.evaluate(
        async ({ id, grant, options }) => {
          const preparation = await window.irodori.prepareExport([id])
          return window.irodori.startExport({
            preparationId: preparation.id,
            destinationId: grant,
            action: 'custom',
            options,
          })
        },
        {
          id: photoId,
          grant: grant!.id,
          options: {
            ...defaultExportOptions,
            output,
            size: { mode: 'longest' as const, edge: 512 },
            metadata: 'none' as const,
          },
        },
      )
      expect(await completedTask(page, job)).toMatchObject({
        status: 'completed',
        export: { exported: 1, failed: 0 },
      })
      const { files, manifest } = acceptedExport(irodori.userDataDir, job)
      expect(manifest.pipeline.hdrRetouch).toBe(HDR_RETOUCH_RENDER_VERSION)
      expect(manifest.sources[0].processing.retouch?.[0]).toMatchObject({
        hdr: repair.hdr,
        bounds: repair.bounds,
        providerSide: repair.providerSide,
        colorMatch: repair.colorMatch,
      })
      const bytes = await readFile(join(folder, files[0].outputName!))
      if (output === 'hdr') expect(readGainJpeg(bytes)).toBeTruthy()
      else expect((await sharp(bytes).metadata()).width).toBe(512)
    }
    const original = await readFile(
      registeredFixtureSource(join(irodori.userDataDir, 'folder-library-v1'), photoId),
    )
    expect(createHash('sha256').update(original).digest('hex')).toBe(sourceSha256)
    expect(
      (await readFile(join(irodori.userDataDir, 'agent', 'retouch-codex-calls.txt'), 'utf8')).match(
        /turn\/start/g,
      ),
    ).toHaveLength(1)
  })
})

test.describe('Retouch fences late Codex results', () => {
  test.use({
    profileSetup: {
      run: async (dir) => {
        await installRetouchTestProvider(dir, 'cancel')
      },
    },
  })

  test('Cancel and a newer revision both interrupt and reject a matching late image', async ({
    irodori,
  }) => {
    test.setTimeout(60_000)
    const { page, app } = irodori
    const png = join(irodori.userDataDir, 'opaque-sdr.png')
    await sharp({ create: { width: 768, height: 512, channels: 4, background: '#436477' } })
      .png()
      .toFile(png)
    await importPhotos(app, page, [png])
    const photoId = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id
    const edit = await readState(page, photoId)
    await page.evaluate(async (id) => {
      await window.irodori.setRetouchPhoto(id)
      await window.irodori.setRetouchEnabled(true)
    }, photoId)
    const draft = await prepare(page, {
      photoId,
      expectedRevision: edit.revision,
      target: rectangle(0.33, 0.4, 0.1, 0.12),
      protect: empty,
      mode: 'remove',
      prompt: '',
    })
    const log = join(irodori.userDataDir, 'agent', 'retouch-codex-calls.txt')
    const calls = async () => readFile(log, 'utf8').catch(() => '')
    const waitForTurn = (count: number) =>
      expect.poll(async () => (await calls()).match(/turn\/start/g)?.length).toBe(count)
    const generate = () => page.evaluate((id) => window.irodori.generateRetouch(id), draft.id)
    const preview = () =>
      page.evaluate(({ id, token }) => window.irodori.previewRetouch(id, token), {
        id: draft.id,
        token: randomUUID(),
      })
    const pending = generate()
    await waitForTurn(1)
    await page.evaluate((id) => window.irodori.cancelRetouch(id, 'generation'), draft.id)
    await pending
    expect(await calls()).toContain('late-candidate')
    await expect(preview()).rejects.toThrow('Generate or open')
    expect(await readState(page, photoId)).toEqual(edit)

    const retry = generate()
    await waitForTurn(2)
    const changed = await page.evaluate(
      ({ photoId, revision }) => window.irodori.updateEdits(photoId, { exposureEv: 0.1 }, revision),
      edit,
    )
    await retry
    expect((await calls()).match(/turn\/interrupt/g)).toHaveLength(2)
    await expect(preview()).rejects.toThrow('cancelled or superseded')
    expect(changed.settings.retouch ?? []).toHaveLength(0)
  })
})
