// Ordered Texture boundaries share production point/color/coverage WGSL.
import { RawGpuRenderer } from './raw-renderer.ts'
import { exportShader } from './point-renderer.ts'
import { authoredOutputShader } from '../../shared/authored-output-wgsl.ts'
import { neutralAdjustments, srgbTransform } from '../../shared/adjustments.ts'
import { creativeColorActive, prepareCreativeColor } from '../../shared/creative-color.ts'
import { packCreativeColor } from '../../shared/creative-color-gpu.ts'
import { preparedToneCurves } from '../../shared/tone-curves.ts'
import { packToneCurves } from '../../shared/tone-curves-gpu.ts'
import { exportPrecisionData } from '../export/precision-wgsl.ts'
import { maskBaseAtlasPlan, packLocalMasks } from '../../shared/masks-gpu.ts'
import { validateExportAdmission } from '../../shared/export-resources.ts'
import { textureGridFits } from '../processing/texture-grid.ts'
import { prepareNativeMaskEdges } from '../mask-edges/native.ts'
import { createMaskBaseAtlas } from './mask-bases.ts'
import { createTextureGpu } from './masked-texture.mjs'
import { fitTextureControls, fitTextureWgsl } from '../../shared/fit-texture.ts'

const check = (condition, message) => {
  if (!condition) throw new Error(`Ordered Texture point: ${message}`)
}
const bytesOf = (view) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
const copyWords = (data) => new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)

function shape(job) {
  const { width, height } = job
  check(
    textureGridFits(width, height, job.domain === 'scene-linear'),
    'invalid/oversized native grid; no lower-resolution retry',
  )
  return width * height
}
function rgba(data, pixels) {
  check(data instanceof Float32Array && data.length === pixels * 4, 'invalid Float32 RGBA frame')
}
function coverage(data, pixels) {
  check(data instanceof Float32Array && data.length === pixels, 'invalid coverage grid')
  check(
    data.every((value) => Number.isFinite(value) && value >= 0 && value <= 1),
    'invalid coverage values',
  )
}
function parameters(job, pixels) {
  const values = new Float32Array(48),
    adjustments = job.adjustments ?? neutralAdjustments,
    transform = job.transform ?? srgbTransform
  check(
    Number.isFinite(transform.white) &&
      transform.white > 0 &&
      Number.isFinite(transform.threshold) &&
      transform.threshold > 0 &&
      Number.isFinite(transform.offset) &&
      transform.offset >= 0 &&
      typeof transform.quantize === 'boolean',
    'invalid authored transform',
  )
  values.set([pixels, 0, job.width, 0], 0)
  values.set(
    [adjustments.exposureEv, adjustments.contrast, adjustments.highlights, adjustments.shadows],
    8,
  )
  values.set([adjustments.whites, adjustments.blacks], 12)
  values.set(
    [transform.white, transform.threshold, transform.offset, Number(transform.quantize)],
    32,
  )
  values.set([adjustments.saturation, adjustments.vibrance], 44)
  if (job.whiteBalance) {
    check(
      job.whiteBalance.length === 9 && job.whiteBalance.every(Number.isFinite),
      'invalid white-balance matrix',
    )
    values[19] = 1
    for (let row = 0; row < 3; row++)
      values.set(job.whiteBalance.slice(row * 3, row * 3 + 3), 20 + row * 4)
  }
  check(values.every(Number.isFinite), 'nonfinite global parameters')
  return values
}

function productionPrefix(domain, adjustments, useMasks, bases = false) {
  check(['raster', 'scene-linear', 'authored-hdr'].includes(domain), 'unsupported point domain')
  const color = prepareCreativeColor(adjustments),
    creative = creativeColorActive(color),
    compiledCurves = preparedToneCurves(adjustments.curves),
    curves = !compiledCurves.identity
  let source =
    domain !== 'scene-linear'
      ? authoredOutputShader(
          false,
          false,
          creative,
          { domain, preserveAlpha: true },
          64,
          curves,
          useMasks,
          bases,
        )
      : exportShader(false, false, 64, false, creative, true, curves, useMasks, bases)
  const marker = '@compute @workgroup_size('
  check(source.includes(marker), 'actual production point entry is unavailable')
  source = source.slice(0, source.indexOf(marker))
  return { source, creative, curves, color, compiledCurves }
}

function proofControls(destination, inPlace) {
  return `
struct ProofControl { size:vec4u }
@group(0) @binding(7) var<uniform> proof:ProofControl;
${destination ? '@group(0) @binding(9) var composed:texture_storage_2d<rgba32float,write>;' : ''}
${inPlace ? '@group(0) @binding(9) var<storage,read_write> accumulated:array<vec4f>;' : ''}
fn proofFinite(rgb:vec3f)->bool { return all((bitcast<vec3u>(rgb)&vec3u(0x7f800000u))!=vec3u(0x7f800000u)); }
fn proofStore(index:u32,rgb:vec3f,alpha:f32) {
 let bits=bitcast<u32>(alpha);
 if(!proofFinite(rgb)||(bits&0x7fffffffu)>0x3f800000u||((bits&0x80000000u)!=0u&&bits!=0x80000000u)){atomicAdd(&result.peak,1u);}
 ${
   destination
     ? 'textureStore(composed,vec2u(index%proof.size.y,index/proof.size.y),vec4f(rgb,alpha));'
     : inPlace
       ? 'accumulated[index]=vec4f(rgb,alpha);'
       : `result.values[index*4u]=bitcast<u32>(rgb.r);
 result.values[index*4u+1u]=bitcast<u32>(rgb.g);
 result.values[index*4u+2u]=bitcast<u32>(rgb.b);
 result.values[index*4u+3u]=bitcast<u32>(alpha);`
 }
}
`
}
const numericDeclaration = '@group(0) @binding(8) var<storage,read> numericCoverage:array<f32>;'

