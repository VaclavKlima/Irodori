import { expect, test } from '@playwright/test'
import { HdrPresenter } from '../src/renderer/src/preview/hdr-presenter'
import { HdrEditQueue } from '../src/renderer/src/preview/hdr-edit-queue'
import { HdrGestureHandoff } from '../src/renderer/src/preview/hdr-gesture-handoff'
import {
  snapshotPreviewAdjustments,
  withPreviewValues,
} from '../src/renderer/src/preview/preview-adjustments'
import { PreviewMaskPlans, maskValueWrites } from '../src/renderer/src/preview/preview-mask-plan'
import { packLocalMasks } from '../src/shared/masks-gpu'
import { rasterDraftPlan } from '../src/renderer/src/preview/raster-texture-draft'
import { neutralAdjustments, type AdjustmentParameters } from '../src/shared/adjustments'
import { SDR_TARGET } from '../src/shared/hdr'
import { identityMaskGeometry } from '../src/shared/mask-geometry'
import { generatedMask } from './helpers/generated-mask'
import { feedbackMetrics, feedbackTimeline, matchesPaint } from './photo-feedback.helpers'
import { hdrCadence } from './hdr-paint.helpers'
import { fitPaint } from './fit-paint.helpers'
import { validateLinearRgba, validateRasterPixels } from '../src/shared/preview-frame'
import {
  mergeMaskColor,
  neutralMaskLight,
  neutralMaskColor,
  type ResolvedMask,
} from '../src/shared/masks'

const image = { width: 8, height: 6 }

test('only the unchanged presentation from before selection is held, not either new C', () => {
  const { classify, same } = fitPaint()
  const a = {
    element: {},
    source: 'A',
    revision: '2',
    generation: '7',
    serial: '1',
    geometry: '100x75',
  }
  const b = { ...a, source: 'B', serial: '4' }
  const c = { ...a, source: 'C', serial: '2' }
  const score = (frame: typeof a) => classify([a], frame, 'B', '2', '7')
  expect([a, c, { ...c, serial: '3' }, b].map(score)).toEqual(['held', 'stale', 'stale', 'correct'])
  expect([a, b].map(score)).toEqual(['held', 'correct'])
  for (const change of [
    { element: {} },
    { serial: '3' },
    { generation: '8' },
    { geometry: '112x75' },
    { revision: '1' },
  ]) {
    expect(score({ ...a, ...change })).toBe('stale')
    expect(same(b, { ...b, ...change })).toBe(false)
  }
  expect(score({ ...b, revision: '1' })).toBe('stale')
})

test('rapid dwell charges only the prior visible state and confirms hits independently', () => {
  const { timeline } = fitPaint()
  const a = {
    element: {},
    source: 'A',
    revision: '2',
    generation: '7',
    serial: '1',
    geometry: '100x75',
    via: 'gpu',
    completed: true,
  }
  const b = { ...a, source: 'B', serial: '4' }
  const c = { ...a, source: 'C', serial: '2' }
  for (const late of [b, c]) {
    const dwell = timeline(1000, 100, [], 'B', '2', '7')
    for (const t of [1025, 1050, 1075]) expect(dwell.sample(t, [])).toBe(true)
    expect(dwell.sample(1105, [late])).toBe(false)
    expect.soft(dwell.result()).toMatchObject({
      blankMs: 100,
      heldMs: 0,
      staleMs: 0,
      correctMs: 0,
      missed: true,
    })
  }
  const dwell = timeline(0, 100, [a], 'B', '2', '7')
  dwell.sample(10, [a])
  dwell.sample(20, [c])
  dwell.sample(45, [])
  dwell.sample(60, [b])
  dwell.sample(80, [b])
  dwell.sample(105, [])
  expect(dwell.result()).toMatchObject({
    blankMs: 15,
    heldMs: 20,
    staleMs: 25,
    correctMs: 40,
    missed: false,
    first: 80,
  })
  const lateConfirmation = timeline(0, 100, [], 'B', '2', '7')
  lateConfirmation.sample(95, [b])
  lateConfirmation.sample(105, [b])
  expect(lateConfirmation.result()).toMatchObject({ blankMs: 95, correctMs: 5, missed: true })
})

