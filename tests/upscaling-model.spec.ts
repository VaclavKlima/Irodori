import { expect, test } from '@playwright/test'
import { cropGeometry, identityCrop } from '../src/shared/crop'
import { nativeUpscaling, workingGeometry, workingSize } from '../src/shared/upscaling'
import {
  validateRasterWorkingSize,
  rasterOverlayBytes,
  rasterPreviewGpuBytes,
  RASTER_FLOAT_MIP_BYTES_PER_PIXEL,
} from '../src/shared/raster-preview-resources'
import { rasterAdapterIdentity } from '../src/renderer/src/preview/raster-presentation-budget'
import {
  croppedMaskGeometry,
  identityMaskGeometry,
  maskCanonicalPoint,
  maskOutputPoint,
} from '../src/shared/mask-geometry'
import {
  defaultExportOptions,
  exportGeometry,
  migrateLastCustom,
  validateCurrentExportOptions,
} from '../src/shared/export'
import { initialSettings, mergeEditPatch } from '../src/shared/edits'
import { validateCheckpointSettings } from '../src/shared/edit-checkpoints'
import { migrateEditingSettings } from '../src/main/catalog/editing-migration'
import {
  copiedEdits,
  defaultEditTransferGroups,
  transferredSettings,
} from '../src/shared/edit-transfer'
import { processingMetadata } from '../src/main/processing/metadata'
const twice = { ...nativeUpscaling, scale: 2 }

test('raster enlargement budgets the source, viewport and active Texture together', () => {
  const grid = { width: 5640, height: 2880 }
  const viewport = { width: 2782, height: 1023 }
  const budget = 512 * 1024 ** 2
  expect(() => validateRasterWorkingSize(grid, viewport, 0, false, budget, 0)).not.toThrow()
  expect(() => validateRasterWorkingSize(grid, viewport, 0, true, budget, 0)).toThrow(
    /masked Texture.*512 MiB/,
  )
  expect(() =>
    validateRasterWorkingSize(
      { width: 4230, height: 2160 },
      viewport,
      16 * 1024 ** 2,
      true,
      budget,
      0,
    ),
  ).not.toThrow()
  const large = { width: 6000, height: 3400 }
  expect(() => validateRasterWorkingSize(large, undefined, 0, false, budget, 0)).not.toThrow()
  expect(() =>
    validateRasterWorkingSize(large, { width: 3840, height: 2160 }, 0, false, budget, 0),
  ).toThrow(/512 MiB/)
  expect(() =>
    validateRasterWorkingSize({ width: 6800, height: 4600 }, undefined, 0, false, budget, 0),
  ).toThrow(/512 MiB/)
})

test('the masked 2× raster grid fits exactly its remaining budget but not one byte less', () => {
  const grid = { width: 4650, height: 2494 },
    mib = 1024 ** 2,
    reserved = 40 * mib
  const peak = rasterPreviewGpuBytes(
    undefined,
    grid.width * grid.height * RASTER_FLOAT_MIP_BYTES_PER_PIXEL + grid.width * grid.height * 4,
    rasterOverlayBytes(grid.width, grid.height).pending + mib,
  )
  expect(peak).toBeGreaterThan(512 * mib)
  const admit = (budget: number, live: number) =>
    validateRasterWorkingSize(grid, undefined, 0, true, budget, live)
  expect(() => admit(peak + reserved, reserved)).not.toThrow()
  expect(() => admit(peak + reserved, reserved + 1)).toThrow(
    /MiB remains of the .* GPU memory budget/,
  )
  expect(() => admit(64 * mib, 80 * mib)).toThrow(/0 MiB remains of the 64 MiB/)
  expect(() => admit(NaN, 0)).toThrow('Invalid raster preview memory accounting')
})

test('a WebGL context needs an explicit hardware PCI ID, not an adapter marketing name', () => {
  expect(
    rasterAdapterIdentity('ANGLE (AMD, Vulkan 1.4 (Radeon (0x0000164E)), radv)'),
  ).toMatchObject({
    vendor: 'amd',
    device: '0x164e',
  })
  expect(
    rasterAdapterIdentity('ANGLE (AMD, AMD Radeon RX 7900 XTX (0x0000744C), OpenGL)'),
  ).toMatchObject({ vendor: 'amd', device: '0x744c' })
  for (const name of [
    'AMD Radeon RX 7900 XTX',
    'ANGLE (AMD, Radeon (navi31), OpenGL)',
    'ANGLE (AMD, software (0x0000744C), OpenGL)',
  ])
    expect(rasterAdapterIdentity(name)).toBeNull()
})

