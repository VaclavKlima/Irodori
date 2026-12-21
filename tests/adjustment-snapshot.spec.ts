import { expect, test } from '@playwright/test'
import { confirmedAdjustments } from '../src/renderer/src/preview/confirmed-adjustments'
import {
  confirmedMasks,
  preparedPreviewMasks,
  snapshotPreviewAdjustments,
  snapshotPreviewEditState,
} from '../src/renderer/src/preview/preview-adjustments'
import { neutralAdjustments, snapshotAdjustments } from '../src/shared/adjustments'
import { initialSettings, type EditState } from '../src/shared/edits'
import { neutralColorMixer } from '../src/shared/color-mixer'
import { neutralColorGrading } from '../src/shared/color-grading'
import { identityMaskGeometry } from '../src/shared/mask-geometry'
import { defaultLuminanceMaskRange } from '../src/shared/mask-ranges'
import {
  maskBaseReference,
  neutralMaskColor,
  neutralMaskEdge,
  neutralMaskLight,
} from '../src/shared/masks'
import { generatedMask } from './helpers/generated-mask'

test('processing snapshots retain the complete color graph while excluding history and geometry', () => {
  const settings = {
    ...initialSettings(),
    exposureEv: 1.25,
    contrast: -30,
    colorMixer: structuredClone(neutralColorMixer),
    colorGrading: structuredClone(neutralColorGrading),
  }
  Object.assign(settings.colorMixer.ranges.blue, { hue: 30, saturation: -10, luminance: 15 })
  Object.assign(settings.colorGrading.tones.shadows, { hue: 230.5, saturation: 17 })
  const captured = snapshotAdjustments(settings)
  expect(captured).toMatchObject({
    exposureEv: 1.25,
    contrast: -30,
    colorMixer: settings.colorMixer,
    colorGrading: settings.colorGrading,
  })
  expect(captured).not.toHaveProperty('version')
  expect(captured).not.toHaveProperty('processing')
  expect(captured).not.toHaveProperty('lens')
  expect(captured).not.toHaveProperty('crop')
  Object.assign(settings.colorMixer.ranges.blue, { hue: 60 })
  Object.assign(settings.colorGrading.tones.shadows, { hue: 120 })
  expect(captured.colorMixer!.ranges.blue.hue).toBe(30)
  expect(captured.colorGrading!.tones.shadows.hue).toBe(230.5)
})

test('zero-valued drafts and complete color-group replacement remain independent of base and caller mutation', () => {
  const base = {
      ...neutralAdjustments,
      exposureEv: 1,
      saturation: 50,
      whiteBalance: { mode: 'custom' as const, kelvin: 6400, tint: 7 },
      colorMixer: structuredClone(neutralColorMixer),
      colorGrading: structuredClone(neutralColorGrading),
    },
    patch = {
      exposureEv: 0,
      saturation: 0,
      colorMixer: structuredClone(neutralColorMixer),
      colorGrading: structuredClone(neutralColorGrading),
    }
  Object.assign(base.colorMixer.ranges.red, { hue: -10 })
  Object.assign(patch.colorGrading.tones.highlights, { hue: 32, saturation: 15 })
  const captured = snapshotAdjustments(base, patch)
  expect(captured.exposureEv).toBe(0)
  expect(captured.saturation).toBe(0)
  expect(captured.colorMixer).toEqual(neutralColorMixer)
  base.whiteBalance.kelvin = 8000
  Object.assign(patch.colorGrading.tones.highlights, { hue: 100 })
  expect(captured.whiteBalance).toEqual({ mode: 'custom', kelvin: 6400, tint: 7 })
  expect(captured.colorGrading!.tones.highlights.hue).toBe(32)
})

test('legacy and neutral snapshots keep the preceding parameter shape and undefined draft fields use the base', () => {
  expect(snapshotAdjustments(neutralAdjustments)).toEqual(neutralAdjustments)
  expect(JSON.stringify(snapshotAdjustments(neutralAdjustments))).toBe(
    JSON.stringify(neutralAdjustments),
  )
  const base = { ...neutralAdjustments, contrast: 12 }
  expect(snapshotAdjustments(base, { contrast: undefined, colorMixer: undefined })).toEqual(base)
  expect(snapshotAdjustments(initialSettings())).toMatchObject({
    colorMixer: neutralColorMixer,
    colorGrading: neutralColorGrading,
  })
})

function maskedEdits(): EditState {
  const base = generatedMask(8, 6, (x) => x * 25)
  const head = 'a'.repeat(64)
  return {
    photoId: 'photo',
    revision: 2,
    canUndo: true,
    canRedo: false,
    settings: {
      ...initialSettings(),
      maskStack: [
        {
          id: crypto.randomUUID(),
          name: 'Masked',
          enabled: true,
          inverted: false,
          head,
          base: maskBaseReference(base),
          edge: { ...neutralMaskEdge },
          light: { ...neutralMaskLight, exposureEv: 1 },
          color: { ...neutralMaskColor },
          texture: 0,
        },
      ],
    },
    maskBases: [base],
    maskContent: [
      {
        hash: head,
        parent: null,
        stroke: { mode: 'add', radius: 0.1, feather: 0.5, points: [{ x: 0.3, y: 0.5 }] },
      },
    ],
  }
}

