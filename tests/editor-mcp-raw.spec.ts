import { openInspectorTool } from './inspector.helpers'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { defaultExportOptions } from '../src/shared/export'
import {
  acceptedExport,
  acceptanceHash,
  completedTask,
  inspectAcceptedJpeg,
} from './professional-editing-acceptance.helpers'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { foregroundTest } from './foreground'
import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { fitPaint } from './fit-paint.helpers'
import { agentFeedback } from './agent-feedback.helpers'
import { activateButton } from './button.helpers'
import { navigationReady } from './masked-navigation-native.helpers'

// Trusted pointer timing is distinct from the synthetic paced slider benchmark.
test(
  'trusted RAW white balance at Fit and native zoom observes completed reference frames',
  foregroundTest('Use the native input target and foreground Photo surface.'),
  async ({ irodori: { app, page } }, info) => {
    test.setTimeout(120000)
    await (await app.browserWindow(page)).evaluate((w) => w.setContentSize(1440, 900))
    await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
    await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'])
    const c = page.getByTestId('main-preview')
    await expect(c).toHaveAttribute('data-backend', 'webgpu-hdr', { timeout: 60000 })
    await expect(c).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    await openInspectorTool(page, 'Color')
    const range = page.getByRole('slider', { name: 'Temperature', exact: true })
    for (const zoom of ['fit', '1']) {
      if (zoom === '1') {
        await page.getByLabel('Preview zoom', { exact: true }).selectOption('1')
        await expect
          .poll(() => c.evaluate((el) => JSON.parse(el.dataset.presentedView ?? '{}').scale))
          .toBe(1)
      }
      await range.scrollIntoViewIfNeeded()
      const b = (await range.boundingBox())!
      const observer = await range.evaluateHandle((el) => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
        const { presentedSourceIdentity, targetGeneration, presentedSettingsRevision } =
          canvas.dataset
        const original = JSON.parse(canvas.dataset.whiteBalance ?? '{}')
        const queue = canvas.getContext('webgpu')!.getConfiguration()!.device.queue
        const samples: { id: number; value: number; at: number; seen?: number; serial?: string }[] =
          []
        const issued = new Map<string, (typeof samples)[number]>()
        let up = 0
        let visibleAtRelease = false
        let normalAt: number | undefined
        let visibleFinalAt: number | undefined
        let finalSerial: string | undefined
        const valid = (value: number, serial: string) => {
          const d = canvas.dataset
          return (
            canvas.isConnected &&
            !document.hidden &&
            d.completedEditSerial === serial &&
            d.targetGeneration === targetGeneration &&
            d.presentedSourceIdentity === presentedSourceIdentity &&
            JSON.parse(d.whiteBalance ?? '{}').kelvin === value &&
            canvas.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
        }
        const input = (e: Event) => {
          if (e.isTrusted)
            samples.push({
              id: samples.length + 1,
              at: performance.now(),
              value: (el as HTMLInputElement).valueAsNumber,
            })
        }
        const release = () => {
          up = performance.now()
          const last = samples.at(-1)
          if (last?.seen && last.serial && valid(last.value, last.serial)) {
            visibleAtRelease = true
            visibleFinalAt = last.seen
            finalSerial = last.serial
          }
          schedule()
        }
        el.addEventListener('input', input, true)
        window.addEventListener('pointerup', release, true)
        function schedule() {
          const d = canvas.dataset
          const value = JSON.parse(d.whiteBalance ?? '{}').kelvin
          const serial = d.completedEditSerial
          const revision = d.presentedSettingsRevision
          const sample = serial && issued.get(serial)
          if (!sample || !serial || sample.value !== value || normalAt || (sample.seen && !up))
            return
          void queue.onSubmittedWorkDone().then(() =>
            requestAnimationFrame(() => {
              if (!valid(value, serial) || revision !== d.presentedSettingsRevision) return
              const at = performance.now()
              sample.seen ??= at
              sample.serial ??= serial
              if (!up || sample !== samples.at(-1)) return
              visibleFinalAt ??= at
              finalSerial ??= serial
              if (
                d.quality === 'normal' &&
                d.gesturing === 'false' &&
                d.requestedSerial === serial &&
                d.presentedPolicy === 'reference' &&
                revision !== undefined &&
                // Repeating the same sweep at 1:1 can end on the already
                // committed value. A no-op is not a new history revision.
                Number(revision) ===
                  Number(presentedSettingsRevision) +
                    Number(original.mode !== 'custom' || original.kelvin !== value)
              )
                normalAt ??= at
            }),
          )
        }
        const changes = new MutationObserver((records) => {
          const serial = canvas.dataset.requestedSerial
          const current = samples.at(-1)
          if (current && serial && records.some((r) => r.attributeName === 'data-requested-serial'))
            issued.set(serial, current)
          schedule()
        })
        changes.observe(canvas, {
          attributes: true,
          attributeFilter: [
            'data-requested-serial',
            'data-completed-edit-serial',
            'data-gesturing',
            'data-presented-settings-revision',
            'data-quality',
          ],
        })
        return {
          read: () => ({
            samples,
            up,
            visibleAtRelease,
            visibleFinalAt,
            normalAt,
            finalSerial,
            targetGeneration,
            presentedSourceIdentity,
            revision: canvas.dataset.presentedSettingsRevision,
            final: JSON.parse(canvas.dataset.whiteBalance!).kelvin,
            serial: canvas.dataset.completedEditSerial,
          }),
          close() {
            changes.disconnect()
            el.removeEventListener('input', input, true)
            window.removeEventListener('pointerup', release, true)
          },
        }
      })
      const move = (percent: number) => page.mouse.move(b.x + percent * b.width, b.y + b.height / 2)
      await move(0.4)
      await page.mouse.down()
      try {
        for (let i = 0; i < 32; i++) {
          await move(i < 12 ? 0.4 + i * 0.011 : 0.525 - (i - 12) * 0.013)
          await wait(16)
        }
      } finally {
        await page.mouse.up()
      }
      const value = Number(await range.inputValue())
      await expect
        .poll(
          () =>
            c.evaluate((el, v) => {
              const d = el.dataset
              return (
                d.quality === 'normal' &&
                d.gesturing === 'false' &&
                d.requestedSerial === d.completedEditSerial &&
                JSON.parse(d.whiteBalance ?? '{}').kelvin === v
              )
            }, value),
          { timeout: 30000 },
        )
        .toBe(true)
      const saved = await page.evaluate(async () => {
        const [raw] = (await window.irodori.listPhotos()).photos
        return window.irodori.getEdits(raw.id)
      })
      await expect.poll(() => observer.evaluate((o) => o.read().normalAt)).toBeDefined()
      const observed = await observer.evaluate((o) => o.read())
      await wait(250)
      const result = await observer.evaluate((o) => o.read())
      info.annotations.push({ type: 'manual-wb', description: JSON.stringify({ zoom, ...result }) })
      await observer.evaluate((o) => o.close())
      await observer.dispose()
      expect(result.normalAt).toBeGreaterThanOrEqual(result.up)
      expect(result.visibleFinalAt).toBeLessThanOrEqual(result.normalAt!)
      expect(result.visibleAtRelease).toBe(result.visibleFinalAt! <= result.up)
      expect(result).toEqual(observed)
      expect(result.revision).toBe(String(saved.revision))
      expect(saved.settings.whiteBalance).toMatchObject({ mode: 'custom', kelvin: value })
      expect(result.final).toBe(result.samples.at(-1)?.value)
      expect(result.samples.some((s) => s.seen && s.seen < result.up)).toBe(true)
    }
  },
)

