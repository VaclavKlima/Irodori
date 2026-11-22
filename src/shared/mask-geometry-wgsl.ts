/** Canonical oriented pixel edges from an uncropped oriented output pixel. */
export const maskCanonicalLensWgsl = `
fn maskCanonicalLens(
  pixel:vec2f, sourceSize:vec2f, corrected:vec4f, flip:u32, hasCorrection:bool
)->vec2f {
 var p=pixel;
 if((flip&4u)!=0u){p=p.yx;}
 if((flip&1u)!=0u){p.x=corrected.x-p.x;}
 if((flip&2u)!=0u){p.y=corrected.y-p.y;}
 if(hasCorrection){
  let center=(sourceSize-1.)*.5; let q=p-.5+corrected.zw-center;
  let radius=length(center); var position=0.;
  if(radius>0.){position=clamp(length(q)/radius*4095.,0.,4095.);}
  let index=min(4094u,u32(position));
  let factor=mix(maskDistortionAt(index),maskDistortionAt(index+1u),position-f32(index));
  p=center+q*factor+.5;
 }
 if((flip&1u)!=0u){p.x=sourceSize.x-p.x;}
 if((flip&2u)!=0u){p.y=sourceSize.y-p.y;}
 if((flip&4u)!=0u){p=p.yx;}
 return p;
}
`
