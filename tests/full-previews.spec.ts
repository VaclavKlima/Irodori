import { expect, test } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Writable } from 'node:stream'
import sharp from 'sharp'
import { FullPreviews, PREVIEW_VERSION } from '../src/main/full-previews'
import { EditedViewCache } from '../src/main/edited-view-cache'
import { attestAndFeedCpuMaskSource } from '../src/main/native-cpu-input'
import {
  NativeMaskController,
  type PreparedHdrSourceLease,
} from '../src/main/native-mask-controller'
import { PreviewEngine } from '../src/main/preview-engine'
import { DepthParentIntegrityError } from '../src/main/preview-types'
import {
  validateWorkingAsset,
  WorkingAssetIntegrityError,
  workingSourceIdentity,
} from '../src/main/working-assets'
import type {
  FullPreviewProcessor,
  FullPreviewResult,
  HdrRawPreparation,
} from '../src/main/preview-types'
import { renderHdr, scanHdr } from '../src/main/processing/hdr-processing'
import { unavailableProfile } from '../src/main/processing/metadata'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import type { HdrPreview } from '../src/shared/contracts'
import { SDR_TARGET } from '../src/shared/hdr'
import {
  HDR_FIRST_SURFACE_VERSION,
  type HdrFirstSurfaceRequest,
} from '../src/shared/hdr-first-surface'
import { automaticLensSettings, type ProcessingOptions } from '../src/shared/lens'
import { MERGE_LIMITS, MERGE_VERSION, type MergeRecipe } from '../src/shared/merge'
import type { PreparedHdrSourceRequest } from '../src/shared/prepared-source'
import { resolveResourcePolicy } from '../src/shared/resource-policy'
import { workingAsset } from './export.helpers'

async function writeFrame(
  output: string,
  bytes = Buffer.alloc(12 * 8 * 4),
  width = 12,
  height = 8,
): Promise<FullPreviewResult> {
  await writeFile(join(output, 'full.rgba'), bytes)
  await writeFile(join(output, 'placeholder.png'), 'placeholder')
  return {
    width,
    height,
    format: 'rgba8-srgb',
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    renderId: 'libraw-ahd-srgb-cpu-1',
    placeholderBytes: 11,
  }
}

const ids = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)]

test('exact-only speculation never opens, removes or promotes a provisional disk body', async () => {
  const directory = test.info().outputPath('provisional')
  const cache = new EditedViewCache(directory, 1024)
  const refs = ids.map((photoId) => ({ photoId, key: ids[1], width: 8, height: 8 }))
  const pixels = new Uint8Array(512).fill(11)
  await cache.put(refs[0], pixels, 1024, undefined, true)
  const path = join(directory, (await readdir(directory))[0])
  await rename(path, path + '.busy')
  expect(await cache.get(refs[0], true)).toBeNull()
  await rename(path + '.busy', path)
  expect((await cache.get(refs[0]))?.pixels).toEqual(Buffer.from(pixels))
  await cache.put(refs[1], pixels, 1024)
  expect(await cache.get(refs[0], true)).toBeNull()
  await cache.put(refs[2], pixels, 1024)
  expect(await cache.get(refs[0])).toBeNull()
  expect((await cache.get(refs[1], true))?.pixels).toEqual(Buffer.from(pixels))
})
const original = (id: string) =>
  ids.includes(id) ? resolve('tests/fixtures/sony-zv1.ARW') : undefined

test('finished views bind optional histogram counts to the same checksum and disk budget', async () => {
  const root = test.info().outputPath('views-with-bins')
  const create = () =>
    new FullPreviews(
      root,
      original,
      {
        renderFull: (_, directory) => writeFrame(directory),
        close: async () => {},
      },
      32768,
    )
  let previews = create()
  const ref = { photoId: ids[0], key: ids[1], width: 8, height: 8 }
  const pixels = Buffer.alloc(512, 16)
  const bins = new Uint32Array(3 * 512)
  bins[3] = bins[514] = bins[1028] = 65536
  await previews.open()
  try {
    await previews.saveEditedView(ref, pixels)
    await expect(previews.saveEditedView(ref, pixels, bins.subarray(1))).rejects.toThrow(/size/)
    const invalid = bins.slice()
    invalid[3]--
    await expect(previews.saveEditedView(ref, pixels, invalid)).rejects.toThrow(/counts/)
    expect((await previews.getEditedView(ref))?.bins).toBeUndefined()
    await previews.saveEditedView(ref, pixels, bins)
    await previews.close()
    previews = create()
    await previews.open()
    expect(await previews.getEditedView(ref)).toEqual({ pixels, bins })
    const directory = join(root, 'edited-views')
    const paths = await readdir(directory)
    expect(paths).toHaveLength(1)
    const file = join(directory, paths[0])
    const body = await readFile(file)
    expect(body.byteLength).toBe(pixels.byteLength + bins.byteLength)
    body[pixels.byteLength] ^= 1
    await writeFile(file, body)
    expect(await previews.getEditedView(ref)).toBeNull()
    expect(await readdir(directory)).toEqual([])
  } finally {
    await previews.close()
  }
})

test('a navigation Fit survives restart, yields to a finished view and cannot impersonate one', async () => {
  const root = test.info().outputPath('fit-views')
  const create = () =>
    new FullPreviews(
      root,
      original,
      {
        renderFull: (_, directory) => writeFrame(directory),
        close: async () => {},
      },
      8192,
    )
  let previews = create()
  const ref = { photoId: ids[0], key: ids[1], width: 8, height: 8 }
  const draft = Buffer.alloc(512, 12)
  const exact = Buffer.alloc(512, 24)
  const directory = join(root, 'edited-views')
  await previews.open()
  try {
    await previews.saveEditedView(ref, draft, undefined, true)
    await previews.close()
    previews = create()
    await previews.open()
    // The speculative caller must stop here, even with ample budget to
    // prepare the opposite eye. A true miss remains eligible for work.
    expect(await previews.getEditedView(ref, true)).toEqual({ provisional: true })
    expect(await previews.getEditedView({ ...ref, key: ids[2] }, true)).toBeNull()
    expect(await previews.getEditedView(ref)).toMatchObject({ pixels: draft, provisional: true })
    expect(await previews.getEditedView({ ...ref, key: ids[2] })).toBeNull()
    await previews.saveEditedView(ref, exact)
    await previews.saveEditedView(ref, draft, undefined, true)
    expect(await previews.getEditedView(ref, true)).toEqual({ pixels: exact })
    expect((await previews.getEditedView(ref))?.pixels).toEqual(exact)
    expect((await previews.getEditedView(ref))?.provisional).toBeUndefined()
    expect(await readdir(directory)).toHaveLength(1)
    const alt = { ...ref, photoId: ids[2] }
    await previews.saveEditedView(alt, draft, undefined, true)
    await previews.close()
    const path = (await readdir(directory)).find((f) => f.endsWith('.fit16'))!
    await rename(join(directory, path), join(directory, path.replace('.fit16', '.rgba16')))
    previews = create()
    await previews.open()
    expect(await previews.getEditedView(alt)).toBeNull()
    expect((await previews.getEditedView(ref))?.pixels).toEqual(exact)
  } finally {
    await previews.close()
  }
})

test('a second version evicts a spare view before another photo’s only frame', async () => {
  const root = test.info().outputPath('view-pressure')
  const previews = new FullPreviews(
    root,
    original,
    {
      renderFull: (_, directory) => writeFrame(directory),
      close: async () => {},
    },
    4096,
  )
  const first = { photoId: ids[0], key: ids[0], width: 8, height: 8 }
  const other = { ...first, photoId: ids[1] }
  const revised = { ...other, key: ids[1] }
  const pixels = Buffer.alloc(512, 12)
  await previews.open()
  try {
    await previews.saveEditedView(first, pixels, undefined, true)
    await previews.saveEditedView(other, pixels)
    await previews.saveEditedView(revised, pixels, undefined, true)
    expect(await previews.getEditedView(other)).toBeNull()
    await previews.saveEditedView(revised, pixels)
    expect(await previews.getEditedView(first)).toMatchObject({ provisional: true, pixels })
    expect(await previews.getEditedView(revised)).toEqual({ pixels })
    await previews.beginRemoval(ids[0])
    previews.endRemoval(ids[0], true)
    expect(await previews.getEditedView(first)).toBeNull()
    expect(await readdir(join(root, 'edited-views'))).toHaveLength(1)
  } finally {
    await previews.close()
  }
})

test('finished views share the preview budget, reject corrupt bytes and leave on photo removal', async () => {
  const root = test.info().outputPath('views')
  const ref = (index: number) => ({ photoId: ids[0], key: ids[index], width: 8, height: 8 })
  const create = () =>
    new FullPreviews(
      root,
      original,
      {
        renderFull: (_, directory) => writeFrame(directory),
        close: async () => {},
      },
      4096,
    )
  let previews = create()
  await previews.open()
  try {
    const bytes = Buffer.alloc(512, 12)
    await expect(previews.saveEditedView({ ...ref(0), key: '../unsafe' }, bytes)).rejects.toThrow()
    await expect(previews.saveEditedView(ref(0), bytes.subarray(1))).rejects.toThrow()
    await previews.saveEditedView(ref(0), bytes)
    await previews.saveEditedView(ref(1), bytes)
    expect((await previews.getEditedView(ref(0)))?.pixels).toEqual(bytes)
    await previews.saveEditedView(ref(2), bytes)
    expect(await previews.getEditedView(ref(1))).toBeNull()
    expect(await previews.getEditedView({ ...ref(0), photoId: ids[1] })).toBeNull()
    await previews.close()
    previews = create()
    await previews.open()
    expect((await previews.getEditedView(ref(2)))?.pixels).toEqual(bytes)
    const directory = join(root, 'edited-views')
    const filename = (await readdir(directory)).find((name) =>
      name.startsWith(`${ids[0]}-${ids[0]}-`),
    )!
    await writeFile(join(directory, filename), Buffer.alloc(512, 13))
    expect(await previews.getEditedView(ref(0))).toBeNull()
    const release = await previews.reserveRangeCoverageBytes(4096)
    expect(await previews.getEditedView(ref(2))).toBeNull()
    release()
    await previews.saveEditedView(ref(2), bytes)
    await previews.beginRemoval(ids[0])
    await previews.saveEditedView(ref(1), bytes)
    previews.endRemoval(ids[0], true)
    expect(await readdir(directory)).toEqual([])
  } finally {
    await previews.close()
  }
})

