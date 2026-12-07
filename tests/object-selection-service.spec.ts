import { objectSelectionMemoryPlan } from '../src/shared/object-selection-resources'
import { expect, test } from '@playwright/test'
import { defaultLuminanceMaskRange } from '../src/shared/mask-ranges'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ObjectSelectionService, selectedMaskStack } from '../src/main/object-selection/service'
import { initialSettings, SETTINGS_VERSION, type EditState } from '../src/shared/edits'
import { identityMaskGeometry, type MaskGeometry } from '../src/shared/mask-geometry'
import {
  maskCapabilities,
  neutralMaskColor,
  neutralMaskLight,
  type ResolvedMask,
} from '../src/shared/masks'
import type { ObjectSelectionRequest } from '../src/shared/object-selection'
import type { CropAdmission } from '../src/shared/crop-resources'
import { cropAdmission } from './crop-frame.helpers'
import { syntheticExportSource } from './export.helpers'
import { generatedMask } from './helpers/generated-mask'
import { DatabaseSync } from 'node:sqlite'
import {
  migrateEditingHistory,
  supportsEditingSettings,
  CATALOG_VERSION,
} from '../src/main/catalog/editing-migration'
import { catalogTransaction } from '../src/main/catalog/transaction'
import { MaskContentStore, prepareMaskMutation } from '../src/main/mask-store'

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const selectionModes = [undefined, 'sky', 'background'] as const
const automaticMode = (
  selection: 'sky' | 'background' | undefined,
): Partial<ObjectSelectionRequest> =>
  selection ? { selection, prompts: { positivePoints: [], negativePoints: [] } } : {}
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'irodori-selection-service-'))
  const source = await syntheticExportSource(root, 16, 16, (x, y) => [x / 16, y / 16, 0.3])
  let state: EditState = {
    photoId: source.photo.id,
    revision: 4,
    settings: initialSettings(),
    canUndo: false,
    canRedo: false,
  }
  let geometry: MaskGeometry = identityMaskGeometry(16, 16)
  const calls = { decode: 0, run: 0, commits: 0, coverage: 0, runtimeClose: 0, decoderClose: 0 }
  const outputs: string[] = []
  const selections: ('sky' | 'background' | undefined)[] = []
  const options: {
    badFrameHash?: boolean
    oversizedResult?: boolean
    admission?: CropAdmission
    beforeDecode?: (signal: AbortSignal) => Promise<void>
    beforeRun?: (signal: AbortSignal) => Promise<void>
    beforeRuntimeClose?: () => Promise<void>
    beforeDecoderClose?: () => Promise<void>
    beforeCoverage?: (signal: AbortSignal) => Promise<void>
  } = {}
  const service = new ObjectSelectionService(
    root,
    {
      source: async () => source,
      context: async (photoId) => ({
        photoId,
        revision: state.revision,
        geometry,
        width: 16,
        height: 16,
        renderingIdentity: 'a'.repeat(64),
      }),
      edits: async () => structuredClone(state),
      admission: async () => options.admission ?? cropAdmission(),
      prepareCoverage: async (mask, context, signal) => {
        calls.coverage++
        expect(context.geometry.canonicalWidth).toBe(16)
        expect(mask.preparedCoverage).toBeUndefined()
        await options.beforeCoverage?.(signal)
        signal.throwIfAborted()
        return { ...generatedMask(16, 16, () => 128), key: 'a'.repeat(64) }
      },
      commit: async (request, base, id) => {
        if (request.expectedRevision !== state.revision)
          throw new Error('Expected revision changed.')
        calls.commits++
        state = {
          ...state,
          revision: state.revision + 1,
          settings: {
            ...state.settings,
            maskStack: selectedMaskStack(state.settings.maskStack, request, base, id),
          },
          maskBases: [base],
          canUndo: true,
        }
        source.processing.revision = state.revision
        return structuredClone(state)
      },
    },
    {
      decoder: {
        renderFull: async (_path, directory, signal, processing) => {
          calls.decode++
          expect(processing?.crop).toBeUndefined()
          expect(processing?.noiseReduction).toBeUndefined()
          expect(processing?.detailSharpening).toBeUndefined()
          expect(processing?.settings).toEqual({
            distortion: false,
            vignetting: false,
            chromaticAberration: false,
          })
          expect(processing?.adjustments?.localMasks ?? []).toEqual([])
          expect(processing?.retouch).toEqual(source.processing.retouch)
          if (processing?.retouch?.length)
            expect(processing.retouchAdmission).toEqual(options.admission ?? cropAdmission())
          await options.beforeDecode?.(signal)
          signal.throwIfAborted()
          const bytes = Buffer.alloc(16 * 16 * 4, 127)
          await mkdir(directory, { recursive: true })
          await writeFile(join(directory, 'full.rgba'), bytes)
          return {
            width: 16,
            height: 16,
            byteLength: bytes.length,
            sha256: options.badFrameHash ? '0'.repeat(64) : sha(bytes),
            format: 'rgba8-srgb',
            renderId: 'synthetic-service-frame',
            placeholderBytes: 0,
          }
        },
        close: async () => {
          calls.decoderClose++
          await options.beforeDecoderClose?.()
        },
      },
      runtime: {
        run: async (input, prompts, output, signal, selection) => {
          selections.push(selection)
          calls.run++
          outputs.push(output)
          expect(input).toEqual({
            key: input.key,
            path: input.path,
            width: 16,
            height: 16,
            format: 'rgba8',
          })
          expect((await readFile(input.path)).byteLength).toBe(16 * 16 * 4)
          expect(prompts.key).toBe(input.key)
          await options.beforeRun?.(signal)
          signal.throwIfAborted()
          const base = generatedMask(16, 16, (x) => (x < 8 ? 255 : 0))
          const original = Buffer.from(base.pngBase64, 'base64')
          const png = options.oversizedResult
            ? Buffer.concat([
                original,
                Buffer.alloc(maskCapabilities.maxBaseEncodedBytes + 1 - original.length),
              ])
            : original
          await writeFile(output, png)
          return {
            key: input.key,
            width: 16,
            height: 16,
            path: output,
            sha256: sha(png),
            encodedBytes: png.length,
            modelIdentity: 'sam2.1-hiera-tiny-f32-labels-v1',
            selectedCandidate: 0,
            predictedIou: 0.9,
          }
        },
        close: async () => {
          calls.runtimeClose++
          await options.beforeRuntimeClose?.()
        },
      },
    },
  )
  return {
    root,
    source,
    calls,
    options,
    outputs,
    selections,
    service,
    state: () => state,
    geometry: (next: MaskGeometry) => {
      geometry = next
    },
    revision: () => {
      state.revision++
      source.processing.revision = state.revision
    },
    setMask: (mask: ResolvedMask) => {
      const descriptor = (
        node: import('../src/shared/masks').ResolvedMaskCoverage,
      ): import('../src/shared/masks').MaskCoverageNode => {
        const metadata = Object.fromEntries(
          Object.entries(node).filter(
            ([key]) =>
              !['strokes', 'resultStrokes', 'preparedCoverage', 'base', 'operands'].includes(key),
          ),
        )
        return {
          ...metadata,
          ...(node.base
            ? {
                base: {
                  version: 1,
                  hash: node.base.hash,
                  width: node.base.width,
                  height: node.base.height,
                },
              }
            : {}),
          ...(node.operands
            ? {
                operands: node.operands.map((child) => ({
                  ...descriptor(child),
                  operator: child.operator,
                })),
              }
            : {}),
        } as import('../src/shared/masks').MaskCoverageNode
      }
      state.settings.maskStack = [
        { ...descriptor(mask), light: mask.light, color: mask.color, texture: mask.texture ?? 0 },
      ]
      source.processing.adjustments = {
        ...source.processing.adjustments!,
        localMasks: [structuredClone(mask)],
      }
    },
    request: async (
      extra: Partial<ObjectSelectionRequest> = {},
    ): Promise<ObjectSelectionRequest> => {
      const context = await service.context(source.photo.id, state.revision)
      return {
        photoId: source.photo.id,
        expectedRevision: state.revision,
        gridIdentity: context.gridIdentity,
        prompts: { box: [0.2, 0.2, 0.8, 0.8], positivePoints: [], negativePoints: [] },
        ...extra,
      }
    },
    close: async () => {
      await service.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}

for (const selection of selectionModes) {
  test(`${selection ?? 'guided object'}: a proposal changes no history; explicit acceptance commits once and consumes its immutable target`, async () => {
    const f = await fixture()
    try {
      const request = await f.request(automaticMode(selection))
      const proposal = await f.service.create(request)
      expect(f.selections).toEqual([selection])
      expect(f.calls.commits).toBe(0)
      expect(f.state().revision).toBe(4)
      expect(f.state().settings.maskStack).toEqual([])
      expect(proposal.mask.base?.hash).toHaveLength(64)
      expect(proposal.mask.edge).toEqual({ featherPx: 0, shiftPx: 0 })
      await expect(readFile(f.outputs[0])).rejects.toThrow(/ENOENT/)
      const accepted = await f.service.accept({
        photoId: request.photoId,
        expectedRevision: 4,
        proposalId: proposal.id,
      })
      expect(accepted.revision).toBe(5)
      expect(accepted.settings.version).toBe(SETTINGS_VERSION)
      expect(accepted.settings.maskStack[0].base?.hash).toBe(proposal.mask.base?.hash)
      await expect(
        f.service.accept({
          photoId: request.photoId,
          expectedRevision: 4,
          proposalId: proposal.id,
        }),
      ).rejects.toThrow(/unavailable/)
      expect(f.calls.commits).toBe(1)
    } finally {
      await f.close()
    }
  })
}

for (const selection of selectionModes) {
  test(`${selection ?? 'guided object'}: same-grid base replacement preserves the existing name, controls, history head and manual strokes`, async () => {
    const f = await fixture()
    try {
      const mask: ResolvedMask = {
        id: randomUUID(),
        name: 'Manually repaired object',
        texture: 23,
        enabled: false,
        inverted: true,
        head: 'c'.repeat(64),
        color: { temperature: 12, tint: -3, saturation: -15 },
        light: { ...neutralMaskLight, exposureEv: 1.2, shadows: 12 },
        edge: { featherPx: 12.5, shiftPx: -3 },
        base: generatedMask(16, 16, () => 0),
        strokes: [
          { mode: 'add', radius: 0.1, feather: 0.5, points: [{ x: 0.2, y: 0.3 }] },
          { mode: 'subtract', radius: 0.05, feather: 0, points: [{ x: 0.6, y: 0.4 }] },
        ],
      }
      f.setMask(mask)
      const unrelated = {
        id: randomUUID(),
        name: 'Independent mask',
        enabled: true,
        inverted: false,
        head: null,
        light: { ...neutralMaskLight, exposureEv: -0.3 },
        color: { ...neutralMaskColor },
        edge: { featherPx: 0, shiftPx: 0 },
        texture: -12,
      }
      f.state().settings.maskStack.push(unrelated)
      const order = f.state().settings.maskStack.map((entry) => entry.id)
      const request = await f.request({ ...automaticMode(selection), maskId: mask.id })
      const proposal = await f.service.create(request)
      expect(f.selections).toEqual([selection])
      expect(proposal.mask).toMatchObject({
        id: mask.id,
        name: mask.name,
        enabled: false,
        inverted: true,
        head: mask.head,
        light: mask.light,
        color: mask.color,
        texture: mask.texture,
        edge: mask.edge,
        strokes: mask.strokes,
      })
      expect(proposal.mask.base?.hash).not.toBe(mask.base?.hash)
      expect(proposal.mask.preparedCoverage?.key).toBe('a'.repeat(64))
      expect(f.calls.coverage).toBe(1)
      expect(f.calls.commits).toBe(0)
      const result = await f.service.accept({
        photoId: request.photoId,
        expectedRevision: 4,
        proposalId: proposal.id,
      })
      expect(result.settings.maskStack[0]).toMatchObject({
        head: mask.head,
        light: mask.light,
        color: mask.color,
        texture: mask.texture,
        edge: mask.edge,
        enabled: false,
        inverted: true,
        base: { hash: proposal.mask.base!.hash },
      })
      expect(result.settings.maskStack.map((entry) => entry.id)).toEqual(order)
      expect(result.settings.maskStack[1]).toEqual(unrelated)
    } finally {
      await f.close()
    }
  })
}

test('selection reuses its decoded source across revisions only while the enabled repair pixels match', async () => {
  const f = await fixture()
  try {
    const repair = {
      bounds: { x: 2, y: 3, size: 4 },
      patch: { path: 'patch.png', sha256: 'a'.repeat(64) },
      coverage: { path: 'coverage.r8', sha256: 'b'.repeat(64) },
    }
    await f.service.create(await f.request())
    const select = async (repairs: typeof f.source.processing.retouch, decodes: number) => {
      f.source.processing.retouch = repairs
      f.revision()
      await f.service.create(await f.request())
      expect(f.calls.decode).toBe(decodes)
    }
    await select([repair], 2)
    await select([structuredClone(repair)], 2)
    await select([{ ...repair, coverage: { ...repair.coverage, sha256: 'c'.repeat(64) } }], 3)
    await select(undefined, 4)
    expect(f.calls).toMatchObject({ run: 5, commits: 0 })
  } finally {
    await f.close()
  }
})

test('equal-sized rotation, source identity and revision changes reject stale requests before preparation', async () => {
  for (const change of ['rotation', 'source', 'revision'] as const) {
    const f = await fixture()
    try {
      const request = await f.request()
      if (change === 'rotation') f.geometry({ ...identityMaskGeometry(16, 16), flip: 4 })
      if (change === 'source') f.source.identity.mtimeMs++
      if (change === 'revision') f.revision()
      await expect(f.service.create(request)).rejects.toThrow(/changed/)
      expect(f.calls).toMatchObject({ decode: 0, run: 0, commits: 0 })
    } finally {
      await f.close()
    }
  }
})

test('an elongated source below the pixel budget still refuses the declared per-side limit before preparation', async () => {
  const f = await fixture()
  try {
    f.geometry(identityMaskGeometry(16_384, 1000))
    await expect(f.service.context(f.source.photo.id, 4)).rejects.toThrow(/8192 pixels per side/)
    expect(f.calls).toMatchObject({ decode: 0, run: 0, commits: 0 })
  } finally {
    await f.close()
  }
})

test('a source/grid change during inference rejects publication and accepting a stale proposal never commits', async () => {
  const f = await fixture()
  try {
    const request = await f.request()
    f.options.beforeRun = async () => {
      f.geometry({ ...identityMaskGeometry(16, 16), flip: 4 })
    }
    await expect(f.service.create(request)).rejects.toThrow(/geometry changed/)
    await expect(readFile(f.outputs[0])).rejects.toThrow(/ENOENT/)
    expect(f.calls.commits).toBe(0)
    f.geometry(identityMaskGeometry(16, 16))
    f.options.beforeRun = undefined
    const proposal = await f.service.create(await f.request())
    f.source.identity.ctimeMs++
    await expect(
      f.service.accept({ photoId: request.photoId, expectedRevision: 4, proposalId: proposal.id }),
    ).rejects.toThrow(/geometry changed/)
    expect(f.calls.commits).toBe(0)
  } finally {
    await f.close()
  }
})

test('a same-size RGBA hash mismatch refuses inference and leaves no prepared source', async () => {
  const f = await fixture()
  try {
    f.options.badFrameHash = true
    await expect(f.service.create(await f.request())).rejects.toThrow(/source hash changed/)
    expect(f.calls).toMatchObject({ decode: 1, run: 0, commits: 0 })
    expect(await readdir(join(f.root, 'cache', 'object-selection'))).toEqual([])
  } finally {
    await f.close()
  }
})

for (const phase of ['beforeDecode', 'beforeRun'] as const) {
  test(`cancellation during ${phase} drains temporary ownership and a fresh request can retry`, async () => {
    const f = await fixture()
    let started!: () => void
    const ready = new Promise<void>((resolve) => {
      started = resolve
    })
    f.options[phase] = async (signal) => {
      started()
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('Selection cancelled.')), {
          once: true,
        }),
      )
    }
    try {
      const pending = f.service.create(await f.request())
      await ready
      const rejected = expect(pending).rejects.toThrow(/cancelled/)
      await f.service.cancel(f.source.photo.id)
      await rejected
      expect(f.calls.commits).toBe(0)
      expect(await readdir(join(f.root, 'cache', 'object-selection'))).toEqual([])
      f.options[phase] = undefined
      const proposal = await f.service.create(await f.request())
      expect(proposal.photoId).toBe(f.source.photo.id)
      expect(f.calls.commits).toBe(0)
    } finally {
      await f.close()
    }
  })
}

