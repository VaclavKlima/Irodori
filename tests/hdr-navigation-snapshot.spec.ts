import { expect, test } from '@playwright/test'
import { HdrPresenter } from '../src/renderer/src/preview/hdr-presenter'
import { HdrEditQueue } from '../src/renderer/src/preview/hdr-edit-queue'
import { HdrGestureHandoff } from '../src/renderer/src/preview/hdr-gesture-handoff'
import { snapshotPreviewAdjustments } from '../src/renderer/src/preview/preview-adjustments'
import { PreviewMaskPlans } from '../src/renderer/src/preview/preview-mask-plan'
import { neutralAdjustments, type AdjustmentParameters } from '../src/shared/adjustments'
import { SDR_TARGET } from '../src/shared/hdr'
import { identityMaskGeometry } from '../src/shared/mask-geometry'
import { generatedMask } from './helpers/generated-mask'
import { neutralMaskLight, neutralMaskColor, type ResolvedMask } from '../src/shared/masks'

const image = { width: 8, height: 6 }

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
    owner.draw(image, { width: 4, height: 3 }, { fit: false, scale: 1, x, y: 0 }, input)
    const request = queue.take()!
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
