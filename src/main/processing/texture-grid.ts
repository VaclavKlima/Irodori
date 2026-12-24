/** Existing general Texture envelope. Only scene-linear resident processing
 * can use the native HDR frame + one 64-row strip envelope beyond it. */
const GENERAL_TEXTURE_PIXELS = 24_000_000

export function textureGridFits(width: number, height: number, sceneLinear: boolean) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 32768 ||
    height > 32768
  )
    return false
  if (width * height <= GENERAL_TEXTURE_PIXELS) return true
  const pitch = Math.ceil((width * 16) / 256) * 256
  return (
    process.platform === 'darwin' &&
    process.arch === 'arm64' &&
    sceneLinear &&
    pitch * (height + 64) <= 384 * 1024 ** 2
  )
}
