/** Shared protocol and disk-cache layout version. */
export const PREVIEW_ASSET_VERSION = 'v11'
/** Derived float proofs use source-aware output routing, independently of their cache container. */
export const PREPARED_PROOF_VERSION = 'prepared-source-proof-v2'

/** RGBA8, straight alpha, sRGB. Limit allocations before reading untrusted cache metadata. */
export const MAX_FRAME_BYTES = 512 * 1024 * 1024
export function frameByteLength(width: number, height: number): number {
  const bytes = width * height * 4
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 32768 ||
    height > 32768 ||
    !Number.isSafeInteger(bytes) ||
    bytes > MAX_FRAME_BYTES
  )
    throw new Error('The preview dimensions exceed the supported display size.')
  return bytes
}

/** Validate every channel, including hidden RGB, without one callback per
 * float (96 million callbacks for a 24 MP handoff). */
export function validateRasterPixels(data: Float32Array) {
  for (let i = 0; i < data.length; i++)
    if (!Number.isFinite(data[i])) throw new Error('Invalid working pixels.')
}

/** One iteration per pixel. Negative and over-white RGB are valid;
 * alpha must be finite and in range, even when RGB is hidden. */
export function validateLinearRgba(data: Float32Array, message: string) {
  if (data.length % 4) throw new Error(message)
  for (let i = 0; i < data.length; i += 4) {
    if (
      !Number.isFinite(data[i]) ||
      !Number.isFinite(data[i + 1]) ||
      !Number.isFinite(data[i + 2]) ||
      !(data[i + 3] >= 0 && data[i + 3] <= 1)
    )
      throw new Error(message)
  }
}