async function writeWorkingFrame(output: string): Promise<FullPreviewResult> {
  const data = new Float32Array(12 * 8 * 4).fill(0.25)
  for (let i = 3; i < data.length; i += 4) data[i] = 1
  const bytes = Buffer.from(data.buffer)
  const hdr = workingAsset(bytes, 12, 8)
  await writeFile(join(output, 'linear.f32'), bytes)
  return {
    width: 12,
    height: 8,
    format: 'hdr-working',
    byteLength: 0,
    sha256: hdr.sha256,
    renderId: 'synthetic-hdr',
    placeholderBytes: 0,
    linear: { byteLength: bytes.length, sha256: hdr.sha256, transform: srgbTransform, hdr },
  }
}

// Reuses that suite's writeWorkingFrame, ids and original fixtures. No RAW decoder,
// native child, GPU or application performance is exercised by these five cases.
function cpuLeaseGate() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function cpuLeaseOptions(): ProcessingOptions {
  return {
    processing: 'hdr-v1',
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: { ...automaticLensSettings },
    adjustments: { ...neutralAdjustments },
    revision: 0,
  }
}

test('one adjacent lookahead yields to a real selection without replacing its editor lease', async () => {
  const entered = cpuLeaseGate()
  const root = test.info().outputPath('adjacent')
  let count = 0
  const cache = new FullPreviews(
    root,
    original,
    {
      async renderFull(_path, output, signal) {
        if (++count === 2) {
          entered.resolve()
          await new Promise<void>((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('Cancelled idle preview')), {
              once: true,
            })
          })
        }
        return writeWorkingFrame(output)
      },
      close: async () => {},
    },
    undefined,
    async () => cpuLeaseOptions(),
  )
  const reservation = { ramBytes: 0, vramBytes: 0 }
  await cache.open()
  try {
    const active = (await cache.requestHdr(ids[0], randomUUID()))!
    const token = randomUUID()
    const idle = cache.prepareIdleView(active.requestId, ids[1], 0, token, reservation)
    const interrupted = expect(idle).rejects.toThrow(/cancel/i)
    await entered.promise
    expect(
      await cache.prepareIdleView(active.requestId, ids[2], 0, randomUUID(), reservation),
    ).toBeNull()
    expect(cache.getDiagnostics().photoId).toBe(ids[0])
    const current = (await cache.requestHdr(ids[2], randomUUID()))!
    await interrupted
    const next = (await cache.prepareIdleView(
      current.requestId,
      ids[1],
      0,
      randomUUID(),
      reservation,
    ))!
    expect(next.photoId).toBe(ids[1])
    expect(cache.getDiagnostics().photoId).toBe(ids[2])
    await cache.release(next.requestId)
    const switched = (await cache.requestHdr(ids[1], randomUUID()))!
    expect(switched.linear.url).toBe(next.linear.url)
    expect(count).toBe(4)
  } finally {
    await cache.close()
  }
})

function cpuLeaseRequest(
  frame: HdrPreview,
  patch: Partial<PreparedHdrSourceRequest> = {},
): PreparedHdrSourceRequest {
  if (!frame.sourceRef || frame.settingsRevision === undefined)
    throw new Error('Missing prepared source reference/revision.')
  return {
    source: structuredClone(frame.sourceRef),
    expectedSettingsRevision: frame.settingsRevision,
    ...patch,
  }
}
async function cpuLeaseBytes(lease: PreparedHdrSourceLease) {
  const bytes = Buffer.alloc(lease.asset.byteLength)
  for (let filled = 0; filled < bytes.length;) {
    const part = await lease.file.read(bytes, filled, bytes.length - filled, filled)
    if (!part.bytesRead) throw new Error('Truncated prepared CPU lease fixture.')
    filled += part.bytesRead
  }
  return bytes
}

test('CPU prepared-cache references survive independent HDR/statistics tokens and actual LRU touches during verified input', async () => {
  const root = test.info().outputPath('cpu-stable-source'),
    options = cpuLeaseOptions()
  const cache = new FullPreviews(
    root,
    original,
    {
      renderFull: (_path, output) => writeWorkingFrame(output),
      hdrStatistics: (path, job) => scanHdr(path, job),
      close: async () => {},
    },
    undefined,
    async () => structuredClone(options),
  )
  let lease: PreparedHdrSourceLease | undefined
  try {
    await cache.open()
    const firstToken = randomUUID(),
      first = (await cache.requestHdr(ids[0], firstToken))!
    expect(first.sourceRef).toMatchObject({
      photoId: ids[0],
      workingSha256: first.sha256,
      renderingIdentity: first.renderId,
    })
    expect(first.sourceRef!.cacheId).toBe(new URL(first.linear.url).pathname.split('/').at(-1))
    lease = await cache.acquireCpuWorkingSource(
      cpuLeaseRequest(first),
      new AbortController().signal,
    )
    const originalBytes = await cpuLeaseBytes(lease),
      owner = cache.acquire(new URL(first.linear.url))!
    const path = owner.path
    owner.release()
    const nextToken = randomUUID(),
      next = (await cache.requestHdr(ids[1], nextToken))!
    await cache.release(firstToken)
    expect(cache.getDiagnostics().photoId).toBe(next.photoId)
    const statistics = await cache.hdrStatistics(ids[2], 0, 'working-hdr', SDR_TARGET)
    expect(statistics).toMatchObject({ photoId: ids[2], revision: 0, visiblePixels: 12 * 8 })
    expect(cache.getDiagnostics().photoId).toBe(next.photoId)
    await cache.release(nextToken)
    // There is no active preview token now; the immutable source entry is still leased.
    await lease.check(0, new AbortController().signal)
    const past = new Date('2001-01-01T00:00:00Z')
    await utimes(path, past, past)
    let touched: HdrPreview | undefined
    const received: Buffer[] = []
    const input = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        received.push(Buffer.from(chunk))
        // The real cache hit touches linear.f32 while the producer owns this strip.
        void cache.requestHdr(ids[0], randomUUID()).then(
          (frame) => {
            if (!frame) {
              callback(new Error('Expected the prepared source cache hit.'))
              return
            }
            touched = frame
            callback()
          },
          (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
        )
      },
    })
    input.on('error', () => undefined)
    const fed = await attestAndFeedCpuMaskSource(
      lease.file,
      lease.asset,
      input,
      new AbortController().signal,
    )
    expect(fed.sourceAttestedByMain).toBe(true)
    expect(Buffer.concat(received)).toEqual(originalBytes)
    expect(createHash('sha256').update(Buffer.concat(received)).digest('hex')).toBe(first.sha256)
    expect(touched!.sourceRef).toEqual(first.sourceRef)
    expect(touched!.requestId).not.toBe(first.requestId)
    expect((await stat(path)).mtimeMs).toBeGreaterThan(past.getTime())
    await lease.check(0, new AbortController().signal)
    await lease.release()
    await lease.release()
    await expect(lease.file.stat()).rejects.toMatchObject({ code: 'EBADF' })
  } finally {
    await lease?.release()
    await cache.close()
  }
})

test('CPU leases reject old settings revisions and changed correction identities while confirmed Light revisions reuse the exact source', async () => {
  const root = test.info().outputPath('cpu-source-revisions'),
    available = new Set(ids)
  let options = cpuLeaseOptions()
  const cache = new FullPreviews(
    root,
    (id) => (available.has(id) ? original(id) : undefined),
    { renderFull: (_path, output) => writeWorkingFrame(output), close: async () => {} },
    undefined,
    async () => structuredClone(options),
  )
  const leases: PreparedHdrSourceLease[] = []
  try {
    await cache.open()
    const first = (await cache.requestHdr(ids[0], randomUUID()))!,
      initial = cpuLeaseRequest(first)
    const lease = await cache.acquireCpuWorkingSource(initial, new AbortController().signal)
    leases.push(lease)
    const bytes = await cpuLeaseBytes(lease)
    options = { ...options, revision: 1, adjustments: { ...neutralAdjustments, exposureEv: 1.25 } }
    cache.settingsChanged(ids[0])
    await expect(lease.check(0, new AbortController().signal)).rejects.toThrow(
      'revision or correction identity',
    )
    await expect(
      cache.acquireCpuWorkingSource(initial, new AbortController().signal),
    ).rejects.toThrow('revision or correction identity')
    await lease.check(1, new AbortController().signal)
    const confirmed = await cache.acquireCpuWorkingSource(
      { ...initial, expectedSettingsRevision: 1 },
      new AbortController().signal,
    )
    leases.push(confirmed)
    expect(confirmed.source).toEqual(initial.source)
    expect(await cpuLeaseBytes(confirmed)).toEqual(bytes)
    options = { ...options, revision: 2, settings: { ...options.settings, distortion: false } }
    cache.settingsChanged(ids[0])
    await expect(lease.check(2, new AbortController().signal)).rejects.toThrow(
      'correction identity',
    )
    await expect(
      cache.acquireCpuWorkingSource(
        { ...initial, expectedSettingsRevision: 2 },
        new AbortController().signal,
      ),
    ).rejects.toThrow('correction identity')
    const changed = (await cache.requestHdr(ids[0], randomUUID()))!
    expect(changed.sourceRef!.cacheId).not.toBe(first.sourceRef!.cacheId)
    const corrected = await cache.acquireCpuWorkingSource(
      cpuLeaseRequest(changed),
      new AbortController().signal,
    )
    leases.push(corrected)
    options = {
      ...options,
      metadata: {
        ...options.metadata,
        lensProfile: { ...unavailableProfile, identity: 'synthetic-new-lens-provider-revision' },
      },
    }
    // Same persisted edit revision still cannot authorize another provider's source.
    await expect(corrected.check(2, new AbortController().signal)).rejects.toThrow(
      'correction identity',
    )
    available.delete(ids[0])
    await expect(corrected.check(2, new AbortController().signal)).rejects.toThrow(
      'identity changed',
    )
    await expect(
      cache.acquireCpuWorkingSource(cpuLeaseRequest(changed), new AbortController().signal),
    ).rejects.toThrow(/unavailable|identity changed/)
    expect(await cpuLeaseBytes(lease)).toEqual(bytes)
  } finally {
    await Promise.all(leases.map((lease) => lease.release()))
    await cache.close()
  }
})

