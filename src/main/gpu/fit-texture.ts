import { detailLuminance } from '../../shared/spatial-detail'

/** Project the last visible local-Laplacian band at 1:4 Fit and smaller.
 * The native operator reconstructs bands 1 and 2. Running it unchanged on
 * the mip would sharpen features four or more times wider than intended.
 * On this grid band 2 is already at the pixel scale. Evaluate only the two
 * contributing anchors of its 97-anchor interpolation at each output pixel.
 * Use the same signed-asinh feature, alpha weighting, [1,3,3,1]/8 reduction,
 * bilinear expansion and signed RGB reconstruction as masked-texture.mjs.
 * Never used for a native candidate, prefix, receipt or export. */
export const fitTextureWgsl = `
@group(0) @binding(5) var<uniform> fitTexture:vec4f;
fn fitRemap(value:f32, anchors:vec2f)->vec2f {
  let d=value-anchors;
  let z=d/.2;
  return d*exp(-.5*z*z);
}
fn fitDown(point:vec2i, size:vec2i, anchors:vec2f)->vec3f {
  let base=2*clamp(point,vec2i(0),(size-1)/2);
  var sum=vec3f(0.);
  for(var y=-1;y<3;y++){
    for(var x=-1;x<3;x++){
      let p=clamp(base+vec2i(x,y),vec2i(0),size-1);
      let pixel=input[p.y*size.x+p.x];
      let w=select(1.,3.,x==0||x==1)*select(1.,3.,y==0||y==1);
      let l=asinh(dot(pixel.rgb,fitTexture.xyz)/.18);
      sum+=vec3f(fitRemap(l,anchors),1.)*(w*pixel.a);
    }
  }
  return sum;
}
fn fitCandidate(i:u32,previous:vec4f)->vec3f {
  if(previous.a==0.){return previous.rgb;}
  let y=dot(previous.rgb,fitTexture.xyz);
  let l=asinh(y/.18);
  let position=clamp((l+6.)*8.,0.,96.);
  let low=floor(position);
  let anchors=vec2f(low,min(low+1.,96.))*.125-6.;
  let size=vec2i(proof.size.yz);
  let p=vec2i(vec2u(i%proof.size.y,i/proof.size.y));
  let hi=(p+1)/2;let lo=hi-1;
  let t=vec2f((p%2)*2+1)*.25;
  let top=mix(fitDown(hi,size,anchors),fitDown(vec2i(lo.x,hi.y),size,anchors),t.x);
  let bottom=mix(fitDown(vec2i(hi.x,lo.y),size,anchors),fitDown(lo,size,anchors),t.x);
  let up=mix(top,bottom,t.y);
  let delta=fitRemap(l,anchors)-up.xy/max(up.z,1e-20);
  let d=fitTexture.w*mix(delta.x,delta.y,fract(position));
  let h=sinh(d*.5);
  return previous.rgb+vec3f(2.*y*h*h+sqrt(y*y+.0324)*sinh(d));
}`

export function fitTextureControls(amount: number, level: number) {
  if (!Number.isInteger(amount) || Math.abs(amount) > 100 || ![2, 3, 4].includes(level))
    throw new Error('Invalid Fit Texture band.')
  return new Float32Array([...detailLuminance('rec2020'), (amount / 100) * (4 / 2 ** level)])
}
