import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { HeicMetadata } from '../../shared/lens'
import { HEIC_CODEC_VERSION, HEIC_INPUT_LIMIT } from '../../shared/photo-formats'
import { frameByteLength, MAX_FRAME_BYTES } from '../../shared/preview-frame'

// Bundled entries live in out/main or out/main/chunks. Direct source tests
// exercise that same staged helper, never an executable found via PATH.
const root = join(
  import.meta.dirname,
  basename(import.meta.dirname) === 'processing'
    ? '../../../out/main'
    : basename(import.meta.dirname) === 'chunks'
      ? '..'
      : '.',
  'heic',
)

async function executable(directory: string) {
  const path = join(directory, 'irodori-heic')
  const manifest = join(directory, 'SHA256SUMS')
  for (const [file, limit] of [
    [path, 16 * 1024 ** 2],
    [manifest, 256],
  ] as const) {
    const info = await lstat(file).catch(() => undefined)
    if (!info?.isFile() || !info.size || info.size > limit)
      throw new Error(
        'The system HEIC adapter is missing or invalid. Rebuild or reinstall Irodori.',
      )
  }
  const digest = createHash('sha256')
    .update(await readFile(path))
    .digest('hex')
  if ((await readFile(manifest, 'utf8')) !== `${digest}  irodori-heic\n`)
    throw new Error('The system HEIC adapter checksum does not match.')
  await access(path, constants.X_OK)
  return path
}

/** One bounded operation per child. Only capability discovery can run from Electron. */
async function operation(
  args: string[],
  parts: Uint8Array[],
  limit: number,
  directory = root,
): Promise<Buffer> {
  const probe = args[0] === 'probe'
  if (!probe && process.versions.electron) throw new Error('HEIC requires an isolated Node worker.')
  const path = await executable(directory)
  const fixed = args[0] === 'primary' || args[0] === 'hdr'
  const pixels = fixed ? Buffer.allocUnsafe(limit) : null
  return new Promise((resolve, reject) => {
    const child = spawn(path, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      // Do not redirect libheif's plugin search to a user or app directory.
      env: { PATH: '/usr/bin:/bin', TMPDIR: process.env.TMPDIR },
      timeout: probe ? 10000 : 120000,
      killSignal: 'SIGKILL',
    })
    let length = 0
    let errors = ''
    const chunks: Buffer[] = []
    let problem: Error | undefined
    const stop = (error: Error) => {
      problem ??= error
      child.kill('SIGKILL')
    }
    child.once('error', stop)
    child.stdout.once('error', stop)
    child.stderr.once('error', stop)
    child.stdin.once('error', (error: NodeJS.ErrnoException) => {
      // A missing library or plugin can terminate the child before it reads stdin.
      if (error.code !== 'EPIPE' && error.code !== 'ECONNRESET') stop(error)
    })
    child.stderr.on('data', (data: Buffer) => {
      if (errors.length < 4096) errors += data.toString('utf8', 0, 4096)
    })
    child.stdout.on('data', (data: Buffer) => {
      if (length + data.length > limit) return stop(new Error('HEIC output exceeded its limit.'))
      if (pixels) data.copy(pixels, length)
      else chunks.push(data)
      length += data.length
    })
    child.once('close', (code) => {
      if (problem) return reject(problem)
      if (code !== 0) {
        const message = errors.match(/^HEIC: .+$/m)?.[0].slice(0, 256)
        if (process.platform === 'linux' && (!message || message.includes('needs a system')))
          return reject(
            new Error(
              `${message ?? 'HEIC is unavailable.'} Install system libheif 1.20+ and its HEVC plugins.`,
            ),
          )
        return reject(new Error(message ?? 'The system HEIC operation failed or timed out.'))
      }
      if (!length || (pixels && length !== limit))
        return reject(new Error('The HEIC adapter returned incomplete data.'))
      resolve(pixels ?? Buffer.concat(chunks, length))
    })
    for (const part of parts) child.stdin.write(part)
    child.stdin.end()
  })
}

export async function verifyHeicCodec(directory = root) {
  const result = await operation(['probe'], [], 128, directory)
  if (result.toString().trim() !== HEIC_CODEC_VERSION)
    throw new Error('The HEIC adapter version does not match.')
}

export async function openHeic(bytes: Uint8Array, checkGain: boolean) {
  if (!bytes.length || bytes.length > HEIC_INPUT_LIMIT) throw new Error('Invalid HEIC file size.')
  const descriptor = await operation(['inspect', checkGain ? 'gain' : 'primary'], [bytes], 4096)
  const fields = descriptor.toString().trim().split(' ')
  const [width, height, bitDepth, kind, headroom] = fields.slice(0, 5).map(Number)
  const byteLength = frameByteLength(width, height)
  if (![8, 10, 12].includes(bitDepth) || ![0, 1, 2, 3].includes(kind))
    throw new Error('Invalid HEIC descriptor.')
  const heic: HeicMetadata = { width, height, bitDepth }
  if (kind === 1 || kind === 2) {
    if (!(headroom > 1 && headroom <= 10.0001)) throw new Error('Invalid HEIC headroom.')
    heic.gainMap = {
      state: 'supported',
      encoding: kind === 1 ? 'iso-21496-1-heic' : 'apple-heic',
      headroom,
    }
  } else if (kind === 3) {
    heic.gainMap = {
      state: 'sdr-only',
      reason: `HEIC gain map unavailable; displaying SDR: ${fields.slice(5).join(' ').slice(0, 240)}`,
    }
  }
  return {
    heic,
    async primary(edge = 0) {
      if (!Number.isInteger(edge) || edge < 0 || edge > 32768)
        throw new Error('Invalid HEIC preview size.')
      const scale = edge ? Math.min(1, edge / Math.max(width, height)) : 1
      const w = Math.max(1, Math.round(width * scale))
      const h = Math.max(1, Math.round(height * scale))
      const length = frameByteLength(w, h)
      if (length * 4 > MAX_FRAME_BYTES)
        throw new Error('This HEIC exceeds the floating-point image memory limit.')
      const data = await operation(['primary', String(edge)], [bytes], length)
      return { data, width: w, height: h }
    },
    async hdr() {
      if (heic.gainMap?.state !== 'supported' || byteLength * 4 > MAX_FRAME_BYTES)
        throw new Error('This HEIC does not have a supported HDR gain map.')
      return operation(['hdr'], [bytes], byteLength * 4)
    },
  }
}

export async function encodeHeic(
  rgb: Buffer,
  width: number,
  height: number,
  quality: number,
  exif?: Buffer,
  half?: Uint16Array,
  headroom?: number,
) {
  const length = frameByteLength(width, height)
  if (
    length * 4 > MAX_FRAME_BYTES ||
    rgb.length !== width * height * 3 ||
    (half && (half.length !== length || !headroom || headroom <= 1 || headroom > 10)) ||
    !Number.isInteger(quality) ||
    quality < 1 ||
    quality > 100 ||
    (exif && exif.length > 65536)
  )
    throw new Error('Invalid HEIC export buffers or quality.')
  const parts: Uint8Array[] = [rgb]
  if (half) parts.push(new Uint8Array(half.buffer, half.byteOffset, half.byteLength))
  if (exif) parts.push(exif)
  return operation(
    ['encode', width, height, quality, half ? headroom : 0].map(String),
    parts,
    HEIC_INPUT_LIMIT,
  )
}