test('fixed-duration HDR scores one live change per input, independent of late curves', () => {
  const { exposure, score } = hdrCadence()
  for (const hz of [60, 120]) {
    const values = Array.from({ length: hz }, (_, i) => exposure(i, hz))
    expect([values[0], values.at(-1), new Set(values).size]).toEqual([-3, 3, hz])
  }
  const issued = new Map([
    [6, { id: 1, at: 900 }],
    [7, { id: 1, at: 900 }],
    [8, { id: 2, at: 990 }],
  ])
  expect(
    score(
      new Map([
        [6, 20],
        [7, 42],
        [8, 15],
      ]),
      issued,
      1000,
    ),
  ).toEqual({
    live: [[1, 20]],
    drain: [[2, 15]],
  })
  expect(
    score(
      new Map([
        [7, 114],
        [8, 17],
      ]),
      issued,
      1000,
    ),
  ).toEqual({
    live: [],
    drain: [
      [1, 114],
      [2, 17],
    ],
  })
})

test('a fresh Photo request carrying the penultimate local or Depth recipe is not a match', () => {
  for (const control of ['Exposure', 'Saturation', 'Texture', 'focus', 'radius']) {
    const expected = { photoId: 'photo', control, revision: 7, target: 3, value: 30 }
    const paint = {
      url: 'asset',
      request: 'fresh',
      source: 'frame',
      stack: 'ordered',
      revision: 7,
      target: 3,
      serial: 16,
      at: 40,
    }
    const correct = { ...paint, ...expected }
    expect(matchesPaint(paint, correct, expected)).toBe(true)
    for (const change of [
      { value: 29 },
      { value: undefined },
      { source: 'old' },
      { request: 'old' },
      { revision: 6 },
      { control: 'other' },
      { stack: 'other' },
    ])
      expect(matchesPaint(paint, { ...correct, ...change }, expected)).toBe(false)
    expect(matchesPaint({ ...paint, target: 4 }, correct, expected)).toBe(false)
    expect(matchesPaint({ ...paint, serial: 0 }, correct, expected)).toBe(false)
  }
})

test('linear validation covers signed highlights, transparent RGB and the last coverage word', () => {
  const rgba = new Float32Array([NaN, -4, 17, -0, 0, 301, 1, 0.5, 1, Infinity]).subarray(1, 9)
  expect(() => validateLinearRgba(rgba, 'invalid')).not.toThrow()
  for (let i = 0; i < rgba.length; i++) {
    const original = rgba[i]
    for (const bad of [NaN, Infinity, -Infinity, ...(i % 4 === 3 ? [-0.01, 1.01] : [])]) {
      rgba[i] = bad
      expect(() => validateLinearRgba(rgba, 'invalid')).toThrow('invalid')
    }
    rgba[i] = original
  }
})

test('replacement uploads reject any nonfinite sample, including the end of a subview', () => {
  const backing = new Float32Array([NaN, -0, 1e-32, -3, 1, 1e22, 0, -0, 0, Infinity])
  const view = backing.subarray(1, 9)
  expect(() => validateRasterPixels(view)).not.toThrow()
  for (const sample of [NaN, Infinity, -Infinity]) {
    for (let i = 0; i < view.length; i++) {
      const prior = view[i]
      view[i] = sample
      expect(() => validateRasterPixels(view)).toThrow('Invalid working pixels')
      view[i] = prior
    }
  }
})

