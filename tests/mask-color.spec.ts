import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import reference from '../assets/tests/references/mask-color/reference.json' with { type: 'json' }
import { maskColorBalanceMatrices, maskColorWhite } from '../src/shared/mask-color'
import {
  hasLocalMasks,
  localMaskAllocationBytes,
  localMaskPixelData,
  MASK_DESCRIPTOR_VEC4S,
  packLocalMasks,
} from '../src/shared/masks-gpu'
import { maskEdgePixelIdentity } from '../src/shared/mask-edges'
import { identityMaskGeometry } from '../src/shared/mask-geometry'
import { mergeMaskColor, neutralMaskColor } from '../src/shared/masks'
import { neutralColorGrading } from '../src/shared/color-grading'
import { neutralColorMixer } from '../src/shared/color-mixer'
import { CREATIVE_COLOR_PARAMETER_BYTES } from '../src/shared/creative-color-gpu'
import { initialSettings, SETTINGS_VERSION } from '../src/shared/edits'
import {
  migrateEditingSettings,
  supportsEditingSettings,
} from '../src/main/catalog/editing-migration'
import { prepareMaskMutation } from '../src/main/mask-store'
import { maskColorReferenceMasks } from './helpers/mask-color'

test('settings 21 migrate without changing upscaling or prior masked color, and cannot smuggle new controls', () => {
  const id = crypto.randomUUID()
  const { stack } = prepareMaskMutation([], {
    operations: [
      { kind: 'create', id, name: 'Sky' },
      { kind: 'update', id, color: { tint: -14, saturation: 20 } },
    ],
  })
  const settings = initialSettings()
  const prior = {
    ...settings,
    version: 21,
    upscaling: { ...settings.upscaling, scale: 1.75 },
    maskStack: stack,
  }
  expect(supportsEditingSettings(prior, 33)).toBe(true)
  expect(migrateEditingSettings(prior)).toEqual({ ...prior, version: SETTINGS_VERSION })
  stack[0].color.vibrance = 12
  expect(supportsEditingSettings(prior, 33)).toBe(false)
  expect(supportsEditingSettings({ ...prior, version: SETTINGS_VERSION }, 34)).toBe(true)
})

test('mask creative controls retain powerless hues, bypass neutral packets and reuse unchanged coverage', () => {
  const [mask] = maskColorReferenceMasks('neutral')
  const parameters = { localMasks: [mask] },
    image = { width: 1, height: 1 }
  const initial = packLocalMasks(parameters, image)
  const coverage = maskEdgePixelIdentity(mask)
  mask.color = mergeMaskColor(mask.color, {
    colorGrading: { tones: { midtones: { hue: 213.5 } }, balance: 12 },
  })
  expect(mask.color.colorGrading?.tones.midtones.hue).toBe(213.5)
  expect(hasLocalMasks(parameters)).toBe(false)
  expect(packLocalMasks(parameters, image)).toEqual(initial)
  mask.color = mergeMaskColor(mask.color, { vibrance: 26 })
  expect(hasLocalMasks(parameters)).toBe(true)
  expect(packLocalMasks(parameters, image).byteLength).toBe(initial.byteLength)
  mask.color = mergeMaskColor(mask.color, {
    vibrance: 0,
    colorGrading: { tones: { midtones: { saturation: 10 } } },
  })
  expect(hasLocalMasks(parameters)).toBe(true)
  expect(mask.color.colorGrading?.tones.midtones.hue).toBe(213.5)
  const active = packLocalMasks(parameters, image)
  expect(active.byteLength).toBe(initial.byteLength + CREATIVE_COLOR_PARAMETER_BYTES)
  expect(localMaskAllocationBytes(parameters, image)).toBe(active.byteLength)
  mask.color = mergeMaskColor(mask.color, {
    colorGrading: neutralColorGrading,
    colorMixer: { ranges: { red: { hue: 1 } } },
  })
  expect(hasLocalMasks(parameters)).toBe(true)
  expect(packLocalMasks(parameters, image)).not.toEqual(active)
  expect(maskEdgePixelIdentity(mask)).toBe(coverage)
  mask.color = mergeMaskColor(mask.color, { colorMixer: neutralColorMixer })
  expect(mask.color).toEqual(neutralMaskColor)
  expect(packLocalMasks(parameters, image)).toEqual(initial)
})

test('relative D65 balance agrees with independent primary-derived Decimal80 Bradford matrices', async () => {
  expect(reference.precision).toBe(80)
  expect(reference.matrices).toHaveLength(50)
  expect(reference.vectors).toHaveLength(351)
  for (const [file, hash] of Object.entries(reference.sources))
    expect(
      createHash('sha256')
        .update(await readFile(`scripts/research/${file}`))
        .digest('hex'),
    ).toBe(hash)
  for (const vector of reference.matrices) {
    const actual = maskColorBalanceMatrices(vector.color),
      white = maskColorWhite(vector.color)
    if (!vector.matrix) {
      expect(actual).toBeNull()
      expect(white).toBeNull()
      continue
    }
    const primaries = vector.primaries as 'srgb' | 'rec2020'
    for (const [index, value] of vector.matrix.entries())
      expect(
        Math.abs(actual![primaries][index] - value),
        JSON.stringify(vector),
      ).toBeLessThanOrEqual(2e-12 + 2e-11 * Math.abs(value))
    vector.white!.forEach((value, index) =>
      expect(Math.abs(white![index] - value)).toBeLessThanOrEqual(2e-12 + 2e-11 * Math.abs(value)),
    )
  }
})

test('color-only masks activate packing and pixel identities while coverage is reused across color amounts', () => {
  const [mask] = maskColorReferenceMasks('warm'),
    parameters = { localMasks: [mask], maskGeometry: identityMaskGeometry(1, 1) },
    image = { width: 1, height: 1 }
  expect(hasLocalMasks(parameters)).toBe(true)
  expect(MASK_DESCRIPTOR_VEC4S).toBe(12)
  const packed = packLocalMasks(parameters, image),
    matrices = maskColorBalanceMatrices(mask.color)!,
    pixels = structuredClone(localMaskPixelData(parameters)),
    coverage = maskEdgePixelIdentity(mask)
  expect(localMaskAllocationBytes(parameters, image)).toBe(packed.byteLength)
  expect(packed[34]).toBe(0)
  expect(packed[35]).toBe(1)
  for (const [ordinal, primaries] of (['srgb', 'rec2020'] as const).entries())
    for (let row = 0; row < 3; row++)
      for (let channel = 0; channel < 3; channel++)
        expect(packed[36 + ordinal * 12 + row * 4 + channel]).toBe(
          Math.fround(matrices[primaries][row * 3 + channel]),
        )
  mask.color.tint = 15
  mask.color.saturation = 27
  expect(localMaskPixelData(parameters)).not.toEqual(pixels)
  expect(maskEdgePixelIdentity(mask)).toBe(coverage)
  mask.edge = { featherPx: 2, shiftPx: 1 }
  expect(() => packLocalMasks(parameters, image)).toThrow(/coverage is not ready/)
  expect(localMaskAllocationBytes(parameters, image)).toBeGreaterThan(packed.byteLength)
  mask.edge = { featherPx: 0, shiftPx: 0 }
  mask.color = { ...neutralMaskColor }
  expect(hasLocalMasks(parameters)).toBe(false)
  expect(localMaskPixelData(parameters)).toEqual([])
  const neutral = packLocalMasks(parameters, image)
  expect(neutral[34]).toBe(0)
  expect(neutral[35]).toBe(0)
  expect(maskColorBalanceMatrices({ ...neutralMaskColor, saturation: 100 })).toBeNull()
})
