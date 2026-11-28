import { registeredFixtureSource } from './folder-storage.helpers'
import { expect, test } from '@playwright/test'
import { link, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { exportCropPolicy } from '../src/main/export/crop-policy'
import { exportDetailPolicy } from '../src/main/export/detail-policy'
import { exportOutputSharpeningPolicy } from '../src/main/export/output-sharpening-policy'
import { identity } from '../src/main/export/files'
import { ExportJobs, type ExportBoundary } from '../src/main/export/jobs'
import { prepareExportWorkingSource } from '../src/main/export/preparation'
import { ExportProcess } from '../src/main/export/process'
import { ExportReadStore } from '../src/main/export/store'
import type { ExportRenderJob } from '../src/main/export/types'
import { workingSourceIdentity, type WorkingAssetLease } from '../src/main/working-assets'
import { neutralAdjustments } from '../src/shared/adjustments'
import { identityCrop } from '../src/shared/crop'
import type { EditFlushScope } from '../src/shared/edits'
import { defaultExportOptions, type ExportWorkerProgress } from '../src/shared/export'
import { exportSdrEncodePlan } from '../src/shared/export-resources'
import { cropAdmission } from './crop-frame.helpers'
import { exportFixture, sha, syntheticExportSource } from './export.helpers'
import { finishTask } from './stack.helpers'

async function controlled(
  t: Awaited<ReturnType<typeof exportFixture>>,
  render: (
    job: ExportRenderJob,
    signal: AbortSignal,
    onProgress?: (progress: ExportWorkerProgress) => void,
  ) => Promise<{ path: string; sha256: string }>,
  boundary?: (b: ExportBoundary) => Promise<void>,
  working?: {
    hdr: boolean
    acquire?: ConstructorParameters<typeof ExportJobs>[8]
    cropAdmission?: ConstructorParameters<typeof ExportJobs>[9]
  },
) {
  t.library.exports = new ExportJobs(
    t.library.exports.store,
    join(t.root, 'library'),
    t.library.scheduler,
    async (id) => {
      const photo = t.photos.find((p) => p.id === id)!
      const edits = await t.library.getEdits(id)
      const row = t.db.prepare('SELECT data FROM processing WHERE id = ?').get(id) as {
        data: string
      }
      const path = registeredFixtureSource(join(t.root, 'library'), id)
      return {
        photo,
        path,
        identity: identity(await lstat(path)),
        hdr: working?.hdr ?? false,
        processing: {
          ...JSON.parse(row.data),
          ...(working?.hdr ? { processing: 'hdr-v1' } : {}),
          revision: edits.revision,
          crop: edits.settings.crop,
          adjustments: { ...neutralAdjustments, ...edits.settings },
        },
      }
    },
    (s) => {
      const row = t.db.prepare('SELECT data FROM edits WHERE id = ?').get(s.photo.id) as
        { data: string } | undefined
      return !!row && JSON.parse(row.data).revision === s.processing.revision
    },
    () => {},
    { render },
    boundary,
    working?.acquire,
    working?.cropAdmission,
  )
}
async function fakeRender(job: ExportRenderJob) {
  const path = join(job.directory, 'output.jpg'),
    bytes = Buffer.from(`jpeg-${job.source.processing.adjustments?.exposureEv}`)
  await writeFile(path, bytes)
  return { path, sha256: sha(bytes) }
}
const wait = async (t: Awaited<ReturnType<typeof exportFixture>>, id: string) => {
  await expect
    .poll(() => t.library.listTasks().find((j) => j.id === id)?.finishedAt, { timeout: 20000 })
    .toBeTruthy()
  return t.library.listTasks().find((j) => j.id === id)!
}

test('output sharpening freezes original-size admission and settings, persists Custom and reports accepted policy', async () => {
  const t = await exportFixture()
  const jobs: ExportRenderJob[] = []
  let admissions = 0
  try {
    await controlled(
      t,
      async (job) => {
        jobs.push(structuredClone(job))
        return fakeRender(job)
      },
      undefined,
      {
        hdr: false,
        cropAdmission: async () => {
          admissions++
          return cropAdmission()
        },
      },
    )
    const grant = await t.library.exports.store.authorize(t.destination)
    const history = await t.library.getEditHistory(t.photos[0].id)
    const preparation = await t.library.prepareExport([t.photos[0].id])
    const options = { ...defaultExportOptions, outputSharpening: 'standard' as const }
    const id = await t.library.startExport({
      preparationId: preparation.id,
      destinationId: grant.id,
      action: 'custom',
      options,
    })
    Object.assign(options, { outputSharpening: 'high' })
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 0 })
    expect(admissions).toBe(1)
    expect(jobs[0].options.outputSharpening).toBe('standard')
    expect(jobs[0].outputSharpeningPolicy).toEqual(exportOutputSharpeningPolicy)
    expect(jobs[0].outputSharpeningAdmission).toEqual(cropAdmission())
    expect((await t.library.getExportPreferences()).lastCustom?.outputSharpening).toBe('standard')
    expect(t.library.exports.results(id)).toMatchObject({
      outputSharpening: 'standard',
      outputSharpeningVersion: exportOutputSharpeningPolicy.filter,
    })
    for (const action of ['last-custom', 'high'] as const) {
      const prepared = await t.library.prepareExport([t.photos[0].id])
      const next = await t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action,
      })
      expect((await wait(t, next)).export).toMatchObject({ exported: 1, failed: 0 })
    }
    expect(jobs.map((job) => job.options.outputSharpening)).toEqual(['standard', 'standard', 'off'])
    expect(jobs[2].outputSharpeningAdmission).toBeUndefined()
    expect((await t.library.getExportPreferences()).lastCustom?.outputSharpening).toBe('standard')
    expect(await t.library.getEditHistory(t.photos[0].id)).toEqual(history)
  } finally {
    await t.close()
  }
})

test('export preparation and acceptance flush only copied target IDs through the shared application API', async () => {
  const t = await exportFixture()
  try {
    await controlled(t, fakeRender)
    const target = t.photos[0].id
    const other = t.photos[1].id
    const scopes: EditFlushScope[] = []
    let release!: () => void
    const gate = new Promise<void>((accept) => {
      release = accept
    })
    t.library.flushEditorEdits = async (scope) => {
      scopes.push(structuredClone(scope))
      await gate
      await t.library.updateEdits(target, { exposureEv: 1.25 }, 0)
    }
    const ids = [target, target]
    const preparing = t.library.prepareExport(ids)
    ids[0] = other
    expect(scopes).toEqual([{ kind: 'photos', photoIds: [target] }])
    release()
    const prepared = await preparing
    expect(prepared.targets).toEqual([expect.objectContaining({ photoId: target, revision: 1 })])
    t.library.flushEditorEdits = async (scope) => {
      scopes.push(structuredClone(scope))
    }
    const grant = await t.library.exports.store.authorize(t.destination)
    const request = { preparationId: prepared.id, destinationId: grant.id, action: 'high' as const }
    const copiedTargets = t.library.exports.preparedPhotoIds(request)
    copiedTargets[0] = other
    const id = await t.library.startExport(request)
    expect(scopes).toEqual([
      { kind: 'photos', photoIds: [target] },
      { kind: 'photos', photoIds: [target] },
    ])
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 0 })
    expect(await readFile(join(t.destination, 'Photo-0.jpg'), 'utf8')).toBe('jpeg-1.25')
    expect((await t.library.getEditHistory(other)).snapshots).toHaveLength(1)
  } finally {
    await t.close()
  }
})