test('failed CPU source references and aborts return their cache pins so later pressure can evict the entry', async () => {
  const root = test.info().outputPath('cpu-failed-acquisition'),
    options = cpuLeaseOptions()
  const entered = cpuLeaseGate(),
    gate = cpuLeaseGate()
  let holdOptions = false
  const cache = new FullPreviews(
    root,
    original,
    { renderFull: (_path, output) => writeWorkingFrame(output), close: async () => {} },
    12 * 8 * 16,
    async () => {
      if (holdOptions) {
        entered.resolve()
        await gate.promise
      }
      return structuredClone(options)
    },
  )
  try {
    await cache.open()
    const token = randomUUID(),
      frame = (await cache.requestHdr(ids[0], token))!,
      request = cpuLeaseRequest(frame)
    const owner = cache.acquire(new URL(frame.linear.url))!,
      path = owner.path
    owner.release()
    for (const source of [
      { ...request.source, photoId: ids[1] },
      { ...request.source, cacheId: randomUUID() },
      { ...request.source, workingSha256: '0'.repeat(64) },
      { ...request.source, renderingIdentity: 'mismatched-source' },
    ])
      await expect(
        cache.acquireCpuWorkingSource({ ...request, source }, new AbortController().signal),
      ).rejects.toThrow(/source|identity/)
    const early = new AbortController()
    early.abort(new Error('Stopped before CPU source acquisition.'))
    await expect(cache.acquireCpuWorkingSource(request, early.signal)).rejects.toThrow(
      'Stopped before CPU source acquisition',
    )
    holdOptions = true
    const late = new AbortController(),
      acquiring = cache.acquireCpuWorkingSource(request, late.signal)
    await entered.promise
    const rejected = expect(acquiring).rejects.toThrow('Stopped during CPU source acquisition')
    late.abort(new Error('Stopped during CPU source acquisition.'))
    gate.resolve()
    await rejected
    holdOptions = false
    await cache.release(token)
    await cache.requestHdr(ids[1], randomUUID())
    await cache.release()
    expect(cache.acquire(new URL(frame.linear.url))).toBeUndefined()
    await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    gate.resolve()
    await cache.close()
  }
})

test('FullPreviews removal and shutdown drain the CPU controller and close its real source descriptor before releasing the prune pin', async () => {
  for (const action of ['removal', 'shutdown'] as const) {
    await test.step(action, async () => {
      const root = test.info().outputPath(`cpu-controller-${action}`),
        options = cpuLeaseOptions()
      const launched = cpuLeaseGate(),
        launchGate = cpuLeaseGate(),
        closingFd = cpuLeaseGate(),
        closeGate = cpuLeaseGate()
      const cache = new FullPreviews(
        root,
        original,
        { renderFull: (_path, output) => writeWorkingFrame(output), close: async () => {} },
        12 * 8 * 16,
        async () => structuredClone(options),
      )
      let lease: PreparedHdrSourceLease | undefined
      const controller = new NativeMaskController({
        root: join(root, 'cpu-output'),
        // Deliberately stop before spawn; real child lifetime is covered by the
        // separate native-cpu-controller service target, not fabricated here.
        executable: async () => {
          launched.resolve()
          await launchGate.promise
          return '/never-launched-native-cpu-lease-fixture'
        },
        foreground: (work, signal) => cache.runCpuForeground(work, signal),
        mask: {
          arithmeticSha256: 'f'.repeat(64),
          checkTarget: () => undefined,
          acquireSource: async (request, signal) => {
            const owned = await cache.acquireCpuWorkingSource(request, signal)
            lease = owned
            const close = owned.file.close.bind(owned.file)
            owned.file.close = async () => {
              closingFd.resolve()
              await closeGate.promise
              await close()
            }
            return {
              ...owned,
              parameters: neutralAdjustments,
              policy: resolveResourcePolicy(
                { version: 1, ramMiB: 2048, vramMiB: 2048 },
                {
                  ram: { totalBytes: 8 * 1024 ** 3, availableBytes: 6 * 1024 ** 3 },
                  gpu: { status: 'unknown', reason: 'adapter-unverified' },
                },
                1,
              ),
            }
          },
        },
      })
      cache.installCpuController(controller)
      try {
        await cache.open()
        await controller.open()
        const frame = (await cache.requestHdr(ids[0], randomUUID()))!,
          request = cpuLeaseRequest(frame)
        const owner = cache.acquire(new URL(frame.linear.url))!,
          path = owner.path
        owner.release()
        const rendering = controller
          .renderMask({
            ...request,
            version: 'native-hdr-mask-v3',
            requestId: randomUUID(),
            sessionId: randomUUID(),
            generation: 1,
            comparison: 'after',
            domain: 'working-hdr',
            parameters: neutralAdjustments,
            target: SDR_TARGET,
            existingOwners: { ramBytes: 0, vramBytes: 0 },
          })
          .then(
            (pair) => ({ pair }),
            (error: unknown) => ({ error }),
          )
        await launched.promise
        const nextToken = randomUUID()
        await cache.requestHdr(ids[1], nextToken)
        expect(await readFile(path)).toHaveLength(12 * 8 * 16)
        let retired = false
        const retiring = (action === 'removal' ? cache.beginRemoval(ids[0]) : cache.close()).then(
          () => {
            retired = true
          },
        )
        launchGate.resolve()
        await closingFd.promise
        expect(retired).toBe(false)
        await lease!.file.stat()
        // Force real cache pressure while close still owns the actual fd. If
        // release unpinned before its awaited close, the old file is evicted here.
        await cache.release(nextToken)
        expect(await readFile(path)).toHaveLength(12 * 8 * 16)
        closeGate.resolve()
        await retiring
        const stopped = await rendering
        expect('error' in stopped).toBe(true)
        if ('error' in stopped) expect(String(stopped.error)).toMatch(/removed|closed/)
        await expect(lease!.file.stat()).rejects.toMatchObject({ code: 'EBADF' })
        await expect(
          cache.acquireCpuWorkingSource(request, new AbortController().signal),
        ).rejects.toThrow(/unavailable|identity changed/)
        if (action === 'removal') {
          cache.endRemoval(ids[0], true)
          await cache.release()
          await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
        }
      } finally {
        launchGate.resolve()
        closeGate.resolve()
        await controller.close()
        await cache.close()
      }
    })
  }
})

test('CPU source capability leases the real prepared cache copy of a synthetic composite master without changing export eligibility', async () => {
  const root = test.info().outputPath('cpu-composite-master'),
    originals = join(root, 'originals', ids[0])
  await mkdir(originals, { recursive: true })
  const bytes = Buffer.from(new Float32Array([-0.02, 2, 4, 1, 0.18, 0.18, 0.18, 0.5]).buffer)
  const asset = workingAsset(bytes, 2, 1),
    path = join(originals, 'linear.f32')
  asset.source.composite = { kind: 'hdr', sourceCount: 2 }
  await writeFile(path, bytes)
  // Typed header fixture only; merge computation/publication is not exercised.
  const recipe: MergeRecipe = {
    resolution: 'native',
    version: MERGE_VERSION,
    constants: MERGE_LIMITS,
    maskDimensions: { width: 2, height: 1 },
    width: 2,
    height: 1,
    crop: { left: 0, top: 0, width: 2, height: 1 },
    settings: {
      mode: 'hdr',
      autoAlign: false,
      deghost: false,
      strength: 50,
      autoCrop: true,
      referenceId: ids[1],
    },
    sources: ids.slice(1).map((id, index) => ({
      id,
      filename: `synthetic-source-${index}.f32`,
      capture: { shutterSeconds: 1 / 100, aperture: 4, iso: 100, focalLength: 9.4 },
      scale: 1,
      transform: { x: 0, y: 0, angle: 0, correlation: 1 },
      decoder: 'synthetic',
      cameraProfile: 'synthetic',
      lensIdentity: unavailableProfile.identity,
    })),
    affectedPercent: 0,
    referenceClippedPercent: 0,
    maskSha256: createHash('sha256').update(Buffer.alloc(2)).digest('hex'),
  }
  const options: ProcessingOptions = {
    ...cpuLeaseOptions(),
    metadata: { version: 3, lensProfile: unavailableProfile, mergeMaster: { asset, recipe } },
    workingAsset: {
      path,
      width: 2,
      height: 1,
      byteLength: bytes.length,
      sha256: asset.sha256,
      transform: srgbTransform,
      hdr: asset,
    },
  }
  let rendered = 0,
    lease: PreparedHdrSourceLease | undefined
  const cache = new FullPreviews(
    join(root, 'cache'),
    (id) => (id === ids[0] ? path : undefined),
    {
      close: async () => {},
      renderFull: async (original, output, _signal, selected) => {
        rendered++
        expect(original).toBe(path)
        return renderHdr(
          original,
          output,
          selected!,
          {
            render: async () => {
              throw new Error('A composite master must not decode again.')
            },
            releaseFrame() {},
          },
          'cpu',
        )
      },
    },
    undefined,
    async () => structuredClone(options),
  )
  try {
    await cache.open()
    const token = randomUUID(),
      frame = (await cache.requestHdr(ids[0], token))!
    lease = await cache.acquireCpuWorkingSource(
      cpuLeaseRequest(frame),
      new AbortController().signal,
    )
    const owner = cache.acquire(new URL(frame.linear.url))!,
      copiedPath = owner.path
    owner.release()
    expect(copiedPath).not.toBe(path)
    expect(copiedPath.startsWith(join(root, 'cache', PREVIEW_VERSION))).toBe(true)
    expect(await cpuLeaseBytes(lease)).toEqual(bytes)
    expect(lease.asset.source.composite).toEqual({ kind: 'hdr', sourceCount: 2 })
    expect(lease.source.workingSha256).toBe(asset.sha256)
    expect(
      await cache.acquireWorkingAsset(ids[0], options, new AbortController().signal),
    ).toBeUndefined()
    await cache.release(token)
    const reused = (await cache.requestHdr(ids[0], randomUUID()))!
    expect(reused.sourceRef).toEqual(frame.sourceRef)
    expect(rendered).toBe(1)
    await cache.beginRemoval(ids[0])
    cache.endRemoval(ids[0], true)
    await expect(lease.check(0, new AbortController().signal)).rejects.toThrow('identity changed')
    expect(await cpuLeaseBytes(lease)).toEqual(bytes)
    await lease.release()
    await cache.release()
    await expect(readFile(copiedPath)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(path)).toEqual(bytes)
  } finally {
    await lease?.release()
    await cache.close()
  }
})

