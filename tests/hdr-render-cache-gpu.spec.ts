import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import {
  hdrCacheKernel,
  hdrPreparedCacheShader,
  hdrShader,
} from '../src/renderer/src/preview/hdr-shader'
import { HdrRenderCache, hdrCachePlan } from '../src/renderer/src/preview/hdr-render-cache'
import { grid8ReferenceKernel } from '../scripts/research/pipeline/grid8-reference'
import { packAces, ACES_DATA_BYTES } from '../src/shared/aces-data'
import { prepareDisplayRendering } from '../src/shared/display-rendering'
import { acesRegressionInputs } from './aces-regression-inputs'
import { renderDisplay } from '../src/shared/display-rendering'
import { buildAcesReference, referenceAces } from './aces-reference'
import { generatedMask } from './helpers/generated-mask'
import { neutralMaskColor, neutralMaskEdge, neutralMaskLight } from '../src/shared/masks'
import { packLocalMasks } from '../src/shared/masks-gpu'
import { identityMaskGeometry } from '../src/shared/mask-geometry'

let retainedGpu: GPU | undefined

test('full-coverage exposure follows the pixel at every outer and internal tile halo', async () => {
  const { create, globals } = await import('webgpu')
  Object.assign(globalThis, globals)
  retainedGpu = create([])
  const adapter = await retainedGpu.requestAdapter()
  expect(adapter?.info.isFallbackAdapter).toBe(false)
  const device = await adapter!.requestDevice()
  try {
    const width = 67,
      height = 17,
      tile = 64,
      extent = tile + 2
    const kernel = hdrCacheKernel('reference', false, false, true, true)
    const buffer = (
      data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
      usage: GPUBufferUsageFlags = GPUBufferUsage.STORAGE,
    ) => {
      const b = device.createBuffer({
        size: data.byteLength,
        usage: usage | GPUBufferUsage.COPY_DST,
      })
      device.queue.writeBuffer(b, 0, data)
      return { buffer: b }
    }
    const pixels = new Float32Array(width * height * 4)
    for (let i = 0; i < width * height; i++)
      pixels.set([0.125 + (i % 13) / 128, 0.2, 0.3, [0, 0.25, 1][i % 3]], i * 4)
    const input = device.createTexture({
      size: [width, height],
      format: 'rgba32float',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    const atlas = device.createTexture({
      size: [width, height],
      format: 'r8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    device.queue.writeTexture({ texture: input }, pixels, { bytesPerRow: width * 16 }, [
      width,
      height,
    ])
    device.queue.writeTexture(
      { texture: atlas },
      new Uint8Array(width * height).fill(255),
      { bytesPerRow: width },
      [width, height],
    )
    const output = device.createTexture({
      size: [extent, extent, 2],
      format: 'rgba32float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    })
    const params = new Float32Array(48)
    params.set([width, height, width, height])
    params[14] = 1
    // Keep scene-linear values observable, without display encoding.
    params[31] = 1
    const packet = packLocalMasks(
      {
        maskGeometry: identityMaskGeometry(width, height),
        localMasks: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Full',
            enabled: true,
            inverted: false,
            strokes: [],
            head: null,
            base: generatedMask(width, height, () => 255),
            edge: neutralMaskEdge,
            color: neutralMaskColor,
            light: { ...neutralMaskLight, exposureEv: 1 },
          },
        ],
      },
      { width, height },
    )
    const status = buffer(new Uint32Array(1), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)
    const resources = new Map<number, GPUBindingResource>([
      [0, buffer(params, GPUBufferUsage.UNIFORM)],
      [1, input.createView()],
      [3, output.createView({ dimension: '2d-array' })],
      [4, buffer(new Float32Array(ACES_DATA_BYTES / 4))],
      [5, buffer(new Uint32Array([0, 0, 0, 0, 1, 0, 1, 0]))],
      [16, buffer(packet)],
      [17, status],
      [18, atlas.createView({ dimension: '2d-array' })],
    ])
    const layout = device.createBindGroupLayout({
      entries: [...resources.keys()].map((binding): GPUBindGroupLayoutEntry => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        ...(binding === 1
          ? { texture: { sampleType: 'unfilterable-float' } }
          : binding === 18
            ? { texture: { viewDimension: '2d-array' } }
            : binding === 3
              ? { storageTexture: { format: 'rgba32float', viewDimension: '2d-array' } }
              : {
                  buffer: {
                    type:
                      binding === 0 ? 'uniform' : binding === 17 ? 'storage' : 'read-only-storage',
                  },
                }),
      })),
    })
    const pipeline = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: {
        module: device.createShaderModule({ code: kernel.shader }),
        entryPoint: 'renderTile',
      },
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    const bound = device.createBindGroup({
      layout,
      entries: [...resources].map(([binding, resource]) => ({ binding, resource })),
    })
    pass.setBindGroup(0, bound)
    pass.dispatchWorkgroups(...kernel.dispatch(extent, 2))
    pass.end()
    const pitch = Math.ceil((extent * 16) / 256) * 256
    const read = device.createBuffer({
      size: 2 * pitch * extent,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    encoder.copyTextureToBuffer(
      { texture: output },
      { buffer: read, bytesPerRow: pitch, rowsPerImage: extent },
      [extent, extent, 2],
    )
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const result = new Float32Array(read.getMappedRange())
    let errors = 0
    for (let row = 0; row < height + 2; row++)
      for (let layer = 0; layer < 2; layer++)
        for (let col = 0; col < extent; col++) {
          const x = Math.min(width - 1, Math.max(0, layer * tile + col - 1)),
            y = Math.min(height - 1, Math.max(0, row - 1))
          const i = 4 * (y * width + x),
            offset = ((layer * extent + row) * pitch) / 4 + col * 4
          if (
            result[offset + 3] !== pixels[i + 3] ||
            Math.abs(result[offset] - 2 * pixels[i]) > 1e-6
          )
            errors++
        }
    read.unmap()
    expect(errors).toBe(0)

    // Repeatable cross-build witness: same halo coordinates, with and without
    // a local EV. Include the adjusted neutral from interactive sample 407.
    const observed = async () => {
      const directory = test.info().outputPath('masked-reference')
      await mkdir(directory, { recursive: true })
      const binary = buildAcesReference(directory)
      const colors = [
        [0, 0, 0],
        [1e-8, 1e-7, 1e-6],
        [-0.1, 16, 4],
        [32, 0.1, 0.25],
        Array(3).fill(0.4993468225002289),
        ...acesRegressionInputs,
      ]
      const seeds = Array.from({ length: width * height }, (_, i) =>
        colors[i % colors.length].map(Math.fround),
      )
      seeds.forEach((v, i) => pixels.set(v, i * 4))
      device.queue.writeTexture({ texture: input }, pixels, { bytesPerRow: width * 16 }, [
        width,
        height,
      ])
      const bufferAt = (binding: number) => (resources.get(binding) as GPUBufferBinding).buffer
      for (const [space, peak] of [
        ['srgb', 1],
        ['display-p3', 1],
        ['rec2020', 10],
      ] as const) {
        device.queue.writeBuffer(
          bufferAt(4),
          0,
          packAces(
            prepareDisplayRendering({ mode: peak === 1 ? 'sdr' : 'hdr', colorSpace: space, peak }),
          ),
        )
        params[14] = peak
        params[31] = 0
        device.queue.writeBuffer(bufferAt(0), 0, params)
        for (const masked of [false, true]) {
          const before = Number(!masked)
          device.queue.writeBuffer(
            bufferAt(5),
            0,
            new Uint32Array([0, 0, 0, before, 1, 0, 1, before]),
          )
          const fresh = referenceAces(
            binary,
            seeds.map((rgb) => rgb.map((v) => (masked ? v * 2 : v))),
            peak,
            space,
          )
          const command = device.createCommandEncoder()
          const dispatch = command.beginComputePass()
          dispatch.setPipeline(pipeline)
          dispatch.setBindGroup(0, bound)
          dispatch.dispatchWorkgroups(...kernel.dispatch(extent, 2))
          dispatch.end()
          command.copyTextureToBuffer(
            { texture: output },
            { buffer: read, bytesPerRow: pitch, rowsPerImage: extent },
            [extent, extent, 2],
          )
          device.queue.submit([command.finish()])
          await read.mapAsync(GPUMapMode.READ)
          const actual = new Float32Array(read.getMappedRange())
          const values = new Float32Array(pixels.length)
          let worst = 0
          for (let i = 0; i < seeds.length; i++) {
            const x = i % width,
              y = Math.floor(i / width)
            const offset =
              ((Math.floor(x / tile) * extent + y + 1) * pitch) / 4 + ((x % tile) + 1) * 4
            values.set(actual.subarray(offset, offset + 4), i * 4)
            if (actual[offset + 3] !== pixels[i * 4 + 3])
              throw Error('Masked display changed alpha')
            for (let c = 0; c < 3; c++) {
              const v = fresh[i][c]
              worst = Math.max(
                worst,
                Math.abs(actual[offset + c] - v) / (2e-6 + 2e-5 * Math.abs(v)),
              )
            }
          }
          read.unmap()
          const hash = createHash('sha256').update(values).digest('hex')
          test.info().annotations.push({
            type: 'metal-reference',
            description: JSON.stringify({ space, peak, masked, hash, worst }),
          })
          expect.soft(worst, `${space} masked=${masked}`).toBeLessThanOrEqual(1)
        }
      }
    }
    await observed()
    // Faults below exercise the original scene-linear setup.
    params[31] = 1
    params[14] = 1
    device.queue.writeBuffer((resources.get(0) as GPUBufferBinding).buffer, 0, params)

    // Poison the first submitted chunk of a real two-tile dispatch. Even
    // if the next request clears the GPU status word before observing it,
    // it must compute that chunk again rather than sampling a cached zero.
    const plan = hdrCachePlan(
      { width, height },
      { width, height },
      { width, height },
      { x: 0, y: 0, scale: 1, fit: false },
      'after',
      0.5,
      tile,
    )
    const cache = new HdrRenderCache(2)
    const broken = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: {
        module: device.createShaderModule({
          code: kernel.shader.replace(
            'if(!localMaskFinite(rgb)){atomicOr',
            'rgb.x=bitcast<f32>(0x7f800000u|job.x);if(!localMaskFinite(rgb)){atomicOr',
          ),
        }),
        entryPoint: 'renderTile',
      },
    })
    const prepared = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ code: hdrPreparedCacheShader() }),
        entryPoint: 'applyPreparedTile',
      },
    })
    const candidate = device.createTexture({
      size: [width, height],
      format: 'rgba32float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    for (const fault of [broken, prepared]) {
      const bindings = new Map(resources)
      if (fault === prepared) {
        bindings.delete(16)
        bindings.delete(17)
        bindings.delete(18)
        bindings.set(1, candidate.createView()) // zero alpha disagrees with the original
        bindings.set(2, atlas.createView())
        bindings.set(6, input.createView())
        bindings.set(7, status)
      }
      const group = device.createBindGroup({
        layout: fault.getBindGroupLayout(0),
        entries: [...bindings].map(([binding, resource]) => ({ binding, resource })),
      })
      cache.reset()
      await cache.validateWrites(async () => {
        const batch = cache.batches(plan, false, 1).next().value!
        expect(batch.renderedTiles).toBe(1)
        const encoder = device.createCommandEncoder()
        encoder.clearBuffer(status.buffer)
        const pass = encoder.beginComputePass()
        pass.setPipeline(fault)
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(...kernel.dispatch(extent, 1))
        pass.end()
        encoder.copyBufferToBuffer(status.buffer, 0, read, 0, 4)
        device.queue.submit([encoder.finish()])
        await device.queue.onSubmittedWorkDone()
        return false
      })
      device.queue.writeBuffer(status.buffer, 0, new Uint32Array(1))
      await read.mapAsync(GPUMapMode.READ, 0, 4)
      expect(new Uint32Array(read.getMappedRange(0, 4))[0]).toBe(1)
      read.unmap()
      expect([...cache.batches(plan, false)].map((b) => b.renderedTiles)).toEqual([2])
    }
  } finally {
    device.destroy()
  }
})
const kind = 'linear64' as const
for (const tile of [64, 128, 256]) {
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured fixture argument.
  test(`${kind} ${tile}-pixel cached WGSL tiles retain reference accuracy, alpha and seamless single-encoded sampling`, async ({}, info) => {
    const directory = info.outputPath('reference')
    await mkdir(directory, { recursive: true })
    const binary = buildAcesReference(directory)
    const { create, globals } = await import('webgpu')
    Object.assign(globalThis, globals)
    retainedGpu = create([])
    const adapter = await retainedGpu.requestAdapter()
    expect(adapter?.info.isFallbackAdapter, 'A hardware GPU is required.').toBe(false)
    const device = await adapter!.requestDevice()
    const baselineKernel = grid8ReferenceKernel
    const kernel = hdrCacheKernel()
    const width = tile + 44,
      height = 2,
      extent = tile + 2
    const input = Array.from({ length: width * height }, (_, i) => [
      ...[i / 75, (width * height - 1 - i) / 120, Math.sin(i) * 0.1].map(Math.fround),
      [0, 0.25, 1][i % 3],
    ])
    input[0] = [0, 0, 0, 1]
    input[tile] = [-2, 4, 1, 0.25]
    input[width * height - 1] = [16, -0.1, 4, 1].map(Math.fround)
    acesRegressionInputs.forEach((rgb, i) => {
      input[i + 1] = [...rgb, [0, 0.25, 1][i % 3]]
    })
    input[width + tile] = [-2, 4, 1, 0.25]
    const source = device.createTexture({
      size: [width, height],
      format: 'rgba32float',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    const cached = device.createTexture({
      size: [extent, extent, 4],
      format: 'rgba32float',
      usage:
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC,
    })
    const makeBuffer = (size: number, usage: GPUBufferUsageFlags) =>
      device.createBuffer({ size, usage })
    const uniform = makeBuffer(192, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    const tables = makeBuffer(ACES_DATA_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)
    const jobs = makeBuffer(64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)
    const lookup = makeBuffer(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)
    const bytesPerRow = Math.ceil((extent * 16) / 256) * 256
    const staging = makeBuffer(
      bytesPerRow * extent * 4,
      GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    )
    const sampled = makeBuffer(12 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)
    const sampleReadback = makeBuffer(
      sampled.size,
      GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    )
    device.queue.writeTexture(
      { texture: source },
      new Float32Array(input.flat()),
      { bytesPerRow: width * 16 },
      [width, height],
    )
    device.queue.writeBuffer(
      jobs,
      0,
      new Uint32Array([0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 2, 1, 1, 0, 3, 1]),
    )
    device.queue.writeBuffer(lookup, 0, new Int32Array([0, 1, 2, 3]))
    const cacheLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: 'unfilterable-float' },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: {
            access: 'write-only',
            format: 'rgba32float',
            viewDimension: '2d-array',
          },
        },
        {
          binding: 4,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 5,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'read-only-storage' },
        },
      ],
    })
    const baselineRendering = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [cacheLayout] }),
      compute: {
        module: device.createShaderModule({ code: baselineKernel.shader }),
        entryPoint: 'renderTile',
      },
    })
    const rendering = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [cacheLayout] }),
      compute: {
        module: device.createShaderModule({ code: kernel.shader }),
        entryPoint: 'renderTile',
      },
    })
    const cacheGroup = device.createBindGroup({
      layout: cacheLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: source.createView() },
        { binding: 3, resource: cached.createView({ dimension: '2d-array' }) },
        { binding: 4, resource: { buffer: tables } },
        { binding: 5, resource: { buffer: jobs } },
      ],
    })
    // Exercise the production sampler across the halo, source edges and Before/After plane.
    const points = [-0.5, 0.25, tile - 0.25, tile + 0.25, width - 1.25, width - 0.5]
    const sampleLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        {
          binding: 2,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: 'unfilterable-float', viewDimension: '2d-array' },
        },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    })
    const sampling = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [sampleLayout] }),
      compute: {
        module: device.createShaderModule({
          code:
            hdrShader +
            `
      @group(0) @binding(6) var<storage,read_write> result:array<vec4f>;
      @compute @workgroup_size(1) fn check(@builtin(global_invocation_id) p:vec3u) {
        let points=array<f32,6>(${points.join(',')});
        let pixel=sampleCached(vec2f(points[p.x%6u],.25),p.x>=6u);
        result[p.x]=vec4f(encoded(pixel.rgb),pixel.a);
      }`,
        }),
        entryPoint: 'check',
      },
    })
    const sampleGroup = device.createBindGroup({
      layout: sampleLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 2, resource: { buffer: lookup } },
        { binding: 3, resource: cached.createView({ dimension: '2d-array' }) },
        { binding: 6, resource: { buffer: sampled } },
      ],
    })
    let maximumRatio = 0,
      maximumSampleRatio = 0,
      maximumBaselineRatio = 0,
      alphaError = 0,
      worst: unknown
    const kernelComparisons: unknown[] = []
    try {
      for (const space of ['srgb', 'display-p3', 'rec2020'] as const)
        for (const peak of space === 'rec2020' ? [10] : [1, 2, 4, 8]) {
          const expected = [
            referenceAces(
              binary,
              input.map((v) => v.slice(0, 3).map((x) => x * 4)),
              peak,
              space,
            ),
            referenceAces(
              binary,
              input.map((v) => v.slice(0, 3)),
              peak,
              space,
            ),
          ]
          for (let variant = 0; variant < expected.length; variant++)
            for (let i = 0; i < input.length; i++) {
              const cpu = renderDisplay(
                input[i].slice(0, 3).map((x) => x * (variant === 0 ? 4 : 1)) as [
                  number,
                  number,
                  number,
                ],
                { mode: peak === 1 ? 'sdr' : 'hdr', peak, colorSpace: space },
              ).rgb
              for (let c = 0; c < 3; c++)
                expect(
                  Math.abs(cpu[c] - expected[variant][i][c]),
                  `CPU CTL sample ${i}/${c}`,
                ).toBeLessThanOrEqual(2e-6 + 2e-5 * Math.abs(expected[variant][i][c]))
            }
          device.queue.writeBuffer(
            tables,
            0,
            packAces(
              prepareDisplayRendering({
                mode: peak === 1 ? 'sdr' : 'hdr',
                peak,
                colorSpace: space,
              }),
            ),
          )
          const values = new Float32Array(48)
          values[6] = 0.75
          values[8] = 2
          values[14] = peak
          values.set([2, 2, width, height], 32)
          device.queue.writeBuffer(uniform, 0, values)
          const baselineEncoder = device.createCommandEncoder()
          const baselinePass = baselineEncoder.beginComputePass()
          baselinePass.setPipeline(baselineRendering)
          baselinePass.setBindGroup(0, cacheGroup)
          baselinePass.dispatchWorkgroups(...baselineKernel.dispatch(extent, 4))
          baselinePass.end()
          baselineEncoder.copyTextureToBuffer(
            { texture: cached },
            { buffer: staging, bytesPerRow, rowsPerImage: extent },
            [extent, extent, 4],
          )
          device.queue.submit([baselineEncoder.finish()])
          await staging.mapAsync(GPUMapMode.READ)
          const baselineWords = new Uint32Array(staging.getMappedRange().slice(0))
          const baselineValues = new Float32Array(baselineWords.buffer)
          staging.unmap()
          const encoder = device.createCommandEncoder()
          const compute = encoder.beginComputePass()
          compute.setPipeline(rendering)
          compute.setBindGroup(0, cacheGroup)
          compute.dispatchWorkgroups(...kernel.dispatch(extent, 4))
          compute.end()
          encoder.copyTextureToBuffer(
            { texture: cached },
            { buffer: staging, bytesPerRow, rowsPerImage: extent },
            [extent, extent, 4],
          )
          const samplePass = encoder.beginComputePass()
          samplePass.setPipeline(sampling)
          samplePass.setBindGroup(0, sampleGroup)
          samplePass.dispatchWorkgroups(12)
          samplePass.end()
          encoder.copyBufferToBuffer(sampled, 0, sampleReadback, 0, sampled.size)
          device.queue.submit([encoder.finish()])
          await staging.mapAsync(GPUMapMode.READ)
          const mapped = staging.getMappedRange()
          const actual = new Float32Array(mapped)
          const candidateWords = new Uint32Array(mapped)
          let differingWords = 0
          let firstDifference: unknown
          for (let i = 0; i < candidateWords.length; i++)
            if (candidateWords[i] !== baselineWords[i]) {
              differingWords++
              firstDifference ??= {
                index: i,
                current: baselineWords[i],
                candidate: candidateWords[i],
              }
            }
          let maximumComparisonRatio = 0,
            maximumAbsoluteDifference = 0,
            differingPixelWords = 0,
            worstComparison: unknown
          for (let layer = 0; layer < 4; layer++)
            for (let y = 0; y < extent; y++)
              for (let x = 0; x < extent; x++) {
                const index =
                  Math.max(0, Math.min(height - 1, y - 1)) * width +
                  Math.max(0, Math.min(width - 1, (layer % 2) * tile + x - 1))
                const offset = (((layer * extent + y) * bytesPerRow) / 16 + x) * 4
                alphaError = Math.max(
                  alphaError,
                  Math.abs(actual[offset + 3] - input[index][3]),
                  Math.abs(actual[offset + 3] - baselineValues[offset + 3]),
                )
                for (let c = 0; c < 4; c++)
                  differingPixelWords += Number(
                    candidateWords[offset + c] !== baselineWords[offset + c],
                  )
                for (let c = 0; c < 3; c++) {
                  const baseline = baselineValues[offset + c]
                  const difference = Math.abs(actual[offset + c] - baseline)
                  const comparisonRatio = difference / (2e-6 + 2e-5 * Math.abs(baseline))
                  if (!Number.isFinite(comparisonRatio) || comparisonRatio > maximumComparisonRatio)
                    worstComparison = {
                      layer,
                      x,
                      y,
                      c,
                      current: baseline,
                      candidate: actual[offset + c],
                      currentWord: baselineWords[offset + c],
                      candidateWord: candidateWords[offset + c],
                      ratio: comparisonRatio,
                    }
                  maximumComparisonRatio = Math.max(maximumComparisonRatio, comparisonRatio)
                  maximumAbsoluteDifference = Math.max(maximumAbsoluteDifference, difference)
                  const reference = expected[Math.floor(layer / 2)][index][c]
                  const ratio =
                    Math.abs(actual[offset + c] - reference) / (2e-6 + 2e-5 * Math.abs(reference))
                  if (ratio > maximumRatio) {
                    maximumRatio = ratio
                    worst = {
                      space,
                      peak,
                      layer,
                      x,
                      y,
                      c,
                      source: input[index],
                      reference,
                      actual: actual[offset + c],
                    }
                  }
                }
              }
          expect(
            differingPixelWords,
            JSON.stringify({ kind, tile, space, peak, firstDifference }),
          ).toBe(0)
          maximumBaselineRatio = Math.max(maximumBaselineRatio, maximumComparisonRatio)
          kernelComparisons.push({
            space,
            peak,
            comparedPixels: 4 * extent * extent,
            differingWords,
            differingPixelWords,
            firstDifference,
            maximumAbsoluteDifference,
            maximumRatio: maximumComparisonRatio,
            worst: worstComparison,
          })
          // Sampling and encoding are verified separately using measured cached linear texels,
          // so reference-transform error cannot hide an interpolation or double-encoding error.
          await sampleReadback.mapAsync(GPUMapMode.READ)
          const samples = new Float32Array(sampleReadback.getMappedRange())
          const linear = (x: number, y: number, before: boolean) => {
            x = Math.max(0, Math.min(width - 1, x))
            const layer = Math.floor(x / tile) + (before ? 2 : 0)
            const offset = (((layer * extent + y + 1) * bytesPerRow) / 16 + (x % tile) + 1) * 4
            return Array.from(actual.slice(offset, offset + 4))
          }
          for (let i = 0; i < 12; i++) {
            const x = Math.floor(points[i % 6]),
              fraction = points[i % 6] - x
            const neighbors = [
              linear(x, 0, i >= 6),
              linear(x + 1, 0, i >= 6),
              linear(x, 1, i >= 6),
              linear(x + 1, 1, i >= 6),
            ]
            const weights = [
              (1 - fraction) * 0.75,
              fraction * 0.75,
              (1 - fraction) * 0.25,
              fraction * 0.25,
            ]
            const alpha = neighbors.reduce((sum, v, j) => sum + weights[j] * v[3], 0)
            alphaError = Math.max(alphaError, Math.abs(samples[i * 4 + 3] - alpha))
            for (let c = 0; c < 3; c++) {
              const rgb = alpha
                ? neighbors.reduce((sum, v, j) => sum + weights[j] * v[c] * v[3], 0) / alpha
                : 0
              const encoded = rgb <= 0.0031308 ? rgb * 12.92 : 1.055 * rgb ** (1 / 2.4) - 0.055
              maximumSampleRatio = Math.max(
                maximumSampleRatio,
                Math.abs(samples[i * 4 + c] - encoded) / (2e-6 + 2e-5 * Math.abs(encoded)),
              )
            }
          }
          sampleReadback.unmap()
          staging.unmap()
        }
      await writeFile(
        info.outputPath('conformance.json'),
        JSON.stringify(
          {
            kernel: kind,
            baselineKernel: baselineKernel.kind,
            tile,
            adapter: adapter!.info,
            maximumRatio,
            maximumSampleRatio,
            maximumBaselineRatio,
            kernelComparisons,
            alphaError,
            worst,
          },
          null,
          2,
        ),
      )
      expect(maximumRatio, JSON.stringify(worst)).toBeLessThanOrEqual(1)
      expect(maximumSampleRatio).toBeLessThanOrEqual(1)
      expect(maximumBaselineRatio).toBeLessThanOrEqual(1)
      expect(alphaError).toBe(0)
    } finally {
      for (const resource of [
        source,
        cached,
        uniform,
        tables,
        jobs,
        lookup,
        staging,
        sampled,
        sampleReadback,
      ])
        resource.destroy()
      device.destroy()
      retainedGpu = undefined
    }
  })
}