test('a matching pending write is awaited before a stale export preparation can be rejected', async () => {
  const t = await exportFixture()
  try {
    await controlled(t, fakeRender)
    const target = t.photos[0].id
    const prepared = await t.library.prepareExport([target])
    const grant = await t.library.exports.store.authorize(t.destination)
    let release!: () => void
    const gate = new Promise<void>((accept) => {
      release = accept
    })
    const scopes: EditFlushScope[] = []
    t.library.flushEditorEdits = async (scope) => {
      scopes.push(structuredClone(scope))
      await gate
      await t.library.updateEdits(target, { exposureEv: 2 }, 0)
    }
    const request = {
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high' as const,
    }
    const starting = t.library.startExport(request)
    request.preparationId = 'changed-after-submission'
    const rejected = expect(starting).rejects.toThrow('edits changed')
    expect(t.library.listTasks()).toHaveLength(0)
    expect(scopes).toEqual([{ kind: 'photos', photoIds: [target] }])
    release()
    await rejected
    expect((await t.library.getEdits(target)).settings.exposureEv).toBe(2)
    expect(t.library.listTasks()).toHaveLength(0)
    expect(await readdir(t.destination)).toEqual([])
  } finally {
    await t.close()
  }
})

test('invalid export targets do not ask the renderer to finish any gesture', async () => {
  const t = await exportFixture()
  try {
    let calls = 0
    t.library.flushEditorEdits = async () => {
      calls++
    }
    await expect(t.library.prepareExport([])).rejects.toThrow('Choose photographs')
    await expect(t.library.prepareExport(['not-a-photo'])).rejects.toThrow('Choose photographs')
    await expect(
      t.library.startExport({
        preparationId: 'missing',
        destinationId: 'missing',
        action: 'high',
      }),
    ).rejects.toThrow('preparation expired')
    expect(calls).toBe(0)
  } finally {
    await t.close()
  }
})

test('acceptance freezes committed edits, saves Custom atomically and preserves history and browsing revisions', async () => {
  const t = await exportFixture()
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  try {
    const colorSnapshots: { saturation?: number; vibrance?: number }[] = []
    await controlled(t, async (job, signal) => {
      expect(job.cropPolicy).toEqual(exportCropPolicy)
      colorSnapshots.push({
        saturation: job.source.processing.adjustments?.saturation,
        vibrance: job.source.processing.adjustments?.vibrance,
      })
      await Promise.race([
        gate,
        new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          if (signal.aborted) reject(signal.reason)
        }),
      ])
      return fakeRender(job)
    })
    const grant = await t.library.exports.store.authorize(t.destination)
    const before = await t.library.getEditHistory(t.photos[0].id)
    const revision = t.db.prepare('SELECT revision FROM browse_state').get()
    let prepared = await t.library.prepareExport([t.photos[0].id])
    await t.library.updateEdits(t.photos[0].id, { exposureEv: 1, saturation: 35, vibrance: -20 }, 0)
    await expect(
      t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action: 'high',
      }),
    ).rejects.toThrow('edits changed')
    expect((await t.library.getExportPreferences()).lastCustom).toBeNull()
    prepared = await t.library.prepareExport([t.photos[0].id])
    const options = { ...defaultExportOptions, quality: 81 }
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'custom',
      options,
    })
    expect(
      t.library.exports.store.jobs().find((job) => job.manifest.id === id)?.manifest.pipeline.crop,
    ).toEqual(exportCropPolicy)
    expect((await t.library.getExportPreferences()).lastCustom?.quality).toBe(81)
    expect(() => t.library.deletePhotos([t.photos[0].id])).toThrow('export')
    expect(
      t.library.getPhotoActionsContext(t.photos[0].id, [t.photos[0].id]).availability[
        'selection-trash'
      ],
    ).toMatchObject({ kind: 'blocked' })
    // Organization and editing remain available while the source is leased.
    await t.library.groupPhotos(
      t.photos.map((p) => p.id),
      t.photos[0].id,
      t.library.listStacks().revision,
    )
    await t.library.updateEdits(t.photos[0].id, { exposureEv: 2, saturation: -60, vibrance: 80 }, 1)
    release()
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 0 })
    expect(await readFile(join(t.destination, 'Photo-0.jpg'), 'utf8')).toBe('jpeg-1')
    expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
    const after = await t.library.getEditHistory(t.photos[0].id)
    expect(after.snapshots.length).toBe(before.snapshots.length + 2)
    expect(t.db.prepare('SELECT revision FROM browse_state').get()).toEqual(revision)
    expect(colorSnapshots.length).toBeGreaterThan(0)
    for (const attempt of colorSnapshots) expect(attempt).toEqual({ saturation: 35, vibrance: -20 })
    colorSnapshots.length = 0
    const next = await t.library.prepareExport([t.photos[0].id])
    const quick = await t.library.startExport({
      preparationId: next.id,
      destinationId: grant.id,
      action: 'smaller',
    })
    await wait(t, quick)
    expect((await t.library.getExportPreferences()).lastCustom?.quality).toBe(81)
    expect(await readFile(join(t.destination, 'Photo-0 (2).jpg'), 'utf8')).toBe('jpeg-2')
    expect(colorSnapshots.length).toBeGreaterThan(0)
    for (const attempt of colorSnapshots) expect(attempt).toEqual({ saturation: -60, vibrance: 80 })
  } finally {
    release?.()
    await t.close()
  }
})

test('complete 125-photo selections retain frozen order, deduplicate targets and cancel without deleting completed output', async () => {
  const t = await exportFixture(125)
  let second = false
  try {
    await controlled(t, async (job, signal) => {
      if (second)
        await new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          if (signal.aborted) reject(signal.reason)
        })
      second = true
      return fakeRender(job)
    })
    const grant = await t.library.exports.store.authorize(t.destination)
    const ids = t.photos.map((p) => p.id).reverse()
    const prepared = await t.library.prepareExport([...ids, ids[0]])
    expect(prepared.targets.map((p) => p.photoId)).toEqual(ids)
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'custom',
      options: { ...defaultExportOptions, names: { mode: 'sequence', prefix: 'Batch-' } },
    })
    await expect
      .poll(async () => (await readdir(t.destination)).includes('Batch-0001.jpg'))
      .toBe(true)
    await t.library.cancelTask(id)
    const task = await wait(t, id)
    expect(task.progress).toMatchObject({ completed: 125, total: 125 })
    expect(task.export).toMatchObject({ exported: 1, cancelled: 124, failed: 0 })
    const first = t.library.exports.results(id)
    const middle = t.library.exports.results(id, 60)
    const last = t.library.exports.results(id, 120)
    expect(first.total).toBe(125)
    expect([...first.results, ...middle.results, ...last.results].map((f) => f.photoId)).toEqual(
      ids,
    )
    expect(await readdir(t.destination)).toEqual(['Batch-0001.jpg'])
    expect(t.library.exports.leased(ids)).toBe(false)
  } finally {
    await t.close()
  }
})

