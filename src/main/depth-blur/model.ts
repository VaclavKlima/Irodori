import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import * as ort from 'onnxruntime-node'
import { DEPTH_MODEL, type DepthBase } from '../../shared/depth-blur'
import { loadBundledSelectionGraph, objectSelectionSessionOptions } from '../object-selection/model'

const edge = 700
/** Aspect-preserving bicubic RGB with replicated edges and ImageNet normalization. */
export async function generateDepth(
  path: string,
  width: number,
  height: number,
  sourceHash: string,
  directory = join(import.meta.dirname, 'depth-model'),
) {
  const scale = edge / Math.max(width, height),
    w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale))
  const left = Math.floor((edge - w) / 2),
    top = Math.floor((edge - h) / 2)
  const rgb = await sharp(await readFile(path), { raw: { width, height, channels: 4 } })
    .removeAlpha()
    .resize(w, h, { fit: 'fill', kernel: 'cubic' })
    .raw()
    .toBuffer()
  const input = new Float32Array(3 * edge * edge)
  for (let channel = 0; channel < 3; channel++) {
    const mean = [0.485, 0.456, 0.406][channel],
      std = [0.229, 0.224, 0.225][channel]
    for (let y = 0; y < edge; y++) {
      const row = Math.max(0, Math.min(h - 1, y - top)) * w
      for (let x = 0; x < edge; x++) {
        const pos = row + Math.max(0, Math.min(w - 1, x - left))
        input[channel * edge * edge + y * edge + x] = (rgb[pos * 3 + channel] / 255 - mean) / std
      }
    }
  }
  const graph = await loadBundledSelectionGraph(directory, 'depth', DEPTH_MODEL, {
    label: 'Depth Blur',
    recovery: 'Restore the bundled Depth Blur weights and retry.',
    bytes: 100741351,
    sha256: 'b03c7da1e1a554b9513cd96e1fe1256afadb0bd069f976f9b200152208d1aae6',
  })
  const session = await ort.InferenceSession.create(graph, objectSelectionSessionOptions())
  const tensor = new ort.Tensor('float32', input, [1, 3, edge, edge])
  try {
    const outputs = await session.run({ pixel_values: tensor })
    try {
      const output = outputs.predicted_depth
      if (output?.dims.join(',') !== '1,700,700' || !(output.data instanceof Float32Array))
        throw new Error('Unexpected depth model output grid.')
      const data = output.data
      let min = Infinity,
        max = -Infinity
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const v = data[(top + y) * edge + left + x]
          min = Math.min(min, v)
          max = Math.max(max, v)
        }
      if (!Number.isFinite(min) || !Number.isFinite(max))
        throw new Error('The model returned invalid depth values.')
      const words = Buffer.alloc(2 * w * h)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          words.writeUInt16LE(
            max > min
              ? Math.round((65535 * (data[(top + y) * edge + x + left] - min)) / (max - min))
              : 0,
            2 * (y * w + x),
          )
      const base: DepthBase = {
        model: DEPTH_MODEL,
        hash: createHash('sha256').update(words).digest('hex'),
        sourceHash,
        width: w,
        height: h,
        photoWidth: width,
        photoHeight: height,
      }
      return { base, words: words.toString('base64') }
    } finally {
      for (const output of Object.values(outputs)) output.dispose()
    }
  } finally {
    tensor.dispose()
    await session.release()
  }
}