test('trusted photo timeline measures silence, new paints and the post-release final value separately', () => {
  const t = feedbackTimeline()
  t.press(10)
  t.input(12, 1)
  t.input(25, -1)
  t.release(40)
  expect(feedbackMetrics(t.finish())).toMatchObject({
    responses: 0,
    updatesPerSecond: 0,
    latencyMs: null,
    longestSilenceMs: 30,
  })
  t.paint(t.submitted('draft', -1), 2, 50)
  t.paint(t.submitted('normal', -1), 3, 200, true)
  expect(feedbackMetrics(t.finish())).toMatchObject({
    responses: 0,
    lastInputToPreviewMs: 25,
    lastInputToNormalMs: 175,
  })
  const live = feedbackTimeline()
  live.press(5)
  live.input(10, 25)
  live.paint(live.submitted('wrong', 24), 1, 15)
  live.paint(live.submitted('first', 25), 2, 20)
  live.paint(live.submitted('first', 25), 2, 21)
  live.paint(live.submitted('again', 25), 3, 22)
  live.input(25, 26)
  live.paint(live.submitted('last', 26), 4, 30)
  live.release(45)
  expect(feedbackMetrics(live.finish())).toMatchObject({
    responses: 2,
    updatesPerSecond: 50,
    longestSilenceMs: 15,
    lastInputToPreviewMs: 5,
  })
})

test('a late 26 cannot acknowledge the returning 26 after a coalesced reversal', () => {
  const trace = feedbackTimeline()
  trace.press(1)
  const first = trace.input(10, 26)
  trace.submitted('A', 26, first)
  trace.input(25, 27)
  const final = trace.input(44, 26)
  trace.paint(trace.submitted('A', 26), 1, 50)
  expect(trace.finish().inputs.map((sample) => sample.seen)).toEqual([50, undefined, undefined])
  trace.release(51)
  trace.paint(trace.submitted('A-redraw', 26, first), 2, 52)
  expect(trace.finish().firstFinal).toBe(0)
  trace.paint(trace.submitted('C', 26, final), 3, 70)
  trace.paint(trace.submitted('C-final', 26, final), 4, 80, true)
  expect(feedbackMetrics(trace.finish())).toMatchObject({
    inputs: 3,
    unmatched: 2,
    matchedIds: [1],
    responses: 1,
    latencyMs: { p50: 40 },
    lastInputToPreviewMs: 26,
    lastInputToNormalMs: 36,
  })
})

function navigation() {
  const queue = new HdrEditQueue<{ parameters: AdjustmentParameters }>()
  // Control only request capture here; actual GPU/source/history ownership is
  // exercised by masked-navigation-ui and masked-preview-confirmation-ui.
  const owner = Object.assign(Object.create(HdrPresenter.prototype), {
    queue,
    canvas: { dataset: {} },
    target: SDR_TARGET,
    frame: { identity: 'source' },
    device: {},
    context: {},
    ready: true,
    renderingGeneration: 0,
    previewPolicy: { presentationCache: false },
    mode: 'after',
    inputSerial: 0,
    epoch: 1,
    checkFirstSurfaceIdentity: () => {},
    checkCachedIdentity: () => {},
    invalidate: () => queue.invalidate(),
    run: () => Promise.resolve(),
  }) as { draw: HdrPresenter['draw'] }
  return (input: AdjustmentParameters, x: number) => {
    // The Node fixture has no browser. Supply a Retina scale only during
    // submission; the queued draw must own its extent after that point.
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.defineProperty(globalThis, 'window', {
      value: { devicePixelRatio: 2 },
      configurable: true,
    })
    try {
      owner.draw(image, { width: 4, height: 3 }, { fit: false, scale: 1, x, y: 0 }, input)
    } finally {
      if (previous) Object.defineProperty(globalThis, 'window', previous)
      else Reflect.deleteProperty(globalThis, 'window')
    }
    const request = queue.take()!
    expect(request.value).toMatchObject({ dpr: 2, width: 8, height: 6 })
    expect(queue.finish(request)).toBe(true)
    return request.value.parameters
  }
}

