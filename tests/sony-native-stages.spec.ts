import { expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { prepareCropWorkingAsset } from '../src/main/processing/crop-preparation'
import { PreviewEngine } from '../src/main/preview-engine'
import { identityCrop } from '../src/shared/crop'
import { automaticLensSettings } from '../src/shared/lens'
import { DEFAULT_RESOURCE_SETTINGS, resolveResourcePolicy } from '../src/shared/resource-policy'

// Isolate the same fractional crop as the cold eight-mask fixture. Measure
// real stage boundaries: render() includes upload, GPU, mapping and checks;
// this is not GPU execution time. Authentication stays on for both passes.
test('Sony Detail and fractional crop critical path', async () => {
  const info = test.info()
  test.setTimeout(120000)
  const { createCropGpu } = await import('../src/main/gpu/crop')
  const { createSpatialDetailGpu } = await import('../src/main/gpu/spatial-detail')
  const { prepareDetailWorkingAsset } = await import('../src/main/processing/detail-preparation')
  const { readHdrStrips } = await import('../src/main/processing/hdr-processing')
  const directory = await mkdtemp(join(tmpdir(), 'sony-stages-'))
  const path = resolve('tests/fixtures/sony-zv1.ARW')
  const engine = new PreviewEngine(undefined, 'gpu')
  const admission = {
    reservation: { ramBytes: 0, vramBytes: 0 },
    policy: resolveResourcePolicy(
      DEFAULT_RESOURCE_SETTINGS,
      {
        ram: { totalBytes: 24 * 1024 ** 3, availableBytes: 12 * 1024 ** 3 },
        gpu: { status: 'unknown', reason: 'unavailable' },
      },
      1,
    ),
  }
  const signal = new AbortController().signal
  try {
    const source = await engine.renderFull(path, directory, undefined, {
      metadata: await engine.inspect(path),
      settings: automaticLensSettings,
      revision: 1,
      processing: 'hdr-v1',
      workingOnly: true,
    })
    expect(source.diagnostics?.backend).toBe('gpu')
    expect([source.width, source.height]).toEqual([5422, 3622])
    const start = performance.now()
    let renderMs = 0
    const detail = await prepareDetailWorkingAsset(
      join(directory, 'linear.f32'),
      {
        ...admission,
        asset: source.linear!.hdr!,
        sourceIdentity: source.sha256,
        backend: 'gpu',
        noiseReduction: { version: 1, luminance: 7, chroma: 53 },
        detailSharpening: { version: 1, amount: 35, radius: 1.4, threshold: 40 },
      },
      join(directory, 'detail.f32'),
      signal,
      undefined,
      () => {
        const owner = createSpatialDetailGpu()
        const render = owner.render.bind(owner)
        owner.render = async (...args) => {
          const from = performance.now()
          const value = await render(...args)
          renderMs += performance.now() - from
          return value
        }
        return owner
      },
    )
    const detailMs = performance.now() - start
    const samples = []
    for (let i = 0; i < 3; i++) {
      const from = performance.now()
      let inputMs = 0,
        openMs = 0,
        tileMs = 0,
        upload = 0,
        readback = 0
      const crop = await prepareCropWorkingAsset(
        detail.path,
        {
          ...admission,
          asset: detail.asset,
          backend: 'gpu',
          settings: { ...identityCrop, width: 0.88 },
        },
        join(directory, `crop-${i}.f32`),
        signal,
        undefined,
        async () => {
          inputMs = performance.now() - from
          const init = performance.now()
          const owner = await createCropGpu()
          openMs = performance.now() - init
          const render = owner.render.bind(owner)
          owner.render = async (...args) => {
            const t = performance.now()
            const pixels = await render(...args)
            tileMs += performance.now() - t
            upload += args[2].data.byteLength
            readback += pixels.byteLength
            return pixels
          }
          return owner
        },
      )
      const totalMs = performance.now() - from
      expect(crop.backend).toBe('gpu')
      expect(crop.geometry.pixelAligned).toBe(false)
      expect(readback).toBe(crop.asset.byteLength)
      let checked = 0
      for await (const strip of readHdrStrips(crop.path, crop.asset)) checked += strip.byteLength
      expect(checked).toBe(readback)
      await rm(crop.path)
      samples.push({
        totalMs,
        inputMs,
        openMs,
        tileMs,
        tiles: crop.gpuTiles,
        upload,
        readback,
        hash: crop.asset.sha256,
        origin: crop.geometry.outputToSource.slice(4),
        memory: crop.memory.gpu,
      })
    }
    expect(new Set(samples.map((s) => s.hash)).size).toBe(1)
    info.annotations.push({
      type: 'sony-stages',
      description: JSON.stringify({
        sensor: source.diagnostics?.timings,
        source: source.sha256,
        detail: detail.asset.sha256,
        detailMs,
        renderMs,
        tiles: detail.gpuTiles,
        samples,
      }),
    })
  } finally {
    await engine.close()
    await rm(directory, { force: true, recursive: true })
  }
})