test('scale follows each crop and both independent rounded axes map to the original mask', () => {
  expect(workingSize({ width: 5496, height: 3672 }, { ...twice, scale: 1.25 })).toEqual({
    width: 6870,
    height: 4590,
  })
  expect(() => workingSize({ width: 5496, height: 3672 }, twice)).toThrow('33,554,432')
  expect(() => workingSize({ width: 16385, height: 1 }, twice)).toThrow('32,768')
  const sensor = identityMaskGeometry(101, 73)
  const crop = cropGeometry(
    { width: 101, height: 73 },
    { ...identityCrop, width: 0.72, height: 0.6, angle: 12, quarterTurns: 1 },
  )
  const grid = workingGeometry(crop, { ...twice, scale: 1.333 })
  const native = croppedMaskGeometry(sensor, crop),
    enlarged = croppedMaskGeometry(sensor, grid)
  for (const [x, y] of [
    [0, 0],
    [0.5, 0.5],
    [0.21, 0.87],
    [1, 1],
  ]) {
    const canonical = maskCanonicalPoint({ x: x * crop.width, y: y * crop.height }, native)
    const actual = maskCanonicalPoint({ x: x * grid.width, y: y * grid.height }, enlarged)
    expect(actual.x).toBeCloseTo(canonical.x, 12)
    expect(actual.y).toBeCloseTo(canonical.y, 12)
    const output = maskOutputPoint(canonical, enlarged)!
    expect(output.x).toBeCloseTo(x * grid.width, 10)
    expect(output.y).toBeCloseTo(y * grid.height, 10)
  }
})

test('old settings and Versions open at native size, and paste carries the multiplier only when selected', () => {
  const legacy: Record<string, unknown> = { ...initialSettings(), version: 20 }
  delete legacy.upscaling
  const migrated = migrateEditingSettings(legacy)
  validateCheckpointSettings(migrated)
  expect(migrated.upscaling).toEqual(nativeUpscaling)
  const source = mergeEditPatch(migrated, { upscaling: twice })
  const copy = copiedEdits(
    { id: 'c', photoId: 'p', filename: 'a.jpg', revision: 4, copiedAt: '' },
    source,
    processingMetadata({}, []),
  )
  expect(defaultEditTransferGroups).not.toContain('upscaling')
  const dest = { ...migrated, crop: { ...identityCrop, width: 0.5 } }
  expect(transferredSettings(dest, copy, ['light']).upscaling.scale).toBe(1)
  const pasted = transferredSettings(dest, copy, ['upscaling'])
  expect(pasted.crop).toEqual(dest.crop)
  expect(
    workingSize(cropGeometry({ width: 3000, height: 2000 }, pasted.crop), pasted.upscaling),
  ).toEqual({ width: 3000, height: 4000 })
})

test('Last custom migrates to per-photo maxima while the accepted legacy job keeps its exact options', () => {
  const frozen = {
    ...defaultExportOptions,
    quality: 77,
    outputSharpening: 'high' as const,
    size: { mode: 'longest' as const, edge: 4000, allowEnlargement: true },
  }
  const prefs = migrateLastCustom(frozen)
  expect(prefs).toEqual({ ...frozen, size: { mode: 'longest', edge: 4000 } })
  expect(validateCurrentExportOptions(prefs)).toEqual(prefs)
  expect(() => validateCurrentExportOptions(frozen)).toThrow('Editor → Upscaling')
  expect(exportGeometry(6000, 4000, prefs.size)).toEqual({ width: 4000, height: 2667 })
  expect(exportGeometry(3000, 2000, prefs.size)).toEqual({ width: 3000, height: 2000 })
  expect(exportGeometry(3000, 2000, frozen.size)).toEqual({ width: 4000, height: 2667 })
})
