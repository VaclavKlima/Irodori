import { expect, test } from '@playwright/test'
import { LibRaw } from '@irodori/libraw-wasm'
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { PreviewEngine } from '../src/main/preview-engine'
import { verifiedBayerMode } from '../src/main/processing/cameras'
import { prepareCropWorkingAsset } from '../src/main/processing/crop-preparation'
import { initializeLibRaw, ownedRawBytes } from '../src/main/processing/decoders/libraw'
import { readHdrStrips } from '../src/main/processing/hdr-processing'
import { prepareMaskStack } from '../src/main/processing/mask-stack-preparation'
import { maskStackPresentationFiles } from '../src/main/processing/mask-stack-presentation'
import { workingSourceIdentity } from '../src/main/working-assets'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import { identityCrop } from '../src/shared/crop'
import { hdrAdjustmentMatrix } from '../src/shared/hdr'
import { automaticLensSettings, noLensSettings } from '../src/shared/lens'
import { neutralMaskColor, neutralMaskLight, type ResolvedMask } from '../src/shared/masks'
import { resolveResourcePolicy } from '../src/shared/resource-policy'
import { customGains, whiteBalanceMatrix } from '../src/shared/white-balance'
import { validateMergeSources } from '../src/shared/merge'
import { ReferencePreviewEngine } from './reference-preview-engine'
import fixture from '../assets/tests/images/raw/sony-dslr-a900/manifest.json' with { type: 'json' }

const path = resolve('assets/tests/images/raw/sony-dslr-a900', fixture.filename)
test.skip(
  process.platform !== 'darwin' || process.arch !== 'arm64',
  'Apple Silicon camera qualification',
)