test('invalid or overflowing prompts are refused before any source preparation or inference', async () => {
  const f = await fixture()
  try {
    const request = await f.request()
    expect(() =>
      f.service.create({ ...request, prompts: { positivePoints: [], negativePoints: [] } }),
    ).toThrow(/box or a positive point/)
    expect(() =>
      f.service.create({
        ...request,
        prompts: {
          positivePoints: Array.from({ length: 7 }, () => [0.5, 0.5]),
          negativePoints: [],
        },
      }),
    ).toThrow(/six prompt slots/)
    expect(f.calls).toMatchObject({ decode: 0, run: 0, commits: 0 })
  } finally {
    await f.close()
  }
})

test('rapid same-photo cancellation serializes cleanup before the next proposal and preserves that new proposal', async () => {
  const f = await fixture()
  let releaseCleanup!: () => void
  let cleanupStarted!: () => void
  const cleanup = new Promise<void>((resolve) => {
    releaseCleanup = resolve
  })
  const started = new Promise<void>((resolve) => {
    cleanupStarted = resolve
  })
  try {
    const previous = await f.service.create(await f.request())
    let held = false
    f.options.beforeRuntimeClose = async () => {
      if (held) return
      held = true
      cleanupStarted()
      await cleanup
    }
    const cancelled = f.service.cancel(f.source.photo.id)
    await started
    const latest = f.service.create(await f.request())
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(f.calls.run).toBe(1)
    releaseCleanup()
    await cancelled
    const proposal = await latest
    expect(proposal.id).not.toBe(previous.id)
    expect(f.calls).toMatchObject({ decode: 2, run: 2, commits: 0 })
    const accepted = await f.service.accept({
      photoId: f.source.photo.id,
      expectedRevision: 4,
      proposalId: proposal.id,
    })
    expect(accepted.revision).toBe(5)
    expect(f.calls.commits).toBe(1)
  } finally {
    releaseCleanup()
    await f.close()
  }
})