test('main-only export leases match frozen preparation and protect working assets during eviction', async () => {
  const root = test.info().outputPath('export-lease')
  let options: ProcessingOptions = {
    processing: 'hdr-v1',
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: { ...automaticLensSettings },
    revision: 0,
  }
  const frozen = structuredClone(options)
  const cache = new FullPreviews(
    root,
    original,
    { renderFull: (_path, output) => writeWorkingFrame(output), close: async () => {} },
    12 * 8 * 16,
    async () => ({ ...options }),
  )
  const signal = new AbortController().signal
  try {
    await cache.open()
    expect(await cache.acquireWorkingAsset(ids[0], frozen, signal)).toBeUndefined()
    await cache.requestHdr(ids[0], randomUUID())
    const lease = await cache.acquireWorkingAsset(ids[0], frozen, signal)
    expect(lease).toBeTruthy()
    await cache.release()
    options = { ...options, revision: 1, settings: { ...options.settings, distortion: false } }
    expect(await cache.acquireWorkingAsset(ids[0], options, signal)).toBeUndefined()
    const frozenAgain = await cache.acquireWorkingAsset(ids[0], frozen, signal)
    expect(frozenAgain?.asset.path).toBe(lease!.asset.path)
    frozenAgain?.release()
    await cache.requestHdr(ids[1], randomUUID())
    expect(await readFile(lease!.asset.path)).toHaveLength(12 * 8 * 16)
    lease!.release()
    lease!.release()
    await cache.release()
    await expect(readFile(lease!.asset.path)).rejects.toThrow('ENOENT')
  } finally {
    await cache.close()
  }
})

test('export working-asset corruption is a cache miss and repaired source preparation remains reusable', async () => {
  const root = test.info().outputPath('export-corruption')
  const options: ProcessingOptions = {
    processing: 'hdr-v1',
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: { ...automaticLensSettings },
    revision: 0,
  }
  let renders = 0
  const cache = new FullPreviews(
    root,
    original,
    {
      renderFull: (_path, output) => {
        renders++
        return writeWorkingFrame(output)
      },
      close: async () => {},
    },
    undefined,
    async () => ({ ...options }),
  )
  const signal = new AbortController().signal
  try {
    await cache.open()
    const frame = await cache.requestHdr(ids[0], randomUUID())
    const stream = cache.acquire(new URL(frame!.linear!.url!))!
    await writeFile(stream.path, Buffer.alloc(stream.byteLength))
    expect(await cache.acquireWorkingAsset(ids[0], options, signal)).toBeUndefined()
    stream.release()
    await cache.release()
    await cache.requestHdr(ids[0], randomUUID())
    const interrupted = new AbortController()
    const validating = cache.acquireWorkingAsset(ids[0], options, interrupted.signal)
    interrupted.abort(new Error('Stopped during validation.'))
    await expect(validating).rejects.toThrow('Stopped during validation')
    const lease = await cache.acquireWorkingAsset(ids[0], options, signal)
    expect(lease?.asset.hdr?.sha256).toBeTruthy()
    expect(renders).toBe(2)
    lease?.release()
    const aborted = new AbortController()
    aborted.abort(new Error('Stopped before validation.'))
    await expect(cache.acquireWorkingAsset(ids[0], options, aborted.signal)).rejects.toThrow(
      'Stopped before validation',
    )
  } finally {
    await cache.close()
  }
})

test('correction variants share the cache budget, carry the current revision and survive restart', async () => {
  const root = test.info().outputPath('variants')
  let renders = 0
  let options: ProcessingOptions = {
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: { ...automaticLensSettings },
    revision: 0,
  }
  const processor: FullPreviewProcessor = {
    renderFull: async (_path, output, _signal, options) => {
      renders++
      return { ...(await writeFrame(output)), appliedCorrections: options?.settings }
    },
    close: async () => {},
  }
  const create = () => new FullPreviews(root, original, processor, undefined, async () => options)
  let cache = create()
  try {
    await cache.open()
    const first = await cache.request(ids[0], randomUUID())
    options = { ...options, revision: 1, settings: { ...options.settings, distortion: false } }
    cache.settingsChanged(ids[0])
    const second = await cache.request(ids[0], randomUUID())
    expect(second.url).not.toBe(first.url)
    expect(second.settingsRevision).toBe(1)
    options = { ...options, revision: 2, settings: { ...automaticLensSettings } }
    cache.settingsChanged(ids[0])
    expect(await cache.request(ids[0], randomUUID())).toMatchObject({
      url: first.url,
      settingsRevision: 2,
    })
    expect(renders).toBe(2)
    await cache.close()
    cache = create()
    await cache.open()
    expect(await cache.requestCached(ids[0], randomUUID())).toMatchObject({
      url: first.url,
      settingsRevision: 2,
      appliedCorrections: automaticLensSettings,
    })
    const stream = cache.acquire(new URL(first.url))!
    await cache.beginRemoval(ids[0])
    cache.endRemoval(ids[0], true)
    expect(cache.acquire(new URL(second.url))).toBeUndefined()
    expect(await readFile(stream.path)).toHaveLength(12 * 8 * 4)
    stream.release()
    await cache.release()
    expect(await readdir(join(root, PREVIEW_VERSION))).toHaveLength(0)
  } finally {
    await cache.close()
  }
})

test('preserves native raster size, rotates once, converts profiles, and retains alpha', async () => {
  const info = test.info()
  const engine = new PreviewEngine()
  const source = info.outputPath('sources')
  await mkdir(source, { recursive: true })
  const small = join(source, 'small.png')
  const portrait = join(source, 'portrait.tiff')
  await sharp({
    create: {
      width: 80,
      height: 40,
      channels: 4,
      background: { r: 12, g: 100, b: 200, alpha: 0.5 },
    },
  })
    .png()
    .toFile(small)
  await sharp({ create: { width: 70, height: 30, channels: 3, background: '#da9012' } })
    .toColourspace('rgb16')
    .withMetadata({ orientation: 6 })
    .withIccProfile('p3')
    .tiff()
    .toFile(portrait)
  try {
    for (const [path, dimensions] of [
      [small, [80, 40]],
      [portrait, [30, 70]],
      [resolve('tests/fixtures/photos/alpine-lake.jpg'), [1920, 1280]],
    ] as const) {
      const output = info.outputPath(randomUUID())
      await mkdir(output)
      expect(await engine.renderFull(path, output)).toMatchObject({
        width: dimensions[0],
        height: dimensions[1],
      })
      const actual = await readFile(join(output, 'full.rgba'))
      const expected = await sharp(path)
        .autoOrient()
        .withIccProfile('srgb')
        .toColourspace('srgb')
        .ensureAlpha()
        .raw()
        .toBuffer()
      expect(actual.equals(expected)).toBe(true)
      if (path === small) expect(actual[3]).toBe(128)
    }
  } finally {
    await engine.close()
  }
})

test('reuses cache across restarts and regenerates missing or explicitly invalidated entries', async () => {
  const info = test.info()
  const root = info.outputPath('cache')
  const bytes = Buffer.alloc(12 * 8 * 4, 100)
  let renders = 0
  const processor: FullPreviewProcessor = {
    renderFull: async (_path, output) => {
      renders++
      return writeFrame(output, bytes)
    },
    close: async () => {},
  }
  let cache = new FullPreviews(root, original, processor)
  try {
    await cache.open()
    expect(await cache.requestCached(ids[0], randomUUID())).toBeNull()
    expect(renders).toBe(0)
    const first = await cache.request(ids[0], randomUUID())
    await cache.close()
    cache = new FullPreviews(root, original, processor)
    await cache.open()
    const again = (await cache.requestCached(ids[0], randomUUID()))!
    expect(again.url).toBe(first.url)
    expect(renders).toBe(1)
    const lease = cache.acquire(new URL(first.url))!
    await rm(lease.path)
    lease.release()
    expect(await cache.requestCached(ids[0], randomUUID())).toBeNull()
    const repaired = await cache.request(ids[0], randomUUID())
    expect(repaired.url).not.toBe(first.url)
    expect(renders).toBe(2)
    const regenerated = await cache.request(ids[0], randomUUID(), true)
    expect(regenerated.url).not.toBe(repaired.url)
    expect(renders).toBe(3)
    expect(cache.acquire(new URL(repaired.url))).toBeUndefined()
    expect(cache.acquire(new URL(regenerated.url + '?path=/etc/passwd'))).toBeUndefined()
    await expect(cache.request('../bad', randomUUID())).rejects.toThrow('Invalid')
    const current = cache.acquire(new URL(regenerated.url))!
    const metadataPath = join(current.path, '..', 'entry.json')
    current.release()
    await cache.close()
    const metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
    delete metadata.variant
    await writeFile(metadataPath, JSON.stringify(metadata))
    cache = new FullPreviews(root, original, processor)
    await cache.open()
    expect(await cache.requestCached(ids[0], randomUUID())).toBeNull()
    expect(renders).toBe(3)
    const rebuilt = await cache.request(ids[0], randomUUID())
    expect(rebuilt.url).not.toBe(regenerated.url)
    expect(renders).toBe(4)
  } finally {
    await cache.close()
  }
})

test('bounds disk use with LRU eviction while protecting active previews and open streams', async () => {
  const info = test.info()
  const root = info.outputPath('cache')
  const bytes = Buffer.alloc(12 * 8 * 4)
  const processor: FullPreviewProcessor = {
    renderFull: async (_path, output) => {
      return writeFrame(output, bytes)
    },
    close: async () => {},
  }
  const cache = new FullPreviews(root, original, processor, bytes.length + 11)
  try {
    await cache.open()
    const a = await cache.request(ids[0], randomUUID())
    const stream = cache.acquire(new URL(a.url))!
    const b = await cache.request(ids[1], randomUUID())
    expect(await readFile(stream.path)).toEqual(bytes)
    expect(await readdir(join(root, PREVIEW_VERSION))).toHaveLength(2)
    stream.release()
    await cache.request(ids[1], randomUUID())
    expect(cache.acquire(new URL(a.url))).toBeUndefined()
    expect(await readdir(join(root, PREVIEW_VERSION))).toHaveLength(1)
    const c = await cache.request(ids[2], randomUUID())
    expect(cache.acquire(new URL(b.url))).toBeUndefined()
    const current = cache.acquire(new URL(c.url))!
    current.release()
    expect(await readdir(join(root, PREVIEW_VERSION))).toHaveLength(1)
  } finally {
    await cache.close()
  }
})

