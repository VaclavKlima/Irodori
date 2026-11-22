import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { bundledNodeExecutable } from '../agent/config'

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const maxBytes = 16 * 1024 * 1024

export function assertCandidateHeader(
  bytes: Uint8Array,
  side: number,
  maxSide: number,
  prepared = false,
) {
  const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    !Number.isSafeInteger(side) ||
    side < 1 ||
    side > maxSide ||
    png.length < 45 ||
    png.length > maxBytes ||
    !png.subarray(0, 8).equals(signature) ||
    png.readUInt32BE(8) !== 13 ||
    png.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw new Error('Invalid Retouch PNG.')
  const width = png.readUInt32BE(16),
    height = png.readUInt32BE(20)
  if (width !== height || width < side || width > maxSide || (prepared && width !== side))
    throw new Error('The Retouch PNG does not match the native square.')
  let sawPixels = false
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    offset += length + 12
    if (offset > png.length || type === 'acTL' || type === 'fcTL' || type === 'fdAT') break
    if (
      prepared &&
      !['IHDR', 'PLTE', 'IDAT', 'IEND', 'pHYs', 'sRGB', 'gAMA', 'cHRM'].includes(type)
    )
      break
    if (type === 'IDAT') sawPixels = true
    if (type === 'IEND') {
      if (length === 0 && offset === png.length && sawPixels) return
      break
    }
  }
  throw new Error('The Retouch PNG has incomplete pixels or contains unsupported data.')
}

/** Decode outside Electron. Sharp shares incompatible native symbols with Electron on Linux. */
export function verifyCandidate(png: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted()
  const executable = bundledNodeExecutable()
  const worker = join(import.meta.dirname, 'retouch-candidate-worker.js')
  const child = spawn(executable, [worker], {
    env: {},
    signal,
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  return new Promise<void>((resolve, reject) => {
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.on('close', (code) => {
      if (signal.aborted) reject(signal.reason)
      else if (code === 0) resolve()
      else reject(new Error('The candidate is not a decodable opaque PNG.'))
    })
    child.stdin.end(png)
  })
}
