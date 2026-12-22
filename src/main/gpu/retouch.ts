import { SRGB_TO_2020 } from '../../shared/hdr'
import type { MaskGeometry } from '../../shared/mask-geometry'
import { maskCanonicalLensWgsl } from '../../shared/mask-geometry-wgsl'
import type { RetouchBounds } from '../../shared/retouch'
import {
  HDR_RETOUCH_KNEE,
  RETOUCH_COLOR_MATCH_VERSION,
  RETOUCH_SDR_SEAM_VERSION,
  RETOUCH_SEAM_OFFSET_LIMIT,
  hdrRetouchLogRange,
  type HdrRetouchMapping,
  type RetouchColorMatch,
} from '../../shared/retouch-render'
import { textureExtent, type RetouchTextureRecipe } from '../../shared/retouch-texture'
import { RawGpuRenderer } from './raw-renderer'

const srgbToRec2020 = [0, 1, 2]
  .map(
    (column) =>
      `vec3f(${SRGB_TO_2020[column]},${SRGB_TO_2020[column + 3]},${SRGB_TO_2020[column + 6]})`,
  )
  .join(',')

const colorAnchorFloats = 11
const edgeColorAnchorFloats = colorAnchorFloats + 1
const retouchParameterWords = 72
export const RETOUCH_PARAMETER_BYTES = retouchParameterWords * Uint32Array.BYTES_PER_ELEMENT

export function retouchColorCalibrationBytes(colorMatch?: RetouchColorMatch) {
  if (colorMatch?.version === RETOUCH_SDR_SEAM_VERSION)
    return (5 + 3 * colorMatch.bounds[2] * colorMatch.bounds[3]) * Float32Array.BYTES_PER_ELEMENT
  return (
    ((colorMatch?.anchors.length ?? 0) * colorAnchorFloats +
      (colorMatch?.edgeAnchors?.length ?? 0) * edgeColorAnchorFloats) *
    Float32Array.BYTES_PER_ELEMENT
  )
}