// The full shader's helper/parameter declarations remain the actual producer's.
function shaderFor(
  kind,
  domain,
  prefix,
  numeric,
  resident = false,
  textured = false,
  fit = false,
  destination = false,
) {
  // A native Texture candidate has already been filtered into a separate
  // plane. Only projected Texture reads *neighbours* of the preceding root.
  const inPlace = kind === 'root' && resident && !fit
  const controlsDeclaration = proofControls(destination, inPlace)
  const scene = domain !== 'raster',
    white = scene ? '1.' : 'u.values[8].x'
  const globalExpression =
    domain === 'scene-linear'
      ? 'adjusted(pixel.rgb)'
      : domain === 'authored-hdr'
        ? 'hdr_adjusted(pixel.rgb)'
        : 'rasterAdjusted(pixel.rgb,u.values[2],u.values[3].xy,u.values[11].xy,u.values[8].x)'
  if (kind === 'probe')
    return `${prefix.source}
${controlsDeclaration}
@group(0) @binding(5) var<storage,read> roots:array<u32>;
@group(0) @binding(6) var<storage,read_write> nonempty:array<atomic<u32>>;
@compute @workgroup_size(64) fn probeCoverage(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x+gid.y*16384u;if(i>=proof.size.x){return;}
 let index=roots[gid.z];
 let amount=maskCoverage(index,maskCanonical(vec2f(f32(i%proof.size.y)+.5,f32(i/proof.size.y)+.5)));
 if(amount>0.){atomicStore(&nonempty[gid.z],1u);}
}`
  if (kind === 'global')
    return `${prefix.source}
${controlsDeclaration}
@compute @workgroup_size(64) fn proofGlobal(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x+gid.y*16384u;if(i>=proof.size.x){return;}
 let pixel=input[i];proofStore(i,${globalExpression},pixel.a);
}`
  if (kind === 'legacy')
    return `${prefix.source}
${controlsDeclaration}
${numeric ? numericDeclaration : ''}
${
  resident
    ? `@group(0) @binding(5) var<storage,read> ordered:array<vec4f>;
@group(0) @binding(6) var<storage,read> combined:array<f32>;`
    : ''
}
@compute @workgroup_size(64) fn proofLegacy(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x+gid.y*16384u;if(i>=proof.size.x){return;}
 let pixel=input[i];var rgb=${globalExpression};
 let point=maskCanonical(vec2f(f32(i%proof.size.y)+.5,f32(i/proof.size.y)+.5));
 ${
   numeric
     ? `
 for(var remaining=u32(maskData[0].x);remaining>0u;remaining--){
  let index=remaining-1u;let offset=6u+index*12u;let descriptor=maskData[offset];
  if(descriptor.z==0.||!maskPointActive(offset)){continue;}
  let amount=numericCoverage[index*proof.size.x+i];
  if(amount>0.){
   let changed=maskPointEdits(rgb,offset,${white},${scene});
   if(!localMaskFinite(changed)){atomicAdd(&result.peak,1u);}
   rgb=mix(rgb,changed,amount);
  }
 }`
     : `rgb=applyLocalMasks(rgb,vec2f(f32(i%proof.size.y)+.5,f32(i/proof.size.y)+.5),${white},${scene});`
 }
 ${
   resident
     ? `if(!proofFinite(rgb)){atomicAdd(&result.peak,1u);}
 if(combined[i]>0. && pixel.a>0.){rgb=ordered[i].rgb;}`
     : ''
 }
 proofStore(i,rgb,pixel.a);
}`
  return `${prefix.source}
${controlsDeclaration}
${fit ? fitTextureWgsl : inPlace && !textured ? '' : '@group(0) @binding(5) var<storage,read> candidate:array<vec4u>;'}
@group(0) @binding(6) var<storage,read_write> coverageResult:array<f32>;
${numeric ? numericDeclaration : ''}
@compute @workgroup_size(64) fn proofRoot(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x+gid.y*16384u;if(i>=proof.size.x){return;}
 let previous=${inPlace ? 'accumulated' : 'input'}[i];let index=proof.size.w;let offset=6u+index*12u;
 let descriptor=maskData[offset];
 var amount=0.;if(descriptor.z!=0.){amount=${numeric ? 'numericCoverage[i]' : 'maskCoverage(index,maskCanonical(vec2f(f32(i%proof.size.y)+.5,f32(i/proof.size.y)+.5)))'};}
 ${!resident ? 'coverageResult[i]=amount;' : textured ? 'coverageResult[i]=max(coverageResult[i],amount);' : ''}
 if(amount==0.){proofStore(i,previous.rgb,previous.a);return;}
 var changed=${fit ? 'fitCandidate(i,previous)' : inPlace && !textured ? 'previous.rgb' : 'bitcast<vec4f>(candidate[i]).rgb'};
 // Texture alone bypasses hidden RGB; legacy local point edits still execute.
 if(previous.a==0.){changed=previous.rgb;}
 changed=maskPointEdits(changed,offset,${white},${scene});
 if(!localMaskFinite(changed)){atomicAdd(&result.peak,1u);}
 proofStore(i,mix(previous.rgb,changed,amount),previous.a);
}`
}

// Compiled programs depend on device, WGSL and bindings, not on photo data.
// Neither the pipeline cache nor its keys retain image or mask resources.
const devicePipelines = new WeakMap()