test('destination grants persist, reject a replaced directory and never redirect; explicit HDR is counted', async () => {
  const t = await exportFixture()
  try {
    await controlled(t, fakeRender)
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport(t.photos.map((p) => p.id))
    await expect(
      t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action: 'custom',
        options: { ...defaultExportOptions, output: 'hdr' },
      }),
    ).rejects.toThrow('2 photos do not support')
    await rename(t.destination, `${t.destination}-moved`)
    await mkdir(t.destination)
    await expect(
      t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action: 'high',
      }),
    ).rejects.toThrow('Choose another folder')
    expect((await t.library.getExportPreferences()).destination).toMatchObject({
      id: grant.id,
      available: false,
    })
    expect((await t.library.getExportPreferences()).lastCustom).toBeNull()
    await expect(
      t.library.startExport({
        preparationId: prepared.id,
        destinationId: '/arbitrary/path',
        action: 'high',
      }),
    ).rejects.toThrow('authorized')
    expect(await readdir(t.destination)).toEqual([])
  } finally {
    await t.close()
  }
})

test('collisions skip or rename exclusively and encoder failures retain results without leaked partials', async () => {
  const t = await exportFixture()
  try {
    await controlled(t, fakeRender)
    const grant = await t.library.exports.store.authorize(t.destination)
    await writeFile(join(t.destination, 'Photo-0.jpg'), 'existing')
    let prepared = await t.library.prepareExport(t.photos.map((p) => p.id))
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'custom',
      options: { ...defaultExportOptions, existing: 'skip' },
    })
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, skipped: 1 })
    expect(await readFile(join(t.destination, 'Photo-0.jpg'), 'utf8')).toBe('existing')
    await t.library.exports.close()
    await controlled(t, async () => {
      throw new Error('Encoder allocation failed.')
    })
    prepared = await t.library.prepareExport([t.photos[0].id])
    const failed = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    expect((await wait(t, failed)).status).toBe('failed')
    expect(t.library.taskErrors(failed).errors[0].message).toContain('allocation')
    expect((await readdir(t.destination)).some((f) => f.endsWith('.partial'))).toBe(false)
  } finally {
    await t.close()
  }
})

test('cancellation waits for exclusive publication already in progress', async () => {
  const t = await exportFixture()
  let reached!: () => void, release!: () => void
  const atPublication = new Promise<void>((r) => {
      reached = r
    }),
    gate = new Promise<void>((r) => {
      release = r
    })
  try {
    await controlled(t, fakeRender, async (b) => {
      if (b === 'published') {
        reached()
        await gate
      }
    })
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport(t.photos.map((p) => p.id))
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    await atPublication
    let cancelled = false
    const cancellation = t.library.cancelTask(id).then(() => {
      cancelled = true
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(cancelled).toBe(false)
    release()
    await cancellation
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, cancelled: 1 })
    expect(await readdir(t.destination)).toEqual(['Photo-0.jpg'])
  } finally {
    release?.()
    await t.close()
  }
})

test('restart reconciles a linked publication by inode and hash, cleans only owned partials and never resumes', async () => {
  const t = await exportFixture()
  try {
    await controlled(t, fakeRender)
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport(t.photos.map((p) => p.id))
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    await wait(t, id)
    const files = t.library.exports.store.files(id)
    const partial = files[0].partial!
    await link(join(t.destination, 'Photo-0.jpg'), join(t.destination, partial))
    files[0].partial = partial
    files[0].status = 'publishing'
    await t.library.exports.store.file(id, files[0])
    const foreign = files[1].partial!
    await writeFile(join(t.destination, foreign), 'untouched')
    files[1].partial = foreign
    files[1].status = 'writing'
    await t.library.exports.store.file(id, files[1])
    const task = t.library.listTasks().find((j) => j.id === id)!
    task.status = 'running'
    task.finishedAt = undefined
    await t.library.exports.store.task(task)
    const scratch = join(t.root, 'library', 'export-work', id, '0-preparation')
    await mkdir(scratch, { recursive: true })
    await writeFile(join(scratch, 'source.json'), '{"version":1}')
    await writeFile(join(scratch, 'linear.f32'), 'interrupted preparation')
    const legacy = t.library.exports.store.jobs().find((job) => job.manifest.id === id)!.manifest
    delete legacy.options.outputSharpening
    delete legacy.pipeline.outputSharpening
    t.db.prepare('UPDATE export_jobs SET manifest = ? WHERE id = ?').run(JSON.stringify(legacy), id)
    await t.library.exports.recover()
    expect(t.library.exports.results(id)).toMatchObject({
      outputSharpening: 'off',
      outputSharpeningVersion: null,
    })
    expect(t.library.exports.results(id).results.map((f) => f.status)).toEqual([
      'exported',
      'failed',
    ])
    expect(await readFile(join(t.destination, foreign), 'utf8')).toBe('untouched')
    expect((await readdir(t.destination)).includes(partial)).toBe(false)
    expect(t.library.exports.list()[0].title).toBe('Export interrupted')
    await expect(lstat(join(t.root, 'library', 'export-work'))).rejects.toThrow('ENOENT')
    const before = await readdir(t.destination)
    await t.library.exports.recover()
    expect(await readdir(t.destination)).toEqual(before)
  } finally {
    await t.close()
  }
})

test('current export schema initialization is transactional, rejects unknown preference versions and is idempotent', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    const store = new ExportReadStore(db)
    db.exec('BEGIN')
    store.initialize()
    db.exec('ROLLBACK')
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'export_%'").all()).toEqual(
      [],
    )
    db.exec('BEGIN')
    store.initialize()
    db.exec('PRAGMA user_version = 17; COMMIT')
    const before = store.preferences()
    store.initialize()
    expect(store.preferences()).toEqual(before)
    const legacy = { ...defaultExportOptions }
    delete legacy.outputSharpening
    const encoded = JSON.stringify({ ...before, lastCustom: legacy })
    db.prepare('UPDATE export_preferences SET data = ?').run(encoded)
    expect(store.preferences().lastCustom?.outputSharpening).toBe('off')
    store.initialize()
    expect(store.preferences().lastCustom?.outputSharpening).toBe('off')
    expect(db.prepare('SELECT data FROM export_preferences').get()).toEqual({ data: encoded })
    db.prepare('UPDATE export_preferences SET data = ?').run('{"version":2}')
    expect(() => store.initialize()).toThrow('newer Irodori')
  } finally {
    db.close()
  }
})