const retouchWgsl = `
struct Params {
  edge:u32, patchEdge:u32, top:u32, count:u32,
  hdrPeak:f32, hdrLogRange:f32, flip:u32, hasCorrection:u32,
  repairOrigin:vec2f, outputOrigin:vec2f,
  sourceSize:vec2f, correctedSize:vec2f,
  correctionOffset:vec2f, regionWidth:u32, colorMatchCount:u32,
  edgeColorMatchCount:u32, vertices:u32, seamGridStart:u32, seamContrast:f32,
  donor:vec4f, extent:vec4f, leftBias:vec4f, rightBias:vec4f,
  polygon:array<vec4f,8>
}
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var<storage,read_write> source:array<vec4u>;
@group(0) @binding(2) var<storage,read> candidatePixels:array<u32>;
@group(0) @binding(3) var<storage,read> coverage:array<u32>;
@group(0) @binding(4) var<storage,read> calibration:array<f32>;
@group(0) @binding(5) var<storage,read> donorPixels:array<u32>;
fn maskDistortionAt(index:u32)->f32 { return calibration[index]; }
${maskCanonicalLensWgsl}

fn coverageAt(pixel:u32)->f32 {
  return f32((coverage[pixel/4u]>>((pixel%4u)*8u))&255u)/255.;
}
fn sampleCoverage(position:vec2i)->f32 {
  if(any(position<vec2i(0))||any(position>=vec2i(i32(p.edge)))){return 0.;}
  return coverageAt(u32(position.y)*p.edge+u32(position.x));
}

fn linear(rgb:vec3f)->vec3f {
  let decoded=select(pow((rgb+0.055)/1.055,vec3f(2.4)),rgb/12.92,rgb<=vec3f(0.04045));
  // Encoded SDR white is exactly one. A reciprocal multiply before pow
  // can otherwise lift a solid 255 patch two ulps above its endpoint.
  if(p.hdrPeak==0.){return select(decoded,vec3f(1.),rgb==vec3f(1.));}
  return decoded;
}
fn patchAt(at:vec2u)->vec3f {
  let word=candidatePixels[at.y*p.patchEdge+at.x];
  let rgb=linear(vec3f(vec3u(word,word>>8u,word>>16u)&vec3u(255u))/255.);
  if(p.hdrPeak==0.){return rgb;}
  let peak=max(max(rgb.r,rgb.g),rgb.b);
  if(peak==0.){return vec3f(0.);}
  let scenePeak=min(p.hdrPeak,${HDR_RETOUCH_KNEE}*(exp(peak*p.hdrLogRange)-1.));
  return mat3x3f(${srgbToRec2020})*((scenePeak/peak)*rgb);
}

fn calibrationColor(at:u32)->vec3f {
  return vec3f(calibration[at],calibration[at+1u],calibration[at+2u]);
}

fn colorSupport(feature:vec3f, offset:u32)->f32 {
  let distance=abs(feature-calibrationColor(offset+5u))/calibrationColor(offset+8u);
  return 1.-smoothstep(.55,1.,max(max(distance.x,distance.y),distance.z));
}

fn matchEdges(base:vec3f, feature:vec3f, position:vec2f, anchorStart:u32, peak:f32)->vec3f {
  var gain=vec3f(0.);
  var total=0.;
  var strength=0.;
  for(var i=0u;i<p.edgeColorMatchCount;i++) {
    let offset=anchorStart+i*${edgeColorAnchorFloats}u;
    let delta=position-vec2f(calibration[offset],calibration[offset+1u]);
    let distanceSquared=dot(delta,delta);
    let range=calibration[offset+${colorAnchorFloats}u];
    if(distanceSquared>=range*range) { continue; }
    let spatialWeight=1.-smoothstep(.35,1.,sqrt(distanceSquared)/range);
    let weight=colorSupport(feature,offset)*spatialWeight;
    gain+=weight*calibrationColor(offset+2u);
    total+=weight;
    strength=max(strength,weight);
  }
  if(total==0.) { return base; }
  return clamp(base*mix(vec3f(1.),gain/total,strength),vec3f(0.),vec3f(peak));
}

fn matchSurroundings(rgb:vec3f, point:vec2f)->vec3f {
  if(p.seamGridStart!=0u) {
    let start=p.seamGridStart;
    let size=vec2u(vec2f(calibration[start+3u],calibration[start+4u]));
    let cell=clamp(point/f32(p.edge)*calibration[start]-.5-
      vec2f(calibration[start+1u],calibration[start+2u]),vec2f(0.),vec2f(size-1u));
    let lo=vec2u(floor(cell));
    let hi=min(lo+1u,size-1u);
    let data=start+5u;
    let offset=mix(
      mix(calibrationColor(data+3u*(lo.y*size.x+lo.x)),calibrationColor(data+3u*(lo.y*size.x+hi.x)),fract(cell.x)),
      mix(calibrationColor(data+3u*(hi.y*size.x+lo.x)),calibrationColor(data+3u*(hi.y*size.x+hi.x)),fract(cell.x)),fract(cell.y));
    let srgb=select(1.055*pow(rgb,vec3f(1./2.4))-.055,12.92*rgb,rgb<=vec3f(.0031308));
    return linear(clamp(srgb*p.seamContrast+offset,vec3f(0.),vec3f(1.)));
  }
  if(p.colorMatchCount==0u) { return rgb; }
  let lumaWeights=select(vec3f(.2126,.7152,.0722),vec3f(.2627,.678,.0593),p.hdrPeak>0.);
  let sum=max(1e-6,rgb.r+rgb.g+rgb.b);
  let feature=vec3f(log2(max(1e-6,dot(rgb,lumaWeights))),rgb.r/sum,rgb.b/sum);
  let position=clamp(point/f32(p.edge),vec2f(0.),vec2f(1.));
  let edgeStart=arrayLength(&calibration)-p.edgeColorMatchCount*${edgeColorAnchorFloats}u;
  let anchorStart=edgeStart-p.colorMatchCount*${colorAnchorFloats}u;
  var gain=vec3f(0.);
  var total=0.;
  var strength=0.;
  for(var i=0u;i<p.colorMatchCount;i++) {
    let offset=anchorStart+i*${colorAnchorFloats}u;
    let delta=position-vec2f(calibration[offset],calibration[offset+1u]);
    let colorWeight=colorSupport(feature,offset);
    let weight=colorWeight/(1.+16.*dot(delta,delta));
    gain+=weight*calibrationColor(offset+2u);
    total+=weight;
    strength=max(strength,colorWeight);
  }
  let peak=select(1.,p.hdrPeak,p.hdrPeak>0.);
  var base=rgb;
  if(total!=0.) {
    let matched=clamp(rgb*(gain/total),vec3f(0.),vec3f(peak));
    base=mix(rgb,matched,strength);
  }
  if(p.edgeColorMatchCount==0u) { return base; }
  return matchEdges(base,feature,position,edgeStart,peak);
}

fn vertex(i:u32)->vec2f {
  return select(p.polygon[i/2u].xy, p.polygon[i/2u].zw, i%2u!=0u);
}
fn mirror(value:f32, size:f32)->f32 {
  let end=size-1.;
  return end-abs(value-2.*end*floor(value/(2.*end))-end);
}
fn donorAt(x:u32,y:u32)->vec3f {
  let word=donorPixels[y*u32(p.donor.z)+x];
  return vec3f(vec3u(word,word>>8u,word>>16u)&vec3u(255u));
}
fn refineTexture(fill:vec3f,center:vec2f)->vec3f {
  if(p.vertices==0u || any(center<p.extent.xy) || any(center>=p.extent.xy+p.extent.zw)){return fill;}
  var inside=false;
  var distance=5.;
  var a=vertex(p.vertices-1u);
  for(var i=0u;i<p.vertices;i++){
    let b=vertex(i);
    if((a.y>center.y)!=(b.y>center.y)){
      if(center.x<a.x+(b.x-a.x)*(center.y-a.y)/(b.y-a.y)){inside=!inside;}
    }
    let segment=b-a;
    let t=clamp(dot(center-a,segment)/max(dot(segment,segment),1.),0.,1.);
    distance=min(distance,length(a+t*segment-center));
    a=b;
  }
  if(!inside){return fill;}
  let pos=center-0.5;
  let offset=p.donor.xy-p.extent.xy+(p.donor.zw-p.extent.zw)*0.5;
  let dx=pos.x+offset.x-p.donor.x;
  let sx=mirror(dx,p.donor.z);
  let sy=mirror(pos.y+offset.y-p.donor.y+(sx-dx)*p.leftBias.w,p.donor.w);
  let lo=vec2u(floor(vec2f(sx,sy)));
  let hi=min(lo+1u,vec2u(p.donor.zw)-1u);
  let sample=mix(mix(donorAt(lo.x,lo.y),donorAt(hi.x,lo.y),fract(sx)),
    mix(donorAt(lo.x,hi.y),donorAt(hi.x,hi.y),fract(sx)),fract(sy));
  let bias=mix(p.leftBias.xyz,p.rightBias.xyz,clamp((pos.x-p.extent.x)/p.extent.z,0.,1.));
  return mix(fill,linear(clamp((sample+bias)/255.,vec3f(0.),vec3f(1.))),smoothstep(0.,5.,distance));
}

@compute @workgroup_size(64) fn blend(@builtin(global_invocation_id) id:vec3u) {
  if(id.x>=p.count){return;}
  let pixel=id.x+p.top*p.regionWidth;
  var point=vec2f(f32(pixel%p.regionWidth),f32(pixel/p.regionWidth))+0.5;
  var weight=0.;
  if(p.hasCorrection!=0u){
    point=maskCanonicalLens(point+p.outputOrigin,p.sourceSize,
      vec4f(p.correctedSize,p.correctionOffset),p.flip,true)-p.repairOrigin;
    let local=point-0.5;
    let low=vec2i(floor(local));
    let fraction=fract(local);
    weight=mix(
      mix(sampleCoverage(low),sampleCoverage(low+vec2i(1,0)),fraction.x),
      mix(sampleCoverage(low+vec2i(0,1)),sampleCoverage(low+vec2i(1,1)),fraction.x),
      fraction.y);
  }else{
    weight=coverageAt(pixel);
  }
  // Leave untouched words in storage without a floating-point round trip.
  if(weight==0.){return;}
  // The disclosed candidate and native placement share an extent, even when their grids differ.
  let centered=clamp(point*(f32(p.patchEdge)/f32(p.edge))-0.5,
    vec2f(0.),vec2f(f32(p.patchEdge-1u)));
  let lo=vec2u(floor(centered));
  let hi=min(lo+1u,vec2u(p.patchEdge-1u));
  let fraction=fract(centered);
  let fill=matchSurroundings(mix(
    mix(patchAt(lo),patchAt(vec2u(hi.x,lo.y)),fraction.x),
    mix(patchAt(vec2u(lo.x,hi.y)),patchAt(hi),fraction.x),fraction.y),point);
  let patchRgb=refineTexture(fill,point+p.repairOrigin);
  let original=source[id.x];
  let rgb=select(mix(bitcast<vec3f>(original.xyz),patchRgb,weight),
    patchRgb,weight==1.);
  source[id.x]=vec4u(bitcast<vec3u>(rgb),original.w);
}
`

