/** Both suffixes can carry a HEVC still. The worker verifies the container before decoding. */
export const heicExtensions = ['heic', 'heif']
export const HEIC_CODEC_VERSION = 'heic-system-v1'
export const HEIC_INPUT_LIMIT = 128 * 1024 ** 2

export function isHeicFilename(filename: string): boolean {
  const dot = filename.lastIndexOf('.')
  return dot >= 0 && heicExtensions.includes(filename.slice(dot + 1).toLowerCase())
}