test('real isolated worker writes a baseline sRGB JPEG and releases its source lease', async () => {
  const t = await exportFixture(1)
  try {
    const renderer = new ExportProcess(
      resolve('out/main/export-worker.js'),
      resolve('out/main/preview-worker.js'),
    )
    const progress: ExportWorkerProgress[] = []
    let overTerminalInjected = false
    await controlled(t, (job, signal, onProgress) =>
      renderer.render(job, signal, (value) => {
        progress.push(value)
        onProgress?.(value)
        if (value.phase === 'output-validated-written') {
          // The actual worker has completed all three SDR stages, while this
          // render call still owns the attempt. Undefined is an own JS key.
          overTerminalInjected = !!onProgress
          onProgress?.({
            ...value,
            sequence: value.sequence + 1,
            completed: value.completed + 1,
            phase: undefined as unknown as ExportWorkerProgress['phase'],
            producedAtEpochMs: performance.timeOrigin + performance.now(),
          })
        }
      }),
    )
    const grant = await t.library.exports.store.authorize(t.destination)
    const p = await t.library.prepareExport([t.photos[0].id])
    const id = await t.library.startExport({
      preparationId: p.id,
      destinationId: grant.id,
      action: 'high',
    })
    const completed = await wait(t, id)
    expect(completed.export).toMatchObject({ exported: 1, failed: 0 })
    expect(overTerminalInjected).toBe(true)
    expect(progress.map((value) => value.phase)).toEqual([
      'rendition-rendered',
      'sdr-jpeg-obtained',
      'output-validated-written',
    ])
    expect(progress.map((value) => value.sequence)).toEqual([1, 2, 3])
    expect(progress.map((value) => value.completed)).toEqual([1, 2, 3])
    expect(
      progress.every(
        (value, i) =>
          value.exportId === id &&
          value.fileIndex === 0 &&
          value.photoId === t.photos[0].id &&
          value.settingsRevision === 0 &&
          value.total === 3 &&
          value.attemptId === progress[0].attemptId &&
          Number.isFinite(value.producedAtEpochMs) &&
          (i === 0 || value.producedAtEpochMs >= progress[i - 1].producedAtEpochMs),
      ),
    ).toBe(true)
    expect(completed.exportWorkerProgress).toMatchObject({
      counter: 3,
      dropped: 0,
      events: progress,
    })
    expect(completed.exportWorkerProgress?.active).toBeUndefined()
    const stored = t.db.prepare('SELECT task FROM export_jobs WHERE id = ?').get(id) as {
      task: string
    }
    expect(JSON.parse(stored.task).exportWorkerProgress).toBeUndefined()
    expect((await readFile(join(t.destination, 'Photo-0.jpg'))).subarray(0, 2)).toEqual(
      Buffer.from([255, 216]),
    )
    expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
    expect((await finishTask(t.library, t.library.deletePhotos([t.photos[0].id])!)).status).toBe(
      'completed',
    )
  } finally {
    await t.close()
  }
})

test('foreground interaction drains an export worker and retries only the unfinished file', async () => {
  const t = await exportFixture(2)
  const attempts: string[] = []
  let entered!: () => void
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  try {
    await controlled(t, async (job, signal) => {
      attempts.push(job.source.photo.id)
      if (attempts.length === 1) {
        entered()
        await new Promise<void>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        )
      }
      return fakeRender(job)
    })
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport(t.photos.map((p) => p.id))
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    await started
    await t.library.scheduler.run('interactive', async () => {
      expect(t.library.exports.leased(t.photos.map((p) => p.id))).toBe(true)
    })
    expect((await wait(t, id)).export).toMatchObject({ exported: 2, failed: 0 })
    expect(attempts).toEqual([t.photos[0].id, t.photos[0].id, t.photos[1].id])
    expect((await readdir(t.destination)).every((name) => name.endsWith('.jpg'))).toBe(true)
  } finally {
    await t.close()
  }
})

async function seedCroppedHistory(t: Awaited<ReturnType<typeof exportFixture>>) {
  const history = await t.library.getEditHistory(t.photos[0].id)
  const settings = { ...history.settings, crop: { ...identityCrop, quarterTurns: 1 as const } }
  history.snapshots.push({ settings, createdAt: new Date().toISOString() })
  history.settings = settings
  history.cursor++
  await t.library.catalogCommands.command({
    operation: 'edits.commit',
    payload: { history, expectedRevision: history.revision },
  })
  return settings.crop
}

test('detail export refreshes live admission while frozen controls and policy survive foreground retries and worker mutation', async () => {
  const t = await exportFixture(1)
  let attempts = 0,
    admissions = 0,
    entered!: () => void
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  try {
    const row = t.db.prepare('SELECT data FROM processing WHERE id = ?').get(t.photos[0].id) as {
        data: string
      },
      processing = JSON.parse(row.data),
      noiseReduction = { version: 1, luminance: 35, chroma: 45 },
      detailSharpening = { version: 1, amount: 40, radius: 1.2, threshold: 50 }
    t.db
      .prepare('UPDATE processing SET data = ? WHERE id = ?')
      .run(JSON.stringify({ ...processing, noiseReduction, detailSharpening }), t.photos[0].id)
    await controlled(
      t,
      async (job, signal) => {
        attempts++
        expect(job.source.processing.noiseReduction).toEqual(noiseReduction)
        expect(job.source.processing.detailSharpening).toEqual(detailSharpening)
        expect(job.detailPolicy).toEqual(exportDetailPolicy)
        expect(job.detailAdmission!.reservation.ramBytes).toBe(attempts * 4096)
        expect(job.cropAdmission).toBeUndefined()
        if (attempts === 1) {
          Object.assign(job.source.processing.noiseReduction!, { luminance: 100 })
          job.detailPolicy!.stage = 'worker-local-mutation'
          entered()
          await new Promise<void>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          )
        }
        return fakeRender(job)
      },
      undefined,
      {
        hdr: false,
        cropAdmission: async (signal) => {
          signal.throwIfAborted()
          const snapshot = cropAdmission()
          return {
            ...snapshot,
            reservation: { ...snapshot.reservation, ramBytes: ++admissions * 4096 },
          }
        },
      },
    )
    const grant = await t.library.exports.store.authorize(t.destination),
      prepared = await t.library.prepareExport([t.photos[0].id]),
      id = await t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action: 'high',
      })
    await started
    await t.library.updateEdits(t.photos[0].id, { exposureEv: 1 }, 0)
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 0 })
    expect({ attempts, admissions }).toEqual({ attempts: 2, admissions: 2 })
    const frozen = t.library.exports.store.jobs().find((job) => job.manifest.id === id)!.manifest
    expect(frozen.pipeline.detail).toEqual(exportDetailPolicy)
    expect(frozen.sources[0].processing.noiseReduction).toEqual(noiseReduction)
    expect(frozen.sources[0].processing.adjustments!.exposureEv).toBe(0)
  } finally {
    await t.close()
  }
})