export const RETOUCH_BAND_ROWS = 64

export function retouchCompositeRegion(
  bounds: Readonly<RetouchBounds>,
  width: number,
  height: number,
  geometry?: MaskGeometry,
) {
  const c = geometry?.correction
  if (!geometry || !c || (!c.left && !c.top && c.distortion.every((scale) => scale === 1)))
    return { x: bounds.x, y: bounds.y, width: bounds.size, height: bounds.size }
  const inverseMin = 1 / Math.max(...c.distortion),
    inverseMax = 1 / Math.min(...c.distortion)
  const range = (start: number, size: number, canonical: number, output: number) => {
    // Bilinear coverage can reach half a canonical pixel beyond the placement.
    // Enclose every inverse radial scale, with a corrected-pixel guard for Float32.
    const before = start - 0.5 - canonical / 2,
      after = start + size + 0.5 - canonical / 2,
      lo = Math.floor(output / 2 + Math.min(before * inverseMin, before * inverseMax)) - 1,
      hi = Math.ceil(output / 2 + Math.max(after * inverseMin, after * inverseMax)) + 1
    return [Math.max(0, Math.min(output, lo)), Math.max(0, Math.min(output, hi))]
  }
  const [left, right] = range(bounds.x, bounds.size, geometry.canonicalWidth, width),
    [top, bottom] = range(bounds.y, bounds.size, geometry.canonicalHeight, height)
  return { x: left, y: top, width: right - left, height: bottom - top, geometry }
}
type RetouchCompositeRegion = ReturnType<typeof retouchCompositeRegion>