test('editing children cannot cancel a newer primary and retain their parent through retry and child release', async () => {
  const entered = cpuLeaseGate(),
    resume = cpuLeaseGate(),
    parent = randomUUID(),
    newerParent = randomUUID()
  let options: ProcessingOptions = {
      metadata: { version: 1, lensProfile: unavailableProfile },
      settings: { ...automaticLensSettings },
      revision: 0,
      adjustments: { ...neutralAdjustments },
    },
    held = false,
    failLinear = false,
    renders = 0,
    heldSignal: AbortSignal | undefined
  const cache = new FullPreviews(
    test.info().outputPath('editing-parent'),
    original,
    {
      renderFull: async (_path, output, signal, request) => {
        renders++
        if (held) {
          held = false
          heldSignal = signal
          entered.resolve()
          await resume.promise
          signal.throwIfAborted()
        }
        if (request?.prepareLinear && failLinear) {
          failLinear = false
          throw new Error('Deliberate working-source failure.')
        }
        const result = await writeFrame(output)
        if (request?.prepareLinear) {
          const bytes = Buffer.from(new Float32Array(result.byteLength).fill(0.25).buffer)
          await writeFile(join(output, 'linear.f32'), bytes)
          result.linear = {
            byteLength: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
            transform: srgbTransform,
          }
        }
        return result
      },
      close: async () => {},
    },
    1,
    async () => structuredClone(options),
  )
  try {
    await cache.open()
    await cache.request(ids[0], parent)
    options = { ...options, revision: 1, adjustments: { ...neutralAdjustments, exposureEv: 1 } }
    cache.settingsChanged(ids[0])
    held = true
    const primary = cache.request(ids[0], newerParent)
    await entered.promise
    await expect(cache.requestEditing(ids[0], randomUUID(), parent)).rejects.toThrow('cancelled')
    await expect(cache.requestEditing(ids[1], randomUUID(), newerParent)).rejects.toThrow(
      'cancelled',
    )
    await expect(cache.requestEditing(ids[0], randomUUID(), 'malformed')).rejects.toThrow(
      'Invalid editing preview parent request token',
    )
    expect(heldSignal?.aborted).toBe(false)
    expect(renders).toBe(2)
    resume.resolve()
    expect(await primary).toMatchObject({ requestId: newerParent, settingsRevision: 1 })

    failLinear = true
    const failedChild = randomUUID()
    await expect(cache.requestEditing(ids[0], failedChild, newerParent)).rejects.toThrow(
      'Deliberate working-source failure',
    )
    await cache.release(failedChild)
    const firstChild = randomUUID(),
      working = await cache.requestEditing(ids[0], firstChild, newerParent),
      secondChild = randomUUID()
    expect(working.linear?.url).toBeTruthy()
    expect(await cache.requestEditing(ids[0], secondChild, newerParent)).toMatchObject({
      requestId: secondChild,
      linear: working.linear,
    })
    await cache.release(firstChild)
    const pinned = cache.acquire(new URL(working.linear!.url!))!
    expect(await readFile(pinned.path)).toHaveLength(12 * 8 * 16)
    pinned.release()
    await cache.release(secondChild)
    expect(cache.acquire(new URL(working.linear!.url!))).toBeUndefined()

    const thirdChild = randomUUID(),
      retried = await cache.requestEditing(ids[0], thirdChild, newerParent)
    await cache.release(newerParent)
    await expect(cache.requestEditing(ids[0], randomUUID(), newerParent)).rejects.toThrow(
      'cancelled',
    )
    const retained = cache.acquire(new URL(retried.linear!.url!))!
    expect(await readFile(retained.path)).toHaveLength(12 * 8 * 16)
    retained.release()
    await cache.release(thirdChild)
    expect(cache.acquire(new URL(retried.linear!.url!))).toBeUndefined()
  } finally {
    resume.resolve()
    await cache.close()
  }
})

test('primary failure, revision changes, removal and shutdown revoke editing-parent authority', async () => {
  const entered = cpuLeaseGate(),
    resume = cpuLeaseGate()
  let failure: 'immediate' | 'held' | false = 'immediate'
  const processor: FullPreviewProcessor = {
    renderFull: async (_path, output, _signal, request) => {
      if (failure === 'immediate') throw new Error('Deliberate primary failure.')
      if (failure === 'held') {
        entered.resolve()
        await resume.promise
        throw new Error('Deliberate superseded primary failure.')
      }
      const result = await writeFrame(output)
      if (request?.prepareLinear) {
        const bytes = Buffer.from(new Float32Array(result.byteLength).fill(0.25).buffer)
        await writeFile(join(output, 'linear.f32'), bytes)
        result.linear = {
          byteLength: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          transform: srgbTransform,
        }
      }
      return result
    },
    close: async () => {},
  }
  const cache = new FullPreviews(
    test.info().outputPath('editing-parent-revocation'),
    original,
    processor,
    undefined,
    async () => ({
      metadata: { version: 1, lensProfile: unavailableProfile },
      settings: { ...automaticLensSettings },
      revision: 0,
      adjustments: { ...neutralAdjustments },
    }),
  )
  try {
    await cache.open()
    const failedParent = randomUUID()
    await expect(cache.request(ids[0], failedParent)).rejects.toThrow('Deliberate primary failure')
    await expect(cache.requestEditing(ids[0], randomUUID(), failedParent)).rejects.toThrow(
      'cancelled',
    )
    failure = 'held'
    const oldParent = randomUUID(),
      oldPrimary = cache.request(ids[0], oldParent).catch((error: Error) => error)
    await entered.promise
    failure = false
    const newerParent = randomUUID(),
      newerPrimary = cache.request(ids[1], newerParent)
    await cache.release(oldParent)
    resume.resolve()
    expect(await oldPrimary).toBeInstanceOf(Error)
    expect(await newerPrimary).toMatchObject({ photoId: ids[1], requestId: newerParent })
    expect(await cache.requestEditing(ids[1], randomUUID(), newerParent)).toMatchObject({
      photoId: ids[1],
    })
    for (const revoke of ['revision', 'removal', 'shutdown']) {
      const parent = randomUUID()
      await cache.request(ids[0], parent)
      if (revoke === 'revision') cache.settingsChanged(ids[0])
      else if (revoke === 'removal') {
        await cache.beginRemoval(ids[0])
        cache.endRemoval(ids[0], false)
      } else await cache.close()
      await expect(cache.requestEditing(ids[0], randomUUID(), parent)).rejects.toThrow('cancelled')
    }
  } finally {
    resume.resolve()
    await cache.close()
  }
})

test('supersedes obsolete work, ignores old releases, and cancels before removal and shutdown', async () => {
  const info = test.info()
  let entered!: () => void
  let started = new Promise<void>((resolve) => {
    entered = resolve
  })
  let slow = true
  let active = 0
  let maximum = 0
  const processor: FullPreviewProcessor = {
    renderFull: async (_path, output, signal) => {
      active++
      maximum = Math.max(maximum, active)
      try {
        await writeFile(join(output, 'partial'), 'unfinished')
        entered()
        if (slow)
          await new Promise<void>((resolve) => {
            if (signal.aborted) resolve()
            else signal.addEventListener('abort', () => resolve(), { once: true })
          })
        signal.throwIfAborted()
        return writeFrame(output)
      } finally {
        active--
      }
    },
    close: async () => {},
  }
  const root = info.outputPath('cache')
  const cache = new FullPreviews(root, original, processor)
  try {
    await cache.open()
    const oldToken = randomUUID()
    const a = cache.request(ids[0], oldToken).catch((error: Error) => error)
    await started
    // Removal of another photo must finish without waiting for this deliberately blocked render.
    await cache.beginRemoval(ids[1])
    await cache.endRemoval(ids[1], true)
    slow = false
    const b = cache.request(ids[1], randomUUID()).catch((error: Error) => error)
    const c = cache.request(ids[2], randomUUID())
    await cache.release(oldToken)
    expect(await a).toBeInstanceOf(Error)
    expect(await b).toBeInstanceOf(Error)
    const result = await c
    expect(result.photoId).toBe(ids[2])
    expect(maximum).toBe(1)
    await cache.beginRemoval(ids[2])
    await expect(cache.request(ids[2], randomUUID())).rejects.toThrow('unavailable')
    await cache.endRemoval(ids[2], true)
    expect(cache.acquire(new URL(result.url))).toBeUndefined()
    slow = true
    started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const removing = cache.request(ids[0], randomUUID()).catch((error: Error) => error)
    await started
    await cache.beginRemoval(ids[0])
    expect(await removing).toBeInstanceOf(Error)
    await cache.endRemoval(ids[0], false)
    started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const shutdown = cache.request(ids[0], randomUUID()).catch((error: Error) => error)
    await started
    await cache.close()
    expect(await shutdown).toBeInstanceOf(Error)
    expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
  } finally {
    await cache.close()
  }
})

test('waits for a superseded worker to stop before removal without waiting for the next photo', async () => {
  let enteredA!: () => void
  let enteredB!: () => void
  let stopA!: () => void
  const startedA = new Promise<void>((resolve) => {
    enteredA = resolve
  })
  const startedB = new Promise<void>((resolve) => {
    enteredB = resolve
  })
  const stoppedA = new Promise<void>((resolve) => {
    stopA = resolve
  })
  const cache = new FullPreviews(test.info().outputPath('cache'), (id) => id, {
    renderFull: async (id, _output, signal) => {
      if (id === ids[0]) enteredA()
      else enteredB()
      await new Promise<void>((resolve) => {
        if (signal.aborted) resolve()
        else signal.addEventListener('abort', () => resolve(), { once: true })
      })
      if (id === ids[0]) await stoppedA
      signal.throwIfAborted()
      return writeFrame(_output, Buffer.alloc(4), 1, 1)
    },
    close: async () => {},
  })
  try {
    await cache.open()
    const a = cache.request(ids[0], randomUUID()).catch((error: Error) => error)
    await startedA
    const b = cache.request(ids[1], randomUUID()).catch((error: Error) => error)
    let removalFinished = false
    const removal = cache.beginRemoval(ids[0]).then(() => {
      removalFinished = true
    })
    await Promise.resolve()
    expect(removalFinished).toBe(false)
    stopA()
    await removal
    expect(await a).toBeInstanceOf(Error)
    await startedB
    await cache.endRemoval(ids[0], true)
    await cache.release()
    expect(await b).toBeInstanceOf(Error)
  } finally {
    stopA()
    await cache.close()
  }
})