test('DSLR-A900 packed sensor, import and native working frame', async () => {
  test.setTimeout(120_000)
  const info = test.info()
  const bytes = await readFile(path)
  expect(bytes.byteLength).toBe(fixture.bytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256)
  await initializeLibRaw()
  const decoder = new LibRaw()
  await decoder.waitUntilReady()
  const report: Record<string, unknown> = {}
  try {
    const start = performance.now()
    decoder.open(ownedRawBytes(bytes))
    const opened = performance.now()
    decoder.unpack()
    const unpacked = performance.now()
    const camera = decoder.getIParams()
    const sensor = {
      make: camera.normalized_make,
      model: camera.normalized_model,
      version: LibRaw.version(),
      loader: decoder.unpackFunctionName(),
      raw: [decoder.getRawWidth(), decoder.getRawHeight()],
      active: [decoder.getActiveWidth(), decoder.getActiveHeight()],
      margins: [decoder.getLeftMargin(), decoder.getTopMargin()],
      pitch: decoder.getRawPitch(),
      flip: decoder.getFlip(),
      colors: decoder.getColors(),
      aspect: decoder.getPixelAspect(),
      cfa: [decoder.color(0, 0), decoder.color(0, 1), decoder.color(1, 0), decoder.color(1, 1)],
      black: decoder.getBlack(),
      white: decoder.getColorMaximum(),
      gains: [0, 1, 2, 3].map((c) => decoder.getCamMul(c)),
      linear: [0, 1, 2, 3].map((c) => decoder.getLinearMax(c)),
    }
    Object.assign(report, {
      sensor,
      openMs: opened - start,
      unpackMs: unpacked - opened,
      unpackRss: process.memoryUsage().rss,
    })
    expect(sensor).toMatchObject({
      make: 'Sony',
      model: 'DSLR-A900',
      version: fixture.native_probe.libraw_version,
      loader: 'packed_load_raw()',
      raw: [6080, 4048],
      active: [6080, 4048],
      margins: [0, 0],
      pitch: 12160,
      flip: 0,
      colors: 3,
      aspect: 1,
      cfa: [0, 1, 3, 2],
      black: 128,
      white: 4095,
      gains: [2688, 1024, 1516, 1024],
      linear: [3840, 3840, 3840, 3840],
    })
  } finally {
    decoder.dispose()
  }
  const engine = new PreviewEngine()
  try {
    const output = info.outputPath('full')
    await mkdir(output)
    const start = performance.now()
    const imported = await engine.process(path, output)
    const metadata = imported.processing!
    const requested = performance.now()
    Object.assign(report, {
      importMs: requested - start,
      thumbnail: imported.source,
      hdrEligible: metadata.hdrEligible,
      wb: metadata.whiteBalance?.identity,
      lens: metadata.lensProfile.provider,
    })
    const result = await engine.renderFull(path, output, undefined, {
      metadata,
      revision: 0,
      settings: automaticLensSettings,
      processing: 'hdr-v1',
      workingOnly: true,
    })
    const asset = result.linear!.hdr!
    Object.assign(report, {
      workingMs: performance.now() - requested,
      dimensions: [result.width, result.height],
      backend: result.diagnostics?.backend,
      bytes: asset.byteLength,
      hash: asset.sha256,
      source: asset.source,
    })
    expect(metadata.hdrEligible).toBe(true)
    expect(metadata.lensProfile.provider).toBe('none')
    const sources = ['a', 'b'].map((id) => ({
      photo: {
        id: id.repeat(64),
        filename: fixture.filename,
        format: 'ARW',
        bytes: fixture.bytes,
        width: result.width,
        height: result.height,
        previewSource: imported.source,
        importedAt: '',
        thumbnailUrl: '',
        previewUrl: '',
      },
      capture: metadata.capture!,
      metadata,
      relativeEv: 0,
    }))
    expect(() => validateMergeSources(sources, 'hdr')).toThrow('verified Sony RAW')
    expect(result.appliedCorrections).toEqual(noLensSettings)
    expect(result.diagnostics?.backend).toBe('gpu')
    expect([result.width, result.height]).toEqual([6080, 4048])
    expect(asset.byteLength).toBe(6080 * 4048 * 16)
    expect(asset.whiteBalance?.asShotGains).toEqual([2688, 1024, 1516])
    const profile = metadata.whiteBalance!
    expect(profile.ranges.kelvin).toEqual([2100, 25000])
    for (let k = 2100; k <= 25000; k += 50)
      for (const tint of [-100, 100])
        expect(customGains(profile, k, tint).every((g) => g > 0 && Number.isFinite(g))).toBe(true)
    expect(() => whiteBalanceMatrix({ mode: 'custom', kelvin: 2050, tint: 100 }, profile)).toThrow()
    const options = { metadata, settings: noLensSettings, revision: 0 }
    expect(workingSourceIdentity(fixture.sha256, options)).not.toEqual(
      workingSourceIdentity(fixture.sha256, {
        ...options,
        metadata: { ...metadata, whiteBalance: { ...profile, identity: 'other-calibration' } },
      }),
    )
    expect(asset.source.normalization).toMatchObject({ maximum: 4095 - 128 })
    expect(asset.source.normalization.sourceSaturation?.thresholds).toEqual([
      3840, 3840, 3840, 3840,
    ])
    const cpu = new ReferencePreviewEngine()
    const referenceDirectory = info.outputPath('scalar')
    await mkdir(referenceDirectory)
    const reference = await cpu
      .renderFull(path, referenceDirectory, undefined, {
        ...options,
        processing: 'hdr-v1',
        workingOnly: true,
      })
      .finally(() => cpu.close())
    expect(reference.diagnostics?.backend).toBe('cpu')
    expect(reference.linear!.hdr!.source).toEqual(asset.source)
    const expected = readHdrStrips(join(referenceDirectory, 'linear.f32'), reference.linear!.hdr!)
    let sum = 0
    let above = 0,
      below = 0,
      invalid = 0
    for await (const strip of readHdrStrips(join(output, 'linear.f32'), asset)) {
      const scalar = (await expected.next()).value!
      for (let i = 0; i < strip.length; i++) {
        if (i % 4 === 3) invalid += Number(strip[i] !== 1)
        else {
          sum += Math.abs(strip[i] - scalar[i])
          above += Number(strip[i] > 1)
          below += Number(strip[i] < 0)
          invalid += Number(!Number.isFinite(strip[i]))
        }
      }
    }
    expect((await expected.next()).done).toBe(true)
    const mean = sum / (asset.width * asset.height * 3)
    Object.assign(report, { above, below, invalid, mean, reference: reference.linear!.sha256 })
    expect(mean).toBeLessThanOrEqual(0.002)
    expect(invalid).toBe(0)
    expect(above).toBeGreaterThan(0)
    expect(below).toBeGreaterThan(0)
  } catch (error) {
    report.failure = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    await engine.close()
    report.peakKiB = process.resourceUsage().maxRSS
    info.annotations.push({ type: 'sony-a900', description: JSON.stringify(report) })
  }
})

test('DSLR-A900 does not admit other loaders, grids, pitches, orientations or calibration', async () => {
  await initializeLibRaw()
  const decoder = new LibRaw()
  await decoder.waitUntilReady()
  try {
    decoder.open(ownedRawBytes(await readFile(path)))
    expect(verifiedBayerMode(decoder, false)).toBe(true)
    decoder.unpack()
    expect(verifiedBayerMode(decoder, true)).toBe(true)
    for (const override of [
      { unpackFunctionName: () => 'sony_arw2_load_raw()' },
      { getIParams: () => ({ ...decoder.getIParams(), normalized_model: 'DSLR-A850' }) },
      { getIParams: () => ({ ...decoder.getIParams(), raw_count: 2 }) },
      { getRawWidth: () => 6048 },
      { getActiveHeight: () => 4032 },
      { getRawPitch: () => 12162 },
      { getRawPitch: () => 0 },
      { getTopMargin: () => 1 },
      { getLeftMargin: () => 2 },
      { getFlip: () => 6 },
      { getPixelAspect: () => 2 },
      { getColors: () => 4 },
      { color: () => 0 },
      { getColorMaximum: () => 16383 },
      { getBlackLevel: () => 0 },
      { getLinearMax: () => 4095 },
      { getCamMul: () => NaN },
      { getCamXyz: () => 0 },
      { getRgbCam: () => Infinity },
    ]) {
      const reader = Object.assign(Object.create(decoder) as LibRaw, override)
      expect(verifiedBayerMode(reader, true), Object.keys(override)[0]).toBe(false)
    }
    expect(
      verifiedBayerMode(
        Object.assign(Object.create(decoder) as LibRaw, {
          getCamMul: (i: number) => (i === 0 ? 2400 : decoder.getCamMul(i)),
        }),
        true,
      ),
    ).toBe(true)
  } finally {
    decoder.dispose()
  }
})

