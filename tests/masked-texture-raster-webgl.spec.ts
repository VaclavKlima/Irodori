import { build } from 'esbuild'
import { test, expect } from './electron.fixture'
import { generatedMask } from './helpers/generated-mask'

// Use the real presenter, atlas decoder, GL fences and two synthetic prepared
// planes. The left mask is outside the Texture union. A mixed clipping strip
// there cannot be repaired by drawing the prepared overlay on the right.
for (const scenario of ['atlas', 'clipping', 'retirement', 'replacement'] as const)
  test(`ordered draft isolates ${scenario} across delayed GPU work`, async ({
    irodori: { page },
  }) => {
    test.setTimeout(90000)
    const png = generatedMask(128, 192, (x) => (x >= 96 ? 255 : 0))
    const bundle = await build({
      stdin: {
        resolveDir: process.cwd(),
        contents: `
import {PreviewPresenter} from './src/renderer/src/preview/presenter'
import {neutralAdjustments,srgbTransform,adjustmentPixelKey} from './src/shared/adjustments'
import {neutralMaskLight,neutralMaskColor,neutralMaskEdge} from './src/shared/masks'
import {identityMaskGeometry} from './src/shared/mask-geometry'
import {snapshotPreviewAdjustments,withPreviewValues} from './src/renderer/src/preview/preview-adjustments'
window.exercise=async (scenario,base)=>{
 const size={width:128,height:192},n=size.width*size.height
 const data=new Float32Array(n*4),union=new Float32Array(n)
 for(let i=0;i<n;i++){data.set([.68,.64,.65,1],i*4);union[i]=Number(i%128>=96)}
 const files=new Map(),fetch=window.fetch
 const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('')
 const plane=async array=>{
   const bytes=new Uint8Array(array.buffer),sha256=await hash(bytes),url='https://irodori.invalid/'+sha256
   files.set(url,bytes)
   const strips=[]
   for(let i=0;i<3;i++){const part=bytes.subarray(i*bytes.length/3,(i+1)*bytes.length/3)
     strips.push({byteLength:part.length,sha256:await hash(part)})}
   return {url,sha256,byteLength:bytes.length,strips}
 }
 const candidate=await plane(data),coverage=await plane(union)
 window.fetch=(url,options)=>files.has(url)?Promise.resolve(new Response(files.get(url),{headers:{'content-length':String(files.get(url).length)}})):fetch.call(window,url,options)
 const root=()=>({id:crypto.randomUUID(),enabled:true,inverted:false,name:'fixture',head:null,strokes:[],edge:neutralMaskEdge,light:neutralMaskLight,color:neutralMaskColor})
 const texture={...root(),texture:25,base}
 const local={...root(),light:{...neutralMaskLight,contrast:1},gradient:{kind:'linear',start:{x:.5,y:.5},end:{x:.1,y:.5}}}
 const params=snapshotPreviewAdjustments({...neutralAdjustments,localMasks:scenario==='clipping'?[local,texture]:[texture],maskGeometry:identityMaskGeometry(128,192)})
 const overlay={key:'a'.repeat(64),context:'b'.repeat(64),consumed:'global-and-local-point-v1',parentSha256:candidate.sha256,
   pointKey:adjustmentPixelKey(params),candidate,union:coverage}
 const owner={epoch:1,target:1,photoId:'draft',revision:1}
 const until=async(test,label)=>{const end=performance.now()+8000;while(!test()){
   if(performance.now()>end)throw Error('Timed out: '+label);await new Promise(r=>setTimeout(r,5))}}
 const decode=HTMLImageElement.prototype.decode
 const run=async mode=>{
   const canvas=document.createElement('canvas'),budget={gpuBytes:2*1024**3,editorAdapter:null,reservedSlot:true}
   let failure='',clip,release
   const fail=e=>{if(e)failure=e}
   const p=new PreviewPresenter(canvas,budget,fail,undefined,undefined,undefined,fail,undefined,m=>{if(m)clip=m.levels[0].data},fail)
   const gl=canvas.getContext('webgl2'),wait=gl.clientWaitSync.bind(gl)
   const scale=1/devicePixelRatio
   const draw=()=>p.draw(size,{width:size.width*scale,height:size.height*scale},{scale,fit:true,x:0,y:0},params)
   try{
     p.setWorking({...size,data,transform:srgbTransform,sourceSha256:candidate.sha256,preparedMasks:overlay})
     draw()
     await until(()=>failure||canvas.dataset.histogramSamples,'initial draw')
     if(failure||!p.draft)throw Error(failure||canvas.dataset.textureDraftError||'not admitted')
     if(scenario==='replacement'){
       const next=data.slice()
       next[4*128*70]=.27
       const changed=await plane(next)
       const writes=[]
       const upload=gl.texSubImage2D.bind(gl)
       gl.texSubImage2D=(...args)=>{
         if(args[4]===128&&args[5]===64)writes.push(args[3])
         return upload(...args)
       }
       const replace=async (key,file)=>{
         p.setWorking({...size,data,transform:srgbTransform,sourceSha256:candidate.sha256,
           preparedMasks:{...overlay,key,candidate:file}})
         await until(()=>failure||canvas.dataset.preparedMaskKey===key,'replacement')
       }
       await replace('c'.repeat(64),changed)
       if(failure)throw Error(failure)
       // A same-size damaged strip cannot borrow a trusted texture even
       // when the next descriptor claims the exact same strip digest.
       next[0]=-.9
       await replace('d'.repeat(64),changed)
       return {writes,refused:failure.includes('Damaged prepared mask strip')}
     }
     if(scenario==='clipping'){
       let gate=0,reads=0
       const read=gl.readPixels.bind(gl)
       gl.readPixels=(...args)=>{if(args[2]===128&&args[3]===64)reads++;return read(...args)}
       gl.clientWaitSync=(...args)=>gate&&reads===gate?gl.TIMEOUT_EXPIRED:wait(...args)
       gate=mode==='interrupt'?1:0
       p.setClippingEnabled(true,'confirmed')
       draw()
       if(gate){
         await until(()=>reads===1,'first strip')
         p.drawTextureDraft({...params,localMasks:withPreviewValues(params.localMasks,local.id,{light:{...local.light,exposureEv:1}})},owner)
         await until(()=>canvas.dataset.textureDraft,'point update')
         gate=2
         await until(()=>reads>=2||!p.clippingBusy,'next strip or invalidation')
         p.endTextureDraft()
         draw()
         gate=0
       }
       await until(()=>failure||clip,'clipping')
       if(failure)throw Error(failure)
       return {digest:canvas.dataset.clippingMaskSha256,pixels:[...clip]}
     }
     if(scenario==='retirement'){
        const resize=()=>p.checkSize(6000,4000,64/3,{width:3840,height:2160})
        p.preparedGpuBytes=640000000
        budget.gpuBytes=1180*1024**2
        const warm=p.draftBytes
        p.draftBytes=0;resize();p.draftBytes=warm
        budget.gpuBytes=2*1024**3
        p.drawTextureDraft({...params,exposureEv:1},owner)
        await until(()=>{
          const atlas=p.draftMaskAtlas??p.localMaskBaseAtlas
          return atlas?.texture&&!atlas.pending&&atlas.bytes>=128*192
        },'atlas')
        p.endTextureDraft()
        const extra=p.draftMaskReservation??p.localMaskBaseReservation
        extra.vramBytes=28176000
        p.draftBytes=30000000
        budget.gpuBytes=1180*1024**2
        resize()
        budget.gpuBytes=1024**3
        let refused=false
        try{resize()}catch{refused=true}
        return {refused,retired:!p.draft}
     }
     let decoding=false
     const pause=new Promise(r=>{release=r})
     HTMLImageElement.prototype.decode=async function(){decoding=true;await pause;if(mode==='error')throw Error('injected decode');return decode.call(this)}
     p.drawTextureDraft({...params,exposureEv:1},owner)
     await until(()=>decoding,'real PNG decode')
     if(mode==='reverse')p.drawTextureDraft({...params,exposureEv:-1},owner)
     if(mode==='release'||mode==='reverse')p.commitTextureDraft()
     if(mode==='cancel')p.endTextureDraft()
     if(mode==='depart')p.dispose()
     release()
     if(!['cancel','depart','error'].includes(mode))await until(()=>canvas.dataset.textureDraft,'single input '+mode)
     else await until(()=>p.disposed||canvas.dataset.textureDraftError||failure||!p.draftGesture,'retired')
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
     if(failure)throw Error(failure)
     return canvas.dataset.textureDraft?JSON.parse(canvas.dataset.textureDraft).exposure:null
   }finally{
      release?.();gl.clientWaitSync=wait;HTMLImageElement.prototype.decode=decode;p.dispose();await p.whenDisposed
   }
 }
 try{
   if(scenario==='clipping'){
     const normal=await run('normal'),interrupted=await run('interrupt')
     return {same:normal.digest===interrupted.digest&&normal.pixels.length===n&&normal.pixels.every((x,i)=>x===interrupted.pixels[i])}
   }
   if(scenario==='retirement')return await run('budget')
   if(scenario==='replacement')return await run('replace')
   const values=[]
   for(const mode of ['held','release','reverse','cancel','depart','error'])values.push(await run(mode))
   return values
 }finally{window.fetch=fetch}
}`,
      },
      bundle: true,
      format: 'iife',
      write: false,
    })
    await page.evaluate(bundle.outputFiles[0].text)
    const result = await page.evaluate(
      ({ scenario, png }) =>
        (
          window as unknown as { exercise: (scenario: string, base: unknown) => Promise<unknown> }
        ).exercise(scenario, png),
      { scenario, png },
    )
    if (scenario === 'atlas') expect(result).toEqual([1, 1, -1, null, null, null])
    else if (scenario === 'clipping') expect(result).toEqual({ same: true })
    else if (scenario === 'replacement') expect(result).toEqual({ writes: [64], refused: true })
    else expect(result).toEqual({ retired: true, refused: true })
  })

