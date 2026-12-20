// Lightweight decoder declarations can be used by main without importing native code.
import { extname } from 'node:path'
import sources from '../../../vendor/libraw/sources.json' with { type: 'json' }
import { HEIC_CODEC_VERSION, heicExtensions } from '../../shared/photo-formats'

export const HEIC_RENDER_VERSION = `${HEIC_CODEC_VERSION}-primary-srgb8`
export const expectedLibRaw = `${sources.libraw.version}-Release`
export const rawDecoderDefinitions = [
  { id: 'libraw', version: `${sources.libraw.version}-1`, extensions: ['arw'] },
] as const
export const photoExtensions = [
  'jpg',
  'jpeg',
  'png',
  'tif',
  'tiff',
  ...heicExtensions,
  ...rawDecoderDefinitions.flatMap((decoder) => decoder.extensions),
]
const extensions = new Set(photoExtensions.map((ext) => `.${ext}`))
export function isPhotoFilename(path: string): boolean {
  return extensions.has(extname(path).toLowerCase())
}
export function rawDecoderId(path: string): string | undefined {
  const extension = path.split('.').at(-1)?.toLowerCase()
  return rawDecoderDefinitions.find((decoder) =>
    (decoder.extensions as readonly string[]).includes(extension ?? ''),
  )?.id
}