test('cleans interrupted and obsolete entries, and recovers after rendering failure', async () => {
  const info = test.info()
  const root = info.outputPath('cache')
  await mkdir(join(root, 'v0', 'obsolete'), { recursive: true })
  await mkdir(join(root, PREVIEW_VERSION, '.tmp-interrupted'), { recursive: true })
  await mkdir(join(root, PREVIEW_VERSION, `${ids[0]}-${randomUUID()}`), { recursive: true })
  let fail = true
  const cache = new FullPreviews(root, original, {
    renderFull: async (_path, output) => {
      await writeFile(join(output, 'full.rgba'), 'partial')
      if (fail) throw new Error('Disk write failed')
      return writeFrame(output, Buffer.alloc(4), 1, 1)
    },
    close: async () => {},
  })
  try {
    await cache.open()
    expect(await readdir(root)).toEqual([PREVIEW_VERSION])
    expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
    await expect(cache.request(ids[0], randomUUID())).rejects.toThrow('Disk write failed')
    expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
    fail = false
    expect((await cache.request(ids[0], randomUUID(), true)).width).toBe(1)
  } finally {
    await cache.close()
  }
})

test('leases one immutable working asset across exposure variants and worker restarts', async () => {
  const root = test.info().outputPath('linear-variants')
  let options: ProcessingOptions = {
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: { ...automaticLensSettings },
    revision: 0,
    adjustments: {
      saturation: 0,
      vibrance: 0,
      shadows: 0,
      whites: 0,
      blacks: 0,
      exposureEv: 0,
      contrast: 0,
      highlights: 0,
    },
  }
  let preparations = 0,
    reused = 0
  const processor: FullPreviewProcessor = {
    renderFull: async (_path, output, _signal, request) => {
      const result = await writeFrame(output)
      if (request?.workingAsset) {
        reused++
        expect(await readFile(request.workingAsset.path)).toHaveLength(result.byteLength * 4)
      }
      if (request?.prepareLinear) {
        preparations++
        const bytes = Buffer.from(new Float32Array(result.byteLength).fill(0.25).buffer)
        await writeFile(join(output, 'linear.f32'), bytes)
        result.linear = {
          byteLength: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          transform: { white: 1, threshold: 0.0031308, offset: 0.055, quantize: false },
        }
      }
      return result
    },
    close: async () => {},
  }
  const create = () =>
    new FullPreviews(root, original, processor, 2400, async () => ({ ...options }))
  let cache = create()
  try {
    await cache.open()
    const first = await cache.request(ids[0], randomUUID())
    const prepared = await cache.requestEditing(ids[0], randomUUID())
    expect(prepared.url).toBe(first.url)
    const stream = cache.acquire(new URL(prepared.linear!.url!))!
    options = {
      ...options,
      adjustments: {
        saturation: 0,
        vibrance: 0,
        shadows: 0,
        whites: 0,
        blacks: 0,
        exposureEv: 1,
        contrast: 35,
        highlights: 0,
      },
      revision: 1,
    }
    cache.settingsChanged(ids[0])
    const changed = await cache.request(ids[0], randomUUID())
    expect(changed.url).not.toBe(first.url)
    expect(changed.linear!.url).toBe(prepared.linear!.url)
    expect(preparations).toBe(1)
    expect(reused).toBe(1)
    options = {
      ...options,
      adjustments: {
        saturation: 0,
        vibrance: 0,
        shadows: 0,
        whites: 0,
        blacks: 0,
        exposureEv: 1,
        contrast: 36,
        highlights: 0,
      },
      revision: 2,
    }
    cache.settingsChanged(ids[0])
    const contrastOnly = await cache.request(ids[0], randomUUID())
    expect(contrastOnly.url).not.toBe(changed.url)
    expect(contrastOnly.linear!.url).toBe(prepared.linear!.url)
    expect(preparations).toBe(1)
    expect(reused).toBe(2)
    options = { ...options, adjustments: { ...options.adjustments!, highlights: -50 }, revision: 3 }
    cache.settingsChanged(ids[0])
    const highlightsOnly = await cache.request(ids[0], randomUUID())
    expect(highlightsOnly.url).not.toBe(contrastOnly.url)
    expect(highlightsOnly.linear!.url).toBe(prepared.linear!.url)
    expect(preparations).toBe(1)
    expect(reused).toBe(3)
    let previousUrl = highlightsOnly.url
    for (const key of ['shadows', 'whites', 'blacks'] as const) {
      options = {
        ...options,
        adjustments: { ...options.adjustments!, [key]: 35 },
        revision: options.revision + 1,
      }
      cache.settingsChanged(ids[0])
      const variant = await cache.request(ids[0], randomUUID())
      expect(variant.url).not.toBe(previousUrl)
      expect(variant.linear!.url).toBe(prepared.linear!.url)
      expect(preparations).toBe(1)
      previousUrl = variant.url
    }
    expect(reused).toBe(6)
    stream.release()
    await cache.close()
    cache = create()
    await cache.open()
    expect((await cache.requestEditing(ids[0], randomUUID())).linear!.url).toBe(
      prepared.linear!.url,
    )
    expect(preparations).toBe(1)
    const lease = cache.acquire(new URL(prepared.linear!.url!))!
    await cache.beginRemoval(ids[0])
    cache.endRemoval(ids[0], true)
    expect(cache.acquire(new URL(prepared.linear!.url!))).toBeUndefined()
    expect(await readFile(lease.path)).toHaveLength(1536)
    lease.release()
    await cache.release()
    expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
  } finally {
    await cache.close()
  }
})

test('statistics lease exact frames, cache summaries, preserve the active preview and reject stale revisions', async () => {
  const root = test.info().outputPath('statistics'),
    engine = new PreviewEngine()
  let revision = 0,
    analyzed = 0
  const processor: FullPreviewProcessor = {
    async renderFull(_path, output) {
      return writeFrame(output, Buffer.from([0, 0, 0, 255, 255, 1, 1, 255]), 2, 1)
    },
    async statistics(path, frame) {
      analyzed++
      return engine.statistics(path, frame)
    },
    async close() {
      await engine.close()
    },
  }
  const cache = new FullPreviews(root, original, processor, undefined, async () => ({
    metadata: { version: 2, lensProfile: unavailableProfile },
    settings: automaticLensSettings,
    revision,
  }))
  try {
    await cache.open()
    const active = await cache.request(ids[0], randomUUID())
    const first = await cache.statistics(ids[1], 0)
    expect(first).toMatchObject({
      visiblePixels: 2,
      shadowClipped: 1,
      highlightClipped: 1,
      revision: 0,
      photoId: ids[1],
    })
    expect(first.rgb[0][255]).toBe(1)
    const lease = cache.acquire(new URL(active.url))!
    expect(lease).toBeDefined()
    lease.release()
    expect(await cache.statistics(ids[1], 0)).toEqual(first)
    expect(analyzed).toBe(1)
    revision = 1
    cache.settingsChanged(ids[1])
    await expect(cache.statistics(ids[1], 0)).rejects.toThrow('conflict')
    expect((await cache.statistics(ids[1], 1)).revision).toBe(1)
    await cache.beginRemoval(ids[1])
    cache.endRemoval(ids[1], true)
  } finally {
    await cache.close()
  }
})

test('editing or deleting cancels pending background statistics without publishing a stale result', async () => {
  const root = test.info().outputPath('statistics-cancel')
  let revision = 0,
    started: () => void = () => {}
  let began = new Promise<void>((resolve) => {
    started = resolve
  })
  const processor: FullPreviewProcessor = {
    async renderFull(_path, _output, signal) {
      started()
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }),
      )
    },
    async close() {},
  }
  const cache = new FullPreviews(root, original, processor, undefined, async () => ({
    metadata: { version: 2, lensProfile: unavailableProfile },
    settings: automaticLensSettings,
    revision,
  }))
  try {
    await cache.open()
    const first = cache.statistics(ids[0], 0).catch((error) => String(error))
    await began
    revision++
    cache.settingsChanged(ids[0])
    expect(await first).toContain('cancelled')
    began = new Promise<void>((resolve) => {
      started = resolve
    })
    const second = cache.statistics(ids[0], 1).catch((error) => String(error))
    await began
    await cache.beginRemoval(ids[0])
    expect(await second).toContain('cancelled')
  } finally {
    await cache.close()
  }
})

// These service controls use existing synthetic working-file helpers, not a RAW/native/GPU run.
function nativePreparationOptions(): ProcessingOptions {
  const selected = cpuLeaseOptions()
  selected.metadata = { ...selected.metadata, make: 'Sony', model: 'ZV-1A', hdrEligible: true }
  return selected
}
function nativePreparationPolicy(ramMiB: number, revision: number) {
  return resolveResourcePolicy(
    { version: 1, ramMiB, vramMiB: null },
    {
      ram: { totalBytes: 32 * 1024 ** 3, availableBytes: 24 * 1024 ** 3 },
      gpu: { status: 'unknown', reason: 'adapter-unverified' },
    },
    revision,
  )
}