test('removing a decoding photograph waits for its drained decoder even after another photo queues', async () => {
  const f = await fixture()
  let decodeStarted!: () => void
  let closeStarted!: () => void
  let releaseClose!: () => void
  const decoding = new Promise<void>((resolve) => {
    decodeStarted = resolve
  })
  const closing = new Promise<void>((resolve) => {
    closeStarted = resolve
  })
  const closeGate = new Promise<void>((resolve) => {
    releaseClose = resolve
  })
  f.options.beforeDecode = async (signal) => {
    if (f.calls.decode !== 1) return
    decodeStarted()
    await new Promise<void>((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(new Error('Selection cancelled.')), {
        once: true,
      }),
    )
  }
  let held = false
  f.options.beforeDecoderClose = async () => {
    if (held) return
    held = true
    closeStarted()
    await closeGate
  }
  try {
    const first = f.service.create(await f.request())
    const firstRejected = expect(first).rejects.toThrow(/cancelled/)
    await decoding
    const otherPhotoId = 'b'.repeat(64)
    const otherContext = await f.service.context(otherPhotoId, 4)
    const queued = f.service.create({
      ...(await f.request()),
      photoId: otherPhotoId,
      gridIdentity: otherContext.gridIdentity,
    })
    await closing
    let trashBarrierReleased = false
    const removal = f.service.beginRemoval(f.source.photo.id).then(() => {
      trashBarrierReleased = true
    })
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(trashBarrierReleased).toBe(false)
    expect(f.calls.run).toBe(0)
    await expect(f.service.context(f.source.photo.id, 4)).rejects.toThrow(/being removed/)
    releaseClose()
    await firstRejected
    await removal
    expect(trashBarrierReleased).toBe(true)
    expect((await queued).photoId).toBe(otherPhotoId)
    expect(f.calls).toMatchObject({ decode: 2, run: 1, commits: 0 })
    f.service.endRemoval(f.source.photo.id)
  } finally {
    releaseClose()
    await f.close()
  }
})