test('a real detail worker budget refusal publishes nothing and a newly admitted export preserves existing files and originals', async () => {
  const previous = process.env.IRODORI_EXPORT_BACKEND,
    t = await exportFixture(1)
  try {
    process.env.IRODORI_EXPORT_BACKEND = 'gpu'
    const photo = t.photos[0],
      originalPath = registeredFixtureSource(join(t.root, 'library'), photo.id),
      original = await readFile(originalPath),
      existingPath = join(t.destination, 'Photo-0.jpg'),
      existing = Buffer.from('existing destination must remain unchanged'),
      row = t.db.prepare('SELECT data FROM processing WHERE id = ?').get(photo.id) as {
        data: string
      }
    t.db.prepare('UPDATE processing SET data = ? WHERE id = ?').run(
      JSON.stringify({
        ...JSON.parse(row.data),
        noiseReduction: { version: 1, luminance: 35, chroma: 45 },
        detailSharpening: { version: 1, amount: 40, radius: 1.2, threshold: 50 },
      }),
      photo.id,
    )
    await writeFile(existingPath, existing)
    const admission = cropAdmission(),
      encodePlan = exportSdrEncodePlan(photo.width!, photo.height!, {
        ...admission,
        reservation: {
          ...admission.reservation,
          ramBytes: admission.reservation.ramBytes + photo.width! * photo.height! * 3,
        },
      }),
      normalBudget = admission.policy.ram.effectiveBytes,
      worker = new ExportProcess(
        resolve('out/main/export-worker.js'),
        resolve('out/main/preview-worker.js'),
      ),
      boundaries: ExportBoundary[] = []
    Object.assign(admission.policy.ram, { effectiveBytes: encodePlan.total.ramBytes - 1 })
    await controlled(
      t,
      (job, signal, progress) => worker.render(job, signal, progress),
      async (boundary) => {
        boundaries.push(boundary)
      },
      { hdr: false, cropAdmission: async () => structuredClone(admission) },
    )
    const history = await t.library.getEditHistory(photo.id),
      grant = await t.library.exports.store.authorize(t.destination)
    for (const allowed of [false, true]) {
      if (allowed) Object.assign(admission.policy.ram, { effectiveBytes: normalBudget })
      const prepared = await t.library.prepareExport([photo.id]),
        id = await t.library.startExport({
          preparationId: prepared.id,
          destinationId: grant.id,
          action: 'custom',
          options: { ...defaultExportOptions, metadata: 'none' },
        }),
        task = await wait(t, id)
      expect(task.export).toMatchObject(
        allowed ? { exported: 1, failed: 0 } : { exported: 0, failed: 1 },
      )
      if (!allowed) {
        expect(t.library.exports.store.files(id)[0].message).toContain(
          'frozen managed image budgets',
        )
        expect(boundaries).toEqual([])
        expect(await readdir(t.destination)).toEqual(['Photo-0.jpg'])
      } else {
        // The first publication attempt encounters the preserved destination filename.
        expect(boundaries).toEqual([
          'partial',
          'ready',
          'publishing',
          'publishing',
          'published',
          'recorded',
        ])
        expect((await readdir(t.destination)).sort()).toEqual(['Photo-0 (2).jpg', 'Photo-0.jpg'])
        expect(t.library.exports.store.files(id)[0].diagnostics!.detail!.primary).toBeDefined()
      }
      expect(await readFile(existingPath)).toEqual(existing)
      expect(await readFile(originalPath)).toEqual(original)
      expect(await t.library.getEditHistory(photo.id)).toEqual(history)
      expect(t.library.exports.leased([photo.id])).toBe(false)
    }
  } finally {
    if (previous === undefined) delete process.env.IRODORI_EXPORT_BACKEND
    else process.env.IRODORI_EXPORT_BACKEND = previous
    await t.close()
  }
})

test('crop export refreshes resource admission after a foreground retry and retains accepted geometry and policy', async () => {
  const t = await exportFixture(1)
  let admissions = 0,
    attempts = 0,
    entered!: () => void
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  try {
    const crop = await seedCroppedHistory(t)
    await controlled(
      t,
      async (job, signal) => {
        attempts++
        expect(job.source.processing.crop).toEqual(crop)
        expect(job.source.processing.adjustments?.exposureEv).toBe(0)
        expect(job.cropPolicy).toEqual(exportCropPolicy)
        expect(job.cropAdmission!.reservation.ramBytes).toBe(attempts * 4096)
        if (attempts === 1) {
          job.cropPolicy!.filter = 'worker-local-mutation'
          entered()
          await new Promise<void>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          )
        }
        return fakeRender(job)
      },
      undefined,
      {
        hdr: false,
        cropAdmission: async (signal) => {
          signal.throwIfAborted()
          admissions++
          const snapshot = cropAdmission()
          return {
            ...snapshot,
            reservation: { ...snapshot.reservation, ramBytes: admissions * 4096 },
          }
        },
      },
    )
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport([t.photos[0].id])
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    await started
    await t.library.updateEdits(t.photos[0].id, { exposureEv: 1 }, 1)
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 0 })
    expect({ admissions, attempts }).toEqual({ admissions: 2, attempts: 2 })
    const frozen = t.library.exports.store.jobs().find((job) => job.manifest.id === id)!.manifest
    expect(frozen.pipeline.crop).toEqual(exportCropPolicy)
    expect(frozen.sources[0].processing.crop).toEqual(crop)
    expect(frozen.sources[0].processing.revision).toBe(1)
    expect(await readFile(join(t.destination, 'Photo-0.jpg'), 'utf8')).toBe('jpeg-0')
  } finally {
    await t.close()
  }
})

for (const unavailable of ['missing', 'failed'] as const)
  test(`a ${unavailable} crop resource snapshot fails the file before starting a renderer`, async () => {
    const t = await exportFixture(1)
    let renders = 0
    try {
      await seedCroppedHistory(t)
      await controlled(
        t,
        async (job) => {
          renders++
          return fakeRender(job)
        },
        undefined,
        {
          hdr: false,
          cropAdmission:
            unavailable === 'missing'
              ? undefined
              : async () => {
                  throw new Error('Resource inventory unavailable.')
                },
        },
      )
      const grant = await t.library.exports.store.authorize(t.destination)
      const prepared = await t.library.prepareExport([t.photos[0].id])
      const id = await t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action: 'high',
      })
      expect((await wait(t, id)).export).toMatchObject({ exported: 0, failed: 1 })
      expect(renders).toBe(0)
      expect(t.library.exports.store.files(id)[0].message).toContain(
        unavailable === 'missing'
          ? 'resource admission is unavailable'
          : 'Resource inventory unavailable',
      )
      expect(await readdir(t.destination)).toEqual([])
      expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
    } finally {
      await t.close()
    }
  })

