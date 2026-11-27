import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import type { RetouchRenderRepair } from '../../shared/retouch-render'
import type { RetouchBounds } from '../../shared/retouch'
import type { WorkingAssetLease } from '../working-assets'
import { prepareRetouchCrop } from './crop-process'
import type { TextureMasks } from './crop-contract'
import { createTextureAnalysis, type TextureAnalysis } from './texture-analysis'
import type { NativeRetouchTexture, RetouchAsset, RetouchAssets } from './store'

/** All tool arguments are pixel coordinates on these pinned images. The model never receives a path. */
export async function analyzeDraftTexture(input: {
  directory: string
  prompt: string
  bounds: RetouchBounds
  masks: TextureMasks
  pixels: RetouchAsset
  placement: Pick<RetouchRenderRepair, 'bounds' | 'colorMatch' | 'providerSide'>
  previous: RetouchRenderRepair[]
  assets: RetouchAssets
  acquire: (repairs: RetouchRenderRepair[], signal: AbortSignal) => Promise<WorkingAssetLease>
  analyze: (analysis: TextureAnalysis) => Promise<{ available: boolean; message: string }>
  check: () => Promise<void>
  signal: AbortSignal
}) {
  const { directory, bounds, masks, pixels, placement, previous, assets, acquire } = input
  const lifetime = new AbortController()
  const signal = AbortSignal.any([input.signal, lifetime.signal])
  const pending = new Set<Promise<unknown>>()
  const original = await acquire(previous, signal)
  let fill: WorkingAssetLease | undefined, refined: WorkingAssetLease | undefined
  let texture: NativeRetouchTexture | undefined
  try {
    const { width, height, path } = original.asset
    if (original.asset.hdr) throw new Error('Texture refinement requires an opaque SDR source.')
    const prepare = async (sample?: NativeRetouchTexture) => {
      const stage = await mkdtemp(join(directory, 'texture-'))
      const repair = await assets.stage(stage, { ...pixels, texture: sample }, placement)
      const lease = await acquire([...previous, repair], signal)
      if (lease.asset.hdr || lease.asset.width !== width || lease.asset.height !== height) {
        lease.release()
        throw new Error('The frozen texture geometry changed.')
      }
      return lease
    }
    const analysis = createTextureAnalysis(
      width,
      height,
      bounds,
      async (view, box) => {
        await input.check()
        if (view === 'fill') fill ??= await prepare()
        const source = view === 'fill' ? fill : view === 'refined' ? refined : original
        if (!source) throw new Error('Render a texture preview first.')
        const read = (sourcePath: string) =>
          prepareRetouchCrop(
            {
              kind: 'texture-image',
              sourcePath,
              width,
              height,
              box,
              masks: view === 'mask' ? masks : undefined,
            },
            signal,
          )
        const png = await read(source.asset.path)
        const changed =
          view === 'refined' && box && fill
            ? !Buffer.from(png).equals(await read(fill.asset.path))
            : false
        return { png, changed }
      },
      async (suggestion) => {
        await input.check()
        const next = await prepareRetouchCrop(
          {
            kind: 'texture-sample',
            sourcePath: path,
            width,
            height,
            bounds,
            masks,
            coverage: Buffer.from(pixels.coverage).toString('base64'),
            suggestion,
          },
          signal,
        )
        const lease = await prepare(next)
        refined?.release()
        refined = lease
        texture = next
      },
      input.prompt,
    )
    const result = await input.analyze({
      result: analysis.result,
      call: async (name, args) => {
        signal.throwIfAborted()
        const operation = analysis.call(name, args)
        pending.add(operation)
        try {
          return await operation
        } finally {
          pending.delete(operation)
        }
      },
    })
    await input.check()
    return { result, texture: result.available ? texture : undefined }
  } finally {
    lifetime.abort()
    await Promise.allSettled(pending)
    refined?.release()
    fill?.release()
    original.release()
  }
}