test('acceptance finishes worker cleanup before a new request at the committed revision can infer', async () => {
  const f = await fixture()
  let releaseCleanup!: () => void
  let cleanupStarted!: () => void
  const cleanup = new Promise<void>((resolve) => {
    releaseCleanup = resolve
  })
  const started = new Promise<void>((resolve) => {
    cleanupStarted = resolve
  })
  try {
    const previous = await f.service.create(await f.request())
    let held = false
    f.options.beforeRuntimeClose = async () => {
      if (held) return
      held = true
      cleanupStarted()
      await cleanup
    }
    const acceptance = f.service.accept({
      photoId: f.source.photo.id,
      expectedRevision: 4,
      proposalId: previous.id,
    })
    await started
    expect(f.state().revision).toBe(5)
    expect(f.source.processing.revision).toBe(5)
    const latest = f.service.create(await f.request())
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(f.calls.run).toBe(1)
    releaseCleanup()
    await acceptance
    const proposal = await latest
    expect(proposal.revision).toBe(5)
    expect(proposal.id).not.toBe(previous.id)
    expect(f.calls).toMatchObject({ run: 2, commits: 1 })
  } finally {
    releaseCleanup()
    await f.close()
  }
})

test('catalog 23 / settings 13 migration preserves every brush-history branch, head, timestamp and immutable stroke', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE edits (id TEXT PRIMARY KEY, data TEXT NOT NULL); PRAGMA user_version=23')
    const store = new MaskContentStore(db),
      photoId = 'a'.repeat(64),
      maskId = randomUUID()
    store.initialize()
    const first = prepareMaskMutation([], {
      operations: [
        { kind: 'create', id: maskId, name: 'Existing manual object' },
        {
          kind: 'stroke',
          strokeTarget: 'primary',
          id: maskId,
          stroke: { mode: 'add', radius: 0.1, feather: 0.6, points: [{ x: 0.2, y: 0.3 }] },
        },
      ],
    })
    const second = prepareMaskMutation(first.stack, {
      operations: [
        {
          kind: 'stroke',
          strokeTarget: 'primary',
          id: maskId,
          stroke: { mode: 'subtract', radius: 0.03, feather: 0.4, points: [{ x: 0.4, y: 0.5 }] },
        },
        { kind: 'update', id: maskId, light: { exposureEv: 0.7, blacks: -3 } },
      ],
    })
    catalogTransaction(db, () =>
      store.publish(photoId, second.stack, [...first.chunks, ...second.chunks]),
    )
    const settings = [
      initialSettings(),
      { ...initialSettings(), maskStack: first.stack },
      { ...initialSettings(), maskStack: second.stack },
    ]
    const expected = {
      photoId,
      revision: 9,
      cursor: 1,
      canUndo: true,
      canRedo: true,
      settings: settings[1],
      snapshots: settings.map((value, index) => ({
        settings: value,
        createdAt: `2026-11-0${index + 1}T12:00:00Z`,
      })),
    }
    const legacy = JSON.parse(JSON.stringify(expected))
    for (const value of [
      legacy.settings,
      ...legacy.snapshots.map((snapshot: { settings: unknown }) => snapshot.settings),
    ]) {
      value.version = 13
      delete value.upscaling
      for (const mask of value.maskStack) {
        delete mask.edge
        delete mask.color
        delete mask.texture
        delete mask.operands
        delete mask.resultHead
      }
    }
    expect(supportsEditingSettings(legacy.settings, 23)).toBe(true)
    db.prepare('INSERT INTO edits VALUES (?, ?)').run(photoId, JSON.stringify(legacy))
    const immutableBefore = db.prepare('SELECT * FROM mask_content ORDER BY hash').all()
    catalogTransaction(db, () => migrateEditingHistory(db))
    const actual = JSON.parse((db.prepare('SELECT data FROM edits').get() as { data: string }).data)
    expect(actual).toEqual(expected)
    expect(supportsEditingSettings(actual.settings, CATALOG_VERSION)).toBe(true)
    expect(db.prepare('SELECT * FROM mask_content ORDER BY hash').all()).toEqual(immutableBefore)
    expect(store.content(photoId, first.stack)).toEqual(first.chunks)
    expect(store.content(photoId, second.stack)).toHaveLength(2)
  } finally {
    db.close()
  }
})