test('navigation reuses one detached parameter snapshot and actual input changes replace it', () => {
  const submit = navigation()
  const parameters: AdjustmentParameters = { ...neutralAdjustments, exposureEv: 0.5 }
  const first = submit(parameters, 0)
  expect(first).not.toBe(parameters)
  for (let x = 1; x < 8; x++) expect(submit(parameters, x)).toBe(first)
  parameters.exposureEv = 0.75
  const changed = submit(parameters, 9)
  expect(changed).not.toBe(first)
  expect(first.exposureEv).toBe(0.5)
  expect(changed.exposureEv).toBe(0.75)
  // New immutable objects can carry freshly prepared planes at unchanged edit
  // values. They must receive a new detached snapshot, even with the same key.
  const replacement = { ...parameters }
  const refreshed = submit(replacement, 10)
  expect(refreshed).not.toBe(changed)
  expect(refreshed).not.toBe(replacement)
  replacement.exposureEv = 1
  expect(refreshed.exposureEv).toBe(0.75)
})

function preparedMask() {
  const plane = { ...generatedMask(8, 6, () => 128), key: 'c'.repeat(64) }
  const mask: ResolvedMask = {
    id: crypto.randomUUID(),
    name: 'Prepared',
    enabled: true,
    inverted: true,
    head: null,
    strokes: [],
    edge: { featherPx: 3, shiftPx: 0 },
    light: { ...neutralMaskLight, exposureEv: 0.5 },
    color: neutralMaskColor,
    preparedCoverage: plane,
  }
  return { ...neutralAdjustments, localMasks: [mask], maskGeometry: identityMaskGeometry(8, 6) }
}

test('raster draft prefixes follow bottom-to-top enabled indices and reject oversized scratch', () => {
  const mask = preparedMask().localMasks[0]
  const roots = [
    { ...mask, texture: 12 },
    { ...mask, enabled: false, texture: 4 },
    mask,
    { ...mask, texture: -20 },
  ]
  const plan = rasterDraftPlan({ width: 2344, height: 2708 }, roots)!
  expect(plan.steps).toEqual([
    { index: 2, amount: -20 },
    { index: 0, amount: 12 },
  ])
  expect([...plan.layers.slice(0, 3)]).toEqual([2, 0, 1])
  expect(plan.bytes).toBe(586 * 677 * 24)
  for (const count of [1, 2, 3, 16]) {
    const stack = Array.from({ length: count }, () => ({
      ...mask,
      light: neutralMaskLight,
      texture: 40,
    }))
    const layout = rasterDraftPlan({ width: 6000, height: 4000 }, stack)!
    expect(layout.steps).toHaveLength(count)
    expect(layout.bytes).toBeLessThanOrEqual(32 * 1024 ** 2)
    expect(layout.width).toBe(6000 >> layout.level)
    expect(layout.height).toBe(4000 >> layout.level)
    expect(layout.level).toBe(count === 1 ? 2 : 3)
  }
  expect(rasterDraftPlan({ width: 8192, height: 8192 }, roots)).toBeUndefined()
  expect(rasterDraftPlan({ width: 2344, height: 2708 }, [mask])).toBeUndefined()
})

test('neutral activation, sign crossings and creative transitions repack only at layout boundaries', () => {
  for (const kind of ['neutral', 'crossing', 'creative', 'active']) {
    const root = preparedMask().localMasks[0]
    const base = snapshotPreviewAdjustments({
      ...neutralAdjustments,
      maskGeometry: identityMaskGeometry(8, 6),
      localMasks: Array.from({ length: 4 }, (_, i) => ({
        ...root,
        id: crypto.randomUUID(),
        light: i === 1 && kind === 'neutral' ? neutralMaskLight : root.light,
      })),
    })
    const roots = base.localMasks!
    const plans = new PreviewMaskPlans()
    const initial = plans.prepare(base, image)!
    const queues = [initial, initial]
    const buffers = queues.map((plan) => plan.packed.slice())
    let packs = 0,
      previous = initial
    for (let i = 1; i <= 96; i++) {
      const ev = kind === 'crossing' ? (48 - i) / 100 : i / 100
      const color =
        kind === 'creative' && i < 72
          ? mergeMaskColor(neutralMaskColor, { colorMixer: { ranges: { red: { saturation: i } } } })
          : neutralMaskColor
      const localMasks = withPreviewValues(roots, roots[1].id, {
        light: { ...neutralMaskLight, exposureEv: ev },
        color,
      })
      const input = { ...base, localMasks }
      const plan = plans.prepare(input, image)!
      if (previous.atlas !== plan.atlas) packs++
      previous = plan
      const fresh = packLocalMasks(input, image)
      expect(Buffer.from(plan.packed.buffer).equals(Buffer.from(fresh.buffer))).toBe(true)
      queues.forEach((last, q) => {
        if ((i + q) % (q + 2) === 0) return
        const writes = maskValueWrites(last, plan)
        if (!writes) buffers[q] = plan.packed.slice()
        else for (const { data, offset } of writes) buffers[q].set(data, offset)
        expect(Buffer.from(buffers[q].buffer).equals(Buffer.from(fresh.buffer))).toBe(true)
        queues[q] = plan
      })
    }
    expect(packs, kind).toBe(kind === 'active' ? 0 : kind === 'neutral' ? 1 : 2)
    expect(plans.prepare(base, image)!.packed).toEqual(initial.packed)
  }
})

