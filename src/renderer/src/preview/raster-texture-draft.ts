import { maskCapabilities, type ResolvedMask } from '../../../shared/masks'
import { localMasksGlslFor } from '../../../shared/masks-gpu'
import { detailLuminance } from '../../../shared/spatial-detail'
import type { Size } from './geometry'
import { rasterProgram } from './prepared-raster-overlay'

// Fit-only counterpart of the isolated worker's projected local-Laplacian
// band. The input is the filtered *raster* prefix, not Rec.2020 or the old
// prepared candidate. Only the signed residual is sampled at reduced size.
const luminance = `vec3(${detailLuminance('srgb').join(',')})`
const residual = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D prefix;
uniform float amount;
out float change;
vec2 remap(float value, vec2 anchors){
  vec2 d=value-anchors,z=d/.2;
  return d*exp(-.5*z*z);
}
vec3 down(ivec2 point,ivec2 size,vec2 anchors){
  ivec2 base=2*clamp(point,ivec2(0),(size-1)/2);
  vec3 sum=vec3(0.);
  for(int y=-1;y<3;y++)for(int x=-1;x<3;x++){
    vec4 pixel=texelFetch(prefix,clamp(base+ivec2(x,y),ivec2(0),size-1),0);
    float w=(x==0||x==1?3.:1.)*(y==0||y==1?3.:1.);
    sum+=vec3(remap(asinh(dot(pixel.rgb,${luminance})/.18),anchors),1.)*(w*pixel.a);
  }
  return sum;
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),size=textureSize(prefix,0);
  vec4 pixel=texelFetch(prefix,p,0);
  if(pixel.a==0.){change=0.;return;}
  float l=asinh(dot(pixel.rgb,${luminance})/.18);
  float pos=clamp((l+6.)*8.,0.,96.),low=floor(pos);
  vec2 anchors=vec2(low,min(low+1.,96.))*.125-6.;
  ivec2 hi=(p+1)/2,lo=hi-1;
  vec2 t=vec2((p%2)*2+1)*.25;
  vec3 top=mix(down(hi,size,anchors),down(ivec2(lo.x,hi.y),size,anchors),t.x);
  vec3 bottom=mix(down(ivec2(hi.x,lo.y),size,anchors),down(lo,size,anchors),t.x);
  vec3 up=mix(top,bottom,t.y);
  vec2 delta=remap(l,anchors)-up.xy/max(up.z,1e-20);
  change=amount*mix(delta.x,delta.y,fract(pos));
}`

// A layer is read only *inside* its root, after testing actual coverage.
// Thus the normal point path wins outside the Texture union and for hidden
// RGB. Color and Light follow Texture and share the same single blend.
const draftMasks = `
uniform highp sampler2DArray draftBands;
uniform int draftLayers[${maskCapabilities.maxMasks}],draftStop;
uniform vec2 draftImage;
float draftAlpha;
vec3 draftCandidate(vec3 rgb,vec2 pixel,int index){
  int layer=draftLayers[index];
  if(layer==0||draftAlpha==0.)return rgb;
  float d=textureLod(draftBands,vec3(pixel/draftImage,float(layer-1)),0.).r;
  float y=dot(rgb,${luminance}),h=sinh(d*.5);
  return rgb+vec3(2.*y*h*h+sqrt(y*y+.0324)*sinh(d));
}
${localMasksGlslFor(true, true)}`

export function rasterDraftPlan(image: Size, masks: readonly ResolvedMask[]) {
  const width = image.width >> 2,
    height = image.height >> 2
  const roots = masks.filter((m) => m.enabled)
  const layers = new Int32Array(maskCapabilities.maxMasks)
  const steps: { index: number; amount: number }[] = []
  for (let i = roots.length - 1; i >= 0; i--) {
    const amount = roots[i].texture
    if (amount) layers[i] = steps.push({ index: i, amount })
  }
  const bytes = width * height * (16 + 4 * steps.length)
  if (
    !steps.length ||
    roots.length > layers.length ||
    width < 16 ||
    height < 16 ||
    bytes > 32 * 1024 ** 2
  )
    return
  return { width, height, layers, steps, bytes }
}

/** One prefix and one scalar plane per active Texture, bounded together.
 * Recompute from the working source through each entering root, then draw
 * the ordinary full viewport. No CPU transfer or analysis publication. */
export class RasterTextureDraft {
  readonly program: WebGLProgram
  private readonly band: WebGLProgram
  private readonly prefix: WebGLTexture
  private readonly fields: WebGLTexture
  private readonly framebuffer: WebGLFramebuffer
  private readonly layers: WebGLFramebuffer
  constructor(
    private gl: WebGL2RenderingContext,
    source: string,
    readonly plan: NonNullable<ReturnType<typeof rasterDraftPlan>>,
  ) {
    const { width, height, steps } = plan
    this.program = rasterProgram(
      gl,
      source
        .replace(localMasksGlslFor(true), draftMasks)
        .replace(
          '  sampleDx=dFdx(source/imageSize);',
          `  if(draftStop>0)source=gl_FragCoord.xy*imageSize/vec2(textureSize(pixels,2));
  sampleDx=dFdx(source/imageSize);`,
        )
        .replace(
          '    vec3 inputRgb =',
          `    if(draftStop>0)color=texelFetch(pixels,ivec2(gl_FragCoord.xy),2);
    draftAlpha=color.a;
    vec3 inputRgb =`,
        )
        .replace(
          '    if (quantize) rgb',
          `    if(draftStop>0){color.rgb=rgb;return;}
    if (quantize) rgb`,
        ),
    )
    try {
      this.band = rasterProgram(gl, residual)
      this.prefix = gl.createTexture()!
      this.fields = gl.createTexture()!
      this.framebuffer = gl.createFramebuffer()!
      this.layers = gl.createFramebuffer()!
      if (!this.prefix || !this.fields || !this.framebuffer || !this.layers)
        throw new Error('Texture draft allocation failed.')
      gl.activeTexture(gl.TEXTURE6)
      gl.bindTexture(gl.TEXTURE_2D, this.prefix)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.prefix, 0)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.fields)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R32F, width, height, steps.length)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Texture draft storage is unavailable.')
    } catch (error) {
      this.dispose()
      throw error
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.activeTexture(gl.TEXTURE0)
    }
  }
  prepare(image: Size) {
    const { gl, program, band, plan } = this
    const { width, height, steps } = plan
    const stop = gl.getUniformLocation(program, 'draftStop')
    gl.uniform1iv(gl.getUniformLocation(program, 'draftLayers[0]'), plan.layers)
    gl.uniform2f(gl.getUniformLocation(program, 'draftImage'), image.width, image.height)
    gl.uniform1i(gl.getUniformLocation(program, 'draftBands'), 6)
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.fields)
    gl.bindTexture(gl.TEXTURE_2D, this.prefix)
    gl.viewport(0, 0, width, height)
    for (const [layer, { index, amount }] of steps.entries()) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer)
      gl.uniform1i(stop, index + 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.layers)
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.fields, 0, layer)
      gl.useProgram(band)
      gl.uniform1i(gl.getUniformLocation(band, 'prefix'), 6)
      gl.uniform1f(gl.getUniformLocation(band, 'amount'), amount / 100)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.useProgram(program)
    }
    gl.uniform1i(stop, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0)
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Texture draft composition failed.')
  }
  dispose() {
    const gl = this.gl
    gl.deleteProgram(this.program)
    gl.deleteProgram(this.band)
    gl.deleteFramebuffer(this.framebuffer)
    gl.deleteFramebuffer(this.layers)
    gl.deleteTexture(this.prefix)
    gl.deleteTexture(this.fields)
  }
}