test('completed source preparation survives foreground retry while output and frozen edits stay isolated', async () => {
  const t = await exportFixture(1)
  const descriptorDirectory = test.info().outputPath('prepared-source')
  await mkdir(descriptorDirectory)
  const synthetic = await syntheticExportSource(descriptorDirectory, 12, 8, () => [0.18, 0.2, 1])
  const bytes = await readFile(synthetic.path)
  let decodes = 0,
    attempts = 0
  let entered!: () => void
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  try {
    await controlled(
      t,
      async (job, signal) => {
        attempts++
        const prepared = await prepareExportWorkingSource(job, signal, async (directory) => {
          decodes++
          await writeFile(join(directory, 'linear.f32'), bytes)
          return {
            width: 12,
            height: 8,
            format: 'hdr-working',
            byteLength: 0,
            sha256: sha(bytes),
            renderId: 'synthetic',
            placeholderBytes: 0,
            linear: synthetic.processing.workingAsset!,
          }
        })
        expect(job.source.processing.adjustments?.exposureEv).toBe(0)
        if (attempts === 1) {
          expect(prepared.preparation).toBe('decoded')
          await writeFile(join(job.directory, 'unfinished.jpg'), 'discard on retry')
          entered()
          await new Promise<void>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          )
        }
        expect(prepared.preparation).toBe('retained')
        expect(await readdir(job.directory)).toEqual([])
        return fakeRender(job)
      },
      undefined,
      { hdr: true },
    )
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport([t.photos[0].id])
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    await started
    await t.library.updateEdits(t.photos[0].id, { exposureEv: 1 }, 0)
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 0 })
    expect(decodes).toBe(1)
    expect(attempts).toBe(2)
    expect(await readFile(join(t.destination, 'Photo-0.jpg'), 'utf8')).toBe('jpeg-0')
    expect(await readdir(join(t.root, 'library', 'export-work', id))).toEqual([])
  } finally {
    await t.close()
  }
})

test('retained preparation validates its identity and bytes before avoiding original decoding', async () => {
  const root = test.info().outputPath('retained-source')
  await mkdir(root)
  const source = await syntheticExportSource(root, 12, 8, () => [0.18, 0.2, 1])
  source.processing.processing = 'hdr-v1'
  const bytes = await readFile(source.path)
  const job: ExportRenderJob = {
    source,
    options: defaultExportOptions,
    directory: join(root, 'output'),
    preparationDirectory: join(root, 'prepared'),
    hdr: true,
  }
  const signal = new AbortController().signal
  let decodes = 0
  const decode = async (directory: string) => {
    decodes++
    await writeFile(join(directory, 'linear.f32'), bytes)
    return {
      width: 12,
      height: 8,
      format: 'hdr-working' as const,
      byteLength: 0,
      sha256: sha(bytes),
      renderId: 'synthetic',
      placeholderBytes: 0,
      linear: source.processing.workingAsset!,
    }
  }
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('decoded')
  source.processing.revision++
  source.processing.adjustments = { ...neutralAdjustments, exposureEv: 1 }
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('retained')
  expect(decodes).toBe(1)
  source.processing.settings = { ...source.processing.settings, distortion: false }
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('decoded')
  expect(decodes).toBe(2)
  await writeFile(join(job.preparationDirectory!, 'linear.f32'), Buffer.alloc(bytes.length))
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('decoded')
  expect(decodes).toBe(3)
  await writeFile(join(job.preparationDirectory!, 'source.json'), '{incomplete')
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('decoded')
  expect(decodes).toBe(4)
  const damagedDescriptor = JSON.parse(
    await readFile(join(job.preparationDirectory!, 'source.json'), 'utf8'),
  )
  damagedDescriptor.asset.hdr.strips[0].sha256 = '0'.repeat(64)
  await writeFile(join(job.preparationDirectory!, 'source.json'), JSON.stringify(damagedDescriptor))
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('decoded')
  expect(decodes).toBe(5)
  job.workingAsset = {
    identity: workingSourceIdentity(source.photo.id, source.processing),
    asset: source.processing.workingAsset!,
  }
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('preview-cache')
  expect(decodes).toBe(5)
  job.workingAsset.identity = 'mismatched-preparation'
  expect((await prepareExportWorkingSource(job, signal, decode)).preparation).toBe('retained')
  expect(decodes).toBe(5)
  delete job.workingAsset
  await rm(job.preparationDirectory!, { recursive: true })
  await expect(
    prepareExportWorkingSource(job, signal, async () => {
      throw new Error('Decoder interrupted.')
    }),
  ).rejects.toThrow('Decoder interrupted')
  await expect(lstat(job.preparationDirectory!)).rejects.toThrow('ENOENT')
})

for (const outcome of ['success', 'failure', 'cancellation', 'shutdown'] as const)
  test(`export releases its working-asset lease after ${outcome} and keeps it across foreground retry`, async () => {
    const t = await exportFixture(1)
    const directory = test.info().outputPath('lease-source')
    await mkdir(directory)
    const synthetic = await syntheticExportSource(directory, 12, 8, () => [0.18, 0.2, 1])
    let acquisitions = 0,
      releases = 0,
      attempts = 0,
      exited = false
    let entered!: () => void, releaseSecond!: () => void
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve
    })
    const controls: { send: (value: ExportWorkerProgress) => void; event: ExportWorkerProgress }[] =
      []
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    try {
      await controlled(
        t,
        async (job, signal, onProgress) => {
          attempts++
          const event: ExportWorkerProgress = {
            version: 'export-worker-progress-v1',
            ...job.workerProgressIdentity!,
            photoId: job.source.photo.id,
            settingsRevision: job.source.processing.revision,
            phase: 'rendition-rendered',
            sequence: 1,
            completed: 1,
            total: job.hdr ? 4 : 3,
            producedAtEpochMs: performance.timeOrigin + performance.now(),
          }
          controls.push({ send: onProgress!, event })
          // Control-only renderer receipts exercise owner filtering, not image/performance proof.
          onProgress?.(event)
          onProgress?.(event)
          const next: ExportWorkerProgress = {
            ...event,
            sequence: 2,
            completed: 2,
            phase: 'sdr-jpeg-obtained',
            producedAtEpochMs: performance.timeOrigin + performance.now(),
          }
          onProgress?.({ ...next, settingsRevision: event.settingsRevision + 1 })
          onProgress?.({ ...next, fileIndex: 9 })
          onProgress?.({ ...next, completed: 1 })
          onProgress?.({ ...next, phase: 'hdr-encoded' })
          expect(releases).toBe(0)
          expect(job.workingAsset?.asset.path).toBe(synthetic.path)
          try {
            if (attempts === 1 || outcome === 'cancellation' || outcome === 'shutdown') {
              entered()
              await new Promise<void>((_, reject) =>
                signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
              )
            }
            await secondGate
            if (outcome === 'failure') throw new Error('Encoder failed after preparation.')
            return fakeRender(job)
          } finally {
            exited = true
          }
        },
        undefined,
        {
          hdr: true,
          acquire: async (source) => {
            acquisitions++
            const lease: WorkingAssetLease = {
              identity: workingSourceIdentity(source.photo.id, source.processing),
              asset: synthetic.processing.workingAsset!,
              release: () => {
                expect(exited).toBe(true)
                releases++
              },
            }
            return lease
          },
        },
      )
      const grant = await t.library.exports.store.authorize(t.destination)
      const p = await t.library.prepareExport([t.photos[0].id])
      const id = await t.library.startExport({
        preparationId: p.id,
        destinationId: grant.id,
        action: 'high',
      })
      await started
      expect(t.library.exports.leased([t.photos[0].id])).toBe(true)
      expect(
        t.library.listTasks().find((task) => task.id === id)?.exportWorkerProgress?.counter,
      ).toBe(1)
      if (outcome === 'cancellation') await t.library.cancelTask(id)
      else if (outcome === 'shutdown') await t.library.exports.close()
      else {
        await t.library.scheduler.run('interactive', async () => {})
        await expect.poll(() => attempts).toBe(2)
        controls[0].send({
          ...controls[0].event,
          sequence: 2,
          completed: 2,
          phase: 'sdr-jpeg-obtained',
          producedAtEpochMs: performance.timeOrigin + performance.now(),
        })
        expect(
          t.library.listTasks().find((task) => task.id === id)?.exportWorkerProgress?.counter,
        ).toBe(2)
        releaseSecond()
      }
      const task = await wait(t, id)
      const accepted = outcome === 'success' || outcome === 'failure' ? 2 : 1
      expect(task.exportWorkerProgress?.counter).toBe(accepted)
      expect(task.exportWorkerProgress?.events).toHaveLength(accepted)
      expect(new Set(task.exportWorkerProgress?.events.map((value) => value.attemptId)).size).toBe(
        accepted,
      )
      controls[0].send({
        ...controls[0].event,
        sequence: 2,
        completed: 2,
        phase: 'sdr-jpeg-obtained',
        producedAtEpochMs: performance.timeOrigin + performance.now(),
      })
      expect(
        t.library.listTasks().find((entry) => entry.id === id)?.exportWorkerProgress?.counter,
      ).toBe(accepted)
      const persisted = t.db
        .prepare('SELECT manifest, task FROM export_jobs WHERE id = ?')
        .get(id) as { manifest: string; task: string }
      expect(JSON.parse(persisted.manifest).sources[0].processing.revision).toBe(0)
      expect(JSON.parse(persisted.task).exportWorkerProgress).toBeUndefined()
      expect(task.status).toBe(
        outcome === 'success' ? 'completed' : outcome === 'failure' ? 'failed' : 'cancelled',
      )
      expect(acquisitions).toBe(1)
      expect(releases).toBe(1)
      expect(attempts).toBe(outcome === 'success' || outcome === 'failure' ? 2 : 1)
      expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
      expect(await readdir(join(t.root, 'library', 'export-work', id))).toEqual([])
    } finally {
      releaseSecond()
      await t.close()
    }
  })