test('a generated base disguised as settings 13 is refused and rolls back all earlier migration writes', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE edits (id TEXT PRIMARY KEY, data TEXT NOT NULL); PRAGMA user_version=23')
    const good = { ...initialSettings(), version: 13 }
    Reflect.deleteProperty(good, 'upscaling')
    const bad = {
      ...good,
      maskStack: [
        {
          id: randomUUID(),
          name: 'Unsupported future base',
          enabled: true,
          inverted: false,
          head: null,
          light: { ...neutralMaskLight },
          base: { version: 1, hash: 'c'.repeat(64), width: 16, height: 16 },
        },
      ],
    }
    expect(supportsEditingSettings(bad, 23)).toBe(false)
    for (const [id, settings] of [
      ['a', good],
      ['b', bad],
    ] as const)
      db.prepare('INSERT INTO edits VALUES (?, ?)').run(
        id.repeat(64),
        JSON.stringify({
          photoId: id.repeat(64),
          settings,
          snapshots: [{ settings, createdAt: '2026-11-01T00:00:00Z' }],
          revision: 3,
          cursor: 0,
        }),
      )
    const before = db.prepare('SELECT * FROM edits ORDER BY id').all()
    expect(() => catalogTransaction(db, () => migrateEditingHistory(db))).toThrow(/unsupported/)
    expect(db.prepare('SELECT * FROM edits ORDER BY id').all()).toEqual(before)
    expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 23 })
  } finally {
    db.close()
  }
})

