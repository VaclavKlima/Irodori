import { gate } from './crop-preview.helpers'
import { expect, test } from '@playwright/test'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { srgbTransform } from '../src/shared/adjustments'
import { identityCrop, cropGeometry } from '../src/shared/crop'
import { nativeUpscaling } from '../src/shared/upscaling'
import { neutralNoiseReduction, neutralDetailSharpening } from '../src/shared/spatial-detail'
import { prepareUpscaledAsset } from '../src/main/processing/upscaled-asset'
import { validateWorkingAsset } from '../src/main/working-assets'
import { cropAdmission } from './crop-frame.helpers'
import { exportFixture, sha, syntheticExportSource } from './export.helpers'
import { detailFrameReference } from './spatial-reference'

/** Direct float64 2-D convolution in pixel-center coordinates, independent of production tap tables. */
function reference(source: Float32Array, width: number, height: number, ow: number, oh: number) {
  const result = new Float32Array(ow * oh * 4)
  const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))
  const tap = (x: number) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0)
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      const sx = ((x + 0.5) * width) / ow - 0.5,
        sy = ((y + 0.5) * height) / oh - 0.5,
        sum = [0, 0, 0, 0]
      let norm = 0
      for (let j = Math.floor(sy) - 2; j <= Math.floor(sy) + 3; j++)
        for (let i = Math.floor(sx) - 2; i <= Math.floor(sx) + 3; i++) {
          const p =
            4 * (Math.min(height - 1, Math.max(0, j)) * width + Math.min(width - 1, Math.max(0, i)))
          const w = tap(sx - i) * tap(sy - j),
            alpha = source[p + 3]
          norm += w
          for (let c = 0; c < 3; c++) sum[c] += source[p + c] * alpha * w
          sum[3] += alpha * w
        }
      const p = (y * ow + x) * 4
      for (let c = 0; c < 3; c++) result[p + c] = sum[3] / norm > 1e-6 ? sum[c] / sum[3] : 0
      result[p + 3] = Math.min(1, Math.max(0, sum[3] / norm))
    }
  return result
}
test('transparent HDR and cropped working-pixel sharpening match independent linear pixel references', async () => {
  const root = test.info().outputPath('working')
  await mkdir(root, { recursive: true })
  const width = 15,
    height = 9,
    pixels = new Float32Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const alpha = x < 3 ? 0 : x < 6 ? 0.65 : 1
      pixels.set(
        [
          alpha ? 3 + x / width : 550,
          alpha ? Math.cos(y * 0.6) * 0.3 : 110,
          alpha ? (x % 3) * 0.65 : 80,
          alpha,
        ],
        4 * (y * width + x),
      )
    }
  const hdrSource = await syntheticExportSource(root, width, height, (x, y) => [
    x * 0.2,
    y * 0.1,
    1,
  ])
  const path = join(root, 'transparent.f32'),
    bytes = Buffer.from(pixels.buffer)
  await writeFile(path, bytes)
  const native = {
    path,
    width,
    height,
    transform: srgbTransform,
    sha256: sha(bytes),
    byteLength: bytes.length,
  }
  const admission = cropAdmission(),
    signal = new AbortController().signal
  const options = { ...hdrSource.processing, upscaling: { ...nativeUpscaling, scale: 1.75 } }
  const settings = { ...identityCrop, width: 11 / 15, height: 7 / 9 }
  const crop = cropGeometry(native, settings)
  const raw = await prepareUpscaledAsset(
    join(root, 'plain.f32'),
    native,
    settings,
    options,
    admission,
    signal,
  )
  expect(raw.adapter).toBeTruthy()
  expect(raw.adapter).not.toMatch(/llvmpipe|lavapipe|swiftshader|software/i)
  test.info().annotations.push({ type: 'adapter', description: raw.adapter! })
  const read = async (path: string) => {
    const bytes = await readFile(path)
    return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  }
  const cropPixels = (data: Float32Array) => {
    const cropped = new Float32Array(crop.width * crop.height * 4)
    for (let y = 0; y < crop.height; y++) {
      const offset = 4 * ((y + 1) * width + 2)
      cropped.set(data.subarray(offset, offset + crop.width * 4), y * crop.width * 4)
    }
    return cropped
  }
  const expected = reference(cropPixels(pixels), crop.width, crop.height, 19, 12)
  const compare = (actual: Float32Array, wanted: Float32Array) => {
    expect(actual.length).toBe(wanted.length)
    let maximum = 0
    for (let i = 0; i < actual.length; i++)
      maximum = Math.max(
        maximum,
        Math.abs(actual[i] - wanted[i]) / (2e-6 + 2e-5 * Math.abs(wanted[i])),
      )
    expect(maximum).toBeLessThanOrEqual(1)
  }
  compare(await read(raw.working.path), expected)
  const rounded = await prepareUpscaledAsset(
    join(root, 'rounded.f32'),
    native,
    identityCrop,
    { ...options, upscaling: { ...nativeUpscaling, scale: 1.001 } },
    admission,
    signal,
  )
  expect(await readFile(rounded.working.path)).toEqual(bytes)

  const noise = { ...neutralNoiseReduction, luminance: 32, chroma: 15 },
    sharp = { ...neutralDetailSharpening, amount: 80, radius: 1, threshold: 0 }
  const denoised = await detailFrameReference(
    { width, height, transform: srgbTransform, data: pixels },
    {
      noiseReduction: noise,
      detailSharpening: neutralDetailSharpening,
      primaries: 'srgb',
      admission,
    },
    signal,
  )
  const enlarged = reference(cropPixels(denoised.frame.data), crop.width, crop.height, 19, 12)
  const sharpened = await detailFrameReference(
    { width: 19, height: 12, data: enlarged, transform: srgbTransform },
    {
      noiseReduction: neutralNoiseReduction,
      detailSharpening: sharp,
      primaries: 'srgb',
      admission,
    },
    signal,
  )
  const detailed = await prepareUpscaledAsset(
    join(root, 'detailed.f32'),
    native,
    settings,
    { ...options, noiseReduction: noise, detailSharpening: sharp },
    admission,
    signal,
  )
  compare(await read(detailed.working.path), sharpened.frame.data)
  const hdr = await prepareUpscaledAsset(
    join(root, 'hdr.f32'),
    hdrSource.processing.workingAsset!,
    settings,
    options,
    admission,
    signal,
  )
  await validateWorkingAsset(hdr.working, signal)
  expect(hdr.working.hdr?.source).toEqual(hdrSource.processing.workingAsset!.hdr!.source)
  expect(Math.max(...(await read(hdr.working.path)))).toBeGreaterThan(1)
  await expect(
    prepareUpscaledAsset(
      join(root, 'refused.f32'),
      native,
      settings,
      options,
      {
        ...admission,
        reservation: { ramBytes: 0, vramBytes: admission.policy.vram.effectiveBytes },
      },
      signal,
    ),
  ).rejects.toThrow('budget')
  expect(await readdir(root)).not.toContain('refused.f32')
})

