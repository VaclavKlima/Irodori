import { depthModes, depthStyles, type DepthEdit, type DepthStroke } from './depth-blur'
import { maskCanonicalPoint, type MaskGeometry } from './mask-geometry'
import { maskCanonicalLensWgsl } from './mask-geometry-wgsl'

/** Map both the in-flight Editor path and the accepted path to original photo pixels. */
export function canonicalDepthStroke(stroke: DepthStroke, geometry: MaskGeometry): DepthStroke {
  return {
    ...stroke,
    points: stroke.points.map((point) => {
      const p = maskCanonicalPoint(point, geometry)
      return {
        x: Math.max(0, Math.min(1, p.x)) * geometry.canonicalWidth,
        y: Math.max(0, Math.min(1, p.y)) * geometry.canonicalHeight,
      }
    }),
  }
}
export const depthMapEvaluationWgsl = `
fn maskDistortionAt(index:u32)->f32{return p[40u+index];}
${maskCanonicalLensWgsl}
fn word(x:u32,y:u32)->f32 {
  let i=y*u32(p[0])+x;
  return f32((base[i/2u]>>((i%2u)*16u))&65535u)/65535.;
}
fn generated(pos:vec2f)->f32 {
  let size=vec2f(p[0],p[1]);
  let uv=clamp(pos/vec2f(p[2],p[3])*size-.5,vec2f(0.),size-1.);
  let a=vec2u(floor(uv));let b=min(a+1u,vec2u(size)-1u);let f=fract(uv);
  return mix(mix(word(a.x,a.y),word(b.x,a.y),f.x),mix(word(a.x,b.y),word(b.x,b.y),f.x),f.y);
}
// A zero footprint evaluates the exact native sample used for photo processing and inspection.
fn correctedDepth(xy:vec2f, footprint:f32)->f32 {
  let pixel=vec2f(dot(vec2f(p[12],p[13]),xy)+p[16],dot(vec2f(p[14],p[15]),xy)+p[17]);
  let pos=maskCanonicalLens(pixel,vec2f(p[4],p[5]),vec4f(p[6],p[7],p[8],p[9]),u32(p[10]),p[11]!=0.);
  let original=generated(pos); var value=original;
  for(var i=0u;i<u32(p[20]);i++){
    let s=u32(p[21])+12u*i;
    if(any(pos<vec2f(p[s],p[s+1u])-footprint*.5) || any(pos>vec2f(p[s+2u],p[s+3u])+footprint*.5)){continue;}
    let count=u32(p[s+4u]);let path=u32(p[s+5u]);let radius=p[s+6u];
    var a=vec2f(p[path],p[path+1u]); var nearest=dot(pos-a,pos-a);
    for(var j=1u;j<count;j++){
      let k=path+2u*j;let b=vec2f(p[k],p[k+1u]);let v=b-a;
      let delta=pos-(a+v*clamp(dot(pos-a,v)/max(dot(v,v),1e-12),0.,1.));
      nearest=min(nearest,dot(delta,delta));a=b;
    }
    let d=sqrt(nearest);if(d>radius+footprint*.5){continue;}
    var weight=p[s+8u];
    let feather=radius*p[s+7u];
    if(footprint>feather) {
      let edge=radius-feather*.5;
      weight*=1.-smoothstep(edge-footprint*.5,edge+footprint*.5,d);
    }else if(p[s+7u]>0.){weight*=1.-smoothstep(radius*(1.-p[s+7u]),radius,d);}
    switch(u32(p[s+9u])){
      case 0u:{value=min(1.,value+weight);}
      case 1u:{value=max(0.,value-weight);}
      case 2u:{value=mix(value,p[s+10u],weight);}
      default:{value=mix(value,original,weight);}
    }
  }
  return value;
}
`

// Both pipelines share this buffer. The first 40 scalars describe the map, geometry and blur.
// The distortion lookup is followed by 12 scalars per stroke and then the interleaved XY paths.
export function depthParameters(edit: DepthEdit, g: MaskGeometry, sx = 1, sy = 1) {
  const { base, strokes, controls: c } = edit
  const curve = g.correction?.distortion ?? [],
    offset = 40 + curve.length,
    path = offset + strokes.length * 12
  const p = new Float32Array(path + strokes.reduce((n, s) => n + s.points.length * 2, 0))
  p.set([
    base.width,
    base.height,
    base.photoWidth,
    base.photoHeight,
    g.sourceWidth,
    g.sourceHeight,
    g.correction?.width ?? g.sourceWidth,
    g.correction?.height ?? g.sourceHeight,
    g.correction?.left ?? 0,
    g.correction?.top ?? 0,
    g.flip,
    Number(!!g.correction),
    ...(g.crop?.outputToSource ?? [1, 0, 0, 1, 0, 0]),
    sx,
    sy,
    strokes.length,
    offset,
    c.far / 100,
    c.near / 100,
    c.background / 100,
    c.foreground / 100,
    Math.min(64, Math.max(base.photoWidth, base.photoHeight) * 0.024),
    depthStyles.indexOf(c.style),
    (c.angle * Math.PI) / 180,
  ])
  p.set(curve, 40)
  let next = path
  strokes.forEach((s, i) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    const start = next,
      r = s.size / 2
    for (const { x, y } of s.points) {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
      p[next++] = x
      p[next++] = y
    }
    p.set(
      [
        x0 - r,
        y0 - r,
        x1 + r,
        y1 + r,
        s.points.length,
        start,
        r,
        s.feather / 100,
        s.strength / 100,
        depthModes.indexOf(s.mode),
        (s.sampled ?? 0) / 100,
        0,
      ],
      offset + i * 12,
    )
  })
  return p
}