for (const selection of selectionModes) {
  test(`${selection ?? 'guided object'} admission charges exact sequential buffers and retains model/host allowances`, () => {
    const width = 5496,
      height = 3672,
      pixels = width * height,
      mib = 1024 ** 2,
      admission = cropAdmission(),
      plan = objectSelectionMemoryPlan(width, height, admission, selection)
    expect(plan.phases.preprocessing).toBe(
      pixels * 4 + 1024 * height * 16 + 2 * 3 * 1024 * 1024 * 4 + 16,
    )
    const guideEdge = selection === 'background' ? 1024 : 128
    expect(plan.phases.reconstruction).toBe(
      selection
        ? pixels * 6 + guideEdge * guideEdge * (16 + 3 * 64 + 2 * 16) + 32
        : Math.ceil(pixels / 4) * 8 + 256 * 256 * 4 + 16,
    )
    expect(plan.phases.modelAllowance).toBe((selection ? 1024 : 512) * mib)
    expect(plan.additionalVram).toBe(
      Math.max(
        pixels * 12,
        plan.phases.modelAllowance + plan.phases.preprocessing,
        plan.phases.modelAllowance + plan.phases.reconstruction,
      ),
    )
    expect(plan.additionalRam).toBe(pixels * 24 + (selection ? 2 : 1) * 1024 ** 3)
    expect(plan.vramBytes).toBe(admission.reservation.vramBytes + plan.additionalVram)
  })

  test(`${selection ?? 'guided object'} admission accepts exact budgets and refuses one-byte RAM/GPU overflow and unsupported dimensions`, () => {
    const initial = cropAdmission(),
      plan = objectSelectionMemoryPlan(256, 256, initial, selection)
    const exact = {
      ...initial,
      policy: {
        ...initial.policy,
        ram: { ...initial.policy.ram, effectiveBytes: plan.ramBytes },
        vram: { ...initial.policy.vram, effectiveBytes: plan.vramBytes },
      },
    }
    expect(objectSelectionMemoryPlan(256, 256, exact, selection).accepted).toBe(true)
    for (const resource of ['ram', 'vram'] as const)
      expect(
        objectSelectionMemoryPlan(
          256,
          256,
          {
            ...exact,
            policy: {
              ...exact.policy,
              [resource]: {
                ...exact.policy[resource],
                effectiveBytes: exact.policy[resource].effectiveBytes - 1,
              },
            },
          },
          selection,
        ).accepted,
      ).toBe(false)
    for (const [width, height] of [
      [8193, 1],
      [8192, 3907],
    ])
      expect(() => objectSelectionMemoryPlan(width, height, initial, selection)).toThrow(
        /resource dimensions/,
      )
  })
}

for (const selection of ['sky', 'background'] as const) {
  test(`${selection} refuses a memory budget before decoding/inference and preserves accepted settings`, async () => {
    for (const resource of ['ram', 'vram'] as const) {
      const f = await fixture()
      try {
        const id = randomUUID()
        f.setMask({
          id,
          name: 'Existing correction',
          enabled: true,
          inverted: true,
          head: null,
          light: { ...neutralMaskLight, exposureEv: 0.4 },
          color: { ...neutralMaskColor },
          texture: 12,
          edge: { featherPx: 0, shiftPx: 0 },
          strokes: [],
        })
        const before = structuredClone(f.state())
        const admission = cropAdmission()
        const plan = objectSelectionMemoryPlan(16, 16, admission, selection)
        f.options.admission = {
          ...admission,
          policy: {
            ...admission.policy,
            [resource]: {
              ...admission.policy[resource],
              effectiveBytes: (resource === 'ram' ? plan.ramBytes : plan.vramBytes) - 1,
            },
          },
        }
        await expect(f.service.create(await f.request(automaticMode(selection)))).rejects.toThrow(
          /image-memory budget/,
        )
        expect(f.calls).toMatchObject({ decode: 0, run: 0, commits: 0 })
        expect(f.state()).toEqual(before)
        f.options.admission = undefined
        const proposal = await f.service.create(await f.request(automaticMode(selection)))
        expect(proposal.photoId).toBe(f.source.photo.id)
        expect(f.state()).toEqual(before)
      } finally {
        await f.close()
      }
    }
  })

  test(`${selection} refuses oversized generated coverage before publication and can retry`, async () => {
    const f = await fixture()
    try {
      f.setMask({
        id: randomUUID(),
        name: 'Existing mask',
        enabled: true,
        inverted: false,
        head: null,
        light: { ...neutralMaskLight, exposureEv: -0.5 },
        color: { ...neutralMaskColor },
        edge: { featherPx: 0, shiftPx: 0 },
        strokes: [],
        base: generatedMask(16, 16, () => 64),
      })
      const before = structuredClone(f.state())
      f.options.oversizedResult = true
      await expect(f.service.create(await f.request(automaticMode(selection)))).rejects.toThrow(
        /hash or encoding mismatch|oversized generated mask PNG/,
      )
      expect(f.calls).toMatchObject({ decode: 1, run: 1, commits: 0 })
      expect(f.state()).toEqual(before)
      await expect(readFile(f.outputs[0])).rejects.toMatchObject({ code: 'ENOENT' })
      f.options.oversizedResult = undefined
      const proposal = await f.service.create(await f.request(automaticMode(selection)))
      expect(proposal.mask.base?.hash).toHaveLength(64)
      expect(f.state()).toEqual(before)
    } finally {
      await f.close()
    }
  })

  test(`${selection} refuses unsupported source dimensions before canonical preparation`, async () => {
    for (const [width, height] of [
      [8193, 1],
      [8192, 3907],
    ]) {
      const f = await fixture()
      try {
        const request = await f.request(automaticMode(selection))
        const before = structuredClone(f.state())
        f.geometry(identityMaskGeometry(width, height))
        await expect(f.service.create(request)).rejects.toThrow(
          /32 megapixels and 8192 pixels per side/,
        )
        expect(f.calls).toMatchObject({ decode: 0, run: 0, commits: 0 })
        expect(f.state()).toEqual(before)
      } finally {
        await f.close()
      }
    }
  })
}

