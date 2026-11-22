// Research-only dark-channel dehazing. The experiment owns no production pixels.
import { RawGpuRenderer } from '../../../src/main/gpu/raw-renderer.ts'
import { detailLuminance } from '../../../src/shared/spatial-detail.ts'

const workgroupSize = 64
const workgroupsPerRow = 256
const invalidIndex = 0xffffffff

const shader = /* wgsl */ `
struct Params {
  nativeSize: vec2u,
  gridSize: vec2u,
  luminance: vec4f,
  airlight: vec4f,
  amount: f32,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> source: array<vec4u>;
@group(0) @binding(2) var<storage, read_write> coarse: array<vec4f>;
@group(0) @binding(3) var<storage, read> scalarIn: array<f32>;
@group(0) @binding(4) var<storage, read_write> scalarOut: array<f32>;
@group(0) @binding(5) var<storage, read_write> picks: array<vec4u>;
@group(0) @binding(6) var<storage, read> momentsIn: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> momentsOut: array<vec4f>;
@group(0) @binding(8) var<storage, read> coefficientsIn: array<vec2f>;
@group(0) @binding(9) var<storage, read_write> coefficientsOut: array<vec2f>;
@group(0) @binding(10) var<storage, read> coverage: array<f32>;
@group(0) @binding(11) var<storage, read_write> result: array<vec4u>;
@group(0) @binding(12) var<storage, read_write> invalid: array<atomic<u32>>;

fn flat(id: vec3u) -> u32 {
  return id.x + id.y * ${workgroupSize * workgroupsPerRow}u;
}

fn gridCount() -> u32 {
  return p.gridSize.x * p.gridSize.y;
}

fn gridPoint(index: u32) -> vec2i {
  return vec2i(i32(index % p.gridSize.x), i32(index / p.gridSize.x));
}

fn gridIndex(point: vec2i) -> u32 {
  let bounded = vec2u(clamp(point, vec2i(0), vec2i(p.gridSize) - 1));
  return bounded.y * p.gridSize.x + bounded.x;
}

fn isFinite(value: f32) -> bool {
  return (bitcast<u32>(value) & 0x7f800000u) != 0x7f800000u;
}

fn finiteRgb(value: vec3f) -> bool {
  return all((bitcast<vec3u>(value) & vec3u(0x7f800000u)) != vec3u(0x7f800000u));
}

fn luma(value: vec3f) -> f32 {
  return dot(max(vec3f(0), value), p.luminance.rgb);
}

@compute @workgroup_size(${workgroupSize})
fn downsample(@builtin(global_invocation_id) id: vec3u) {
  let index = flat(id);
  if (index >= gridCount()) { return; }
  let origin = vec2u(gridPoint(index)) * 4u;
  var values = vec3f(0);
  var count = 0u;
  for (var y = 0u; y < 4u; y++) {
    for (var x = 0u; x < 4u; x++) {
      let point = min(origin + vec2u(x, y), p.nativeSize - 1u);
      let pixel = bitcast<vec4f>(source[point.y * p.nativeSize.x + point.x]);
      if (pixel.a == 0.) { continue; }
      if (!(pixel.a > 0. && pixel.a <= 1.) || !finiteRgb(pixel.rgb)) {
        atomicAdd(&invalid[0], 1u);
        continue;
      }
      values += pixel.rgb;
      count++;
    }
  }
  let average = values / f32(max(1u, count));
  if (!finiteRgb(average)) { atomicAdd(&invalid[0], 1u); }
  coarse[index] = vec4f(average, 0.);
}

fn darkAt(point: vec2i, normalized: bool) -> f32 {
  var rgb = max(coarse[gridIndex(point)].rgb, vec3f(0));
  if (normalized) { rgb /= p.airlight.rgb; }
  return min(min(rgb.r, rgb.g), rgb.b);
}

fn darkHorizontal(index: u32, normalized: bool) {
  if (index >= gridCount()) { return; }
  let point = gridPoint(index);
  var darkest = darkAt(point, normalized);
  for (var delta = -7; delta <= 7; delta++) {
    darkest = min(darkest, darkAt(point + vec2i(delta, 0), normalized));
  }
  scalarOut[index] = darkest;
}

@compute @workgroup_size(${workgroupSize})
fn rawDarkX(@builtin(global_invocation_id) id: vec3u) {
  darkHorizontal(flat(id), false);
}

@compute @workgroup_size(${workgroupSize})
fn normalizedDarkX(@builtin(global_invocation_id) id: vec3u) {
  darkHorizontal(flat(id), true);
}

@compute @workgroup_size(${workgroupSize})
fn darkY(@builtin(global_invocation_id) id: vec3u) {
  let index = flat(id);
  if (index >= gridCount()) { return; }
  let point = gridPoint(index);
  var darkest = scalarIn[index];
  for (var delta = -7; delta <= 7; delta++) {
    darkest = min(darkest, scalarIn[gridIndex(point + vec2i(0, delta))]);
  }
  scalarOut[index] = darkest;
}

var<workgroup> candidates: array<vec4u, ${workgroupSize}>;

fn better(candidate: vec4u, current: vec4u) -> bool {
  let c = bitcast<vec2f>(candidate.xy);
  let b = bitcast<vec2f>(current.xy);
  return c.x > b.x || (c.x == b.x && (c.y > b.y ||
    (c.y == b.y && candidate.z < current.z)));
}

@compute @workgroup_size(${workgroupSize})
fn selectAirlight(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) lane: u32,
  @builtin(workgroup_id) group: vec3u,
) {
  let index = flat(id);
  candidates[lane] = vec4u(0u, 0u, ${invalidIndex}u, 0u);
  if (index < gridCount()) {
    let brightness = luma(coarse[index].rgb);
    if (!isFinite(brightness)) {
      atomicAdd(&invalid[0], 1u);
    } else {
      candidates[lane] = vec4u(bitcast<u32>(scalarIn[index]), bitcast<u32>(brightness), index, 0u);
    }
  }
  workgroupBarrier();
  for (var step = ${workgroupSize / 2}u; step > 0u; step /= 2u) {
    if (lane < step && better(candidates[lane + step], candidates[lane])) {
      candidates[lane] = candidates[lane + step];
    }
    workgroupBarrier();
  }
  if (lane == 0u && candidates[0].z != ${invalidIndex}u) {
    picks[group.x + group.y * ${workgroupsPerRow}u] = candidates[0];
  }
}

@compute @workgroup_size(${workgroupSize})
fn moments(@builtin(global_invocation_id) id: vec3u) {
  let index = flat(id);
  if (index >= gridCount()) { return; }
  let guide = luma(coarse[index].rgb) / p.airlight.a;
  let transmission = 1. - .95 * clamp(scalarIn[index], 0., 1.);
  let squared = guide * guide;
  let cross = guide * transmission;
  if (!isFinite(squared) || !isFinite(cross)) { atomicAdd(&invalid[0], 1u); }
  momentsOut[index] = vec4f(guide, transmission, squared, cross);
}

fn averageMoments(index: u32, axis: vec2i) {
  if (index >= gridCount()) { return; }
  let point = gridPoint(index);
  var total = vec4f(0);
  for (var delta = -8; delta <= 8; delta++) {
    total += momentsIn[gridIndex(point + delta * axis)];
  }
  momentsOut[index] = total / 17.;
}

@compute @workgroup_size(${workgroupSize})
fn momentsX(@builtin(global_invocation_id) id: vec3u) {
  averageMoments(flat(id), vec2i(1, 0));
}

@compute @workgroup_size(${workgroupSize})
fn momentsY(@builtin(global_invocation_id) id: vec3u) {
  averageMoments(flat(id), vec2i(0, 1));
}

@compute @workgroup_size(${workgroupSize})
fn fit(@builtin(global_invocation_id) id: vec3u) {
  let index = flat(id);
  if (index >= gridCount()) { return; }
  let stats = momentsIn[index];
  let variance = max(0., stats.z - stats.x * stats.x);
  let slope = (stats.w - stats.x * stats.y) / (variance + .001);
  coefficientsOut[index] = vec2f(slope, stats.y - slope * stats.x);
}

fn averageCoefficients(index: u32, axis: vec2i) {
  if (index >= gridCount()) { return; }
  let point = gridPoint(index);
  var total = vec2f(0);
  for (var delta = -8; delta <= 8; delta++) {
    total += coefficientsIn[gridIndex(point + delta * axis)];
  }
  coefficientsOut[index] = total / 17.;
}

@compute @workgroup_size(${workgroupSize})
fn coefficientsX(@builtin(global_invocation_id) id: vec3u) {
  averageCoefficients(flat(id), vec2i(1, 0));
}

@compute @workgroup_size(${workgroupSize})
fn coefficientsY(@builtin(global_invocation_id) id: vec3u) {
  averageCoefficients(flat(id), vec2i(0, 1));
}

fn nativeCoefficients(index: u32) -> vec2f {
  let pixel = vec2f(f32(index % p.nativeSize.x), f32(index / p.nativeSize.x));
  let position = clamp((pixel + .5) / 4. - .5, vec2f(0), vec2f(p.gridSize - 1u));
  let base = vec2i(floor(position));
  let fraction = position - vec2f(base);
  let top = mix(coefficientsIn[gridIndex(base)], coefficientsIn[gridIndex(base + vec2i(1, 0))], fraction.x);
  let bottom = mix(coefficientsIn[gridIndex(base + vec2i(0, 1))], coefficientsIn[gridIndex(base + vec2i(1, 1))], fraction.x);
  return mix(top, bottom, fraction.y);
}

@compute @workgroup_size(${workgroupSize})
fn composite(@builtin(global_invocation_id) id: vec3u) {
  let index = flat(id);
  if (index >= p.nativeSize.x * p.nativeSize.y) { return; }
  let bits = source[index];
  let value = bitcast<vec4f>(bits);
  let opacity = coverage[index];
  if (!(opacity >= 0. && opacity <= 1.)) {
    atomicAdd(&invalid[0], 1u);
    return;
  }
  if (p.amount == 0. || opacity == 0. || value.a == 0.) {
    result[index] = bits;
    return;
  }

  var local: vec3f;
  if (p.amount > 0.) {
    let slopeIntercept = nativeCoefficients(index);
    let guide = luma(value.rgb) / p.airlight.a;
    let estimate = slopeIntercept.x * guide + slopeIntercept.y;
    if (!isFinite(estimate)) {
      atomicAdd(&invalid[0], 1u);
      return;
    }
    let transmission = clamp(estimate, .5, 1.);
    local = value.rgb + p.amount * (value.rgb - p.airlight.rgb) * (1. / transmission - 1.);
  } else {
    local = value.rgb + .35 * abs(p.amount) * (p.airlight.rgb - value.rgb);
  }
  let rgb = value.rgb + opacity * (local - value.rgb);
  if (!finiteRgb(rgb)) { atomicAdd(&invalid[0], 1u); }
  result[index] = vec4u(bitcast<vec3u>(rgb), bits.a);
}
`