test('warmed global drafts and navigation reuse detached coverage, packing and atlas validation', () => {
  const submit = navigation()
  const plans = new PreviewMaskPlans()
  const handoff = new HdrGestureHandoff()
  const input = snapshotPreviewAdjustments(preparedMask())
  const first = plans.prepare(submit(input, 0), image)!
  expect(first.atlas.bases).toHaveLength(1)
  const clone = globalThis.structuredClone
  const decode = globalThis.atob
  let pngScans = 0
  let coverageClones = 0
  globalThis.atob = (text) => {
    pngScans++
    return decode(text)
  }
  globalThis.structuredClone = (value, options) => {
    if (JSON.stringify(value)?.includes('pngBase64')) coverageClones++
    return clone(value, options)
  }
  try {
    for (let n = 1; n <= 16; n++) {
      const draft = snapshotPreviewAdjustments({ ...input, exposureEv: n / 10 })
      const request = submit(draft, n)
      expect(request.exposureEv).toBe(n / 10)
      expect(request.localMasks).toBe(input.localMasks)
      expect(request.maskGeometry).toBe(input.maskGeometry)
      expect(plans.prepare(request, { ...image })).toBe(first)
      handoff.update({
        gesturing: true,
        epoch: 1,
        commit: null,
        confirmed: { revision: 1, settings: input },
        context: 'frame',
        nativePresented: true,
      })
      handoff.published('frame', 1, request, true)
    }
  } finally {
    globalThis.structuredClone = clone
    globalThis.atob = decode
  }
  expect(pngScans).toBe(0)
  expect(coverageClones).toBe(0)
})

test('mutable callers and same-hash replacements cannot bypass PNG validation or reuse stale layers', () => {
  const submit = navigation()
  const plans = new PreviewMaskPlans()
  const input = preparedMask()
  Object.freeze(input.localMasks)
  const first = submit(input, 0)
  const plan = plans.prepare(first, image)!
  const mask = input.localMasks[0]
  const plane = mask.preparedCoverage!
  mask.preparedCoverage = { ...plane, pngBase64: 'invalid' }
  expect(first.localMasks![0].preparedCoverage).toEqual(plane)
  expect(() => plans.prepare(submit(input, 1), image)).toThrow(
    'Invalid or oversized generated mask PNG',
  )
  expect(() => plans.prepare(input, image)).toThrow('Invalid or oversized generated mask PNG')
  expect(plans.prepare(first, image)).toBe(plan)
  mask.preparedCoverage = { ...generatedMask(8, 6, () => 42), key: plane.key }
  const changed = plans.prepare(submit(input, 2), image)!
  expect(changed.atlas.key).not.toBe(plan.atlas.key)
  expect(changed.atlas.bases[0].pngBase64).toBe(mask.preparedCoverage.pngBase64)
  const equivalent = plans.prepare(structuredClone(input), image)!
  expect(equivalent).not.toBe(changed)
  expect(equivalent.atlas.key).toBe(changed.atlas.key)
})