test('an unseparated background failure preserves prior masks and admits a fresh GPU proposal', async () => {
  const f = await fixture()
  try {
    f.setMask({
      id: randomUUID(),
      name: 'Existing subject',
      enabled: true,
      inverted: false,
      head: null,
      light: { ...neutralMaskLight, exposureEv: 0.4 },
      color: { ...neutralMaskColor },
      edge: { featherPx: 0, shiftPx: 0 },
      strokes: [],
    })
    const before = structuredClone(f.state())
    f.options.beforeRun = async () => {
      throw new Error(
        'A foreground subject and background could not be separated. Existing masks are unchanged. Use Select object or Paint/Erase.',
      )
    }
    await expect(f.service.create(await f.request(automaticMode('background')))).rejects.toThrow(
      /could not be separated/,
    )
    expect(f.state()).toEqual(before)
    expect(f.calls.commits).toBe(0)
    await expect(readFile(f.outputs[0])).rejects.toMatchObject({ code: 'ENOENT' })
    f.options.beforeRun = undefined
    const proposal = await f.service.create(await f.request(automaticMode('background')))
    expect(proposal.photoId).toBe(f.source.photo.id)
    expect(f.state()).toEqual(before)
  } finally {
    await f.close()
  }
})

test('edge-aware AI refinement retires its model heap and revalidates revision after coverage preparation', async () => {
  const f = await fixture()
  try {
    const mask: ResolvedMask = {
      id: randomUUID(),
      name: 'Refined edge',
      enabled: true,
      inverted: false,
      head: null,
      color: { ...neutralMaskColor },
      light: { ...neutralMaskLight },
      edge: { featherPx: 4, shiftPx: -1 },
      base: generatedMask(16, 16, () => 0),
      strokes: [],
    }
    f.setMask(mask)
    f.options.beforeCoverage = async () => {
      expect(f.calls.runtimeClose).toBeGreaterThan(0)
      f.revision()
    }
    await expect(f.service.create(await f.request({ maskId: mask.id }))).rejects.toThrow(/changed/)
    expect(f.calls).toMatchObject({ coverage: 1, commits: 0 })
    expect(f.state().settings.maskStack[0]).toMatchObject({
      edge: mask.edge,
      base: { hash: mask.base!.hash },
    })
  } finally {
    await f.close()
  }
})

test('gradient and range refinement refuse before canonical decoding or object inference', async () => {
  for (const primary of [
    { gradient: { kind: 'linear' as const, start: { x: 0, y: 0 }, end: { x: 1, y: 1 } } },
    { range: defaultLuminanceMaskRange },
  ]) {
    const f = await fixture()
    try {
      const id = randomUUID()
      f.setMask({
        id,
        name: 'Linear gradient',
        enabled: true,
        inverted: false,
        head: null,
        light: { ...neutralMaskLight },
        color: { ...neutralMaskColor },
        edge: { featherPx: 0, shiftPx: 0 },
        strokes: [],
        ...primary,
      })
      await expect(f.service.create(await f.request({ maskId: id }))).rejects.toThrow(
        'cannot refine a',
      )
      expect(f.calls).toMatchObject({ decode: 0, run: 0, commits: 0, coverage: 0 })
    } finally {
      await f.close()
    }
  }
})

for (const selection of selectionModes) {
  for (const operator of ['add', 'subtract', 'intersect'] as const) {
    test(`${selection ?? 'guided object'} ${operator}: a component proposal freezes its destination, previews the destination tree and preserves root controls`, async () => {
      const f = await fixture()
      try {
        const rootId = randomUUID(),
          componentId = randomUUID()
        const mask: ResolvedMask = {
          id: rootId,
          name: 'Water',
          enabled: true,
          inverted: false,
          head: null,
          edge: { featherPx: 0, shiftPx: 0 },
          gradient: {
            kind: 'radial',
            center: { x: 0.5, y: 0.5 },
            radiusX: 0.4,
            radiusY: 0.3,
            rotation: 0,
            feather: 50,
          },
          light: { ...neutralMaskLight, exposureEv: -1 },
          color: { ...neutralMaskColor },
          strokes: [],
          operands: [],
          resultHead: null,
        }
        f.setMask(mask)
        const request = await f.request({
          ...automaticMode(selection),
          target: {
            kind: 'new-component',
            maskId: rootId,
            componentId,
            name: 'Protected bird',
            operator,
          },
        })
        const pending = f.service.create(request)
        // Mutating the caller-owned object after dispatch cannot change acceptance.
        if (request.target?.kind === 'new-component')
          request.target.operator = operator === 'add' ? 'subtract' : 'add'
        const proposal = await pending
        expect(f.selections).toEqual([selection])
        expect(proposal.mask.id).toBe(rootId)
        expect(proposal.mask.gradient).toEqual(mask.gradient)
        expect(proposal.mask.light).toEqual(mask.light)
        expect(proposal.mask.base).toBeUndefined()
        expect(proposal.mask.operands?.[0]).toMatchObject({
          id: componentId,
          operator,
          name: 'Protected bird',
        })
        expect(proposal.mask.operands?.[0].base?.hash).toHaveLength(64)
        expect(f.calls.commits).toBe(0)
        const accepted = await f.service.accept({
          photoId: request.photoId,
          expectedRevision: 4,
          proposalId: proposal.id,
        })
        expect(accepted.settings.maskStack).toHaveLength(1)
        expect(accepted.settings.maskStack[0].operands?.[0].operator).toBe(operator)
        expect(accepted.settings.maskStack[0].light).toEqual(mask.light)
        expect(f.calls.commits).toBe(1)
      } finally {
        await f.close()
      }
    })
  }
}