test('a generated HDR file removed before open or during strip validation is a typed miss', async () => {
  const path = test.info().outputPath('generated.f32')
  const bytes = Buffer.alloc(16 * 128 * 16)
  const hdr = workingAsset(bytes, 16, 128)
  const asset = {
    hdr,
    width: hdr.width,
    height: hdr.height,
    path,
    byteLength: bytes.length,
    sha256: hdr.sha256,
    transform: srgbTransform,
  }
  const signal = new AbortController().signal
  const read = () => validateWorkingAsset(asset, signal, new Uint8Array(bytes.length))
  const missing = () => expect(read()).rejects.toMatchObject({ missing: true })
  await missing()
  await writeFile(path, bytes)
  // Remove the file after the handle is open, as soon as the first verified
  // strip is consumed. The open descriptor may still return every byte.
  const strips = hdr.strips
  const { unlinkSync } = await import('node:fs')
  Object.defineProperty(strips, Symbol.iterator, {
    value: function* () {
      yield strips[0]
      unlinkSync(path)
      yield strips[1]
    },
    configurable: true,
  })
  await missing()
  Reflect.deleteProperty(strips, Symbol.iterator)
  await writeFile(path, Buffer.alloc(bytes.length, 7))
  await expect(read()).rejects.toBeInstanceOf(WorkingAssetIntegrityError)
  await expect(read()).rejects.toThrow(/damaged.*strip/i)
  const cancelled = new AbortController()
  cancelled.abort()
  await rm(path)
  await expect(validateWorkingAsset(asset, cancelled.signal)).rejects.toBe(cancelled.signal.reason)
})

test('only a typed missing Depth parent retries; a pinned replacement and original errors survive', async () => {
  const cache = new FullPreviews(test.info().outputPath('parent-owner'), original, {
    renderFull: (_, directory) => writeFrame(directory),
    close: async () => {},
  })
  const options = nativePreparationOptions()
  options.workingOnly = true
  const key = workingSourceIdentity(ids[0], options, true)
  options.depthBlur = {} as NonNullable<ProcessingOptions['depthBlur']>
  const entry = () => ({
    id: ids[0],
    sourceKey: key,
    path: 'generated',
    pins: 1,
    invalid: false,
    linear: { hdr: { source: { highlightBlend: true }, maskGeometry: {} } },
  })
  const entries = new Map<string, ReturnType<typeof entry>>()
  Object.assign(cache, { entries })
  try {
    for (const reason of ['ENOENT', 'EACCES', 'GPU device lost', 'cancelled', 'budget refused']) {
      const current = entry()
      entries.set(key, current)
      const error = Object.assign(new Error(reason), { code: reason })
      let calls = 0
      await expect(
        cache['withDepthParent'](ids[0], options, false, async (input) => {
          calls++
          expect(input.rawDepthParent?.key).toBe(key)
          throw error
        }),
      ).rejects.toBe(error)
      expect(calls).toBe(1)
      expect(current).toMatchObject({ pins: 1, invalid: false })
    }
    const old = entry(),
      replacement = entry()
    entries.set(key, old)
    const missing = new DepthParentIntegrityError(key, 'removed', true)
    const originalError = Object.assign(new Error('Missing original'), { code: 'ENOENT' })
    let attempts = 0
    await expect(
      cache['withDepthParent'](ids[0], options, false, async (input) => {
        attempts++
        if (attempts === 1) {
          expect(old.pins).toBe(2)
          entries.set(key, replacement)
          throw missing
        }
        expect(input.rawDepthParent).toBeUndefined()
        throw originalError
      }),
    ).rejects.toBe(originalError)
    expect(attempts).toBe(2)
    expect(old).toMatchObject({ pins: 1, invalid: true })
    expect(replacement).toMatchObject({ pins: 1, invalid: false })
  } finally {
    entries.clear()
    await cache.close()
  }
})

test('mandatory native Texture admission drains optional Fit before taking a fresh reservation', async () => {
  const mib = 1024 ** 2
  const image = { width: 5472, height: 3648 }
  const renderer = { ramBytes: 64 * mib, vramBytes: 64 * mib }
  for (const mode of ['none', 'idle', 'busy', 'cancel', 'spare']) {
    const worker = cpuLeaseGate(),
      redisplay = cpuLeaseGate()
    const token = randomUUID(),
      lease = randomUUID()
    const abort = new AbortController()
    let releases = 0,
      snapshots = 0
    const cache = new FullPreviews(test.info().outputPath(mode), original, {
      renderFull: (_, directory) => writeFrame(directory),
      close: async () => {},
      releaseFit: async (id) => {
        expect(id).toBe(lease)
        releases++
        await worker.promise
      },
    })
    const policy = resolveResourcePolicy(
      { version: 1, ramMiB: mode === 'spare' ? 6144 : 3072, vramMiB: 6144 },
      {
        ram: { totalBytes: 24 * 1024 ** 3, availableBytes: 16 * 1024 ** 3 },
        gpu: { status: 'unknown', reason: 'adapter-unverified' },
      },
      1,
    )
    cache.installDetailAdmission(async () => {
      snapshots++
      const current = cache.redisplayReservation
      return {
        policy,
        reservation: {
          ramBytes: renderer.ramBytes + (current?.ramBytes ?? 0),
          vramBytes: renderer.vramBytes + (current?.vramBytes ?? 0),
        },
      }
    })
    // Isolate main's owner and the two asynchronous worker acknowledgments
    // without allocating several GiB in a service test.
    const expiry = setTimeout(() => {}, 60000)
    const active = { token, abort, fit: mode === 'none' ? undefined : { lease, expiry } }
    Object.assign(cache, { active })
    if (mode === 'busy' || mode === 'cancel') {
      const pending = redisplay.promise.finally(() =>
        Object.assign(cache, { redisplaying: undefined }),
      )
      Object.assign(cache, { redisplaying: pending })
    }
    try {
      let done = false
      const work = cache['spatialAdmission']('detail', {}, abort.signal, image).finally(() => {
        done = true
      })
      if (mode !== 'none' && mode !== 'spare') {
        await new Promise<void>((resolve) => setImmediate(resolve))
        expect.soft(done, mode).toBe(false)
        expect.soft(cache.redisplayReservation).toBeDefined()
        if (mode === 'cancel') abort.abort()
        redisplay.resolve()
        await new Promise<void>((resolve) => setImmediate(resolve))
        expect.soft(cache.redisplayReservation).toBeDefined()
        worker.resolve()
      }
      if (mode === 'cancel') await expect(work).rejects.toThrow(/abort/i)
      else {
        const { reservation } = await work
        expect(
          reservation.ramBytes + image.width * image.height * 140 + 2 * mib,
        ).toBeLessThanOrEqual(policy.ram.effectiveBytes)
        if (mode !== 'spare') expect(reservation).toEqual(renderer)
      }
      if (mode === 'spare') expect(cache.redisplayReservation).toBeDefined()
      else expect(cache.redisplayReservation).toBeUndefined()
      expect(releases).toBe(mode === 'none' || mode === 'spare' ? 0 : 1)
      if (mode === 'idle' || mode === 'busy') expect(snapshots).toBeGreaterThan(1)
    } finally {
      clearTimeout(expiry)
      worker.resolve()
      redisplay.resolve()
      Object.assign(cache, { active: undefined })
      await cache.close()
    }
  }
})

test('a cold Fit offer is bounded, valid only for its active revision and never a source', async () => {
  const selected = nativePreparationOptions()
  selected.noiseReduction = { version: 1, luminance: 12, chroma: 32 }
  const root = test.info().outputPath('cold-fit')
  let publishedChecks = 0
  const fit = { viewport: { width: 32, height: 24 }, dpr: 2, target: SDR_TARGET }
  const pixels = Buffer.alloc(64 * 48 * 8, 24)
  const sha256 = createHash('sha256').update(pixels).digest('hex')
  const offers: string[] = []
  const entered = cpuLeaseGate()
  let mode = 'valid'
  const cache = new FullPreviews(
    root,
    original,
    {
      async renderFull(_path, directory, signal, options, report) {
        expect(options?.firstSurface).toBeUndefined()
        if (mode === 'retry') {
          expect(options?.interactiveFit).toBeUndefined()
          expect(report).toBeUndefined()
        } else {
          expect(options?.interactiveFit?.noiseReduction).toEqual(selected.noiseReduction)
          expect(options?.noiseReduction).toBeUndefined()
          const file = join(directory, 'interactive-fit.rgba16')
          await writeFile(file, mode === 'short' ? pixels.subarray(8) : pixels)
          if (mode === 'cancel') {
            entered.resolve()
            await new Promise<void>((done) =>
              signal.addEventListener('abort', () => done(), { once: true }),
            )
          }
          if (mode === 'stale') selected.revision++
          await report!({ status: 'interactive-fit', sha256: mode === 'corrupt' ? ids[2] : sha256 })
          expect(await readdir(directory)).toEqual([])
        }
        throw new Error('Native source did not complete')
      },
      close: async () => {},
    },
    undefined,
    async () => structuredClone(selected),
    undefined,
    undefined,
    () => {
      publishedChecks++
      return {
        revision: selected.revision,
        sourceSha256: mode === 'replaced' ? ids[2] : selected.sourceSha256,
      }
    },
  )
  cache.installFirstSurface({
    policy: async () => nativePreparationPolicy(4096, 1),
    publish: () => {
      throw new Error('Not an exact first surface')
    },
    publishFit: (offer) => {
      expect(offer.photoId).toBe(ids[0])
      expect(offer.revision).toBe(0)
      expect(offer.pixels).toEqual(pixels)
      offers.push(offer.requestId)
    },
  })
  const reservation = { ramBytes: 0, vramBytes: 0 }
  try {
    await cache.open()
    await expect(
      cache.requestHdr(ids[0], randomUUID(), false, 'sdr', undefined, reservation, {
        ...fit,
        dpr: 8,
      }),
    ).rejects.toThrow(/extent/)
    for (mode of ['valid', 'short', 'corrupt', 'replaced', 'stale', 'retry']) {
      const token = randomUUID()
      await expect(
        cache.requestHdr(ids[0], token, mode === 'retry', 'sdr', undefined, reservation, fit),
      ).rejects.toThrow(/Native source did not complete/)
      if (mode === 'valid') expect(offers).toEqual([token])
      expect(offers).toHaveLength(1)
      expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
      await cache.release(token)
    }
    expect(publishedChecks).toBe(3)
    mode = 'cancel'
    const token = randomUUID()
    const pending = cache.requestHdr(ids[0], token, false, 'sdr', undefined, reservation, fit)
    await Promise.race([entered.promise, pending])
    const rejected = expect(pending).rejects.toThrow(/cancel|abort/i)
    await cache.release(token)
    await rejected
    expect(offers).toHaveLength(1)
    expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
  } finally {
    await cache.close()
  }
})

