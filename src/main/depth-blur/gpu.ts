import { createHash } from 'node:crypto'
import { depthMapEvaluationWgsl, depthParameters } from '../../shared/depth-map'
import {
  identityMaskGeometry,
  maskOutputSize,
  validateMaskGeometry,
  type MaskGeometry,
} from '../../shared/mask-geometry'
import { activeDepth, validateDepthEdit, type DepthRender } from '../../shared/depth-blur'
import { type InspectionBounds } from '../../shared/inspection'
import type { CropAdmission } from '../../shared/crop-resources'
import { depthAllocation } from './resources'
import { RawGpuRenderer } from '../gpu/raw-renderer'

const mapShader = `
@group(0) @binding(0) var<storage,read> p:array<f32>;
@group(0) @binding(1) var<storage,read> base:array<u32>;
@group(0) @binding(2) var<storage,read_write> depths:array<f32>;
@group(0) @binding(3) var<uniform> region:vec4f;
${depthMapEvaluationWgsl}
@compute @workgroup_size(8,8) fn map(@builtin(global_invocation_id) gid:vec3u) {
  let w=u32(region.z);let h=u32(region.w);if(gid.x>=w||gid.y>=h){return;}
  let xy=region.xy+(vec2f(gid.xy)+.5)*vec2f(p[18],p[19]);
  depths[gid.y*w+gid.x]=correctedDepth(xy,0.);
}
`
const blurShader = `
@group(0) @binding(0) var<storage,read> p:array<f32>;
@group(0) @binding(1) var<storage,read> source:array<vec4f>;
@group(0) @binding(2) var<storage,read> depths:array<f32>;
@group(0) @binding(3) var<storage,read_write> outputPixels:array<vec4f>;
@group(0) @binding(4) var<uniform> band:vec4u;
fn amount(z:f32)->f32 {
  if(z<p[22]) {return p[24]*smoothstep(0.,max(.15,p[22]),p[22]-z);}
  return p[25]*smoothstep(0.,max(.15,1.-p[23]),z-p[23]);
}
struct Layer { rgba: vec4f, weight:f32 }
fn gather(position:vec2f, size:vec2u, center:vec2f, reference:vec4f, z:f32, near:bool)->Layer {
  let coord=clamp(position,vec2f(0.),vec2f(size-1u));
  let a=vec2u(coord);let f=fract(coord);
  var result=Layer(vec4f(0.),0.);
  for(var corner=0u;corner<4u;corner++){
    let offset=vec2u(corner&1u,corner>>1u);
    let at=min(a+offset,size-1u);let j=at.y*size.x+at.x;let sampleZ=depths[j];
    var keep=sampleZ<=z+.015;
    if(near){
      let r=amount(sampleZ)*p[26];
      keep=sampleZ>max(z+.015,p[23]) && r>=.5 && distance(center,vec2f(at))<=r;
    }
    if(keep){
      let fraction=select(1.-f,f,offset!=vec2u(0));let k=fraction.x*fraction.y;
      let c=source[j];result.rgba+=(vec4f(c.rgb*c.a,c.a)-reference)*k;result.weight+=k;
    }
  }
  return result;
}
@compute @workgroup_size(8,8) fn blur(@builtin(global_invocation_id) gid:vec3u){
  let w=band.x; if(gid.x>=w||gid.y>=band.z){return;}
  let xy=vec2i(gid.xy)+vec2i(0,i32(band.y));let center=u32(xy.y)*w+gid.x;
  let z=depths[center];let src=source[center];let radius=amount(z)*p[26];
  let dest=gid.y*w+gid.x;
  let nearReach=p[25]*p[26];
  if(radius<.5 && nearReach<.5){outputPixels[dest]=src;return;}
  // Accumulate deviations so a constant HDR plateau survives the weighted kernel exactly.
  let reference=vec4f(src.rgb*src.a,src.a);
  var rgb=vec3f(0.);var alpha=0.;var weight=1.;
  var nearRgb=vec3f(0.);var nearAlpha=0.;var nearWeight=0.;var kernelWeight=0.;
  let style=u32(p[27]);let rotation=p[28];
  let size=vec2u(w,band.w);let centerPosition=vec2f(xy);
  for(var i=0u;i<192u;i++){
    let t=(f32(i)+.5)/192.;let theta=f32(i)*2.39996323;
    var v=vec2f(cos(theta),sin(theta))*sqrt(t);var k=1.;
    if(style==0u){k=exp(-3.*t);}
    if(style==2u){let sector=1.04719755;let phi=theta-sector*floor(theta/sector)-.52359878;v*=.8660254/cos(phi);}
    if(style==3u){v=vec2f(cos(rotation),sin(rotation))*(2.*t-1.);}
    if(radius>=.5){
      let tap=gather(centerPosition+v*radius,size,centerPosition,reference,z,false);
      rgb+=k*tap.rgba.rgb;alpha+=k*tap.rgba.a;weight+=k*tap.weight;
    }
    // Defocused near surfaces may cover a sharp, more distant center.
    // Their own footprint limits coverage independently of the center's blur radius.
    if(nearReach>=.5 && z<.985){
      let tap=gather(centerPosition+v*nearReach,size,centerPosition,reference,z,true);
      nearRgb+=k*tap.rgba.rgb;nearAlpha+=k*tap.rgba.a;nearWeight+=k*tap.weight;
      kernelWeight+=k;
    }
  }
  if(radius<.5 && nearWeight==0.){outputPixels[dest]=src;return;}
  let coverage=nearWeight/max(1.,kernelWeight);
  let a=reference.a+mix(alpha/weight,nearAlpha/max(nearWeight,.00001),coverage);
  let premul=reference.rgb+mix(rgb/weight,nearRgb/max(nearWeight,.00001),coverage);
  outputPixels[dest]=vec4f(premul/max(a,1e-8),a);
}
`
interface MapRegion {
  bounds: InspectionBounds
  width: number
  height: number
}
type LinearFrame = {
  width: number
  height: number
  data: Float32Array
  maskGeometry?: MaskGeometry
}
async function dispatch(
  render: DepthRender,
  g: MaskGeometry,
  region: MapRegion,
  frame: LinearFrame | undefined,
  admission: CropAdmission,
  signal: AbortSignal,
) {
  validateDepthEdit(render.edit)
  validateMaskGeometry(g)
  const b = render.edit.base
  if (g.canonicalWidth !== b.photoWidth || g.canonicalHeight !== b.photoHeight)
    throw new Error('The saved depth map belongs to a different source grid.')
  const words = Buffer.from(render.words, 'base64')
  if (
    words.length !== 2 * b.width * b.height ||
    createHash('sha256').update(words).digest('hex') !== b.hash
  )
    throw new Error('The generated depth pixels are damaged.')
  const { width, height, bounds } = region
  const params = depthParameters(render.edit, g, bounds.width / width, bounds.height / height)
  const halo = frame ? Math.ceil(params[26]) + 1 : 0,
    rows = Math.min(128, height),
    bandPixels = width * Math.min(height, rows + 2 * halo)
  const bandBytes =
    bandPixels * (frame ? 20 : 4) +
    width * rows * (frame ? 32 : 4) +
    params.byteLength +
    words.byteLength
  depthAllocation(admission, (frame ? 32 : 4) * width * height + bandBytes * 2, bandBytes)
  const owner = new RawGpuRenderer()
  const output = new Float32Array(width * height * (frame ? 4 : 1))
  try {
    const { device } = await owner.mergeDevice()
    const pipeline = async (code: string, entryPoint: string) =>
      device.createComputePipelineAsync({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code, label: 'Depth Blur ' + entryPoint }),
          entryPoint,
        },
      })
    const map = await pipeline(mapShader, 'map'),
      blur = frame ? await pipeline(blurShader, 'blur') : undefined
    const buffers: GPUBuffer[] = []
    const buffer = (size: number, usage: number) => {
      const n = Math.ceil(size / 4) * 4
      if (n > device.limits.maxStorageBufferBindingSize)
        throw new Error('Depth Blur exceeds this GPU buffer limit.')
      const v = device.createBuffer({ size: n, usage })
      buffers.push(v)
      return v
    }
    const storage = GPUBufferUsage.STORAGE,
      copy = GPUBufferUsage.COPY_DST
    let deviceError: GPUError | null = null
    device.pushErrorScope('validation')
    device.pushErrorScope('out-of-memory')
    try {
      const settings = buffer(params.byteLength, storage | copy),
        base = buffer(words.length, storage | copy)
      const packed = Buffer.alloc(Math.ceil(words.length / 4) * 4)
      words.copy(packed)
      device.queue.writeBuffer(settings, 0, params)
      device.queue.writeBuffer(base, 0, packed)
      const mapRegion = buffer(16, GPUBufferUsage.UNIFORM | copy),
        band = buffer(16, GPUBufferUsage.UNIFORM | copy)
      const depth = buffer(bandPixels * 4, storage | GPUBufferUsage.COPY_SRC)
      const source = frame ? buffer(bandPixels * 16, storage | copy) : undefined
      const result = frame ? buffer(width * rows * 16, storage | GPUBufferUsage.COPY_SRC) : depth
      const read = buffer(width * rows * (frame ? 16 : 4), GPUBufferUsage.MAP_READ | copy)
      const group = (op: GPUComputePipeline, items: GPUBuffer[]) =>
        device.createBindGroup({
          layout: op.getBindGroupLayout(0),
          entries: items.map((v, binding) => ({ binding, resource: { buffer: v } })),
        })
      const mg = group(map, [settings, base, depth, mapRegion]),
        bg = blur && source ? group(blur, [settings, source, depth, result, band]) : undefined
      for (let top = 0; top < height; top += rows) {
        signal.throwIfAborted()
        const count = Math.min(rows, height - top),
          start = Math.max(0, top - halo),
          end = Math.min(height, top + count + halo)
        device.queue.writeBuffer(
          mapRegion,
          0,
          new Float32Array([
            bounds.x,
            bounds.y + (start * bounds.height) / height,
            width,
            end - start,
          ]),
        )
        if (frame && source) {
          device.queue.writeBuffer(
            source,
            0,
            frame.data.subarray(start * width * 4, end * width * 4) as GPUAllowSharedBufferSource,
          )
          device.queue.writeBuffer(
            band,
            0,
            new Uint32Array([width, top - start, count, end - start]),
          )
        }
        const encoder = device.createCommandEncoder()
        const compute = (op: GPUComputePipeline, bindings: GPUBindGroup, h: number) => {
          const pass = encoder.beginComputePass()
          pass.setPipeline(op)
          pass.setBindGroup(0, bindings)
          pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(h / 8))
          pass.end()
        }
        compute(map, mg, end - start)
        if (blur && bg) compute(blur, bg, count)
        const bytes = width * count * (frame ? 16 : 4)
        encoder.copyBufferToBuffer(result, 0, read, 0, bytes)
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ, 0, bytes)
        output.set(new Float32Array(read.getMappedRange(0, bytes)), top * width * (frame ? 4 : 1))
        read.unmap()
        if (owner.failure) throw new Error(owner.failure)
      }
    } finally {
      const memory = await device.popErrorScope(),
        validation = await device.popErrorScope()
      for (const v of buffers) v.destroy()
      deviceError = memory ?? validation
    }
    if (deviceError) throw new Error(deviceError.message)
    signal.throwIfAborted()
    return output
  } finally {
    owner.close()
  }
}
export async function composeDepth(
  frame: LinearFrame,
  render: DepthRender | undefined,
  admission?: CropAdmission,
  signal = new AbortController().signal,
) {
  if (!activeDepth(render?.edit)) return
  const { width, height } = frame,
    geometry = frame.maskGeometry ?? identityMaskGeometry(width, height),
    size = maskOutputSize(geometry)
  if (
    size.width !== width ||
    size.height !== height ||
    frame.data.length !== 4 * width * height ||
    geometry.crop
  )
    throw new Error('Depth Blur requires the registered uncropped linear source.')
  const out = await dispatch(
    render!,
    geometry,
    { width, height, bounds: { x: 0, y: 0, width, height } },
    frame,
    admission!,
    signal,
  )
  frame.data.set(out)
}
export function renderDepthMap(
  render: DepthRender,
  g: MaskGeometry,
  region: MapRegion,
  admission: CropAdmission,
  signal = new AbortController().signal,
) {
  return dispatch(render, g, region, undefined, admission, signal)
}
