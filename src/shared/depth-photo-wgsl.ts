import { depthMapEvaluationWgsl } from './depth-map'

export const depthMapShader = `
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

/** Identical depth ordering, aperture, signed color and alpha math. Only
 * the transient Photo surface may use the shorter spiral. */
export function depthBlurShader(taps: 32 | 192) {
  return `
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
  for(var i=0u;i<${taps}u;i++){
    let t=(f32(i)+.5)/${taps}.;let theta=f32(i)*2.39996323;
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
}