test('transient Fit edits authenticate in-memory pixels and drain without publishing or writing them', async () => {
  test.skip(process.platform !== 'darwin', 'The live RAW edit transport is used on Mac only.')
  const root = test.info().outputPath('live-fit')
  const directory = join(root, 'offer')
  const id = ids[0],
    token = randomUUID(),
    lease = randomUUID()
  const fit = { viewport: { width: 32, height: 24 }, dpr: 2, target: SDR_TARGET }
  const request = { id, token, abort: new AbortController(), fitExtent: fit }
  const pixels = new Uint8Array(64 * 48 * 8).fill(24)
  const sha256 = createHash('sha256').update(pixels).digest('hex')
  const conversion = cpuLeaseGate(),
    finish = cpuLeaseGate()
  let revision = 2,
    offers = 0,
    releases = 0
  const cache = new FullPreviews(
    root,
    original,
    {
      renderFull: (_, directory) => writeFrame(directory),
      close: async () => {},
      releaseFit: async (key) => {
        expect(key).toBe(lease)
        releases++
      },
      redisplayFit: async (key, current) => {
        expect(key).toBe(lease)
        const serial = current.edit!.serial
        if (serial === 5) {
          conversion.resolve()
          await finish.promise
        }
        return {
          status: 'interactive-fit' as const,
          sha256: serial === 2 ? ids[2] : sha256,
          pixels: serial === 3 ? pixels.subarray(8) : pixels,
        }
      },
    },
    undefined,
    async () => ({ ...nativePreparationOptions(), revision, sourceSha256: id }),
  )
  cache.installFirstSurface({
    policy: async () => nativePreparationPolicy(4096, 1),
    target: () => SDR_TARGET,
    publish: () => {
      throw Error('A draft is not an exact surface')
    },
  })
  const edit = (serial: number) =>
    cache.editFit(token, { revision: 2, serial, exposureEv: 1, whiteBalance: { mode: 'as-shot' } })
  try {
    await cache.open()
    Object.assign(cache, { active: request })
    await mkdir(directory)
    // The persistent cache is normally created lazily on the first write.
    await mkdir(join(root, 'edited-views'), { recursive: true })
    await writeFile(join(directory, 'interactive-fit.rgba16'), pixels)
    await cache['acceptInteractiveFit'](
      request,
      directory,
      { revision, sourceSha256: id },
      fit,
      { status: 'interactive-fit', sha256, lease, editable: true },
      () => {
        offers++
      },
    )
    expect(offers).toBe(1)
    expect((await edit(1))?.pixels).toEqual(pixels)
    expect(await edit(2)).toBeNull()
    expect(await edit(3)).toBeNull()
    revision++
    expect(await edit(4)).toBeNull()
    revision--
    const late = edit(5)
    await Promise.race([conversion.promise, late])
    const drained = cache.releaseDisplayFit(token)
    expect(cache.redisplayReservation).toBeDefined()
    finish.resolve()
    expect(await late).toBeNull()
    await drained
    expect(cache.redisplayReservation).toBeUndefined()
    expect(releases).toBe(1)
    expect(offers).toBe(1)
    expect(await readdir(directory)).toEqual([])
    expect(await readdir(join(root, PREVIEW_VERSION))).toEqual([])
    expect(await readdir(join(root, 'edited-views'))).toEqual([])
  } finally {
    finish.resolve()
    await cache.close()
  }
})

test('an HDR source miss freezes native admission without an optional surface and cached revisits do no preparation', async () => {
  const root = test.info().outputPath('native-admission-snapshot'),
    selected = nativePreparationOptions()
  const entered = cpuLeaseGate(),
    complete = cpuLeaseGate()
  const captures: HdrRawPreparation[] = []
  let currentPolicy = nativePreparationPolicy(1024, 19),
    policyReads = 0
  const cache = new FullPreviews(
    root,
    original,
    {
      renderFull: async (_path, output, signal, processing, progress, preparation) => {
        expect(processing?.firstSurface).toBeUndefined()
        expect(progress).toBeUndefined()
        expect(preparation).toBeDefined()
        captures.push(preparation!)
        if (captures.length === 1) {
          entered.resolve()
          await complete.promise
          signal.throwIfAborted()
        }
        return writeWorkingFrame(output)
      },
      close: async () => {},
    },
    undefined,
    async () => structuredClone(selected),
  )
  cache.installFirstSurface({
    policy: async () => {
      policyReads++
      return currentPolicy
    },
    publish: () => {
      throw new Error('This request has no optional first surface.')
    },
  })
  const reservation = { ramBytes: 256 * 1024 ** 2, vramBytes: 256 * 1024 ** 2 }
  let pending: ReturnType<typeof cache.requestHdr> | undefined
  try {
    await cache.open()
    pending = cache.requestHdr(ids[0], randomUUID(), false, 'hdr', undefined, reservation)
    void pending.catch(() => undefined)
    // Mutate the caller's object before queued options/policy admission can resume.
    reservation.ramBytes = 512 * 1024 ** 2
    reservation.vramBytes = 768 * 1024 ** 2
    await Promise.race([
      entered.promise,
      pending.then(() => {
        throw new Error('Source preparation completed before its admission witness.')
      }),
    ])
    expect(captures[0].originalSha256).toBe(ids[0])
    expect(captures[0].parentWorkingKey).not.toBe('')
    expect(captures[0].rendererReservation).toEqual({
      ramBytes: 256 * 1024 ** 2,
      vramBytes: 256 * 1024 ** 2,
    })
    expect(captures[0].policy.revision).toBe(19)
    expect(captures[0].policy.ram.effectiveBytes).toBe(1024 ** 3)
    const admitted = structuredClone(captures[0])
    currentPolicy = nativePreparationPolicy(4096, 20)
    expect(captures[0]).toEqual(admitted)
    expect(policyReads).toBe(1)
    complete.resolve()
    const first = (await pending)!
    expect(first.format).toBe('hdr-working')
    const second = (await cache.requestHdr(
      ids[1],
      randomUUID(),
      false,
      'hdr',
      undefined,
      reservation,
    ))!
    expect(second.format).toBe('hdr-working')
    expect(captures).toHaveLength(2)
    expect(captures[1].originalSha256).toBe(ids[1])
    expect(captures[1].policy.revision).toBe(20)
    expect(captures[1].policy.ram.effectiveBytes).toBe(4 * 1024 ** 3)
    expect(captures[1].rendererReservation).toEqual(reservation)
    expect(captures[0]).toEqual(admitted)
    const cached = (await cache.requestHdr(
      ids[0],
      randomUUID(),
      false,
      'hdr',
      undefined,
      reservation,
    ))!
    expect(cached.linear.url).toBe(first.linear.url)
    expect(captures).toHaveLength(2)
    expect(policyReads).toBe(2)
  } finally {
    complete.resolve()
    await pending?.catch(() => undefined)
    await cache.close()
  }
})

test('inconsistent or malformed HDR reservations reject before settings, policy or processor admission', async () => {
  let policyReads = 0,
    renders = 0,
    settingsReads = 0
  const cache = new FullPreviews(
    test.info().outputPath('native-admission-invalid'),
    original,
    {
      renderFull: async (_path, output) => {
        renders++
        return writeWorkingFrame(output)
      },
      close: async () => {},
    },
    undefined,
    async () => {
      settingsReads++
      return nativePreparationOptions()
    },
  )
  cache.installFirstSurface({
    policy: async () => {
      policyReads++
      return nativePreparationPolicy(1024, 1)
    },
    publish: () => {
      throw new Error('Invalid reservations must never publish a surface.')
    },
  })
  const first: HdrFirstSurfaceRequest = {
    version: HDR_FIRST_SURFACE_VERSION,
    generation: 1,
    settingsRevision: 0,
    parameters: { ...neutralAdjustments },
    target: { ...SDR_TARGET, generation: 3 },
    viewport: { width: 1024, height: 512 },
    dpr: 1,
    view: { fit: true, scale: 0.25, x: 0, y: 0 },
    comparison: 'after',
    split: 0.5,
    hdrRanges: false,
    kernel: 'linear64',
    rendererReservation: { ramBytes: 256 * 1024 ** 2, vramBytes: 256 * 1024 ** 2 },
  }
  try {
    await cache.open()
    await expect(
      cache.requestHdr(ids[0], randomUUID(), false, 'hdr', first, {
        ...first.rendererReservation,
        ramBytes: first.rendererReservation.ramBytes + 1,
      }),
    ).rejects.toThrow('reservations disagree')
    const invalid = [
      { ramBytes: -1, vramBytes: 0 },
      { ramBytes: 0, vramBytes: Number.NaN },
      { ramBytes: 0.5, vramBytes: 0 },
      { ramBytes: 0, vramBytes: 0, driverBytes: 0 },
    ]
    for (const reservation of invalid)
      await expect(
        cache.requestHdr(ids[0], randomUUID(), false, 'hdr', undefined, reservation),
      ).rejects.toThrow('Invalid managed image reservation')
    expect(settingsReads).toBe(0)
    expect(policyReads).toBe(0)
    expect(renders).toBe(0)
  } finally {
    await cache.close()
  }
})

test('a manual HDR request without a renderer reservation retains the existing source route', async () => {
  let renders = 0,
    policyReads = 0
  const cache = new FullPreviews(
    test.info().outputPath('native-admission-manual'),
    original,
    {
      renderFull: async (_path, output, _signal, processing, progress, preparation) => {
        renders++
        expect(processing?.workingOnly).toBe(true)
        expect(processing?.firstSurface).toBeUndefined()
        expect(progress).toBeUndefined()
        expect(preparation).toBeUndefined()
        return writeWorkingFrame(output)
      },
      close: async () => {},
    },
    undefined,
    async () => nativePreparationOptions(),
  )
  cache.installFirstSurface({
    policy: async () => {
      policyReads++
      return nativePreparationPolicy(1024, 1)
    },
    publish: () => {
      throw new Error('A manual source request has no optional first surface.')
    },
  })
  try {
    await cache.open()
    expect((await cache.requestHdr(ids[0], randomUUID()))!.format).toBe('hdr-working')
    expect(renders).toBe(1)
    expect(policyReads).toBe(0)
  } finally {
    await cache.close()
  }
})