test('component selection refuses missing destinations and conflicting target forms before inference', async () => {
  const f = await fixture()
  try {
    const request = await f.request({
      target: { kind: 'replace-component', maskId: randomUUID(), componentId: randomUUID() },
    })
    await expect(f.service.create(request)).rejects.toThrow(/unavailable/)
    expect(f.calls.decode).toBe(0)
    expect(f.calls.run).toBe(0)
    expect(() => f.service.create({ ...request, maskId: randomUUID() })).toThrow(/one explicit/)
  } finally {
    await f.close()
  }
})

for (const selection of selectionModes) {
  test(`${selection ?? 'guided object'}: nested object replacement retains both correction chains, grouping and destination adjustments`, async () => {
    const f = await fixture()
    try {
      const rootId = randomUUID(),
        childId = randomUUID()
      const stroke = {
        mode: 'subtract' as const,
        radius: 0.1,
        feather: 0,
        points: [{ x: 0.3, y: 0.3 }],
      }
      const mask: ResolvedMask = {
        id: rootId,
        name: 'Destination',
        enabled: true,
        inverted: false,
        head: null,
        light: { ...neutralMaskLight, exposureEv: -1 },
        color: { ...neutralMaskColor },
        edge: { featherPx: 0, shiftPx: 0 },
        strokes: [],
        operands: [
          {
            id: childId,
            name: 'Refined protection',
            enabled: true,
            inverted: true,
            head: 'b'.repeat(64),
            resultHead: 'c'.repeat(64),
            operator: 'subtract',
            edge: { featherPx: 0, shiftPx: 0 },
            base: generatedMask(16, 16, () => 0),
            strokes: [stroke],
            resultStrokes: [stroke],
            operands: [],
          },
        ],
      }
      f.setMask(mask)
      const request = await f.request({
        ...automaticMode(selection),
        target: { kind: 'replace-component', maskId: rootId, componentId: childId },
      })
      const proposal = await f.service.create(request)
      expect(f.selections).toEqual([selection])
      const part = proposal.mask.operands![0]
      expect(part.base?.hash).not.toBe(mask.operands![0].base?.hash)
      expect(part).toMatchObject({
        id: childId,
        operator: 'subtract',
        inverted: true,
        head: 'b'.repeat(64),
        resultHead: 'c'.repeat(64),
        strokes: [stroke],
        resultStrokes: [stroke],
      })
      expect(proposal.mask.light).toEqual(mask.light)
      const accepted = await f.service.accept({
        photoId: request.photoId,
        expectedRevision: 4,
        proposalId: proposal.id,
      })
      expect(accepted.settings.maskStack[0].operands![0]).toMatchObject({
        id: childId,
        head: 'b'.repeat(64),
        resultHead: 'c'.repeat(64),
        base: { hash: part.base!.hash },
      })
      expect(f.calls.commits).toBe(1)
    } finally {
      await f.close()
    }
  })
}

for (const selection of selectionModes) {
  test(`${selection ?? 'guided object'}: explicit object starting-source replacement remains a proposal until acceptance and preserves corrections`, async () => {
    for (const primaryKind of ['gradient', 'range']) {
      const f = await fixture()
      try {
        const id = randomUUID()
        const gradient = {
          kind: 'linear' as const,
          start: { x: 0.2, y: 0.3 },
          end: { x: 0.8, y: 0.7 },
        }
        const stroke = {
          mode: 'add' as const,
          radius: 0.1,
          feather: 0,
          points: [{ x: 0.3, y: 0.3 }],
        }
        const mask: ResolvedMask = {
          id,
          name: 'Starting gradient',
          enabled: true,
          inverted: true,
          head: 'b'.repeat(64),
          resultHead: 'c'.repeat(64),
          ...(primaryKind === 'gradient' ? { gradient } : { range: defaultLuminanceMaskRange }),
          light: { ...neutralMaskLight, exposureEv: -1 },
          color: { ...neutralMaskColor },
          edge: { featherPx: 0, shiftPx: 0 },
          strokes: [stroke],
          resultStrokes: [stroke],
          operands: [],
        }
        f.setMask(mask)
        const request = await f.request({
          ...automaticMode(selection),
          target: { kind: 'replace-component', maskId: id, replacePrimary: true },
        })
        const proposal = await f.service.create(request)
        expect(f.selections).toEqual([selection])
        expect(f.state().settings.maskStack[0][primaryKind as 'gradient' | 'range']).toEqual(
          primaryKind === 'gradient' ? gradient : defaultLuminanceMaskRange,
        )
        expect(proposal.mask.gradient).toBeUndefined()
        expect(proposal.mask.range).toBeUndefined()
        expect(proposal.mask).toMatchObject({
          head: mask.head,
          resultHead: mask.resultHead,
          light: mask.light,
          inverted: true,
          strokes: [stroke],
          resultStrokes: [stroke],
        })
        const accepted = await f.service.accept({
          photoId: request.photoId,
          expectedRevision: 4,
          proposalId: proposal.id,
        })
        expect(accepted.settings.maskStack[0].gradient).toBeUndefined()
        expect(accepted.settings.maskStack[0].range).toBeUndefined()
        expect(accepted.settings.maskStack[0].base?.hash).toBe(proposal.mask.base?.hash)
        expect(accepted.settings.maskStack[0].head).toBe(mask.head)
        expect(f.calls.commits).toBe(1)
      } finally {
        await f.close()
      }
    }
  })
}