test(
  'ten seconds of frozen RAW edits, Depth and MCP mask reversals supersede work without losing history',
  foregroundTest('Observe real editor selection and detail after queued agent and manual input.'),
  async ({ irodori }, info) => {
    test.setTimeout(180000)
    const { app, page, userDataDir } = irodori
    await importPhotos(
      app,
      page,
      ['tests/fixtures/sony-zv1.ARW', 'tests/fixtures/photos/alpine-lake.jpg'],
      false,
    )
    const select = (name: string) =>
      page.getByRole('button', { name: `Select ${name}`, exact: true })
    await select('sony-zv1.ARW').click()
    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 60000 })
    const photoId = await page.evaluate(
      async () =>
        (await window.irodori.listPhotos()).photos.find((p) => p.filename === 'sony-zv1.ARW')!.id,
    )
    const client = new Client({ name: 'irodori-frozen-raw', version: '1' })
    const id = randomUUID()
    const times: { kind: string; ms: number; toolMs: number; readMs: number; revision: number }[] =
      []
    const visible = await page.evaluateHandle(agentFeedback, await page.evaluateHandle(fitPaint))
    let onScreen = true
    let revision = 0
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [resolve('scripts/editor-mcp.mjs')],
          env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: userDataDir },
        }),
      )
      const edit = async (kind: string, params: Record<string, unknown> = {}) => {
        await visible.evaluate((o, v) => o.begin(v.photoId, v.revision, v.onScreen), {
          photoId,
          revision: revision + 1,
          onScreen,
        })
        const start = performance.now()
        const result = await client.callTool({
          name: `irodori_${kind}`,
          arguments: { photoId, expectedRevision: revision, ...params },
        })
        const returned = performance.now()
        if (result.isError) await visible.evaluate((o) => o.fail())
        expect(result.isError, JSON.stringify(result.content).slice(0, 200)).not.toBe(true)
        const reading = performance.now()
        const saved = await page.evaluate((id) => window.irodori.getEdits(id), photoId)
        const end = performance.now()
        times.push({
          kind,
          ms: end - start,
          toolMs: returned - start,
          readMs: end - reading,
          revision: saved.revision,
        })
        expect(saved.revision).toBe(++revision)
      }
      await edit('mutate_masks', {
        maskMutation: {
          operations: [
            {
              kind: 'create',
              id,
              name: 'Gradient',
              gradient: { kind: 'linear', start: { x: 0.16, y: 0.2 }, end: { x: 0.62, y: 0.7 } },
            },
            { kind: 'update', id, texture: 12, light: { exposureEv: 0.2 } },
          ],
        },
      })
      const draft = await page.evaluate(
        async ({ photoId, revision }) =>
          window.irodori.openDepthBlur(photoId, revision, crypto.randomUUID()),
        { photoId, revision },
      )
      const start = performance.now()
      await page.evaluate(async (draft) => {
        let state = draft
        for (const [far, background] of [
          [28, 18],
          [36, 26],
          [28, 11],
        ]) {
          state = (
            await window.irodori.editDepthBlur(state, {
              kind: 'controls',
              controls: { ...state.controls, far, background },
            })
          ).draft!
        }
        await window.irodori.editDepthBlur(state, { kind: 'apply' })
      }, draft)
      revision++
      for (let i = 0; i < 20; i++) {
        const delay = start + i * 500 - performance.now()
        if (delay > 0) await wait(delay)
        if (i === 9 || i === 11) {
          onScreen = i === 11
          await select(onScreen ? 'sony-zv1.ARW' : 'alpine-lake.jpg').click()
        }
        if (i % 4 === 0)
          await edit('update_edits', {
            patch: {
              exposureEv: i % 8 ? -0.5 : 0.5,
              whiteBalance: { mode: 'custom', kelvin: 5100 + i * 50, tint: 4 },
            },
          })
        if (i % 4 === 1)
          await edit('mutate_masks', {
            maskMutation: { operations: [{ kind: 'update', id, texture: i % 8 === 1 ? -20 : 24 }] },
          })
        if (i % 4 === 2) await edit('undo_edit')
        if (i % 4 === 3) await edit('redo_edit')
      }
      const last = start + 10000 - performance.now()
      if (last > 0) await wait(last)
      await edit('update_edits', { patch: { contrast: 9 } })
      const stale = await client.callTool({
        name: 'irodori_update_edits',
        arguments: { photoId, expectedRevision: 0, patch: { exposureEv: 4 } },
      })
      expect(stale.isError).toBe(true)
      const history = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
      expect(history.revision).toBe(revision)
      expect(history.cursor).toBe(13)
      expect(history.settings.contrast).toBe(9)
      expect(history.settings.maskStack[0]).toMatchObject({ id, texture: -20 })
      const elapsed = performance.now() - start
      await expect(canvas).toHaveAttribute('data-presented-settings-revision', String(revision), {
        timeout: 60000,
      })
      await expect(canvas).toHaveAttribute('data-exposure', '0.5')
      await expect(canvas).toHaveAttribute('data-quality', 'normal')
      const nativeMs = performance.now() - start
      await page.evaluate(() => new Promise(requestAnimationFrame))
      const revisions = await visible.evaluate((o) => o.read())
      const paints = revisions.flatMap((r) =>
        r.nativeMs === undefined ? [] : [{ revision: r.revision, ms: r.nativeMs }],
      )
      expect(revisions).toHaveLength(times.length)
      expect(revisions.filter((r) => r.outcome === 'offscreen')).toHaveLength(2)
      const field = page.getByRole('spinbutton', { name: 'Exposure value' })
      await openInspectorTool(page, 'Light')
      const manualStart = await page.evaluate(() => performance.now())
      await field.fill('0.75')
      await field.press('Enter')
      await expect(canvas).toHaveAttribute('data-exposure', '0.75', { timeout: 60000 })
      await expect(canvas).toHaveAttribute(
        'data-presented-settings-revision',
        String(revision + 1),
        { timeout: 60000 },
      )
      const manualMs = await canvas.evaluate(
        (el, start) => Number(el.dataset.nativeEditingReadyAt) - start,
        manualStart,
      )
      const next = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
      expect(next.cursor).toBe(history.cursor + 1)
      expect(next.settings.maskStack).toEqual(history.settings.maskStack)
      info.annotations.push({
        type: 'mcp-chain',
        description: JSON.stringify({ times, elapsed, nativeMs, paints, revisions, manualMs }),
      })
      expect(manualMs).toBeGreaterThan(0)
      expect(paints.at(-1)?.revision).toBe(revision)
      // The exact same frozen settings must export identically on the
      // working-cache path and after the fixture's caches are removed.
      const publish = async ({ app, page }: Pick<typeof irodori, 'app' | 'page'>, arm: string) => {
        const path = resolve(userDataDir, `sequence-${arm}`)
        await mkdir(path)
        await app.evaluate(({ dialog }, dir) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
        }, path)
        const destination = await page.evaluate(() => window.irodori.chooseExportDestination())
        const prepared = await page.evaluate((id) => window.irodori.prepareExport([id]), photoId)
        const job = await page.evaluate((request) => window.irodori.startExport(request), {
          preparationId: prepared.id,
          destinationId: destination!.id,
          action: 'custom' as const,
          options: {
            ...defaultExportOptions,
            output: 'sdr' as const,
            quality: 100,
            metadata: 'none' as const,
            size: { mode: 'longest' as const, edge: 640, method: 'lanczos3' as const },
          },
        })
        const task = await completedTask(page, job)
        const { manifest, files } = acceptedExport(userDataDir, job)
        expect(task.status, files[0].message).toBe('completed')
        expect(manifest.sources[0].processing.revision).toBe(next.revision)
        expect(manifest.sources[0].processing.depthBlur?.edit).toEqual(next.settings.depthBlur)
        const hash = await acceptanceHash(resolve(path, files[0].outputName!))
        info.annotations.push({
          type: 'sequence-export',
          description: JSON.stringify({ arm, hash, diagnostics: files[0].diagnostics }),
        })
        return hash
      }
      // Retire the RAW canvas before the export worker asks for its own
      // full-resolution Texture planes. The disk preparation stays warm.
      await select('alpine-lake.jpg').click()
      await expect(canvas).toHaveAttribute('aria-label', 'alpine-lake.jpg')
      await expect(canvas).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
      const hash = await publish(irodori, 'warm')
      const restarted = await irodori.restart(true)
      expect(
        await restarted.page.evaluate((id) => window.irodori.getEditHistory(id), photoId),
      ).toEqual(next)
      expect(await publish(restarted, 'fresh')).toBe(hash)
    } finally {
      const revisions = await visible
        .evaluate((o) => {
          o.close()
          return o.read()
        })
        .catch(() => undefined)
      if (revisions)
        info.annotations.push({ type: 'agent-revisions', description: JSON.stringify(revisions) })
      await visible.dispose()
      await client.close()
    }
  },
)