// Independent scalar reference, using full image coordinates and separable
// [1 3 3 1] downsampling. Keep the two contributing anchors unscaled until
// their own root is evaluated. Readback rows run bottom to top.
function reference(data: number[], amounts: number[], centers: number[], width = 128, height = 64) {
  const w = width / 4,
    h = height / 4
  const at = (x: number, y: number) =>
    Math.max(0, Math.min(w - 1, x)) + Math.max(0, Math.min(h - 1, y)) * w
  const coverage = (x: number, y: number, center: number) => {
    const r = Math.hypot((x / width - center) / 0.22, (y / height - 0.5) / 0.45)
    const t = Math.max(0, Math.min(1, (1 - r) / 0.15))
    return t * t * (3 - 2 * t)
  }
  const rgb = (p: number[]) => p.map((v, i) => (i === 3 ? v : v * Math.SQRT2))
  const grid = Array.from({ length: w * h }, (_, i) => {
    const pixel = [0, 0, 0, 0]
    for (let j = 0; j < 16; j++) {
      const offset =
        4 * (4 * (i % w) + (j % 4) + (4 * Math.floor(i / w) + Math.floor(j / 4)) * width)
      for (let k = 0; k < 4; k++) pixel[k] += data[offset + k] / 16
    }
    return rgb(pixel)
  })
  const luma = (p: number[]) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]
  const layers: number[][] = []
  const apply = (p: number[], x: number, y: number, index: number) => {
    const m = coverage(x, y, centers[index])
    if (!m || !p[3]) return p
    const u = x / 4 - 0.5,
      v = y / 4 - 0.5
    let delta = 0
    for (let a = Math.floor(u); a <= Math.ceil(u); a++)
      for (let b = Math.floor(v); b <= Math.ceil(v); b++)
        delta += layers[index][at(a, b)] * (1 - Math.abs(a - u)) * (1 - Math.abs(b - v))
    const l = luma(p)
    const difference = 0.18 * Math.sinh(Math.asinh(l / 0.18) + (delta * amounts[index]) / 100) - l
    return p.map((c, i) => (i === 3 ? c : c + m * difference))
  }
  for (let root = amounts.length - 1; root >= 0; root--) {
    const lum = grid.map((p) => Math.asinh(luma(p) / 0.18))
    layers[root] = grid.map((pixel, i) => {
      if (!pixel[3]) return 0
      const pos = Math.max(0, Math.min(96, (lum[i] + 6) * 8))
      const x = ((i % w) + 0.5) / 2 - 0.5,
        y = (Math.floor(i / w) + 0.5) / 2 - 0.5
      const band = (anchor: number) => {
        const remap = (v: number) => {
          const d = v - (anchor / 8 - 6)
          return d * Math.exp(-0.5 * (d / 0.2) ** 2)
        }
        let sum = 0,
          weight = 0
        for (let a = Math.floor(x); a <= Math.ceil(x); a++)
          for (let b = Math.floor(y); b <= Math.ceil(y); b++) {
            const cx = 2 * Math.min(w / 2 - 1, Math.max(0, a)),
              cy = 2 * Math.min(h / 2 - 1, Math.max(0, b))
            for (let j = -1; j <= 2; j++)
              for (let k = -1; k <= 2; k++) {
                const n = at(cx + j, cy + k)
                const f =
                  grid[n][3] *
                  (1 - Math.abs(a - x)) *
                  (1 - Math.abs(b - y)) *
                  ([1, 3, 3, 1][j + 1] * [1, 3, 3, 1][k + 1])
                weight += f
                sum += f * remap(lum[n])
              }
          }
        return remap(lum[i]) - sum / weight
      }
      const low = Math.floor(pos),
        t = pos - low
      return band(low) * (1 - t) + band(Math.ceil(pos)) * t
    })
    for (let i = 0; i < grid.length; i++)
      grid[i] = apply(grid[i], ((i % w) + 0.5) * 4, (Math.floor(i / w) + 0.5) * 4, root)
  }
  return Array.from({ length: width * height }, (_, i) => {
    const x = (i % width) + 0.5,
      y = height - 0.5 - Math.floor(i / width)
    const offset = 4 * (Math.floor(x) + Math.floor(y) * width)
    let p = rgb(data.slice(offset, offset + 4))
    for (let j = amounts.length - 1; j >= 0; j--) p = apply(p, x, y, j)
    return p
      .slice(0, 3)
      .map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)))
  })
}

