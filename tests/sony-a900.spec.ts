import { expect, test } from '@playwright/test'
import { LibRaw } from '@irodori/libraw-wasm'
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { PreviewEngine } from '../src/main/preview-engine'
import { initializeLibRaw, ownedRawBytes } from '../src/main/processing/decoders/libraw'
import { readHdrStrips } from '../src/main/processing/hdr-processing'
import { automaticLensSettings, noLensSettings } from '../src/shared/lens'
import fixture from '../assets/tests/images/raw/sony-dslr-a900/manifest.json' with { type: 'json' }

const path = resolve('assets/tests/images/raw/sony-dslr-a900', fixture.filename)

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
    expect(result.appliedCorrections).toEqual(noLensSettings)
    expect(result.diagnostics?.backend).toBe('gpu')
    expect([result.width, result.height]).toEqual([6080, 4048])
    expect(asset.byteLength).toBe(6080 * 4048 * 16)
    expect(asset.whiteBalance?.asShotGains).toEqual([2688, 1024, 1516])
    expect(asset.source.normalization).toMatchObject({ maximum: 4095 - 128 })
    expect(asset.source.normalization.sourceSaturation?.thresholds).toEqual([
      3840, 3840, 3840, 3840,
    ])
    let above = 0,
      below = 0,
      invalid = 0
    for await (const strip of readHdrStrips(join(output, 'linear.f32'), asset)) {
      for (let i = 0; i < strip.length; i++) {
        if (i % 4 === 3) invalid += Number(strip[i] !== 1)
        else {
          above += Number(strip[i] > 1)
          below += Number(strip[i] < 0)
          invalid += Number(!Number.isFinite(strip[i]))
        }
      }
    }
    Object.assign(report, { above, below, invalid })
    expect(invalid).toBe(0)
  } catch (error) {
    report.failure = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    await engine.close()
    report.peakKiB = process.resourceUsage().maxRSS
    info.annotations.push({ type: 'sony-a900', description: JSON.stringify(report) })
  }
})
