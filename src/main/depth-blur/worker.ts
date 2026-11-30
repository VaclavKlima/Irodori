import sharp from 'sharp'
import { generateDepth } from './model'
import { renderDepthMap } from './gpu'
import type { DepthJob } from './jobs'

import palette from '../../../assets/app/depth-blur/viridis.json'

const viridis = Buffer.from(palette.join(''), 'hex')
async function execute(job: DepthJob) {
  if (job.kind === 'generate') return generateDepth(job.path, job.width, job.height, job.sourceHash)
  const depths = await renderDepthMap(job.render, job.geometry, job, job.admission)
  if (job.kind === 'sample') return { value: depths[0] * 100 }
  const { width, height } = job
  const photo = job.overlay
    ? await sharp(Buffer.from(job.overlay, 'base64'))
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
    : undefined
  if (
    photo &&
    (photo.info.width !== width || photo.info.height !== height || photo.info.channels !== 3)
  )
    throw new Error('Overlay and depth grids differ.')
  const pixels = Buffer.alloc(width * height * 3)
  for (let i = 0; i < depths.length; i++) {
    const index = 3 * Math.round(255 * Math.max(0, Math.min(1, depths[i])))
    for (let c = 0; c < 3; c++) {
      const color = viridis[index + c]
      pixels[3 * i + c] = Math.round(photo ? (color + photo.data[3 * i + c]) / 2 : color)
    }
  }
  const png = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer()
  if (png.length > 8 * 1024 ** 2)
    throw new Error('Depth preview exceeds 8 MiB. Select a smaller region.')
  return { png: png.toString('base64') }
}
process.once('message', async (job: DepthJob) => {
  try {
    const result = await execute(job)
    process.send!({ result }, () => process.disconnect())
  } catch (error) {
    process.send!({ error: error instanceof Error ? error.message : String(error) }, () =>
      process.disconnect(),
    )
  }
})