test('only immutable accepted inputs share resolution between controls and confirmation', () => {
  const source = maskedEdits()
  const state = snapshotPreviewEditState(source)
  const masks = confirmedMasks(state)
  const grid = { photoId: state.photoId, maskGeometry: identityMaskGeometry(8, 6) }
  expect(confirmedAdjustments(state, state.photoId, grid)!.localMasks).toBe(masks)
  const draft = { ...state, settings: { ...state.settings, exposureEv: 1.5 } }
  expect(confirmedMasks(draft)).toBe(masks)
  expect(Object.isFrozen(masks[0].strokes[0].points[0])).toBe(true)
  expect(Object.isFrozen(masks[0].base)).toBe(true)
  source.settings.maskStack[0].light.exposureEv = -1
  source.maskContent![0].stroke.points[0].x = 0.7
  expect(masks[0].light.exposureEv).toBe(1)
  expect(masks[0].strokes[0].points[0].x).toBe(0.3)
  const edited = snapshotPreviewEditState({ ...state, maskContent: source.maskContent })
  expect(confirmedMasks(edited)[0].strokes[0].points[0].x).toBe(0.7)
  const mutable = confirmedMasks(source)
  mutable[0].light.exposureEv = 0
  expect(confirmedMasks(source)[0].light.exposureEv).toBe(-1)
  source.maskBases![0].pngBase64 = 'invalid'
  const replaced = snapshotPreviewEditState({ ...state, maskBases: source.maskBases })
  expect(() => confirmedMasks(replaced)).toThrow('Invalid or oversized generated mask PNG')
  expect(() => confirmedMasks(source)).toThrow('Invalid or oversized generated mask PNG')
})

test('renderer snapshots isolate mutable inputs without changing shared snapshot ownership', () => {
  const source = maskedEdits()
  const localMasks = confirmedMasks(source)
  const maskGeometry = { ...identityMaskGeometry(8, 6) }
  const input = { ...source.settings, localMasks, maskGeometry }
  const preview = snapshotPreviewAdjustments(input)
  const ordinary = snapshotAdjustments(preview)
  expect(preview).toEqual(snapshotAdjustments(input))
  expect(preview.localMasks).not.toBe(localMasks)
  expect(ordinary.localMasks).not.toBe(preview.localMasks)
  ordinary.localMasks![0].base!.pngBase64 = 'changed'
  localMasks[0].strokes[0].points[0].x = 0.1
  maskGeometry.canonicalWidth = 12
  Object.assign(input.colorMixer.ranges.blue, { hue: 10 })
  expect(preview.localMasks![0].base).toEqual(source.maskBases![0])
  expect(preview.localMasks![0].strokes[0].points[0].x).toBe(0.3)
  expect(preview.maskGeometry!.canonicalWidth).toBe(8)
  expect(preview.colorMixer!.ranges.blue.hue).toBe(0)
  expect(snapshotPreviewAdjustments(input).localMasks![0].strokes[0].points[0].x).toBe(0.1)
})

test('edge and range planes bind to matching compound nodes and never leak into a later draft', () => {
  const [mask] = confirmedMasks(snapshotPreviewEditState(maskedEdits()))
  const child = {
    id: crypto.randomUUID(),
    name: 'Range',
    enabled: false,
    inverted: false,
    operator: 'subtract' as const,
    head: null,
    edge: neutralMaskEdge,
    strokes: [],
    range: defaultLuminanceMaskRange,
  }
  const root = { ...mask, edge: { ...mask.edge, featherPx: 3 }, operands: [child] }
  const edge = { ...generatedMask(8, 6, () => 30), key: 'b'.repeat(64) }
  const range = { ...generatedMask(8, 6, () => 70), key: 'c'.repeat(64) }
  const prepared = preparedPreviewMasks([root], {
    coverages: { [root.id]: edge },
    rangeBases: { [child.id]: range },
  })!
  expect(prepared[0].preparedCoverage).toEqual(edge)
  expect(prepared[0].operands![0].preparedRangeBase).toEqual(range)
  expect(Object.isFrozen(prepared[0].operands![0].preparedRangeBase)).toBe(true)
  const pending = preparedPreviewMasks(prepared, null)!
  expect(pending[0].preparedCoverage).toBeUndefined()
  expect(pending[0].operands![0].preparedRangeBase).toBeUndefined()
  expect(prepared[0].preparedCoverage).toEqual(edge)
  expect(preparedPreviewMasks(pending, null)).toBe(pending)
})