test('a visible agent adjustment hands off to manual editing during a real RAW export', async ({
  irodori,
}, info) => {
  test.setTimeout(180000)
  const { app, page, userDataDir } = irodori
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  await importPhotos(
    app,
    page,
    [
      'tests/fixtures/sony-zv1.ARW',
      ...[43, 44, 45, 46].map((i) => `tests/fixtures/research-sony/originals/DSC032${i}.ARW`),
    ],
    false,
    'renderer',
    90000,
  )
  await activateButton(
    page.getByRole('button', { name: 'Select sony-zv1.ARW', exact: true }),
    'renderer',
  )
  const photos = await page.evaluate(async () => (await window.irodori.listPhotos()).photos)
  const photoId = photos.find((p) => p.filename === 'sony-zv1.ARW')!.id
  await navigationReady(page, photoId, 0)
  await openInspectorTool(page, 'Light')
  const main = page.getByTestId('main-preview')
  const graph = async (revision: number) => {
    await navigationReady(page, photoId, revision)
    await expect(main).toHaveAttribute('data-presented-settings-revision', String(revision))
    const curves = page.locator('#histogram svg[data-animating="false"] path[d]')
    await expect(curves).toHaveCount(3)
    await expect
      .poll(() =>
        main.evaluate(
          (c) =>
            !!c.dataset.analysisKey && c.dataset.analysisKey === c.dataset.displayedAnalysisKey,
        ),
      )
      .toBe(true)
    return curves.evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d')))
  }
  const before = await graph(0)
  const client = new Client({ name: 'irodori-agent-overlap', version: '1' })
  const directory = resolve(userDataDir, 'agent-overlap')
  await mkdir(directory)
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, directory)
  const destination = await page.evaluate(() => window.irodori.chooseExportDestination())
  const activity: { at: number; counter: number; file: number; attempt: string }[] = []
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('scripts/editor-mcp.mjs')],
        env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: userDataDir },
      }),
    )
    const request = await page.evaluate(
      (ids) => window.irodori.prepareExport(ids),
      [photoId, ...photos.filter((p) => p.id !== photoId).map((p) => p.id)],
    )
    const job = await page.evaluate((data) => window.irodori.startExport(data), {
      preparationId: request.id,
      destinationId: destination!.id,
      action: 'custom' as const,
      options: {
        ...defaultExportOptions,
        output: 'sdr' as const,
        quality: 100,
        metadata: 'none' as const,
      },
    })
    const active = async (requireProgress = false) => {
      const sample = await page.evaluate(async (job) => {
        const task = (await window.irodori.listTasks()).find((t) => t.id === job)
        const p = task?.exportWorkerProgress
        if (task?.status !== 'running' || !p?.active || task.waitingReason) return
        return {
          at: performance.now(),
          counter: p.counter,
          file: p.active.fileIndex,
          attempt: p.active.attemptId,
          phase: p.events.find((e) => e.attemptId === p.active!.attemptId)?.phase,
        }
      }, job)
      if (!sample || (requireProgress && !sample.phase)) return false
      activity.push(sample)
      return true
    }
    await expect.poll(() => active(true), { timeout: 30000, intervals: [15] }).toBe(true)
    const started = await page.evaluate(() => performance.now())
    const answer = await client.callTool({
      name: 'irodori_update_edits',
      arguments: {
        photoId,
        expectedRevision: 0,
        patch: { contrast: 24 },
      },
    })
    expect(answer.isError, JSON.stringify(answer.content).slice(0, 200)).not.toBe(true)
    await expect(main).toHaveAttribute('data-presented-settings-revision', '1')
    await expect(main).toHaveAttribute('data-contrast', '24')
    const agentPaint = await page.evaluate(() => performance.now())
    // Sample at the boundary, not just once somewhere inside the test.
    // A real interactive request preempts the export worker. Record the
    // immediate handoff and worker resumption separately; never count a
    // task's "running" state alone as concurrent image processing.
    const overlapping = await active()
    const during = await page.evaluate(async (job) => {
      const task = (await window.irodori.listTasks()).find((t) => t.id === job)!
      return { status: task.status, phase: task.phase, waiting: task.waitingReason }
    }, job)
    const input = page.getByRole('spinbutton', { name: 'Exposure value' })
    await input.fill('0.75')
    await input.press('Enter')
    const manual = await page.evaluate(() => performance.now())
    expect(during.status).toBe('running')
    const after = await graph(2)
    expect(after).not.toEqual(before)
    const history = await page.evaluate((id) => window.irodori.getEditHistory(id), photoId)
    expect(history).toMatchObject({
      revision: 2,
      cursor: 2,
      settings: { contrast: 24, exposureEv: 0.75 },
    })
    await activateButton(page.getByRole('button', { name: 'Undo', exact: true }), 'renderer')
    const undone = await graph(3)
    expect(undone).not.toEqual(after)
    expect(undone).not.toEqual(before)
    expect((await page.evaluate((id) => window.irodori.getEdits(id), photoId)).settings).toEqual(
      history.snapshots[1].settings,
    )
    // Repeat the exact manual adjustment on the agent revision with a
    // confirmed active export attempt, not while its retry is queued.
    await expect.poll(() => active(true), { timeout: 30000, intervals: [15] }).toBe(true)
    await input.fill('0.75')
    await input.press('Enter')
    const resumedManual = await page.evaluate(() => performance.now())
    expect(await graph(4)).toEqual(after)
    const task = await completedTask(page, job)
    const { manifest, files } = acceptedExport(userDataDir, job)
    expect(task.status, files.find((f) => f.status === 'failed')?.message).toBe('completed')
    expect(files.every((f) => f.status === 'exported')).toBe(true)
    const source = manifest.sources.find((s) => s.photo.id === photoId)!
    expect(source.processing.revision).toBe(0)
    const file = files.find((f) => f.photoId === photoId)!
    const jpeg = await inspectAcceptedJpeg(resolve(directory, file.outputName!), false, 5422, 3622)
    expect(jpeg.sha256).toBe(file.sha256)
    info.annotations.push({
      type: 'agent-overlap',
      description: JSON.stringify({
        activity,
        started,
        agentPaint,
        manual,
        resumedManual,
        jpeg,
        overlapping,
        during,
        files: files.length,
      }),
    })
  } finally {
    await client.close()
  }
})

