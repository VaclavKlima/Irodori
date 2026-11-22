import sharp from 'sharp'

export async function decodeOpaqueCandidate(png: Buffer) {
  const image = sharp(png, { failOn: 'warning', limitInputPixels: 2048 ** 2 })
  const tags = await image.metadata()
  if (tags.format !== 'png' || tags.width !== tags.height || (tags.pages ?? 1) !== 1)
    throw new Error('The candidate must be a square PNG.')
  const sixteenBit = tags.depth === 'ushort'
  const { data, info } = await image
    .toColourspace(sixteenBit ? 'rgb16' : 'srgb')
    .ensureAlpha()
    .raw({ depth: sixteenBit ? 'ushort' : 'uchar' })
    .toBuffer({ resolveWithObject: true })
  if (info.channels !== 4 || info.width !== tags.width || info.height !== tags.height)
    throw new Error('The candidate has an invalid pixel layout.')
  const sampleBytes = sixteenBit ? 2 : 1
  for (let offset = 3 * sampleBytes; offset < data.length; offset += 4 * sampleBytes) {
    if (data[offset] !== 255 || (sixteenBit && data[offset + 1] !== 255))
      throw new Error('The candidate contains transparent pixels.')
  }
}

if (import.meta.main) {
  try {
    const chunks: Buffer[] = []
    let length = 0
    for await (const chunk of process.stdin) {
      length += chunk.length
      if (length > 16 * 1024 * 1024) throw new Error('The candidate exceeds the input limit.')
      chunks.push(chunk)
    }
    await decodeOpaqueCandidate(Buffer.concat(chunks, length))
  } catch {
    process.exitCode = 1
  }
}