for (const cropped of [false, true]) {
  test(`DSLR-A900 ordered Texture on ${cropped ? 'explicit 6000 × 4000 crop' : 'full parent'}`, async () => {
    test.setTimeout(120000)
    const info = test.info()
    const output = info.outputPath('texture')
    await mkdir(output)
    const engine = new PreviewEngine()
    const signal = new AbortController().signal
    const policy = resolveResourcePolicy(
      { version: 1, ramMiB: null, vramMiB: 6144 },
      {
        ram: { totalBytes: 24 * 1024 ** 3, availableBytes: 12 * 1024 ** 3 },
        gpu: { status: 'unknown', reason: 'unavailable' },
      },
      1,
    )
    const admission = {
      policy,
      reservation: { ramBytes: 256 * 1024 ** 2, vramBytes: 512 * 1024 ** 2 },
    }
    const report: Record<string, unknown> = { cropped, admission }
    try {
      const metadata = await engine.inspect(path)
      const full = await engine.renderFull(path, output, undefined, {
        metadata,
        settings: automaticLensSettings,
        revision: 0,
        processing: 'hdr-v1',
        workingOnly: true,
      })
      const source = full.linear!.hdr!
      const parent = await prepareCropWorkingAsset(
        join(output, 'linear.f32'),
        {
          ...admission,
          asset: source,
          backend: 'gpu',
          settings: cropped
            ? { ...identityCrop, width: 6000 / 6080, height: 4000 / 4048 }
            : identityCrop,
        },
        join(output, 'crop.f32'),
        signal,
      )
      const hdr = parent.asset
      expect([hdr.width, hdr.height]).toEqual(cropped ? [6000, 4000] : [6080, 4048])
      expect(parent.backend).toBe(cropped ? 'copy' : 'identity')
      const localMasks = Array.from({ length: 4 }, (_, i): ResolvedMask => ({
        id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
        name: `Layer ${i + 1}`,
        enabled: true,
        inverted: false,
        head: null,
        strokes: [],
        gradient: { kind: 'linear', start: { x: 0.1 + i * 0.05, y: 0.1 }, end: { x: 0.8, y: 0.7 } },
        texture: i === 1 ? 12 : 0,
        edge: { featherPx: 0, shiftPx: 0 },
        light: { ...neutralMaskLight, exposureEv: i % 2 ? 0.3 : -0.15 },
        color: { ...neutralMaskColor, temperature: 8, saturation: 5 },
      }))
      const adjustments = {
        ...neutralAdjustments,
        maskGeometry: hdr.maskGeometry,
        localMasks,
        exposureEv: 0.5,
        whiteBalance: { mode: 'custom' as const, kelvin: 5200, tint: 4 },
      }
      const asset = {
        path: parent.path,
        width: hdr.width,
        height: hdr.height,
        byteLength: hdr.byteLength,
        transform: srgbTransform,
        sha256: hdr.sha256,
        hdr,
        maskGeometry: hdr.maskGeometry,
      }
      Object.assign(report, {
        source: source.sha256,
        parent: hdr.sha256,
        grid: [hdr.width, hdr.height],
        bytes: hdr.byteLength,
        alignedPitch: Math.ceil((hdr.width * 16) / 256) * 256,
        crop: parent.memory,
      })
      const result = await prepareMaskStack(
        output,
        {
          parent: { asset, identity: hdr.sha256 },
          domain: 'scene-linear',
          adjustments,
          whiteBalance: hdrAdjustmentMatrix(adjustments, hdr.whiteBalance)!,
          admission,
        },
        signal,
      )
      expect(result.textureJobs).toBe(1)
      const files = await maskStackPresentationFiles(result.request!, 'a900', signal)
      Object.assign(report, {
        memory: result.memory,
        adapter: result.adapter,
        candidate: files.candidate.sha256,
        union: files.union.sha256,
      })
      expect(files.candidate.byteLength).toBe(hdr.byteLength)
      expect(files.union.byteLength).toBe(hdr.width * hdr.height * 4)
      expect(files.candidate.sha256).not.toBe(hdr.sha256)
      expect(result.memory!.ramBytes).toBeLessThanOrEqual(policy.ram.effectiveBytes)
      expect(result.memory!.gpuBytes).toBeLessThanOrEqual(policy.vram.effectiveBytes)
    } catch (error) {
      report.failure = error instanceof Error ? error.message : String(error)
      throw error
    } finally {
      await engine.close()
      report.peakKiB = process.resourceUsage().maxRSS
      info.annotations.push({ type: 'sony-a900-texture', description: JSON.stringify(report) })
    }
  })
}