test('RAW editing MCP combines white balance, lens and light history, statistics and automatic scene rendering', async ({
  irodori,
}) => {
  test.setTimeout(90000)
  await importPhotos(irodori.app, irodori.page, ['tests/fixtures/sony-zv1.ARW'])
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('scripts/editor-mcp.mjs')],
    env: { ...(process.env as Record<string, string>), IRODORI_PROFILE: irodori.userDataDir },
  })
  const client = new Client({ name: 'irodori-editor-raw-test', version: '1' })
  try {
    await client.connect(transport)
    const call = async (name: string, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      expect(result.isError).not.toBe(true)
      return result.structuredContent as Record<string, unknown>
    }
    const photos = await call('irodori_list_photos'),
      photoId = (photos.photos as { id: string }[])[0].id
    const patch = {
      shadows: 65,
      whites: -35,
      blacks: 20,
      exposureEv: 1.25,
      contrast: 37,
      highlights: -65,
      whiteBalance: { mode: 'custom', kelvin: 7000, tint: 15 },
      lens: { distortion: false },
    }
    expect(
      await call('irodori_update_edits', { photoId, expectedRevision: 0, patch }),
    ).toMatchObject({
      revision: 1,
      settings: patch,
    })
    for (const [label, value] of [
      ['Temperature', '7000'],
      ['Tint', '15'],
      ['Highlights', '-65'],
    ]) {
      await openInspectorTool(
        irodori.page,
        ['Temperature', 'Tint'].includes(label) ? 'Color' : 'Light',
      )
      await expect(irodori.page.getByRole('spinbutton', { name: `${label} value` })).toHaveValue(
        value,
      )
    }
    await expect(irodori.page.getByTestId('lens-corrections')).toBeHidden()
    await expect(irodori.page.getByTestId('lens-corrections')).toHaveAttribute('data-revision', '1')
    await openInspectorTool(irodori.page, 'Lens corrections')
    await expect(
      irodori.page.getByRole('checkbox', { name: 'Distortion', exact: true }),
    ).not.toBeChecked()
    const history = await call('irodori_get_edit_history', { photoId })
    expect(history).toMatchObject({
      cursor: 1,
      snapshots: [{ settings: { exposureEv: 0 } }, { settings: patch }],
    })
    await expect
      .poll(
        async () => {
          const result = await client.callTool({
            name: 'irodori_get_photo_statistics',
            arguments: { photoId, expectedRevision: 1 },
          })
          return result.isError ? null : result.structuredContent
        },
        { timeout: 60000 },
      )
      .toMatchObject({ photoId, revision: 1, colorSpace: 'srgb', dynamicRange: 'sdr' })
    await irodori.page.getByRole('button', { name: 'Undo', exact: true }).click()
    // Undo restores the whole edit, not the previously visible Inspector tab.
    await openInspectorTool(irodori.page, 'Light')
    await expect(irodori.page.getByRole('spinbutton', { name: 'Exposure value' })).toHaveValue(
      '0.00',
    )
    await openInspectorTool(irodori.page, 'Lens corrections')
    await expect(
      irodori.page.getByRole('checkbox', { name: 'Distortion', exact: true }),
    ).toBeChecked()
    expect(await call('irodori_redo_edit', { photoId, expectedRevision: 2 })).toMatchObject({
      revision: 3,
      settings: patch,
    })
    expect(await call('irodori_undo_edit', { photoId, expectedRevision: 3 })).toMatchObject({
      revision: 4,
      settings: { processing: 'hdr-v1', exposureEv: 0 },
    })
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      'irodori_upgrade_photo_processing',
    )
  } finally {
    await client.close()
    await transport.close()
  }
})