test('cancelled, stale and refused working-size edits preserve history and a named version restores after retry', async () => {
  const f = await exportFixture(2)
  const { library } = f,
    [photo, other] = f.photos
  const healthy = async () => cropAdmission()
  library.cropAdmission = healthy
  library.fullPreviews.installCropAdmission(healthy)
  const original = library.fullPreviews.requestFrozen.bind(library.fullPreviews)
  const patch = { upscaling: { ...nativeUpscaling, scale: 2 } }
  try {
    const initial = await library.getEditHistory(photo.id)
    const cancellation = gate(),
      ready = gate()
    library.fullPreviews.requestFrozen = async (...args) => {
      ready.resolve()
      await cancellation.promise
      return original(...args)
    }
    const token = crypto.randomUUID()
    const candidate = library.updateEdits(photo.id, patch, 0, token)
    await ready.promise
    library.cancelUpscaling(other.id, token)
    library.cancelUpscaling(photo.id, token)
    cancellation.resolve()
    await expect(candidate).rejects.toThrow('cancel')
    expect(await library.getEditHistory(photo.id)).toEqual(initial)
    const blocked = gate(),
      entered = gate()
    library.fullPreviews.requestFrozen = async (...args) => {
      entered.resolve()
      await blocked.promise
      return original(...args)
    }
    const stale = library.updateEdits(photo.id, patch, 0, crypto.randomUUID())
    await entered.promise
    await library.updateEdits(photo.id, { contrast: 8 }, 0)
    blocked.resolve()
    await expect(stale).rejects.toThrow(/changed|conflict|interrupted/i)
    const confirmed = await library.getEditHistory(photo.id)
    expect(confirmed.settings.upscaling.scale).toBe(1)
    expect(confirmed.snapshots).toHaveLength(2)
    library.fullPreviews.requestFrozen = original
    library.cropAdmission = async () => {
      const a = cropAdmission()
      return { ...a, reservation: { ...a.reservation, vramBytes: a.policy.vram.effectiveBytes } }
    }
    await expect(library.updateEdits(photo.id, patch, 1)).rejects.toThrow('budget')
    expect(await library.getEditHistory(photo.id)).toEqual(confirmed)
    library.cropAdmission = healthy
    const applied = await library.updateEdits(photo.id, patch, 1)
    const version = await library.createEditCheckpoint({
      photoId: photo.id,
      name: 'Twice',
      expectedRevision: applied.revision,
    })
    const undo = await library.undoEdit(photo.id, applied.revision)
    expect(undo.settings.upscaling.scale).toBe(1)
    const redo = await library.redoEdit(photo.id, undo.revision)
    expect(redo.settings.upscaling.scale).toBe(2)
    const reset = await library.updateEdits(photo.id, { upscaling: nativeUpscaling }, redo.revision)
    const restored = await library.restoreEditCheckpoint({
      photoId: photo.id,
      checkpointId: version.id,
      expectedCheckpointRevision: version.revision,
      expectedRevision: reset.revision,
    })
    expect(restored.settings).toEqual(applied.settings)
    const copied = await library.copyEdits(photo.id)
    await library.updateEdits(other.id, { crop: { ...identityCrop, width: 0.5 } }, 0)
    const prepared = await library.preparePasteEdits({
      clipboardId: copied.id,
      photoIds: [other.id],
      groups: ['upscaling'],
    })
    const task = await library.startPasteEdits(prepared.id)
    await expect
      .poll(() => library.listTasks().find((item) => item.id === task)?.status)
      .toBe('completed')
    const destination = await library.getEdits(other.id)
    expect(destination.settings.crop.width).toBe(0.5)
    expect(destination.settings.upscaling).toEqual(patch.upscaling)
  } finally {
    library.fullPreviews.requestFrozen = original
    await f.close()
  }
})