/** One readback-bounded Dawn owner, shared by source preview and export. */
export async function createRetouchGpu() {
  if (process.versions.electron)
    throw new Error('Retouch computation requires the isolated image worker.')
  const gpu = new RawGpuRenderer()
  try {
    const { device } = await gpu.mergeDevice()
    const module = device.createShaderModule({ label: 'Irodori Retouch', code: retouchWgsl })
    const errors = (await module.getCompilationInfo()).messages.filter(
      ({ type }) => type === 'error',
    )
    if (errors.length) throw new Error(errors.map(({ message }) => message).join('\n'))
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'blend' },
    })
    return {
      async composite(
        source: Float32Array<ArrayBufferLike>,
        sourceWidth: number,
        bounds: Readonly<RetouchBounds>,
        region: RetouchCompositeRegion,
        patch: Uint8Array<ArrayBuffer>,
        patchEdge: number,
        coverage: Uint8Array<ArrayBuffer>,
        signal: AbortSignal,
        hdr?: HdrRetouchMapping,
        colorMatch?: RetouchColorMatch,
        texture?: { recipe: RetouchTextureRecipe; pixels: Uint8Array<ArrayBuffer> },
      ) {
        if (!region.width || !region.height) return
        const { x: outputX, y: outputY, width, height, geometry } = region,
          c = geometry?.correction,
          { x, y, size } = bounds,
          rowWords = width * 4,
          bandWords = rowWords * Math.min(height, RETOUCH_BAND_ROWS),
          buffers: GPUBuffer[] = []
        const allocate = (bytes: number, usage: number) => {
          if (
            bytes > device.limits.maxBufferSize ||
            ((usage & GPUBufferUsage.STORAGE) !== 0 &&
              bytes > device.limits.maxStorageBufferBindingSize)
          )
            throw new Error('Retouch exceeds the GPU allocation limit.')
          const buffer = device.createBuffer({ size: bytes, usage })
          buffers.push(buffer)
          return buffer
        }
        const write = GPUBufferUsage.COPY_DST,
          storage = GPUBufferUsage.STORAGE | write
        try {
          signal.throwIfAborted()
          const parameters = new Uint32Array(retouchParameterWords),
            floats = new Float32Array(parameters.buffer),
            lut = c?.distortion ?? [1],
            anchorMatch =
              colorMatch?.version === RETOUCH_COLOR_MATCH_VERSION ? colorMatch : undefined,
            colorAnchorCount = anchorMatch?.anchors.length ?? 0,
            edgeColorAnchorCount = anchorMatch?.edgeAnchors?.length ?? 0,
            calibration = new Float32Array(
              lut.length + retouchColorCalibrationBytes(colorMatch) / 4,
            )
          calibration.set(lut)
          if (colorMatch?.version === RETOUCH_SDR_SEAM_VERSION) {
            parameters[22] = lut.length
            floats[23] = colorMatch.contrast
            calibration.set([colorMatch.side, ...colorMatch.bounds], lut.length)
            const bytes = Buffer.from(colorMatch.offsets, 'base64')
            for (let i = 0; i < bytes.length; i++)
              calibration[lut.length + 5 + i] =
                (Math.max(-127, bytes[i] - 128) * RETOUCH_SEAM_OFFSET_LIMIT) / (127 * 255)
          }
          anchorMatch?.anchors.forEach(({ x, y, gain, color, radius }, i) => {
            calibration.set(
              [x, y, ...gain, ...color, ...radius],
              lut.length + i * colorAnchorFloats,
            )
          })
          anchorMatch?.edgeAnchors?.forEach(({ x, y, gain, color, radius, spatialRadius }, i) => {
            calibration.set(
              [x, y, ...gain, ...color, ...radius, spatialRadius],
              lut.length + colorAnchorCount * colorAnchorFloats + i * edgeColorAnchorFloats,
            )
          })
          parameters.set([size, patchEdge])
          floats.set([x, y], 8)
          if (texture) {
            const { donor, target, slope, leftBias, rightBias } = texture.recipe
            parameters[21] = target.length
            floats.set(donor, 24)
            floats.set(textureExtent(target), 28)
            floats.set([...leftBias, slope, ...rightBias, 0], 32)
            floats.set(target.flat(), 40)
          }
          if (hdr) floats.set([hdr.peak, hdrRetouchLogRange(hdr)], 4)
          if (c && geometry) {
            parameters.set([geometry.flip, 1], 6)
            floats.set(
              [
                x,
                y,
                outputX,
                outputY,
                geometry.sourceWidth,
                geometry.sourceHeight,
                c.width,
                c.height,
                c.left,
                c.top,
              ],
              8,
            )
          }
          parameters.set([width, colorAnchorCount, edgeColorAnchorCount], 18)
          const uniform = allocate(parameters.byteLength, GPUBufferUsage.UNIFORM | write),
            working = allocate(bandWords * 4, storage | GPUBufferUsage.COPY_SRC),
            patchBuffer = allocate(patch.byteLength, storage),
            coverageBuffer = allocate(coverage.byteLength, storage),
            calibrationBuffer = allocate(calibration.byteLength, storage),
            donorBuffer = allocate(texture?.pixels.byteLength ?? 4, storage),
            staging = allocate(bandWords * 4, write | GPUBufferUsage.MAP_READ),
            band = new Uint32Array(bandWords),
            words = new Uint32Array(source.buffer, source.byteOffset, source.length),
            group = device.createBindGroup({
              layout: pipeline.getBindGroupLayout(0),
              entries: [
                uniform,
                working,
                patchBuffer,
                coverageBuffer,
                calibrationBuffer,
                donorBuffer,
              ].map((buffer, binding) => ({
                binding,
                resource: { buffer },
              })),
            })
          if (texture) device.queue.writeBuffer(donorBuffer, 0, texture.pixels)
          device.queue.writeBuffer(patchBuffer, 0, patch)
          device.queue.writeBuffer(coverageBuffer, 0, coverage)
          device.queue.writeBuffer(calibrationBuffer, 0, calibration)
          const startOfRow = (row: number) => ((outputY + row) * sourceWidth + outputX) * 4
          for (let top = 0; top < height; top += RETOUCH_BAND_ROWS) {
            signal.throwIfAborted()
            const rows = Math.min(RETOUCH_BAND_ROWS, height - top),
              count = width * rows,
              bytes = count * 16
            for (let row = 0; row < rows; row++) {
              const start = startOfRow(top + row)
              band.set(words.subarray(start, start + rowWords), row * rowWords)
            }
            device.queue.writeBuffer(working, 0, band.buffer, 0, bytes)
            parameters.set([top, count], 2)
            device.queue.writeBuffer(uniform, 0, parameters)
            const encoder = device.createCommandEncoder(),
              compute = encoder.beginComputePass()
            compute.setPipeline(pipeline)
            compute.setBindGroup(0, group)
            compute.dispatchWorkgroups(Math.ceil(count / 64))
            compute.end()
            encoder.copyBufferToBuffer(working, 0, staging, 0, bytes)
            device.queue.submit([encoder.finish()])
            await staging.mapAsync(GPUMapMode.READ, 0, bytes)
            try {
              signal.throwIfAborted()
              if (gpu.failure) throw new Error(gpu.failure)
              const result = new Uint32Array(staging.getMappedRange(0, bytes))
              for (let row = 0; row < rows; row++) {
                const start = row * rowWords
                words.set(result.subarray(start, start + rowWords), startOfRow(top + row))
              }
            } finally {
              staging.unmap()
            }
          }
        } finally {
          await device.queue.onSubmittedWorkDone().catch(() => undefined)
          for (const buffer of buffers) buffer.destroy()
        }
      },
      close() {
        gpu.close()
      },
    }
  } catch (error) {
    gpu.close()
    throw error
  }
}