test('96 local drafts share immutable coverage, update one root and preserve in-flight packets', () => {
  const plans = new PreviewMaskPlans()
  const input = snapshotPreviewAdjustments({
    ...preparedMask(),
    localMasks: Array.from({ length: 4 }, (_, i) => {
      const root = preparedMask().localMasks[0]
      return {
        ...root,
        preparedCoverage: { ...generatedMask(8, 6, () => 80 + i), key: String(i).repeat(64) },
      }
    }),
  })
  const roots = input.localMasks!
  const initial = plans.prepare(input, image)!
  let previous = initial
  const gpu = initial.packed.slice()
  const original = gpu.slice()
  const packets = []
  const atob = globalThis.atob
  let scans = 0
  globalThis.atob = (body) => {
    scans++
    return atob(body)
  }
  try {
    for (let i = 1; i <= 96; i++) {
      const localMasks = withPreviewValues(roots, roots[1].id, {
        light: { ...roots[1].light, exposureEv: i / 100 },
        color: { ...roots[1].color, saturation: i },
      })
      const plan = plans.prepare({ ...input, localMasks }, image)!
      expect(plan.atlas).toBe(initial.atlas)
      const writes = maskValueWrites(previous, plan)!
      expect(writes.reduce((n, w) => n + w.data.byteLength, 0)).toBeLessThanOrEqual(32)
      for (const { offset, data } of writes) gpu.set(data, offset)
      if (i === 1 || i === 96) packets.push({ plan, localMasks, submitted: gpu.slice() })
      previous = plan
    }
  } finally {
    globalThis.atob = atob
  }
  expect(scans).toBe(0)
  expect(initial.packed).toEqual(original)
  for (const { plan, localMasks, submitted } of packets) {
    expect(plan.packed).toEqual(submitted)
    expect(submitted).toEqual(packLocalMasks({ ...input, localMasks }, image))
  }
  for (const { offset, data } of maskValueWrites(previous, initial)!) gpu.set(data, offset)
  expect(gpu).toEqual(original)
  const neutral = withPreviewValues(roots, roots[1].id, { light: neutralMaskLight })
  expect(plans.prepare({ ...input, localMasks: neutral }, image)!.atlas).not.toBe(initial.atlas)
  expect(plans.prepare({ ...input, localMasks: [...roots].reverse() }, image)!.atlas).not.toBe(
    initial.atlas,
  )
  const edge = { ...roots[1], edge: { featherPx: 4, shiftPx: 0 }, preparedCoverage: undefined }
  expect(() => plans.prepare({ ...input, localMasks: [edge] }, image)).toThrow(
    /coverage is not ready/,
  )
})

test('point-mask preparation tracks local drafts, source geometry, output dimensions and disposal', () => {
  const plans = new PreviewMaskPlans()
  const input = snapshotPreviewAdjustments(preparedMask())
  const first = plans.prepare(input, image)!
  const mask = input.localMasks![0]
  const local = { ...mask, light: { ...mask.light, exposureEv: -1 } }
  const draft = plans.prepare({ ...input, localMasks: [local] }, image)!
  expect(draft.packed).not.toEqual(first.packed)
  expect(draft.atlas.key).toBe(first.atlas.key)
  const textureOnly = { ...mask, texture: 40, light: neutralMaskLight }
  expect(plans.prepare({ ...input, localMasks: [textureOnly] }, image)).toBeUndefined()
  expect(plans.prepare({ ...input, localMasks: [] }, image)).toBeUndefined()
  const current = plans.prepare(input, image)!
  expect(plans.prepare(input, { width: 4, height: 3 })).not.toBe(current)
  const replacement = { ...input, maskGeometry: identityMaskGeometry(9, 6) }
  expect(() => plans.prepare(replacement, image)).toThrow('immutable oriented source grid')
  const active = plans.prepare(input, image)!
  plans.clear()
  expect(plans.packedBytes).toBe(0)
  expect(plans.prepare(input, image)).not.toBe(active)
})
