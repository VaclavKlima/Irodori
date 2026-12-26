import { depthBlurShader, depthMapShader } from '../../../shared/depth-photo-wgsl'
import { depthParameters } from '../../../shared/depth-map'
import {
  depthStyles,
  type DepthControls,
  type DepthSurfaceSnapshot,
} from '../../../shared/depth-blur'
import { maskOutputSize } from '../../../shared/mask-geometry'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import { hdrAdjustmentMatrix, type DisplayTarget, type HdrWorkingAsset } from '../../../shared/hdr'
import { maskBaseAtlasPlan, packLocalMasks, localMasksWgsl } from '../../../shared/masks-gpu'
import { fitTextureControls, fitTextureWgsl } from '../../../shared/fit-texture'
import { packCreativeColor } from '../../../shared/creative-color-gpu'
import { prepareCreativeColor } from '../../../shared/creative-color'
import { neutralColorMixer } from '../../../shared/color-mixer'
import { preparedToneCurves } from '../../../shared/tone-curves'
import { packToneCurves } from '../../../shared/tone-curves-gpu'
import {
  compileNoiseReduction,
  compileDetailSharpening,
  type NoiseReductionSettings,
  type DetailSharpeningSettings,
} from '../../../shared/spatial-detail'
import { packDetailProjection, spatialDetailWgsl } from '../../../shared/spatial-detail-wgsl'
import { hdrPresentationWgsl, hdrRenderingShader } from './hdr-shader'
import { prepareHdrRenderingTables } from './hdr-rendering-tables'
import { configureHdrCanvas, hdrDevice, observeHdrDeviceLoss } from './hdr-device'
import { WebGpuMaskBaseAtlas } from './mask-base-assets'
import { uploadHdrTexture } from './hdr-source-preparation'
import { validateHdrAsset } from './hdr-stream'
import { liveRendererImageBytes, editedViewOwners } from './hdr-preview-resources'

// Project the entire registered source, not just the visible crop. A tap
// outside the crop can still illuminate a pixel inside it. All downstream
// operations consume the new defocused pixels, never the saved blurred mip.
const downsample = `
@group(0) @binding(0) var photo:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> projected:array<vec4f>;
@group(0) @binding(2) var<uniform> grid:vec4u;
@compute @workgroup_size(8,8) fn reduce(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=grid.xy)){return;}
 let size=textureDimensions(photo);
 let pos=(vec2f(id.xy)+.5)*vec2f(size)/vec2f(grid.xy);
 var total=vec4f(0.);
 for(var j=0u;j<grid.z;j++){for(var i=0u;i<grid.z;i++){
   let at=vec2i(pos+vec2f(f32(i),f32(j))+.5-f32(grid.z)*.5);
   let p=textureLoad(photo,clamp(at,vec2i(0),vec2i(size)-1),0);
   total+=vec4f(p.rgb*p.a,p.a);
 }}
 let rgb=select(textureLoad(photo,vec2i(pos),0).rgb,total.rgb/max(total.a,1e-20),total.a>0.);
 projected[id.y*grid.x+id.x]=vec4f(rgb,total.a/f32(grid.z*grid.z));
}`

// The same point operators, mask packet and projected Texture band as
// interactive Fit. Ping-pong at root boundaries so neighborhood reads do
// not race another invocation's writes. Crop only after Depth and Detail.
const points = `
${hdrRenderingShader(true, true)}
${localMasksWgsl(16, 18, 'acesPow')}
struct Proof { size:vec4u }
@group(0) @binding(2) var<storage,read> input:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> outputPixels:array<vec4f>;
@group(0) @binding(6) var<uniform> proof:Proof;
@group(0) @binding(7) var<uniform> crop:array<vec4f,2>;
${fitTextureWgsl}
fn sourcePixel(xy:vec2i)->vec4f{
 let size=vec2i(u.values[8].zw);
 let p=clamp(xy,vec2i(0),size-1);
 let px=input[p.y*size.x+p.x];
 return vec4f(px.rgb*px.a,px.a);
}
fn position(id:vec2u)->vec2f{
 return (vec2f(id)+.5)*u.values[0].zw/vec2f(proof.size.yz);
}
@compute @workgroup_size(8,8) fn globalPoint(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=proof.size.yz)){return;}
 let xy=position(id.xy);
 let coord=(vec2f(dot(crop[0].xy,xy),dot(crop[0].zw,xy))+crop[1].xy)*crop[1].zw-.5;
 let a=vec2i(floor(coord));let f=fract(coord);
 let pixel=mix(mix(sourcePixel(a),sourcePixel(a+vec2i(1,0)),f.x),
     mix(sourcePixel(a+vec2i(0,1)),sourcePixel(a+1),f.x),f.y);
 outputPixels[id.y*proof.size.y+id.x]=vec4f(adjusted(pixel.rgb/max(pixel.a,1e-20)),pixel.a);
}
@compute @workgroup_size(8,8) fn localPoint(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=proof.size.yz)){return;}
 let i=id.y*proof.size.y+id.x;let prev=input[i];let index=proof.size.w;
 let amount=maskCoverage(index,maskCanonical(position(id.xy)));
 var value=prev.rgb;
 if(amount>0.){
  if(fitTexture.w!=0. && prev.a>0.){value=fitCandidate(i,prev);}
  value=mix(prev.rgb,maskPointEdits(value,6u+index*12u,1.,true),amount);
 }
 outputPixels[i]=vec4f(value,prev.a);
}
`