function compilePoint(device, key, { shader, entry, layoutEntries }, timings) {
  let pipelines = devicePipelines.get(device)
  if (!pipelines) {
    pipelines = new Map()
    devicePipelines.set(device, pipelines)
  }
  const cached = pipelines.get(key)
  if (cached) return cached
  if (timings) timings.pointCompiles = (timings.pointCompiles ?? 0) + 1
  const pending = (async () => {
    const module = device.createShaderModule({ code: shader })
    const errors = (await module.getCompilationInfo()).messages.filter((x) => x.type === 'error')
    check(
      errors.length === 0,
      errors.map((x) => `${x.lineNum}:${x.linePos} ${x.message}`).join('\n'),
    )
    const bindGroupLayout = device.createBindGroupLayout({ entries: layoutEntries })
    return device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] }),
      compute: { module, entryPoint: entry },
    })
  })()
  if (pipelines.size >= 16) pipelines.delete(pipelines.keys().next().value)
  pipelines.set(key, pending)
  void pending.catch(() => {
    if (pipelines.get(key) === pending) pipelines.delete(key)
  })
  return pending
}

/** Only an editable Fit holds this owner between calls. It supplies the
 * same immutable projected mask packet, never the changing EV/WB values. */
export async function createOrderedPointGpu(borrowed, programs) {
  check(!process.versions.electron, 'requires isolated Node')
  const renderer = borrowed ? undefined : new RawGpuRenderer()
  let device, adapter
  try {
    ;({ device, adapter } = borrowed ?? (await renderer.mergeDevice()))
  } catch (error) {
    await renderer?.close()
    throw error
  }
  const { GPUBufferUsage: usage, GPUMapMode: mapMode } = globalThis
  let closed = false,
    active
  let retainedMasks
  async function masks(job, signal) {
    const input = job.maskParameters ?? { localMasks: [] }
    check(Array.isArray(input.localMasks), 'missing resolved mask roots')
    if (
      retainedMasks?.input === input &&
      retainedMasks.width === job.width &&
      retainedMasks.height === job.height
    )
      return retainedMasks
    retainedMasks?.texture?.destroy()
    retainedMasks = undefined
    const size = input.maskGeometry
      ? { width: input.maskGeometry.canonicalWidth, height: input.maskGeometry.canonicalHeight }
      : { width: job.width, height: job.height }
    const prepared = await prepareNativeMaskEdges(
      device,
      { ...neutralAdjustments, ...input },
      size.width,
      size.height,
      Math.min(
        2 * 1024 ** 3,
        job.admission.policy.vram.effectiveBytes - job.admission.reservation.vramBytes,
      ),
      { signal, edgeAdmission: job.admission, cache: job.edgeCache },
    )
    const parameters = prepared.adjustments
    const plan = maskBaseAtlasPlan(parameters, true)
    retainedMasks = {
      input,
      width: job.width,
      height: job.height,
      parameters,
      plan,
      packed: packLocalMasks(parameters, { width: job.width, height: job.height }, true),
    }
    if (job.retainFitAtlas || job.groupFitRoots || job.timings)
      retainedMasks.ramBytes =
        retainedMasks.packed.byteLength + JSON.stringify(parameters).length * 2
    return retainedMasks
  }

  async function execute(job, signal, spec) {
    check(!closed && !active, 'owner is closed or already executing')
    signal ??= new AbortController().signal
    signal.throwIfAborted()
    validateExportAdmission(job.admission)
    const batch = spec.group
    const buffers = [],
      make = (size, flags, binding) => {
        size = Math.max(4, size)
        check(
          size <= device.limits.maxBufferSize &&
            (!(flags & usage.STORAGE) || size <= device.limits.maxStorageBufferBindingSize),
          'actual device buffer limit exceeded',
        )
        const owned = batch?.inputs.get(binding)
        if (owned) {
          check(owned.size === size && owned.usage === flags, 'inconsistent projected root binding')
          return owned
        }
        const value = device.createBuffer({ size, usage: flags })
        if (batch) batch.inputs.set(binding, value)
        else buffers.push(value)
        return value
      }
    const storage = usage.STORAGE | usage.COPY_DST | usage.COPY_SRC
    const partsOf = (input) => (input.buffer ? [] : (input.parts ?? [input.data]))
    const inputBytes = spec.inputs.reduce(
      (n, input) =>
        n +
        Math.max(
          4,
          partsOf(input).reduce((sum, part) => sum + part.byteLength, 0),
        ),
      0,
    )
    let gpuBytes =
      inputBytes +
      spec.outputs.reduce((n, x) => n + (x.buffer ? 0 : x.bytes + (x.copyTo ? 4 : x.bytes)), 0) +
      (spec.maskAtlas?.texture ? 0 : (spec.maskAtlas?.plan.bytes ?? 0))
    // On the last native pass only, the consumed prefix can receive
    // the output instead of allocating a concurrent full readback.
    if (
      spec.recycle &&
      gpuBytes + job.admission.reservation.vramBytes > job.admission.policy.vram.effectiveBytes
    ) {
      spec.outputs[0].copyTo = spec.recycle
      gpuBytes -= spec.outputs[0].bytes - 4 // still read the status word
    }
    const backings = [...new Set(spec.inputs.flatMap(partsOf).map((part) => part.buffer))]
    const ramBytes =
      backings.reduce((n, b) => n + b.byteLength, 0) +
      inputBytes +
      spec.outputs.reduce((n, x) => n + (x.buffer ? 0 : (x.copyTo ? 4 : x.bytes) * 3), 0) +
      1024 ** 2 +
      (spec.maskAtlas
        ? spec.maskAtlas.plan.decodeBytes +
          spec.maskAtlas.plan.uploadBytes +
          (spec.maskAtlas.ramBytes ?? JSON.stringify(spec.maskAtlas.parameters).length * 2)
        : 0)
    check(
      gpuBytes + job.admission.reservation.vramBytes <= job.admission.policy.vram.effectiveBytes &&
        ramBytes + job.admission.reservation.ramBytes <= job.admission.policy.ram.effectiveBytes,
      'unchanged Automatic resource policy refuses Texture point stage; no CPU/reduced-resolution fallback',
    )
    const operation = (async () => {
      let openScopes = 0,
        atlas
      const popScopes = async () => {
        const messages = []
        while (openScopes > 0) {
          openScopes--
          const error = await device.popErrorScope()
          if (error) messages.push(error.message)
        }
        return messages
      }
      try {
        for (const filter of ['internal', 'out-of-memory', 'validation']) {
          device.pushErrorScope(filter)
          openScopes++
        }
        // Explicit layouts allow intentionally retained production bindings that
        // an entry-point reachability pass may eliminate (for example precision).
        const layoutEntries = [
          ...spec.inputs.map((input) => ({
            binding: input.binding,
            visibility: globalThis.GPUShaderStage.COMPUTE,
            buffer: { type: input.uniform ? 'uniform' : 'read-only-storage' },
          })),
          ...(spec.maskAtlas
            ? [
                {
                  binding: 18,
                  visibility: globalThis.GPUShaderStage.COMPUTE,
                  texture: { sampleType: 'float', viewDimension: '2d-array', multisampled: false },
                },
              ]
            : []),
          ...(spec.destination
            ? [
                {
                  binding: 9,
                  visibility: globalThis.GPUShaderStage.COMPUTE,
                  storageTexture: { access: 'write-only', format: 'rgba32float' },
                },
              ]
            : []),
          ...spec.outputs.map((output) => ({
            binding: output.binding,
            visibility: globalThis.GPUShaderStage.COMPUTE,
            buffer: { type: 'storage' },
          })),
        ].sort((a, b) => a.binding - b.binding)
        check(
          new Set(layoutEntries.map((entry) => entry.binding)).size === layoutEntries.length,
          'duplicate proof binding',
        )
        const pipelineKey = `${spec.entry}\n${spec.shader}\n${JSON.stringify(layoutEntries)}`
        const compiling = job.timings && performance.now()
        // Only replay this Fit's actual programs, never its job or pixel buffers.
        const recipe = { shader: spec.shader, entry: spec.entry, layoutEntries }
        programs?.set(pipelineKey, recipe)
        const pipeline = await compilePoint(device, pipelineKey, recipe, job.timings),
          entries = [],
          reads = []
        if (job.timings)
          job.timings.pointPipelineMs =
            (job.timings.pointPipelineMs ?? 0) + performance.now() - compiling
        for (const input of spec.inputs) {
          const parts = partsOf(input)
          const buffer =
            input.buffer ??
            make(
              parts.reduce((n, part) => n + part.byteLength, 0),
              input.uniform ? usage.UNIFORM | usage.COPY_DST : storage,
              input.binding,
            )
          let offset = 0
          for (const part of parts) {
            if (batch && input.binding === 16 && batch.count > 0) continue
            device.queue.writeBuffer(buffer, offset, part.buffer, part.byteOffset, part.byteLength)
            offset += part.byteLength
          }
          entries.push({ binding: input.binding, resource: { buffer } })
        }
        for (const output of spec.outputs) {
          const buffer = output.buffer ?? batch?.scratch ?? make(output.bytes, storage)
          entries.push({ binding: output.binding, resource: { buffer } })
          if (!output.buffer && !batch) {
            const read = make(output.copyTo ? 4 : output.bytes, usage.MAP_READ | usage.COPY_DST)
            reads.push({ buffer, read, copyTo: output.copyTo })
          }
        }
        if (spec.maskAtlas) {
          if (!spec.maskAtlas.texture)
            atlas = await createMaskBaseAtlas(device, spec.maskAtlas.parameters, true)
          entries.push({
            binding: 18,
            resource: (spec.maskAtlas.texture ?? atlas).createView({ dimension: '2d-array' }),
          })
        }
        if (spec.destination) entries.push({ binding: 9, resource: spec.destination.createView() })
        const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }),
          encoder = device.createCommandEncoder()
        if (batch) encoder.clearBuffer(batch.scratch, 0, 4)
        const timer = spec.timer
        const pass = encoder.beginComputePass(
          timer
            ? {
                timestampWrites: {
                  querySet: timer.queries,
                  beginningOfPassWriteIndex: timer.index++,
                  endOfPassWriteIndex: timer.index++,
                },
              }
            : undefined,
        )
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(
          Math.min(256, Math.ceil(spec.pixels / 64)),
          Math.ceil(spec.pixels / 16384),
          spec.layers ?? 1,
        )
        pass.end()
        if (batch) {
          // Keep the exact copy and dispatch order, including Texture's
          // neighbours. Each stage has its own numerical status word.
          encoder.copyBufferToBuffer(batch.scratch, 0, batch.read, 4 * batch.count++, 4)
          const previous = spec.outputs[0].copyTo
          if (previous) encoder.copyBufferToBuffer(batch.scratch, 4, previous, 0, previous.size)
        }
        for (const { buffer, read, copyTo } of reads) {
          encoder.copyBufferToBuffer(buffer, 0, read, 0, read.size)
          // Keep the ordered plane on device. Only the leading numerical-status word returns.
          if (copyTo) encoder.copyBufferToBuffer(buffer, 4, copyTo, 0, copyTo.size)
        }
        device.queue.submit([encoder.finish()])
        const submitted = job.timings && performance.now()
        if (!batch) await device.queue.onSubmittedWorkDone()
        if (job.timings && !batch)
          job.timings.pointFenceMs = (job.timings.pointFenceMs ?? 0) + performance.now() - submitted
        const errors = await popScopes()
        check(errors.length === 0, `GPU ${spec.entry} failed: ${errors.join('; ')}`)
        signal.throwIfAborted()
        const results = []
        for (const { read } of reads) {
          await read.mapAsync(mapMode.READ)
          try {
            const mapped = read.getMappedRange()
            // Validate the status in place and copy only the owned pixels.
            // Slicing again after unmap used to duplicate a complete F32 plane.
            const status = spec.point && !results.length
            if (status)
              check(
                new Uint32Array(mapped, 0, 1)[0] === 0,
                'nonfinite point/composite output; no precision repair',
              )
            results.push(new Uint8Array(mapped, status ? 4 : 0).slice())
          } finally {
            read.unmap()
          }
        }
        return {
          results,
          memory: { gpuBytes, ramBytes },
          adapter,
          backend: 'gpu',
          cpuFeatureFallback: false,
        }
      } finally {
        try {
          if (!batch) await device.queue.onSubmittedWorkDone().catch(() => undefined)
          await popScopes()
        } finally {
          for (const b of buffers) b.destroy()
          atlas?.destroy()
        }
      }
    })()
    active = operation
    try {
      return await operation
    } finally {
      active = undefined
    }
  }

  async function point(kind, job, signal, resident, destination) {
    const pixels = shape(job),
      root = kind === 'root',
      input = root ? job.previous : job.data
    if (!resident || !root) rgba(input, pixels)
    if (root && !resident) rgba(job.candidate, pixels)
    const domain = job.domain,
      adjustments = kind === 'root' ? neutralAdjustments : (job.adjustments ?? neutralAdjustments)
    const packed = kind !== 'global' ? await masks(job, signal) : undefined
    const prefix = productionPrefix(
      domain,
      adjustments,
      kind !== 'global',
      Boolean(packed?.plan.bases.length),
    )
    const numeric =
      kind === 'root' ? job.numericCoverage !== undefined : job.numericCoverages !== undefined
    const values = parameters({ ...job, adjustments }, pixels),
      control = new Uint32Array([pixels, job.width, job.height, job.maskIndex ?? 0])
    const fit = !!(
      root &&
      resident?.fitLevel &&
      packed.parameters.localMasks[job.maskIndex].texture
    )
    const inPlace = resident && root && !fit
    const inputs = [{ binding: 7, data: control, uniform: true }]
    if (!inPlace)
      inputs.push(
        resident && root ? { binding: 1, buffer: resident.previous } : { binding: 1, data: input },
      )
    if (kind !== 'root' || domain === 'raster')
      inputs.push({ binding: 0, data: values, uniform: true })
    if (domain === 'scene-linear')
      inputs.push({ binding: 3, data: exportPrecisionData, uniform: true })
    if (prefix.creative)
      inputs.push({
        binding: domain === 'authored-hdr' ? 13 : 12,
        data: packCreativeColor(prefix.color),
      })
    if (prefix.curves)
      inputs.push({
        binding: domain === 'authored-hdr' ? 15 : 14,
        data: packToneCurves(prefix.compiledCurves),
      })
    if (kind !== 'global') {
      inputs.push({ binding: 16, data: packed.packed })
      if (kind === 'root')
        check(
          Number.isSafeInteger(job.maskIndex) &&
            job.maskIndex >= 0 &&
            job.maskIndex < packed.parameters.localMasks.length,
          'invalid root index',
        )
      if (numeric) {
        let data
        if (kind === 'root') {
          coverage(job.numericCoverage, pixels)
          data = job.numericCoverage
        } else {
          check(
            Array.isArray(job.numericCoverages) &&
              job.numericCoverages.length === packed.parameters.localMasks.length,
            'numeric root coverage count differs',
          )
          check(job.numericCoverages.length > 0, 'numeric legacy requires at least one root')
          job.numericCoverages.forEach((values) => coverage(values, pixels))
          inputs.push({ binding: 8, parts: job.numericCoverages })
        }
        if (data) inputs.push({ binding: 8, data })
      }
    }
    const outputs = [
      {
        binding: 2,
        // When the destination is already resident, retain the status
        // word and minimum array element but no second full RGBA plane.
        bytes: destination || inPlace ? 8 : 4 + pixels * 16,
        copyTo: kind === 'legacy' || inPlace ? undefined : resident?.previous,
      },
    ]
    if (root) {
      if (inPlace) outputs.push({ binding: 9, bytes: pixels * 16, buffer: resident.previous })
      if (!inPlace || resident.candidate)
        inputs.push(
          fit
            ? {
                binding: 5,
                data: fitTextureControls(
                  packed.parameters.localMasks[job.maskIndex].texture,
                  resident.fitLevel,
                ),
                uniform: true,
              }
            : resident
              ? { binding: 5, buffer: resident.candidate }
              : { binding: 5, data: job.candidate },
        )
      outputs.push({ binding: 6, bytes: pixels * 4, buffer: resident?.union })
    } else if (resident && kind === 'legacy') {
      inputs.push({ binding: 5, buffer: resident.previous }, { binding: 6, buffer: resident.union })
    }
    const result = await execute(job, signal, {
      point: true,
      recycle: kind === 'legacy' && !destination ? resident?.previous : undefined,
      group: root ? resident?.group : undefined,
      timer: resident?.timer,
      shader: shaderFor(
        kind,
        domain,
        prefix,
        numeric,
        !!resident,
        !!resident?.candidate || fit,
        fit,
        !!destination,
      ),
      destination,
      entry: kind === 'global' ? 'proofGlobal' : kind === 'legacy' ? 'proofLegacy' : 'proofRoot',
      inputs,
      outputs,
      pixels,
      maskAtlas: packed?.plan.bases.length ? packed : undefined,
    })
    return {
      ...result,
      data:
        destination || outputs[0].copyTo || resident?.group
          ? undefined
          : new Float32Array(result.results[0].buffer),
      ...(root && !resident
        ? { coverage: new Float32Array(copyWords(result.results[1]).buffer) }
        : {}),
      results: undefined,
    }
  }

  // The resident stack shares the same production WGSL as the individual operator
  // tests. It owns one rolling prefix and one union, not one RGBA plane per mask.
  async function compose(job, signal, checkpoint, fitLevel, destination, field) {
    const pixels = shape(job)
    rgba(job.data, pixels)
    const packed = await masks(job, signal)
    const roots = packed.parameters.localMasks
    const indices = roots.flatMap((m, i) => (m.texture ? [i] : []))
    check(indices.length, 'missing Texture root')
    const admission = job.admission
    const plane = pixels * 16
    const measure = fitLevel && job.timings && device.features.has('timestamp-query')
    const residentBytes =
      plane + pixels * 4 + packed.plan.bytes + (measure ? 48 * (roots.length + 2) : 0)
    const peak = { gpuBytes: 0, ramBytes: 0 }
    const charge = (gpuBytes, ramBytes = 0) => {
      const reservation = {
        ramBytes: admission.reservation.ramBytes + ramBytes,
        vramBytes: admission.reservation.vramBytes + gpuBytes,
      }
      check(
        reservation.vramBytes <= admission.policy.vram.effectiveBytes &&
          reservation.ramBytes <= admission.policy.ram.effectiveBytes,
        'Texture stack exceeds resource policy',
      )
      peak.gpuBytes = Math.max(peak.gpuBytes, gpuBytes)
      peak.ramBytes = Math.max(peak.ramBytes, ramBytes)
      return { policy: admission.policy, reservation }
    }
    const remember = ({ memory }) => charge(residentBytes + memory.gpuBytes, memory.ramBytes)
    charge(residentBytes, packed.plan.decodeBytes + packed.plan.uploadBytes)
    const pass = { ...job, admission: charge(residentBytes) }
    const storage = usage.STORAGE | usage.COPY_DST | usage.COPY_SRC
    check(
      plane + 4 <= device.limits.maxStorageBufferBindingSize &&
        plane + 4 <= device.limits.maxBufferSize,
      'actual device buffer limit exceeded',
    )
    const resident = { fitLevel }
    const releaseGroup = () => {
      if (!resident.group) return
      for (const buffer of resident.group.inputs.values()) buffer.destroy()
      resident.group.scratch?.destroy()
      resident.group.read?.destroy()
      resident.group = undefined
    }
    let texture,
      reconstructed,
      evaluatedAnchors = 0,
      fieldMs = 0,
      textureJobs = 0
    async function readPlane(buffer) {
      charge(residentBytes + buffer.size, 2 * buffer.size)
      const read = device.createBuffer({
        size: buffer.size,
        usage: usage.COPY_DST | usage.MAP_READ,
      })
      try {
        const encoder = device.createCommandEncoder()
        encoder.copyBufferToBuffer(buffer, 0, read, 0, buffer.size)
        device.queue.submit([encoder.finish()])
        await read.mapAsync(mapMode.READ)
        signal.throwIfAborted()
        return new Float32Array(read.getMappedRange().slice(0))
      } finally {
        read.destroy()
      }
    }
    let scopes = 0
    async function checkScopes() {
      while (scopes > 0) {
        scopes--
        const error = await device.popErrorScope()
        if (error) throw new Error(error.message)
      }
      if (renderer?.failure) throw new Error(renderer.failure)
      signal.throwIfAborted()
    }
    try {
      for (const filter of ['internal', 'out-of-memory', 'validation']) {
        device.pushErrorScope(filter)
        scopes++
      }
      if (job.timings) job.timings.atlasHit = Number(!!packed.texture)
      if (packed.plan.bases.length && !packed.texture)
        packed.texture = await createMaskBaseAtlas(device, packed.parameters, true)
      // At projected Fit the root kernel checks coverage before computing
      // its band. An empty root writes its input unchanged, so there is no
      // reason to dispatch and read back a separate emptiness probe. Native
      // and level-one jobs still need it to avoid a whole-image filter.
      const activeTexture = new Set(indices)
      if (!fitLevel) {
        const probe = await execute(pass, signal, {
          shader: shaderFor(
            'probe',
            job.domain,
            productionPrefix(job.domain, neutralAdjustments, true, !!packed.texture),
          ),
          entry: 'probeCoverage',
          inputs: [
            {
              binding: 7,
              data: new Uint32Array([pixels, job.width, job.height, 0]),
              uniform: true,
            },
            { binding: 5, data: new Uint32Array(indices) },
            { binding: 16, data: packed.packed },
          ],
          outputs: [{ binding: 6, bytes: indices.length * 4 }],
          pixels,
          layers: indices.length,
          maskAtlas: packed.texture ? packed : undefined,
        })
        remember(probe)
        const flags = copyWords(probe.results[0])
        indices.forEach((index, n) => {
          if (!flags[n]) activeTexture.delete(index)
        })
      }
      if (!activeTexture.size) {
        await checkScopes()
        return { textureJobs, evaluatedAnchors, fieldMs, memory: peak }
      }
      resident.previous = device.createBuffer({ size: plane, usage: storage })
      resident.union = device.createBuffer({ size: pixels * 4, usage: storage })
      if (measure) {
        // Diagnostic build only. Resolve after the last ordered dispatch,
        // never measure a CPU fence as if it were GPU execution.
        const count = 2 * (roots.length + 2)
        const timer = (resident.timer = { index: 0 })
        timer.queries = device.createQuerySet({ type: 'timestamp', count })
        timer.resolve = device.createBuffer({
          size: count * 8,
          usage: usage.QUERY_RESOLVE | usage.COPY_SRC,
        })
        timer.read = device.createBuffer({
          size: count * 8,
          usage: usage.COPY_DST | usage.MAP_READ,
        })
      }
      let start = roots.length - 1
      if (checkpoint?.saved) {
        device.queue.writeBuffer(resident.previous, 0, checkpoint.saved.data)
        device.queue.writeBuffer(resident.union, 0, checkpoint.saved.union)
        start = checkpoint.index - 1
      } else {
        remember(await point('global', pass, signal, resident))
      }
      if (fitLevel && destination && job.groupFitRoots && roots.length > 1) {
        // Only projected scene-linear roots: bindings 7/3/5/16 are the
        // control, precision, Texture and immutable mask packet. Binding 1
        // and in-place output 9 alias the already charged rolling prefix.
        const words = roots.length * 4
        const bytes =
          plane + 4 + words + 16 + exportPrecisionData.byteLength + 16 + packed.packed.byteLength
        if (
          residentBytes + bytes + admission.reservation.vramBytes <=
          admission.policy.vram.effectiveBytes
        ) {
          charge(residentBytes + bytes, words * 3)
          const group = (resident.group = { count: 0, inputs: new Map() })
          group.scratch = device.createBuffer({ size: plane + 4, usage: storage })
          group.read = device.createBuffer({ size: words, usage: usage.MAP_READ | usage.COPY_DST })
        }
      }
      let saved = checkpoint?.saved
      for (let index = start; index >= 0; index--) {
        signal.throwIfAborted()
        if (roots[index].texture && !activeTexture.has(index)) continue
        if (activeTexture.has(index) && !fitLevel) {
          const textureAdmission = charge(residentBytes + plane)
          const cached = field?.index === index ? field : undefined
          texture ??= await createTextureGpu({ device, adapter })
          resident.candidate = device.createBuffer({ size: plane, usage: storage })
          const prep = await texture.prepare(
            {
              width: job.width,
              height: job.height,
              admission: textureAdmission,
              primaries: job.domain === 'raster' ? 'srgb' : 'rec2020',
              resident: {
                source: resident.previous,
                output: resident.candidate,
                field: cached?.data,
                capture: !!cached && !cached.data,
              },
            },
            signal,
          )
          charge(residentBytes + plane + prep.estimatedGpuBytes, prep.estimatedRamBytes)
          evaluatedAnchors += prep.evaluatedAnchors ?? 0
          fieldMs += prep.preparationMs ?? 0
          await texture.apply({ amount: roots[index].texture }, signal)
          if (cached?.data) reconstructed = cached.data
          else if (prep.reconstructed) {
            const bytes = prep.reconstructed.size
            const peakGpu = residentBytes + plane + prep.estimatedGpuBytes + bytes
            const peakRam = prep.estimatedRamBytes + bytes * 2
            if (
              peakGpu + admission.reservation.vramBytes <= admission.policy.vram.effectiveBytes &&
              peakRam + admission.reservation.ramBytes <= admission.policy.ram.effectiveBytes
            ) {
              charge(peakGpu, peakRam)
              reconstructed = await readPlane(prep.reconstructed)
            }
          }
          await texture.discard()
          textureJobs++
        }
        const extra = resident.candidate ? plane : 0
        const result = await point(
          'root',
          { ...pass, maskIndex: index, admission: charge(residentBytes + extra) },
          signal,
          resident,
        )
        charge(residentBytes + extra + result.memory.gpuBytes, result.memory.ramBytes)
        resident.candidate?.destroy()
        resident.candidate = undefined
        if (checkpoint?.index === index) {
          saved = {
            data: await readPlane(resident.previous),
            union: await readPlane(resident.union),
          }
        }
      }
      if (resident.group) {
        const { count, read } = resident.group
        check(count === roots.length, 'incomplete projected root dispatch')
        const start = performance.now()
        await read.mapAsync(mapMode.READ)
        try {
          if (job.timings) job.timings.groupWaitMs = performance.now() - start
          check(
            new Uint32Array(read.getMappedRange()).every((n) => n === 0),
            'nonfinite point/composite output; no precision repair',
          )
        } finally {
          read.unmap()
        }
        signal.throwIfAborted()
        releaseGroup()
      }
      // Preserve the exact ordinary point result outside the Texture union,
      // including hidden RGB. Selection happens before the only final readback.
      const final = await point('legacy', pass, signal, resident, destination)
      remember(final)
      // Deferred readback now fits alongside the prefix and union alone.
      const data = destination ? undefined : (final.data ?? (await readPlane(resident.previous)))
      if (resident.timer) {
        const { index, queries, resolve, read } = resident.timer
        const encoder = device.createCommandEncoder()
        encoder.resolveQuerySet(queries, 0, index, resolve, 0)
        encoder.copyBufferToBuffer(resolve, 0, read, 0, index * 8)
        device.queue.submit([encoder.finish()])
        await read.mapAsync(mapMode.READ)
        try {
          const times = new BigUint64Array(read.getMappedRange())
          let elapsed = 0
          for (let i = 0; i < index; i += 2) {
            check(times[i + 1] >= times[i], 'invalid point timestamps')
            elapsed += Number(times[i + 1] - times[i]) / 1e6
          }
          job.timings.pointGpuMs = elapsed
        } finally {
          read.unmap()
        }
      }
      const union = destination ? undefined : await readPlane(resident.union)
      await checkScopes()
      return {
        data,
        union,
        saved,
        reconstructed,
        textureJobs,
        evaluatedAnchors,
        fieldMs,
        memory: peak,
        written: !!destination,
      }
    } finally {
      await texture?.close()
      await device.queue.onSubmittedWorkDone().catch(() => undefined)
      while (scopes > 0) {
        scopes--
        await device.popErrorScope()
      }
      resident.previous?.destroy()
      resident.union?.destroy()
      resident.candidate?.destroy()
      resident.timer?.queries?.destroy()
      resident.timer?.resolve?.destroy()
      resident.timer?.read?.destroy()
      releaseGroup()
      if (!destination || !job.retainFitAtlas || signal.aborted) {
        packed.texture?.destroy()
        packed.texture = undefined
      }
    }
  }
  return {
    adapter,
    get retainedFit() {
      return {
        ramBytes: retainedMasks?.ramBytes ?? 0,
        vramBytes: retainedMasks?.texture ? retainedMasks.plan.bytes : 0,
      }
    },
    compose: (job, signal, checkpoint, field) =>
      compose(job, signal, checkpoint, undefined, undefined, field),
    async composeFit(job, level, signal, destination) {
      check(
        borrowed &&
          job.domain === 'scene-linear' &&
          [1, 2, 3, 4].includes(level) &&
          destination.width === job.width &&
          destination.height === job.height &&
          destination.format === 'rgba32float',
        'invalid Fit request',
      )
      if (job.maskParameters.localMasks.some((root) => root.texture)) {
        const stack = await compose(
          job,
          signal,
          undefined,
          level >= 2 ? level : undefined,
          destination,
        )
        if (stack.written) return
      }
      await point('legacy', job, signal, undefined, destination)
    },
    global: (job, signal) => point('global', job, signal),
    root: (job, signal) => point('root', job, signal),
    legacy: (job, signal) => point('legacy', job, signal),
    async union(job, signal) {
      const pixels = shape(job)
      check(
        Array.isArray(job.coverages) && job.coverages.length > 0 && job.coverages.length <= 32,
        'invalid union coverage count',
      )
      job.coverages.forEach((values) => coverage(values, pixels))
      const shader = `struct Control{size:vec4u} @group(0) @binding(0) var<uniform> p:Control; @group(0) @binding(1) var<storage,read> values:array<f32>; @group(0) @binding(2) var<storage,read_write> output:array<f32>; @compute @workgroup_size(64) fn unionCoverage(@builtin(global_invocation_id) gid:vec3u){let i=gid.x+gid.y*16384u;if(i>=p.size.x){return;}var value=0.;for(var j=0u;j<p.size.y;j++){value=max(value,values[j*p.size.x+i]);}output[i]=value;}`
      const result = await execute(job, signal, {
        shader,
        entry: 'unionCoverage',
        pixels,
        inputs: [
          {
            binding: 0,
            data: new Uint32Array([pixels, job.coverages.length, 0, 0]),
            uniform: true,
          },
          { binding: 1, parts: job.coverages },
        ],
        outputs: [{ binding: 2, bytes: pixels * 4 }],
      })
      return {
        ...result,
        coverage: new Float32Array(copyWords(result.results[0]).buffer),
        results: undefined,
      }
    },
    async select(job, signal) {
      const pixels = shape(job),
        wordsPerPixel = job.wordsPerPixel
      check(
        Number.isSafeInteger(wordsPerPixel) && wordsPerPixel >= 1 && wordsPerPixel <= 8,
        'invalid native word stride',
      )
      check(
        ArrayBuffer.isView(job.legacy) &&
          ArrayBuffer.isView(job.candidate) &&
          job.legacy.byteLength === pixels * wordsPerPixel * 4 &&
          job.candidate.byteLength === job.legacy.byteLength,
        'invalid native output planes',
      )
      coverage(job.coverage, pixels)
      const alpha = job.alpha ?? new Float32Array([1]),
        stride = job.alpha ? job.alpha.length / pixels : 0
      check(
        alpha instanceof Float32Array && [0, 1, 4].includes(stride),
        'invalid source alpha layout',
      )
      const shader = `struct Control{size:vec4u} @group(0) @binding(0) var<uniform> p:Control; @group(0) @binding(1) var<storage,read> legacy:array<u32>; @group(0) @binding(2) var<storage,read> candidate:array<u32>; @group(0) @binding(3) var<storage,read> coverage:array<f32>; @group(0) @binding(4) var<storage,read> alpha:array<f32>; @group(0) @binding(5) var<storage,read_write> output:array<u32>; @group(0) @binding(6) var<storage,read_write> counts:array<atomic<u32>>; @compute @workgroup_size(64) fn selectWords(@builtin(global_invocation_id) gid:vec3u){let i=gid.x+gid.y*16384u;if(i>=p.size.x){return;}var visible=true;if(p.size.z>0u){let offset=select(0u,3u,p.size.z==4u);visible=alpha[i*p.size.z+offset]!=0.;}let chooseCandidate=coverage[i]>0.&&visible;atomicAdd(&counts[select(0u,1u,chooseCandidate)],1u);for(var j=0u;j<p.size.y;j++){let k=i*p.size.y+j;output[k]=select(legacy[k],candidate[k],chooseCandidate);}}`
      const result = await execute(job, signal, {
        shader,
        entry: 'selectWords',
        pixels,
        inputs: [
          { binding: 0, data: new Uint32Array([pixels, wordsPerPixel, stride, 0]), uniform: true },
          { binding: 1, data: bytesOf(job.legacy) },
          { binding: 2, data: bytesOf(job.candidate) },
          { binding: 3, data: job.coverage },
          { binding: 4, data: alpha },
        ],
        outputs: [
          { binding: 5, bytes: job.legacy.byteLength },
          { binding: 6, bytes: 8 },
        ],
      })
      const counts = copyWords(result.results[1])
      return {
        ...result,
        data: copyWords(result.results[0]),
        legacyPixels: counts[0],
        selectedPixels: counts[1],
        results: undefined,
      }
    },
    async close() {
      if (closed) return
      closed = true
      await active?.catch(() => undefined)
      await device.queue.onSubmittedWorkDone().catch(() => undefined)
      retainedMasks?.texture?.destroy()
      retainedMasks = undefined
      await renderer?.close()
    },
  }
}

export async function warmPointPrograms(device, programs) {
  await Promise.all(Array.from(programs, ([key, recipe]) => compilePoint(device, key, recipe)))
}