test('paired HDR and primary leases remain frozen across foreground retries and both retire after worker cancellation', async () => {
  const t = await exportFixture(1),
    directory = test.info().outputPath('paired-lease-source')
  await mkdir(directory)
  const synthetic = await syntheticExportSource(directory, 12, 8, () => [0.18, 0.2, 1]),
    acquisitions: string[] = [],
    releases: string[] = [],
    releaseExits: number[] = []
  let attempts = 0,
    exited = 0
  try {
    const row = t.db.prepare('SELECT data FROM processing WHERE id = ?').get(t.photos[0].id) as {
        data: string
      },
      processing = JSON.parse(row.data)
    t.db.prepare('UPDATE processing SET data = ? WHERE id = ?').run(
      JSON.stringify({
        ...processing,
        metadata: {
          ...processing.metadata,
          hdrJpeg: { version: 1, state: 'supported', headroom: 4 },
        },
      }),
      t.photos[0].id,
    )
    await controlled(
      t,
      async (job, signal) => {
        attempts++
        const primaryHash = synthetic.processing.workingAsset!.sha256
        expect(job.workingAsset!.asset.hdr).toBeDefined()
        expect(job.primaryWorkingAsset!.asset.hdr).toBeUndefined()
        expect(job.primaryWorkingAsset!.asset.sha256).toBe(primaryHash)
        // This disposable worker copy cannot change the source leased for its retry.
        Object.assign(job.primaryWorkingAsset!.asset, { sha256: 'f'.repeat(64) })
        try {
          await new Promise<void>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          )
        } finally {
          exited++
        }
        throw new Error('The controlled renderer must be cancelled.')
      },
      undefined,
      {
        hdr: true,
        acquire: async (source, _signal, rendition = 'working') => {
          acquisitions.push(rendition)
          const asset = structuredClone(synthetic.processing.workingAsset!)
          if (rendition === 'primary') delete asset.hdr
          return {
            identity: workingSourceIdentity(
              source.photo.id,
              source.processing,
              rendition !== 'primary',
            ),
            asset,
            release: () => {
              releases.push(rendition)
              releaseExits.push(exited)
            },
          }
        },
      },
    )
    const grant = await t.library.exports.store.authorize(t.destination),
      prepared = await t.library.prepareExport([t.photos[0].id]),
      id = await t.library.startExport({
        preparationId: prepared.id,
        destinationId: grant.id,
        action: 'custom',
        options: { ...defaultExportOptions, output: 'sdr' },
      })
    await expect.poll(() => attempts).toBe(1)
    await t.library.scheduler.run('interactive', async () => {})
    await expect.poll(() => attempts).toBe(2)
    expect(releases).toEqual([])
    expect(acquisitions).toEqual(['working', 'primary'])
    await t.library.cancelTask(id)
    expect((await wait(t, id)).status).toBe('cancelled')
    expect(releases).toEqual(['working', 'primary'])
    expect(releaseExits).toEqual([2, 2])
    expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
    expect(await readdir(t.destination)).toEqual([])
  } finally {
    await t.close()
  }
})

test('a destination write failure cleans its owned partial and retains independent file outcomes', async () => {
  const t = await exportFixture(2)
  let fail = true
  try {
    await controlled(t, fakeRender, async (boundary) => {
      if (boundary === 'partial' && fail) {
        fail = false
        throw new Error('ENOSPC: destination is full.')
      }
    })
    await writeFile(join(t.destination, 'existing.jpg'), 'preserved')
    const grant = await t.library.exports.store.authorize(t.destination)
    const prepared = await t.library.prepareExport(t.photos.map((p) => p.id))
    const id = await t.library.startExport({
      preparationId: prepared.id,
      destinationId: grant.id,
      action: 'high',
    })
    expect((await wait(t, id)).export).toMatchObject({ exported: 1, failed: 1 })
    expect(t.library.taskErrors(id).errors[0].message).toContain('ENOSPC')
    expect(await readFile(join(t.destination, 'existing.jpg'), 'utf8')).toBe('preserved')
    expect(await readdir(t.destination)).toEqual(['Photo-1.jpg', 'existing.jpg'])
  } finally {
    await t.close()
  }
})