test('ordered raster draft preserves alpha, hidden RGB and every point-only pixel outside the union', async ({
  irodori: { page },
}) => {
  test.setTimeout(120000)
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
import {PreviewPresenter} from './src/renderer/src/preview/presenter'
import {neutralAdjustments,srgbTransform,adjustmentPixelKey} from './src/shared/adjustments'
import {neutralMaskLight,neutralMaskColor,neutralMaskEdge} from './src/shared/masks'
import {identityMaskGeometry} from './src/shared/mask-geometry'
import {snapshotPreviewAdjustments,withPreviewValues} from './src/renderer/src/preview/preview-adjustments'
window.draftPixels=async()=>{
  const size={width:128,height:64},n=size.width*size.height
  const data=new Float32Array(4*n)
  for(let i=0;i<n;i++){
    const x=i%size.width, y=Math.floor(i/size.width)
    const value=(x%16<8?.09:.14)+(y%16<8?0:.03)
    data.set([value,value*.8,value*.5,x>76&&x<90&&y>20&&y<40?0:1],i*4)
  }
  const mask=(center,texture)=>({
    id:crypto.randomUUID(),name:'test',enabled:true,inverted:false,head:null,strokes:[],
    edge:{...neutralMaskEdge},light:{...neutralMaskLight},color:{...neutralMaskColor},texture,
    gradient:{kind:'radial',center:{x:center,y:.5},radiusX:.22,radiusY:.45,rotation:0,feather:15}
  })
  const masks=[mask(.78,-50),mask(.55,70)]
  const base=snapshotPreviewAdjustments({...neutralAdjustments,localMasks:masks,maskGeometry:identityMaskGeometry(size.width,size.height)})
  const bytes=new Uint8Array(data.buffer)
  const covered=(x,y)=>masks.some(m=>Math.hypot((x/size.width-m.gradient.center.x)/.22,(y/size.height-.5)/.45)<1)
  const union=new Uint8Array(Float32Array.from({length:n},(_,i)=>Number(covered(i%size.width+.5,Math.floor(i/size.width)+.5))).buffer)
  const files=new Map(),fetch=window.fetch
  const plane=async body=>{
    const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',body))].map(x=>x.toString(16).padStart(2,'0')).join('')
    const byteLength=body.byteLength
    const url='https://irodori.invalid/'+sha256
    files.set(url,body)
    return {url,sha256,byteLength,strips:[{sha256,byteLength}]}
  }
  const candidate=await plane(bytes),coverage=await plane(union)
  window.fetch=(url,options)=>{
    const data=files.get(String(url))
    return data?Promise.resolve(new Response(data,{headers:{'content-length':String(data.byteLength)}})):fetch.call(window,url,options)
  }
  const descriptor={key:'a'.repeat(64),context:'b'.repeat(64),consumed:'global-and-local-point-v1',
    parentSha256:candidate.sha256,pointKey:adjustmentPixelKey(base),candidate,union:coverage}
  const owners=[]
  const read=gl=>{
    const out=new Uint8Array(n*4)
    gl.readPixels(0,0,size.width,size.height,gl.RGBA,gl.UNSIGNED_BYTE,out)
    if(gl.getError()!==gl.NO_ERROR)throw new Error('Draft readback failed')
    return out
  }
  try{
    const samples=[]
    const run=async(prepared,variant='normal')=>{
      const canvas=document.createElement('canvas')
      let failure='',injected=false
      const presenter=new PreviewPresenter(canvas,{gpuBytes:512*1024**2,editorAdapter:null,reservedSlot:true},reason=>{failure=reason},undefined,undefined,undefined,reason=>{if(reason)failure=reason})
      owners.push(presenter)
      const gl=canvas.getContext('webgl2')
      gl.disable(gl.DITHER)
      const params=variant==='swap'?snapshotPreviewAdjustments({...base,localMasks:[...masks].reverse()}):base
      const shader=gl.shaderSource.bind(gl),storage=gl.texStorage3D.bind(gl)
      gl.shaderSource=(s,source)=>{
        if(variant==='link'&&source.includes('draftBands')){injected=true;source='invalid shader'}
        shader(s,source)
      }
      gl.texStorage3D=(...args)=>{
        if(variant==='storage'&&args[2]===gl.R32F){injected=true;throw Error('draft storage')}
        storage(...args)
      }
      presenter.setWorking({...size,data,transform:srgbTransform,sourceSha256:candidate.sha256,...(prepared?{preparedMasks:{...descriptor,pointKey:adjustmentPixelKey(params)}}:{})})
      const scale=1/devicePixelRatio
      const draw=()=>presenter.draw(size,{width:size.width*scale,height:size.height*scale},{scale,fit:true,x:0,y:0},
        prepared?params:{...base,exposureEv:.5,localMasks:masks.map(m=>({...m,texture:0}))})
      draw()
      const until=performance.now()+15000
      while(!failure&&(!canvas.dataset.presentationSerial||(prepared&&!canvas.dataset.histogramSamples))&&performance.now()<until)await new Promise(r=>setTimeout(r,5))
      if(failure||!canvas.dataset.presentationSerial)throw new Error(failure||'No raster draw')
      if(prepared){
        if(!canvas.dataset.histogramSamples)throw Error('missing canonical histogram')
        if(variant==='budget'){
          presenter.budget.gpuBytes=presenter.imageBytes().vramBytes-presenter.draftBytes+16*1024**2-n*32+4096
          presenter.checkSize(size.width,size.height,64/3)
          draw()
        }
        if(['link','storage','budget'].includes(variant)){
          if((variant!=='budget'&&!injected)||presenter.draftBytes||presenter.draft||failure)throw Error('optional '+variant+' not reclaimed')
          return read(gl)
        }
        const serial=canvas.dataset.presentationSerial
        const owner={epoch:1,target:1,photoId:'draft',revision:1}
        const local=(texture)=>({...params,exposureEv:.5,localMasks:withPreviewValues(params.localMasks,params.localMasks[1].id,{texture})})
        const wait=gl.clientWaitSync.bind(gl)
        try {
          gl.clientWaitSync=()=>gl.TIMEOUT_EXPIRED
          presenter.drawTextureDraft({...params,exposureEv:1},owner)
          presenter.drawTextureDraft({...params,exposureEv:-1},owner)
          presenter.commitTextureDraft()
        } finally {gl.clientWaitSync=wait}
        if(!canvas.dataset.textureDraft)throw Error(canvas.dataset.textureDraftError||'Draft missing')
        if(JSON.parse(canvas.dataset.textureDraft).exposure!==-1)throw Error('release lost reversal')
        const reversed=read(gl)
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        if(!read(gl).every((v,i)=>v===reversed[i]))throw Error('late frame replaced release')
        presenter.endTextureDraft()
        for(const amount of [-100,0,100,-50]){
          presenter.drawTextureDraft(local(amount),owner)
          presenter.commitTextureDraft()
          samples.push({centers:params.localMasks.map(m=>m.gradient.center.x),amounts:[params.localMasks[0].texture,amount],pixels:[...read(gl)]})
          presenter.endTextureDraft()
        }
        presenter.drawTextureDraft({...params,exposureEv:.5},owner)
        presenter.commitTextureDraft()
        if(failure||!canvas.dataset.textureDraft||canvas.dataset.presentationSerial!==serial)
          throw new Error(failure||'Missing draft or changed confirmed receipt')
      }
      return read(gl)
    }
    const control=await run(false),draft=await run(true)
    await run(true,'swap')
    const canonical=await run(true,'link')
    for(const variant of ['storage','budget']){
      const result=await run(true,variant)
      if(!result.every((v,i)=>v===canonical[i]))throw Error('changed canonical pixels')
    }
    let alpha=0,hidden=0,outside=0,changed=0
    for(let i=0;i<n;i++){
      const x=i%size.width
      if(control[i*4+3]!==draft[i*4+3])alpha++
      const different=[0,1,2].some(c=>control[i*4+c]!==draft[i*4+c])
      if(!different)continue
      if(!control[i*4+3])hidden++
      if(!covered(x+.5,size.height-Math.floor(i/size.width)-.5))outside++
      changed++
    }
    return {alpha,hidden,outside,changed,samples,data:[...data]}
  }finally{
    window.fetch=fetch
    for(const owner of owners){owner.dispose();await owner.whenDisposed}
  }
}`,
    },
    bundle: true,
    write: false,
    format: 'iife',
  })
  await page.evaluate(bundle.outputFiles[0].text)
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        draftPixels: () => Promise<{
          changed: number
          data: number[]
          samples: { amounts: number[]; centers: number[]; pixels: number[] }[]
        }>
      }
    ).draftPixels(),
  )
  expect(result).toMatchObject({ alpha: 0, hidden: 0, outside: 0 })
  expect(result.changed).toBeGreaterThan(0)
  expect(result.samples).toHaveLength(8)
  for (const sample of result.samples) {
    const expected = reference(result.data, sample.amounts, sample.centers)
    let max = 0
    expected.forEach((p, i) =>
      p.forEach((v, c) => {
        max = Math.max(max, Math.abs(sample.pixels[4 * i + c] - v))
      }),
    )
    expect(max, JSON.stringify(sample.amounts)).toBeLessThanOrEqual(2)
  }
})

const moduleCode = `
import {PreviewPresenter} from './src/renderer/src/preview/presenter';
import {neutralAdjustments,srgbTransform,adjustmentPixelKey} from './src/shared/adjustments';
import {neutralMaskLight,neutralMaskColor,neutralMaskEdge} from './src/shared/masks';
import {identityMaskGeometry} from './src/shared/mask-geometry';
window.runPreparedRaster=async(activeLight=false,requestedDpr=1)=>{
 const originalDpr=Object.getOwnPropertyDescriptor(window,'devicePixelRatio');Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:requestedDpr});
 const width=64,height=32,data=new Float32Array(width*height*4),candidate=new Float32Array(data.length),union=new Float32Array(width*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*width+x,value=x<32?((x+y)%2):.1,alpha=x===50&&y===12?0:1;
  data.set([value,value,value,alpha],i*4);candidate.set([value,value,value,alpha],i*4);
  if(x>=48&&y>=8&&y<24){union[i]=.25;candidate.set([.3,.3,.3,alpha],i*4)}
 }
 // Distinct adjacent negative zero and smallest-positive coverage must retain their predicates.
 union[8*width+48]=-0;union[8*width+49]=2**-149;
 const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join(''),
  sourceSha256=await hash(data.buffer),candidateHash=await hash(candidate.buffer),unionHash=await hash(union.buffer),
  candidateUrl='https://irodori.invalid/mask-stack',unionUrl='https://irodori.invalid/mask-union',
  originalFetch=window.fetch.bind(window),routes=new Map([[candidateUrl,new Uint8Array(candidate.buffer)],[unionUrl,new Uint8Array(union.buffer)]]);
 window.fetch=(url,options)=>{const bytes=routes.get(String(url));return bytes?Promise.resolve(new Response(bytes,{status:200,headers:{'content-length':String(bytes.byteLength)}})):originalFetch(url,options)};
 const parameters={...structuredClone(neutralAdjustments),maskGeometry:identityMaskGeometry(width,height),localMasks:[{
  id:'00000000-0000-0000-0000-000000000001',name:'Synthetic prepared Texture',enabled:true,inverted:false,head:null,strokes:[],edge:{...neutralMaskEdge},light:{...neutralMaskLight,exposureEv:activeLight?.5:0},color:{...neutralMaskColor},texture:25,
  gradient:{kind:'radial',center:{x:.8,y:.5},radiusX:.2,radiusY:.3,rotation:0,feather:35}}]},
  preparedMasks={key:'a'.repeat(64),context:'b'.repeat(64),consumed:'global-and-local-point-v1',parentSha256:sourceSha256,pointKey:adjustmentPixelKey(parameters),
   candidate:{url:candidateUrl,sha256:candidateHash,byteLength:candidate.byteLength,strips:[{byteLength:candidate.byteLength,sha256:candidateHash}]},
   union:{url:unionUrl,sha256:unionHash,byteLength:union.byteLength,strips:[{byteLength:union.byteLength,sha256:unionHash}]}},
  owners=[];
 const create=async prepared=>{
  const canvas=document.createElement('canvas');document.body.append(canvas);let failure='',stats,clip,analysisFailure='';
  const presenter=new PreviewPresenter(canvas,{gpuBytes:512*1024**2},reason=>{failure=reason},undefined,value=>{if(value)stats=value},undefined,reason=>{if(reason)analysisFailure=reason},undefined,value=>{if(value)clip=value},reason=>{if(reason)analysisFailure=reason}),gl=canvas.getContext('webgl2');
  if(!gl)throw new Error('WebGL2 unavailable.');gl.disable(gl.DITHER);
  presenter.setWorking({width,height,data,transform:srgbTransform,sourceSha256,...(prepared?{preparedMasks}:{})});
  const extension=gl.getExtension('WEBGL_debug_renderer_info'),gpu=extension?{vendor:gl.getParameter(extension.UNMASKED_VENDOR_WEBGL),renderer:gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)}:{vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),unmasked:false};
  const owner={canvas,presenter,gl,gpu,failure:()=>failure,analysis:()=>({stats,clip,analysisFailure})};if(prepared)presenter.setClippingEnabled(true,'synthetic-context');owners.push(owner);return owner;
 };
 const render=async(owner,scale,mode,prepared,viewport={width:width*scale,height:height*scale})=>{
  const before=Number(owner.canvas.dataset.presentationSerial||0);
  owner.presenter.setComparison(mode,.5);owner.presenter.draw({width,height},viewport,{scale,fit:scale<1,x:0,y:0},prepared?parameters:{...parameters,localMasks:parameters.localMasks.map(mask=>({...mask,texture:0}))});
  const until=performance.now()+10000;
  while(!owner.failure()&&(Number(owner.canvas.dataset.presentationSerial||0)<=before||owner.canvas.dataset.preparedMaskState==='loading')&&performance.now()<until)await new Promise(resolve=>setTimeout(resolve,5));
  if(owner.failure())throw new Error(owner.failure());if(Number(owner.canvas.dataset.presentationSerial||0)<=before)throw new Error('Prepared raster draw did not complete.');
  const pixels=new Uint8Array(owner.canvas.width*owner.canvas.height*4);owner.gl.readPixels(0,0,owner.canvas.width,owner.canvas.height,owner.gl.RGBA,owner.gl.UNSIGNED_BYTE,pixels);
  if(owner.gl.getError()!==owner.gl.NO_ERROR)throw new Error('Prepared raster readback failed.');
  return{pixels:[...pixels],width:owner.canvas.width,height:owner.canvas.height,serial:Number(owner.canvas.dataset.presentationSerial),state:owner.canvas.dataset.preparedMaskState};
 };
 try{
  const legacy=await create(false),prepared=await create(true),dpr=window.devicePixelRatio||1,
    nativeScale=1,fitScale=.5/dpr,
    nativeLegacy=await render(legacy,nativeScale,'after',false),nativePrepared=await render(prepared,nativeScale,'after',true);
  const until=performance.now()+10000;while(!prepared.analysis().analysisFailure&&(!prepared.analysis().stats||!prepared.analysis().clip)&&performance.now()<until)await new Promise(resolve=>setTimeout(resolve,5));
  const analysis=prepared.analysis();if(analysis.analysisFailure)throw new Error(analysis.analysisFailure);if(!analysis.stats||!analysis.clip)throw new Error('Prepared raster analysis did not complete.');
  const nativeBefore=await render(legacy,nativeScale,'before',false),fitLegacy=await render(legacy,fitScale,'after',false),fitPrepared=await render(prepared,fitScale,'after',true),
    before=await render(prepared,nativeScale,'before',true),split=await render(prepared,nativeScale,'split',true);
  const letterbox={width:53.7,height:34.9},letterScale=.57/dpr,
    letterLegacy=await render(legacy,letterScale,'after',false,letterbox),
    letterPrepared=await render(prepared,letterScale,'after',true,letterbox),
    letterBefore=await render(prepared,letterScale,'before',true,letterbox),
    letterSplit=await render(prepared,letterScale,'split',true,letterbox),
    letterReturned=await render(prepared,letterScale,'after',true,letterbox),
    letterLegacyBefore=await render(legacy,letterScale,'before',false,letterbox),
    letterLegacySplit=await render(legacy,letterScale,'split',false,letterbox),
    letterLegacyReturned=await render(legacy,letterScale,'after',false,letterbox);
  return{nativeLegacy,nativePrepared,nativeBefore,fitLegacy,fitPrepared,before,split,dpr,gpu:prepared.gpu,letterbox,letterScale,letterLegacy,letterPrepared,letterBefore,letterSplit,letterReturned,letterLegacyBefore,letterLegacySplit,letterLegacyReturned,statistics:analysis.stats,clipping:[...analysis.clip.levels[0].data]};
 }finally{if(originalDpr)Object.defineProperty(window,'devicePixelRatio',originalDpr);window.fetch=originalFetch;for(const owner of owners){owner.presenter.dispose();await owner.presenter.whenDisposed;owner.canvas.remove()}}
};`

test('raster prepared Texture preserves unchanged native and Fit presentation with alpha-zero, Before and split views', async ({
  irodori: { page },
}) => {
  test.setTimeout(120000)
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: moduleCode },
    bundle: true,
    write: false,
    format: 'iife',
  })
  await page.evaluate(() => {
    const iframe = document.createElement('iframe')
    iframe.title = 'Prepared raster presentation verification'
    document.body.append(iframe)
  })
  const frame = page.frames().find((frame) => frame.parentFrame() === page.mainFrame())!
  try {
    await frame.evaluate(bundle.outputFiles[0].text)
    for (const activeLight of [false, true])
      for (const requestedDpr of [1, 2]) {
        const r = await frame.evaluate(
          ({ activeLight, requestedDpr }) =>
            (
              window as unknown as {
                runPreparedRaster: (
                  activeLight: boolean,
                  requestedDpr: number,
                ) => Promise<{
                  nativeLegacy: { pixels: number[]; width: number; height: number }
                  nativePrepared: { pixels: number[]; width: number; height: number; state: string }
                  nativeBefore: { pixels: number[] }
                  statistics: {
                    rgb: number[][]
                    visiblePixels: number
                    shadowClipped: number
                    highlightClipped: number
                  }
                  clipping: number[]
                  fitLegacy: { pixels: number[]; width: number; height: number }
                  fitPrepared: { pixels: number[]; width: number; height: number }
                  before: { pixels: number[] }
                  split: { pixels: number[] }
                  dpr: number
                  gpu: { vendor: string; renderer: string; unmasked?: boolean }
                  letterbox: { width: number; height: number }
                  letterScale: number
                  letterLegacy: { pixels: number[]; width: number; height: number }
                  letterPrepared: { pixels: number[]; width: number; height: number }
                  letterBefore: { pixels: number[]; width: number; height: number }
                  letterSplit: { pixels: number[]; width: number; height: number }
                  letterReturned: { pixels: number[]; width: number; height: number }
                  letterLegacyBefore: { pixels: number[]; width: number; height: number }
                  letterLegacySplit: { pixels: number[]; width: number; height: number }
                  letterLegacyReturned: { pixels: number[]; width: number; height: number }
                }>
              }
            ).runPreparedRaster(activeLight, requestedDpr),
          { activeLight, requestedDpr },
        )
        const scenario = `${activeLight ? 'active local Light' : 'neutral local Light'}, DPR ${r.dpr}`
        let nativeOutside = 0,
          fitOutside = 0,
          changed = 0
        for (const [legacy, actual, kind] of [
          [r.nativeLegacy, r.nativePrepared, 'native'],
          [r.fitLegacy, r.fitPrepared, 'fit'],
        ] as const) {
          expect(actual.width).toBe(legacy.width)
          expect(actual.height).toBe(legacy.height)
          const protectedActual: number[] = [],
            protectedExpected: number[] = []
          for (let y = 0; y < legacy.height; y++)
            for (let x = 0; x < legacy.width; x++) {
              const sourceX = ((x + 0.5) / legacy.width) * 64,
                sourceY = 32 - ((y + 0.5) / legacy.height) * 32,
                i = (y * legacy.width + x) * 4,
                hidden =
                  kind === 'native' && Math.floor(sourceX) === 50 && Math.floor(sourceY) === 12
              const nativeProtected =
                (kind === 'native' && !(sourceX >= 48 && sourceY >= 8 && sourceY < 24)) ||
                (kind === 'native' && Math.floor(sourceX) === 48 && Math.floor(sourceY) === 8)
              const fitProtected =
                kind === 'fit' && !(sourceX >= 48 && sourceY >= 8 && sourceY < 24)
              if (sourceX < 32 || hidden || nativeProtected || fitProtected) {
                protectedActual.push(...actual.pixels.slice(i, i + 4))
                protectedExpected.push(...legacy.pixels.slice(i, i + 4))
                if (kind === 'native') nativeOutside++
                else fitOutside++
              }
              if (sourceX > 52 && sourceY > 10 && sourceY < 22 && !hidden)
                changed += Number(actual.pixels[i] !== legacy.pixels[i])
            }
          expect(protectedActual, `${scenario}: every protected ${kind} RGBA byte`).toEqual(
            protectedExpected,
          )
        }
        test.info().annotations.push({
          type: 'webgl-adapter',
          description: JSON.stringify({ activeLight, dpr: r.dpr, ...r.gpu }),
        })
        expect(r.letterReturned.pixels).toEqual(r.letterPrepared.pixels)
        expect(r.letterLegacyReturned.pixels).toEqual(r.letterLegacy.pixels)
        expect(r.letterBefore.pixels).toEqual(r.letterLegacyBefore.pixels)
        let letterOutside = 0
        const letterProtectedActual: number[] = [],
          letterProtectedExpected: number[] = [],
          letterSplitExpected: number[] = [],
          letterLegacySplitExpected: number[] = []
        for (let y = 0; y < r.letterPrepared.height; y++)
          for (let x = 0; x < r.letterPrepared.width; x++) {
            const i = (y * r.letterPrepared.width + x) * 4,
              cssX = (x + 0.5) / r.dpr,
              cssY = r.letterbox.height - (y + 0.5) / r.dpr,
              sourceX = (cssX - r.letterbox.width * 0.5) / r.letterScale + 32,
              sourceY = (cssY - r.letterbox.height * 0.5) / r.letterScale + 16
            if (sourceX < 44 || sourceX >= 64 || sourceY < 4 || sourceY >= 28) {
              letterProtectedActual.push(...r.letterPrepared.pixels.slice(i, i + 4))
              letterProtectedExpected.push(...r.letterLegacy.pixels.slice(i, i + 4))
              letterOutside++
            }
            letterSplitExpected.push(
              ...(cssX < r.letterbox.width * 0.5 ? r.letterBefore : r.letterPrepared).pixels.slice(
                i,
                i + 4,
              ),
            )
            letterLegacySplitExpected.push(
              ...(cssX < r.letterbox.width * 0.5
                ? r.letterLegacyBefore
                : r.letterLegacy
              ).pixels.slice(i, i + 4),
            )
          }
        const splitDifferences = (actual: number[], expected: number[]) => {
          let changedBytes = 0,
            changedPixels = 0
          const firstDifferences: object[] = []
          for (let i = 0; i < expected.length; i += 4) {
            const changed = expected.slice(i, i + 4).filter((value, c) => value !== actual[i + c])
            if (!changed.length) continue
            changedBytes += changed.length
            changedPixels++
            if (firstDifferences.length >= 16) continue
            const x = (i / 4) % r.letterPrepared.width,
              y = Math.floor(i / 4 / r.letterPrepared.width),
              cssX = (x + 0.5) / r.dpr,
              cssY = r.letterbox.height - (y + 0.5) / r.dpr
            firstDifferences.push({
              x,
              y,
              cssX,
              cssY,
              sourceX: (cssX - r.letterbox.width * 0.5) / r.letterScale + 32,
              sourceY: (cssY - r.letterbox.height * 0.5) / r.letterScale + 16,
              side: cssX < r.letterbox.width * 0.5 ? 'before' : 'after',
              expected: expected.slice(i, i + 4),
              actual: actual.slice(i, i + 4),
            })
          }
          return { changedBytes, changedPixels, firstDifferences }
        }
        const legacyDifferences = splitDifferences(
            r.letterLegacySplit.pixels,
            letterLegacySplitExpected,
          ),
          preparedDifferences = splitDifferences(r.letterSplit.pixels, letterSplitExpected)
        if (legacyDifferences.changedBytes || preparedDifferences.changedBytes)
          await test
            .info()
            .attach(`letterbox-split-${activeLight ? 'active' : 'neutral'}-dpr-${r.dpr}`, {
              body: JSON.stringify(
                { scenario, gpu: r.gpu, legacyDifferences, preparedDifferences },
                null,
                2,
              ),
              contentType: 'application/json',
            })
        expect(
          letterProtectedActual,
          `${scenario}: every protected fractional letterbox RGBA byte`,
        ).toEqual(letterProtectedExpected)
        expect(
          r.letterLegacySplit.pixels,
          `${scenario}: every legacy fractional letterbox split RGBA byte`,
        ).toEqual(letterLegacySplitExpected)
        expect(
          r.letterSplit.pixels,
          `${scenario}: every fractional letterbox split RGBA byte`,
        ).toEqual(letterSplitExpected)
        expect(letterOutside).toBeGreaterThan(0)
        expect(nativeOutside).toBeGreaterThan(0)
        expect(fitOutside).toBeGreaterThan(0)
        expect(changed).toBeGreaterThan(0)
        const subnormalAt =
          ((r.nativePrepared.height - 1 - 8 * r.dpr) * r.nativePrepared.width + 49 * r.dpr) * 4
        expect(r.nativePrepared.pixels[subnormalAt]).not.toBe(r.nativeLegacy.pixels[subnormalAt])
        expect(r.nativePrepared.state).toBe('ready')
        expect(r.before.pixels).toEqual(r.nativeBefore.pixels)
        const nativeSplitExpected: number[] = []
        for (let y = 0; y < r.nativePrepared.height; y++)
          for (let x = 0; x < r.nativePrepared.width; x++) {
            const i = (y * r.nativePrepared.width + x) * 4,
              expected = x < r.nativePrepared.width / 2 ? r.before.pixels : r.nativePrepared.pixels
            nativeSplitExpected.push(...expected.slice(i, i + 4))
          }
        expect(r.split.pixels, `${scenario}: every native split RGBA byte`).toEqual(
          nativeSplitExpected,
        )
        const center = (Math.floor(r.fitLegacy.height / 2) * r.fitLegacy.width + 4) * 4
        expect(r.fitLegacy.pixels[center]).toBeGreaterThan(180)
        expect(r.fitPrepared.pixels[center]).toBe(r.fitLegacy.pixels[center])
        expect(r.statistics.visiblePixels).toBe(2047)
        expect(r.statistics.rgb[0][149]).toBeGreaterThan(0)
        expect(r.statistics.shadowClipped).toBe(512)
        expect(r.statistics.highlightClipped).toBe(512)
        const clippingExpected = Array.from({ length: 32 * 64 }, (_, i) => {
          const x = i % 64,
            y = Math.floor(i / 64)
          return x < 32 ? ((x + y) % 2 ? 2 : 1) : 0
        })
        expect(r.clipping, `${scenario}: every native clipping byte`).toEqual(clippingExpected)
      }
  } finally {
    if (!frame.isDetached())
      await page
        .evaluate(() =>
          document
            .querySelector('iframe[title="Prepared raster presentation verification"]')
            ?.remove(),
        )
        .catch(() => undefined)
  }
})
