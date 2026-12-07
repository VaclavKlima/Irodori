export const exportResizeWgsl = `
struct ResizeParams {
  width:u32, outWidth:u32, channels:u32, slot:u32,
  y:u32, horizontalIdentity:u32, verticalIdentity:u32, padding:u32
}
@group(0) @binding(0) var<uniform> resize:ResizeParams;
@group(0) @binding(1) var<storage,read> resizeInput:array<u32>;
@group(0) @binding(2) var<storage,read_write> resizeCache:array<u32>;
@group(0) @binding(3) var<storage,read_write> resizeOutput:array<u32>;
@group(0) @binding(4) var<storage,read> horizontalTaps:array<u32>;
@group(0) @binding(5) var<storage,read> verticalTaps:array<u32>;
@group(0) @binding(6) var<storage,read> resizeRows:array<u32>;

// Four-channel working assets have straight alpha. Filter premultiplied light and coverage.
fn sourceSample(index:u32, channel:u32) -> f32 {
  let base=index*resize.channels;
  let value=bitcast<f32>(resizeInput[base+channel]);
  if(resize.channels==4u && channel!=3u) {return value*bitcast<f32>(resizeInput[base+3u]);}
  return value;
}

@compute @workgroup_size(64) fn resizeHorizontal(@builtin(global_invocation_id) id:vec3u) {
  let length=resize.outWidth*resize.channels;
  if(id.x>=length) {return;}
  let destination=resize.slot*length+id.x;
  if(resize.horizontalIdentity!=0u) {
    resizeCache[destination]=bitcast<u32>(sourceSample(id.x/resize.channels,id.x%resize.channels));return;
  }
  let x=id.x/resize.channels;let channel=id.x%resize.channels;
  let start=horizontalTaps[x*2u];let count=horizontalTaps[x*2u+1u];
  let anchor=sourceSample(horizontalTaps[start],channel);
  var difference=0.;
  for(var j=0u;j<count;j++) {
    let at=start+j*4u;
    let value=sourceSample(horizontalTaps[at],channel)-anchor;
    difference+=value*bitcast<f32>(horizontalTaps[at+1u]);
    difference+=value*bitcast<f32>(horizontalTaps[at+2u]);
  }
  resizeCache[destination]=bitcast<u32>(anchor+difference);
}

fn verticalSample(index:u32, length:u32) -> f32 {
  if(resize.verticalIdentity!=0u) {return bitcast<f32>(resizeCache[resizeRows[0]*length+index]);}
  let start=verticalTaps[resize.y*2u];let count=verticalTaps[resize.y*2u+1u];
  let anchor=bitcast<f32>(resizeCache[resizeRows[0]*length+index]);
  var difference=0.;
  for(var j=0u;j<count;j++) {
    let at=start+j*4u;
    let value=bitcast<f32>(resizeCache[resizeRows[j]*length+index])-anchor;
    difference+=value*bitcast<f32>(verticalTaps[at+1u]);
    difference+=value*bitcast<f32>(verticalTaps[at+2u]);
  }
  return anchor+difference;
}

@compute @workgroup_size(64) fn resizeVertical(@builtin(global_invocation_id) id:vec3u) {
  let length=resize.outWidth*resize.channels;
  if(id.x>=length) {return;}
  var value=verticalSample(id.x,length);
  if(resize.channels==4u) {
    if(id.x%4u==3u) {value=clamp(value,0.,1.);}
    else {
      let alpha=verticalSample(id.x-id.x%4u+3u,length);
      if(alpha>0.000001) {value=value/alpha;} else {value=0.;}
    }
  }
  resizeOutput[id.x]=bitcast<u32>(value);
}
`