for (const persistAvailable of [true, false])
  test(`cancelling an isolated encoder drains its worker and auxiliary process tree with ${persistAvailable ? 'healthy' : 'unavailable'} task persistence`, async () => {
    const t = await exportFixture(1)
    let restoreTask: (() => void) | undefined
    let cancellation: Promise<{ ok: true } | { ok: false; error: unknown }> | undefined
    try {
      const worker = join(t.root, 'encoder.mjs')
      await writeFile(
        worker,
        `import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
process.on('message', async job => {
 const auxiliary=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
 await writeFile(join(job.directory,'workers.json'),JSON.stringify([process.pid,auxiliary.pid]));
 const event={version:'export-worker-progress-v1',...job.workerProgressIdentity,
   photoId:job.source.photo.id,settingsRevision:job.source.processing.revision,
   sequence:1,phase:'rendition-rendered',completed:1,total:3,
   producedAtEpochMs:performance.timeOrigin+performance.now()};
 for(const invalid of [{...event,exportId:'foreign'},{...event,photoId:'foreign'},
   {...event,attemptId:'foreign'},{...event,settingsRevision:event.settingsRevision+1},
   {...event,total:4},{...event,sequence:2,completed:2,phase:'sdr-jpeg-obtained'}])
   process.send({progress:invalid});
 process.send({progress:event});
 process.send({progress:event});
 process.send({progress:{...event,sequence:2,completed:2,phase:'sdr-jpeg-obtained',producedAtEpochMs:event.producedAtEpochMs-100}});
 setInterval(()=>{},1000);
});
`,
      )
      const renderer = new ExportProcess(worker, resolve('out/main/preview-worker.js'))
      await controlled(t, renderer.render.bind(renderer))
      const grant = await t.library.exports.store.authorize(t.destination)
      const p = await t.library.prepareExport([t.photos[0].id])
      const id = await t.library.startExport({
        preparationId: p.id,
        destinationId: grant.id,
        action: 'high',
      })
      const witness = join(t.root, 'library', 'export-work', id, '0', 'workers.json')
      await expect
        .poll(() =>
          readFile(witness, 'utf8').then(
            () => true,
            () => false,
          ),
        )
        .toBe(true)
      const pids: number[] = JSON.parse(await readFile(witness, 'utf8'))
      await expect
        .poll(
          () => t.library.listTasks().find((task) => task.id === id)?.exportWorkerProgress?.counter,
        )
        .toBe(1)
      const before = structuredClone(
        t.library.listTasks().find((task) => task.id === id)!.exportWorkerProgress,
      )
      const alive = (pid: number) => {
        try {
          process.kill(pid, 0)
          return true
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
          throw error
        }
      }
      expect(pids).toHaveLength(2)
      expect(pids.map(alive)).toEqual([true, true])
      expect(t.library.exports.leased([t.photos[0].id])).toBe(true)
      const persistFailures: Error[] = []
      if (!persistAvailable) {
        const store = t.library.exports.store,
          descriptor = Object.getOwnPropertyDescriptor(store, 'task')
        Object.defineProperty(store, 'task', {
          configurable: true,
          writable: true,
          value: async () => {
            const error = new Error(`Task persistence unavailable ${persistFailures.length + 1}.`)
            persistFailures.push(error)
            throw error
          },
        })
        restoreTask = () => {
          if (descriptor) Object.defineProperty(store, 'task', descriptor)
          else if (!Reflect.deleteProperty(store, 'task'))
            throw new Error('Could not restore export persistence.')
        }
      }
      let atSettlement:
        { alive: boolean[]; leased: boolean; finished: boolean; active: unknown } | undefined
      const observeSettlement = () => {
        const task = t.library.listTasks().find((task) => task.id === id)!
        atSettlement = {
          alive: pids.map(alive),
          leased: t.library.exports.leased([t.photos[0].id]),
          finished: !!task.finishedAt,
          active: task.exportWorkerProgress?.active,
        }
      }
      // Observe ownership at the actual cancellation settlement, before any poll
      // can hide an early rejection while real processes or source pins survive.
      cancellation = t.library.cancelTask(id).then(
        () => {
          observeSettlement()
          return { ok: true as const }
        },
        (error: unknown) => {
          observeSettlement()
          return { ok: false as const, error }
        },
      )
      const result = await cancellation
      expect(atSettlement).toEqual({
        alive: [false, false],
        leased: false,
        finished: true,
        active: undefined,
      })
      if (persistAvailable) {
        expect(result).toEqual({ ok: true })
        expect(persistFailures).toEqual([])
      } else {
        expect(result.ok).toBe(false)
        expect(persistFailures.length).toBeGreaterThanOrEqual(2)
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(AggregateError)
          expect((result.error as AggregateError).errors).toEqual([
            persistFailures[0],
            persistFailures.at(-1),
          ])
        }
      }
      const cancelled = t.library.listTasks().find((task) => task.id === id)!
      expect(cancelled.exportWorkerProgress?.events).toEqual(before?.events)
      expect(cancelled.exportWorkerProgress).toMatchObject({ counter: 1, dropped: 0 })
      expect(cancelled.exportWorkerProgress?.events).toHaveLength(1)
      expect(cancelled.exportWorkerProgress?.active).toBeUndefined()
      for (const pid of pids)
        await expect
          .poll(() => {
            try {
              process.kill(pid, 0)
              return false
            } catch {
              return true
            }
          })
          .toBe(true)
      expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
      expect(await readdir(t.destination)).toEqual([])
    } finally {
      try {
        restoreTask?.()
      } finally {
        try {
          await cancellation
        } finally {
          await t.close()
        }
      }
    }
  })

test('a queued job accepts frozen settings promptly and cancels without waiting for the active job', async () => {
  const t = await exportFixture(1)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let attempts = 0
  try {
    await controlled(t, async (job, signal) => {
      attempts++
      await Promise.race([
        gate,
        new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          if (signal.aborted) reject(signal.reason)
        }),
      ])
      return fakeRender(job)
    })
    const grant = await t.library.exports.store.authorize(t.destination)
    const first = await t.library.prepareExport([t.photos[0].id])
    const active = await t.library.startExport({
      preparationId: first.id,
      destinationId: grant.id,
      action: 'high',
    })
    await expect.poll(() => attempts).toBe(1)
    const second = await t.library.prepareExport([t.photos[0].id])
    const queued = await t.library.startExport({
      preparationId: second.id,
      destinationId: grant.id,
      action: 'custom',
      options: { ...defaultExportOptions, quality: 87 },
    })
    expect(t.library.listTasks().filter((task) => task.status === 'running')).toHaveLength(2)
    await t.library.cancelTask(queued)
    expect(t.library.listTasks().find((task) => task.id === queued)?.status).toBe('cancelled')
    expect(t.library.listTasks().find((task) => task.id === active)?.status).toBe('running')
    expect(t.library.exports.leased([t.photos[0].id])).toBe(true)
    release()
    expect((await wait(t, active)).export).toMatchObject({ exported: 1 })
    expect((await t.library.getExportPreferences()).lastCustom?.quality).toBe(87)
    expect(await readdir(t.destination)).toEqual(['Photo-0.jpg'])
    expect(t.library.exports.leased([t.photos[0].id])).toBe(false)
  } finally {
    release?.()
    await t.close()
  }
})