function selectAirlight(records) {
  const floats = new Float32Array(records)
  const words = new Uint32Array(records)
  let index = invalidIndex
  let darkest = -Infinity
  let brightest = -Infinity
  for (let row = 0; row < words.length; row += 4) {
    const dark = floats[row],
      luma = floats[row + 1],
      pixel = words[row + 2]
    if (
      dark > darkest ||
      (dark === darkest && (luma > brightest || (luma === brightest && pixel < index)))
    ) {
      index = pixel
      darkest = dark
      brightest = luma
    }
  }
  return index
}

export async function createDehazeGpu() {
  if (process.versions.electron) throw new Error('Dehaze research requires isolated Node.')
  const renderer = new RawGpuRenderer()
  let device, adapter, module
  try {
    ;({ device, adapter } = await renderer.mergeDevice())
    module = device.createShaderModule({ label: 'Masked Dehaze research', code: shader })
    const errors = (await module.getCompilationInfo()).messages.filter(
      (message) => message.type === 'error',
    )
    if (errors.length)
      throw new Error(errors.map((error) => `${error.lineNum}: ${error.message}`).join('\n'))
  } catch (error) {
    await renderer.close()
    throw error
  }

  const { GPUBufferUsage, GPUMapMode } = globalThis
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
  const readable = GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
  const programs = new Map()
  let frame, pending, closing

  function release(state) {
    for (const buffer of state.buffers) buffer.destroy()
    state.buffers.clear()
    if (frame === state) frame = undefined
  }

  function allocate(state, size, usage) {
    if (
      size > device.limits.maxBufferSize ||
      (usage & GPUBufferUsage.STORAGE && size > device.limits.maxStorageBufferBindingSize)
    ) {
      throw new Error('Dehaze buffer exceeds actual device limits.')
    }
    const buffer = device.createBuffer({ size, usage })
    state.buffers.add(buffer)
    return buffer
  }

  async function dispatch(encoder, name, uniform, bindings, count) {
    if (!programs.has(name)) {
      programs.set(
        name,
        device.createComputePipelineAsync({
          label: `Dehaze ${name}`,
          layout: 'auto',
          compute: { module, entryPoint: name },
        }),
      )
    }
    const pipeline = await programs.get(name)
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [[0, uniform], ...bindings].map(([binding, buffer]) => ({
        binding,
        resource: { buffer },
      })),
    })
    const workgroups = Math.ceil(count / workgroupSize)
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.dispatchWorkgroups(
      Math.min(workgroupsPerRow, workgroups),
      Math.ceil(workgroups / workgroupsPerRow),
    )
    pass.end()
  }

  function writeUniform(state, amount = 0) {
    const bytes = new ArrayBuffer(64)
    const unsigned = new Uint32Array(bytes)
    const floats = new Float32Array(bytes)
    unsigned.set([state.width, state.height, state.gridWidth, state.gridHeight])
    floats.set(state.luminance, 4)
    if (state.airlight) floats.set([...state.airlight, state.airlightLuminance], 8)
    floats[12] = amount / 100
    device.queue.writeBuffer(state.uniform, 0, bytes)
  }

  async function submit(encoder, signal) {
    signal.throwIfAborted()
    device.queue.submit([encoder.finish()])
    await device.queue.onSubmittedWorkDone()
    signal.throwIfAborted()
  }

  async function read(buffer) {
    await buffer.mapAsync(GPUMapMode.READ)
    try {
      return buffer.getMappedRange().slice(0)
    } finally {
      buffer.unmap()
    }
  }

  async function requireValid(state, signal, message) {
    const encoder = device.createCommandEncoder()
    encoder.copyBufferToBuffer(state.invalid, 0, state.invalidRead, 0, 4)
    await submit(encoder, signal)
    if (new Uint32Array(await read(state.invalidRead))[0] !== 0) throw new Error(message)
  }

  async function scoped(operation) {
    device.pushErrorScope('internal')
    device.pushErrorScope('out-of-memory')
    device.pushErrorScope('validation')
    let output, failure
    try {
      output = await operation()
    } catch (error) {
      failure = error
    }
    await device.queue.onSubmittedWorkDone().catch(() => undefined)
    const validation = await device.popErrorScope()
    const memory = await device.popErrorScope()
    const internal = await device.popErrorScope()
    if (failure) throw failure
    const error = validation ?? memory ?? internal
    if (error) throw new Error(`Dehaze GPU failed: ${error.message}`)
    return output
  }

  function exclusive(operation) {
    if (closing) throw new Error('Dehaze GPU owner is closed.')
    if (pending) throw new Error('Another Dehaze GPU operation is active.')
    pending = Promise.resolve()
      .then(operation)
      .finally(() => {
        pending = undefined
      })
    return pending
  }

  function admit({ data, width, height, primaries, admission }) {
    const pixels = width * height
    if (
      !(data instanceof Float32Array) ||
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      pixels > 24_000_000 ||
      data.length !== pixels * 4 ||
      (primaries !== 'rec2020' && primaries !== 'srgb')
    ) {
      throw new Error('Invalid or oversized native Dehaze frame.')
    }
    if (!admission?.policy || !admission.reservation)
      throw new Error('Missing Dehaze resource admission.')
    const gridWidth = Math.ceil(width / 4),
      gridHeight = Math.ceil(height / 4)
    const coarsePixels = gridWidth * gridHeight
    const inputBytes = pixels * 16
    const coverageBytes = pixels * 4
    const pickBytes = Math.ceil(coarsePixels / workgroupSize) * 16
    const estimatedGpuBytes =
      3 * inputBytes + coverageBytes + 72 * coarsePixels + 2 * pickBytes + 1024 ** 2
    const estimatedRamBytes =
      data.buffer.byteLength + 5 * inputBytes + 2 * coverageBytes + 1024 ** 2
    if (
      !(
        estimatedGpuBytes + admission.reservation.vramBytes <=
        admission.policy.vram.effectiveBytes
      ) ||
      !(estimatedRamBytes + admission.reservation.ramBytes <= admission.policy.ram.effectiveBytes)
    ) {
      throw new Error('Automatic resource policy refuses research Dehaze buffers.')
    }
    return {
      width,
      height,
      pixels,
      gridWidth,
      gridHeight,
      coarsePixels,
      inputBytes,
      coverageBytes,
      pickBytes,
      luminance: detailLuminance(primaries),
      estimatedGpuBytes,
      estimatedRamBytes,
      buffers: new Set(),
    }
  }

  async function prepareFrame(state, data, signal) {
    const started = performance.now()
    const { pixels, coarsePixels, inputBytes, coverageBytes, pickBytes } = state
    state.uniform = allocate(state, 64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    state.source = allocate(state, inputBytes, storage)
    state.result = allocate(state, inputBytes, storage)
    state.resultRead = allocate(state, inputBytes, readable)
    state.coverage = allocate(state, coverageBytes, storage)
    state.invalid = allocate(state, 4, storage)
    state.invalidRead = allocate(state, 4, readable)
    const coarse = allocate(state, 16 * coarsePixels, storage)
    const darkX = allocate(state, 4 * coarsePixels, storage)
    const dark = allocate(state, 4 * coarsePixels, storage)
    const picks = allocate(state, pickBytes, storage)
    const picksRead = allocate(state, pickBytes, readable)
    const airlightRead = allocate(state, 16, readable)
    const moments = allocate(state, 16 * coarsePixels, storage)
    const momentsScratch = allocate(state, 16 * coarsePixels, storage)
    const coefficients = allocate(state, 8 * coarsePixels, storage)
    const coefficientsScratch = allocate(state, 8 * coarsePixels, storage)
    state.coefficients = coefficients

    device.queue.writeBuffer(state.source, 0, data)
    writeUniform(state)
    let encoder = device.createCommandEncoder()
    const invoke = (name, bindings) =>
      dispatch(encoder, name, state.uniform, bindings, coarsePixels)
    await invoke('downsample', [
      [1, state.source],
      [2, coarse],
      [12, state.invalid],
    ])
    await invoke('rawDarkX', [
      [2, coarse],
      [4, darkX],
    ])
    await invoke('darkY', [
      [3, darkX],
      [4, dark],
    ])
    await invoke('selectAirlight', [
      [2, coarse],
      [3, dark],
      [5, picks],
      [12, state.invalid],
    ])
    encoder.copyBufferToBuffer(picks, 0, picksRead, 0, pickBytes)
    await submit(encoder, signal)
    await requireValid(state, signal, 'Invalid Dehaze source pixels or airlight analysis.')
    const selected = selectAirlight(await read(picksRead))
    if (selected >= coarsePixels) throw new Error('No valid Dehaze airlight cell was found.')
    encoder = device.createCommandEncoder()
    encoder.copyBufferToBuffer(coarse, selected * 16, airlightRead, 0, 16)
    await submit(encoder, signal)
    const airlight = [...new Float32Array(await read(airlightRead)).subarray(0, 3)]
    if (!airlight.every((channel) => Number.isFinite(channel) && channel > 0)) {
      throw new Error('Dehaze airlight must be finite and positive in every channel.')
    }
    state.airlight = airlight
    state.airlightLuminance = Math.fround(
      airlight.reduce((sum, channel, i) => sum + channel * state.luminance[i], 0),
    )
    if (!(state.airlightLuminance > 0 && Number.isFinite(state.airlightLuminance))) {
      throw new Error('Dehaze airlight luminance must be finite and positive.')
    }

    writeUniform(state)
    encoder = device.createCommandEncoder()
    await invoke('normalizedDarkX', [
      [2, coarse],
      [4, darkX],
    ])
    await invoke('darkY', [
      [3, darkX],
      [4, dark],
    ])
    await invoke('moments', [
      [2, coarse],
      [3, dark],
      [7, moments],
      [12, state.invalid],
    ])
    await invoke('momentsX', [
      [6, moments],
      [7, momentsScratch],
    ])
    await invoke('momentsY', [
      [6, momentsScratch],
      [7, moments],
    ])
    await invoke('fit', [
      [6, moments],
      [9, coefficients],
    ])
    await invoke('coefficientsX', [
      [8, coefficients],
      [9, coefficientsScratch],
    ])
    await invoke('coefficientsY', [
      [8, coefficientsScratch],
      [9, coefficients],
    ])
    await submit(encoder, signal)
    await requireValid(state, signal, 'Nonfinite Dehaze transmission input.')

    for (const scratch of [
      coarse,
      darkX,
      dark,
      picks,
      picksRead,
      airlightRead,
      moments,
      momentsScratch,
      coefficientsScratch,
    ]) {
      scratch.destroy()
      state.buffers.delete(scratch)
    }
    return Object.freeze({
      adapter,
      pixels,
      gridWidth: state.gridWidth,
      gridHeight: state.gridHeight,
      airlightGridIndex: selected,
      estimatedGpuBytes: state.estimatedGpuBytes,
      estimatedRamBytes: state.estimatedRamBytes,
      preparationMs: performance.now() - started,
    })
  }

  async function applyFrame(state, { amount, coverage }, signal) {
    if (!Number.isInteger(amount) || amount < -100 || amount > 100)
      throw new Error('Invalid Dehaze amount.')
    if (!(coverage instanceof Float32Array) || coverage.length !== state.pixels) {
      throw new Error('Dehaze coverage must match the native source grid.')
    }
    signal.throwIfAborted()
    device.queue.writeBuffer(state.coverage, 0, coverage)
    writeUniform(state, amount)
    const encoder = device.createCommandEncoder()
    encoder.clearBuffer(state.invalid)
    await dispatch(
      encoder,
      'composite',
      state.uniform,
      [
        [1, state.source],
        [8, state.coefficients],
        [10, state.coverage],
        [11, state.result],
        [12, state.invalid],
      ],
      state.pixels,
    )
    encoder.copyBufferToBuffer(state.result, 0, state.resultRead, 0, state.inputBytes)
    await submit(encoder, signal)
    await requireValid(state, signal, 'Invalid Dehaze coverage or nonfinite result.')
    const output = new Float32Array(await read(state.resultRead))
    signal.throwIfAborted()
    return output
  }

  return {
    adapter,
    prepare(job, signal) {
      return exclusive(async () => {
        signal.throwIfAborted()
        if (frame) throw new Error('Close the prepared Dehaze frame before replacing it.')
        const state = admit(job)
        frame = state
        try {
          const diagnostics = await scoped(() => prepareFrame(state, job.data, signal))
          return {
            airlight: Object.freeze([...state.airlight]),
            diagnostics,
            apply(job, signal) {
              return exclusive(async () => {
                if (frame !== state) throw new Error('Dehaze frame is closed.')
                try {
                  return await scoped(() => applyFrame(state, job, signal))
                } catch (error) {
                  release(state)
                  throw error
                }
              })
            },
            async close() {
              if (frame === state) await pending?.catch(() => undefined)
              if (frame === state) release(state)
            },
          }
        } catch (error) {
          release(state)
          throw error
        }
      })
    },
    close() {
      closing ??= (async () => {
        await pending?.catch(() => undefined)
        if (frame) release(frame)
        await renderer.close()
      })()
      return closing
    },
  }
}