const display = `
${hdrRenderingShader()}
${hdrPresentationWgsl}
@group(0) @binding(2) var<storage,read> finalPixels:array<vec4f>;
@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return vec4f(p*2.-1.,0.,1.);
}
@fragment fn fragment(@builtin(position) pos:vec4f)->@location(0) vec4f {
 let p=finalPixels[u32(pos.y)*u32(u.values[0].x)+u32(pos.x)];
 let rgb=presentationRgb(outputRgb(p.rgb));
 return vec4f(encoded(mix(vec3f(.00478,.0052,.00563),rgb,p.a)),1.);
}`

export interface DepthPhotoInput {
  asset: HdrWorkingAsset
  map: DepthSurfaceSnapshot & { basePixels: Uint8Array<ArrayBuffer> }
  target: DisplayTarget
  parameters: AdjustmentParameters
  noise: NoiseReductionSettings
  detail: DetailSharpeningSettings
}

/** One editor-only, admitted Fit surface. Nothing in this object can
 * publish a preview asset, analysis result, history revision or cache key. */
export async function prepareDepthPhoto(
  canvas: HTMLCanvasElement,
  { asset, map, target, parameters, noise, detail }: DepthPhotoInput,
  signal: AbortSignal,
  lost: () => void,
) {
  validateHdrAsset(asset)
  const { geometry, edit, basePixels } = map
  const { crop, ...native } = geometry
  const size = maskOutputSize(native)
  if (
    asset.source.display ||
    asset.width !== size.width ||
    asset.height !== size.height ||
    asset.preparedMasks
  )
    throw new Error('Depth Photo requires the uncropped linear grid.')
  const image = maskOutputSize(geometry)
  const level = asset.width * asset.height > 4_000_000 ? 3 : 2
  const step = 1 << level
  const width = asset.width >> level,
    height = asset.height >> level
  const w = image.width >> level,
    h = image.height >> level
  if (Math.min(w, h, width, height) < 16 || Math.max(w * h, width * height) > 524288)
    throw new Error('Depth Photo projection exceeds its grid limit.')
  const roots = (parameters.localMasks ?? []).filter((m) => m.enabled)
  const masks = { localMasks: roots, maskGeometry: geometry }
  const atlas = maskBaseAtlasPlan(masks)
  const packet = packLocalMasks(masks, image)
  const settings = depthParameters(edit, native, asset.width / width, asset.height / height)
  settings[26] /= step
  const device = await hdrDevice()
  const { vendor, architecture, description, device: name } = device.adapterInfo
  const policy = await window.irodori.getResourcePolicy({
    vendor,
    architecture,
    description,
    device: name,
  })
  signal.throwIfAborted()
  const used = liveRendererImageBytes()
  const bytes = 16 * Math.max(width * height, w * h)
  const metadata = packet.byteLength + basePixels.byteLength + settings.byteLength + 2 * 1024 ** 2
  // Four rolling RGBA buffers, corrected depth, double-buffered canvas.
  const resident = metadata + bytes * 4 + width * height * 4 + w * h * 16 + atlas.bytes
  const upload = asset.width * Math.min(64, asset.height) * 16 * 3
  const reservation = {
    ramBytes: metadata * 3 + upload * 4 + atlas.decodeBytes + atlas.uploadBytes,
    vramBytes: resident + asset.byteLength + upload + atlas.uploadBytes,
  }
  if (
    used.ramBytes + reservation.ramBytes > policy.ram.effectiveBytes ||
    used.vramBytes + reservation.vramBytes > policy.vram.effectiveBytes
  )
    throw new Error('Depth Photo projection exceeds the current resource budget.')
  const owner = editedViewOwners.register(() => reservation)
  const allocations: (GPUTexture | GPUBuffer)[] = []
  const layers = new WebGpuMaskBaseAtlas(device)
  const stop = observeHdrDeviceLoss(device, lost)
  let context: GPUCanvasContext | null = null
  const close = () => {
    stop()
    context?.unconfigure()
    for (const entry of allocations) entry.destroy()
    layers.dispose()
    owner.retire(Promise.all([device.queue.onSubmittedWorkDone(), layers.whenDisposed]))
  }
  try {
    const tables = await prepareHdrRenderingTables(signal).tables
    const storage = GPUBufferUsage.STORAGE
    const allocate = (size: number, usage: number) => {
      const buffer = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
      allocations.push(buffer)
      return buffer
    }
    const uploadData = (data: GPUAllowSharedBufferSource, usage: number = storage) => {
      const buffer = allocate(data.byteLength, usage)
      device.queue.writeBuffer(buffer, 0, data)
      return buffer
    }
    const uniform = (data: GPUAllowSharedBufferSource) => uploadData(data, GPUBufferUsage.UNIFORM)
    type Inputs = Record<number, GPUBuffer | GPUTextureView>
    const group = (pipeline: GPUComputePipeline | GPURenderPipeline, inputs: Inputs) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: Object.entries(inputs).map(([binding, resource]) => ({
          binding: Number(binding),
          resource: 'size' in resource ? { buffer: resource } : resource,
        })),
      })
    const pipeline = (code: string, entryPoint: string) =>
      device.createComputePipelineAsync({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code, label: `Depth Photo ${entryPoint}` }),
          entryPoint,
        },
      })
    const module = device.createShaderModule({ code: display, label: 'Depth Photo output' })
    const [reduce, mapPass, blur, features, denoise, sharpen, global, local, render] =
      await Promise.all([
        pipeline(downsample, 'reduce'),
        pipeline(depthMapShader, 'map'),
        pipeline(depthBlurShader(32), 'blur'),
        pipeline(spatialDetailWgsl, 'prepareDetailFeatures'),
        pipeline(spatialDetailWgsl, 'denoiseDetail'),
        pipeline(spatialDetailWgsl, 'sharpenDetail'),
        pipeline(points, 'globalPoint'),
        pipeline(points, 'localPoint'),
        device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module, entryPoint: 'vertex' },
          fragment: { module, entryPoint: 'fragment', targets: [{ format: 'rgba16float' }] },
        }),
      ])
    signal.throwIfAborted()
    const photo = device.createTexture({
      size: asset,
      format: 'rgba32float',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    allocations.push(photo)
    await uploadHdrTexture(device, photo, asset, signal, {})
    const source = allocate(bytes, storage),
      depths = allocate(width * height * 4, storage)
    const controls = uploadData(settings)
    const encode = (op: GPUComputePipeline, inputs: Inputs, x: number, y: number) => {
      const bindings = group(op, inputs)
      return (encoder: GPUCommandEncoder) => {
        const pass = encoder.beginComputePass()
        pass.setPipeline(op)
        pass.setBindGroup(0, bindings)
        pass.dispatchWorkgroups(Math.ceil(x), Math.ceil(y))
        pass.end()
      }
    }
    const setup = device.createCommandEncoder()
    encode(
      reduce,
      { 0: photo.createView(), 1: source, 2: uniform(new Uint32Array([width, height, step, 0])) },
      width / 8,
      height / 8,
    )(setup)
    encode(
      mapPass,
      {
        0: controls,
        1: uploadData(basePixels),
        2: depths,
        3: uniform(new Float32Array([0, 0, width, height])),
      },
      width / 8,
      height / 8,
    )(setup)
    device.queue.submit([setup.finish()])
    await device.queue.onSubmittedWorkDone()
    photo.destroy()
    signal.throwIfAborted()
    const base = await layers.prepare(atlas)
    signal.throwIfAborted()
    const data = uploadData(packet)
    let input = allocate(bytes, storage),
      output = allocate(bytes, storage)
    const feature = allocate(bytes, storage)
    const passes = [
      encode(
        blur,
        {
          0: controls,
          1: source,
          2: depths,
          3: input,
          4: uniform(new Uint32Array([width, 0, height, height])),
        },
        width / 8,
        height / 8,
      ),
    ]
    const noiseOp = compileNoiseReduction(noise)
    const sharpOp = compileDetailSharpening({
      ...detail,
      radius: Math.max(0.5, Math.round((detail.radius * 10) / step) / 10),
    })
    for (const operation of ['noise', 'sharpen'] as const) {
      const filter = operation === 'noise'
      if (!(filter ? noiseOp : sharpOp).active) continue
      const params = uniform(packDetailProjection({ width, height }, noiseOp, sharpOp, operation))
      passes.push(encode(features, { 0: params, 1: input, 2: feature }, (width * height) / 64, 1))
      passes.push(
        encode(
          filter ? denoise : sharpen,
          { 0: params, 1: input, 2: feature, 3: output },
          filter ? width / 8 : (width * height) / 64,
          filter ? height / 8 : 1,
        ),
      )
      ;[input, output] = [output, input]
    }
    const values = new Float32Array(48)
    values.set([w, h, image.width, image.height])
    values.set(
      [
        parameters.exposureEv,
        parameters.contrast,
        parameters.highlights,
        parameters.shadows,
        parameters.whites,
        parameters.blacks,
        target.mode === 'hdr' ? 10 : 1,
      ],
      8,
    )
    const wb = hdrAdjustmentMatrix(parameters, asset.whiteBalance)
    if (wb) {
      values[19] = 1
      for (let r = 0; r < 3; r++) values.set(wb.slice(3 * r, 3 * r + 3), 20 + 4 * r)
    }
    values.set([width, height], 34)
    values.set(
      [target.peak, target.colorSpace === 'display-p3' ? 2 : 1, Number(target.mode === 'hdr')],
      37,
    )
    values.set([parameters.saturation, parameters.vibrance], 44)
    const u = uniform(values)
    const grid = (index: number) => uniform(new Uint32Array([w * h, w, h, index]))
    const transform = uniform(
      new Float32Array([
        ...(crop?.outputToSource ?? [1, 0, 0, 1, 0, 0]),
        width / asset.width,
        height / asset.height,
      ]),
    )
    const table = uploadData(target.mode === 'hdr' ? tables.packed : tables.sdr[target.colorSpace])
    passes.push(
      encode(
        global,
        {
          0: u,
          2: input,
          3: output,
          6: grid(0),
          7: transform,
          12: uploadData(
            packCreativeColor(
              prepareCreativeColor({
                ...parameters,
                colorMixer: parameters.colorMixer ?? neutralColorMixer,
              })!,
            ),
          ),
          14: uploadData(packToneCurves(preparedToneCurves(parameters.curves))),
        },
        w / 8,
        h / 8,
      ),
    )
    ;[input, output] = [output, input]
    for (let i = roots.length - 1; i >= 0; i--) {
      passes.push(
        encode(
          local,
          {
            0: u,
            2: input,
            3: output,
            5: uniform(fitTextureControls(roots[i].texture ?? 0, level)),
            6: grid(i),
            16: data,
            18: base.createView({ dimension: '2d-array' }),
          },
          w / 8,
          h / 8,
        ),
      )
      ;[input, output] = [output, input]
    }
    const bindings = group(render, { 0: u, 2: input, 4: table })
    canvas.width = w
    canvas.height = h
    context = canvas.getContext('webgpu')
    if (!context) throw new Error('Depth Photo canvas unavailable.')
    configureHdrCanvas(context, device, target)
    reservation.vramBytes = resident
    reservation.ramBytes = metadata * 3
    return {
      close,
      draw(c: DepthControls) {
        signal.throwIfAborted()
        device.queue.writeBuffer(
          controls,
          22 * 4,
          new Float32Array([
            c.far / 100,
            c.near / 100,
            c.background / 100,
            c.foreground / 100,
            settings[26],
            depthStyles.indexOf(c.style),
            (c.angle * Math.PI) / 180,
          ]),
        )
        const encoder = device.createCommandEncoder()
        for (const pass of passes) pass(encoder)
        const show = encoder.beginRenderPass({
          colorAttachments: [
            { view: context!.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
          ],
        })
        show.setPipeline(render)
        show.setBindGroup(0, bindings)
        show.draw(3)
        show.end()
        device.queue.submit([encoder.finish()])
        return device.queue.onSubmittedWorkDone()
      },
    }
  } catch (error) {
    close()
    throw error
  }
}
