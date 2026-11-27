import { fork } from 'node:child_process'
import { join } from 'node:path'
import { bundledNodeExecutable } from '../agent/config'
import type {
  TextureImageJob,
  TextureSampleJob,
  RetouchBaseJob,
  RetouchColorMatchJob,
  RetouchColorMatchResult,
  RetouchCropJob,
  RetouchCropRequest,
  RetouchCropResult,
  RetouchCropWireResult,
} from './crop-contract'

type NativeTexture = import('./store').NativeRetouchTexture
export function prepareRetouchCrop(
  job: TextureSampleJob,
  signal: AbortSignal,
): Promise<NativeTexture>
export function prepareRetouchCrop(
  job: RetouchBaseJob | TextureImageJob,
  signal: AbortSignal,
): Promise<Uint8Array>
export function prepareRetouchCrop(
  job: RetouchCropJob,
  signal: AbortSignal,
): Promise<RetouchCropResult>
export function prepareRetouchCrop(
  job: RetouchColorMatchJob,
  signal: AbortSignal,
): Promise<RetouchColorMatchResult>
export function prepareRetouchCrop(
  job: RetouchCropRequest,
  signal: AbortSignal,
): Promise<RetouchCropResult | Uint8Array | RetouchColorMatchResult | NativeTexture> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = fork(join(import.meta.dirname, 'retouch-crop-worker.js'), {
      execPath: bundledNodeExecutable(),
      execArgv: [],
      env: {},
      // Electron and bundled Node can use different V8 serialization versions.
      serialization: 'json',
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      signal,
      killSignal: 'SIGKILL',
    })
    let reply:
      | {
          result?:
            | RetouchCropWireResult
            | RetouchColorMatchResult
            | { recipe: NativeTexture['recipe']; pixels: string }
            | string
          error?: string
        }
      | undefined
    let failure: unknown
    let diagnostics = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      diagnostics = (diagnostics + chunk.toString()).slice(-2048)
    })
    child.on('message', (value) => {
      reply = value as typeof reply
    })
    child.on('error', (error) => {
      failure = error
    })
    child.once('close', (code) => {
      if (code !== 0 && !signal.aborted && diagnostics) process.stderr.write(diagnostics)
      if (signal.aborted) reject(signal.reason)
      else if (failure) reject(failure)
      else if (code === 0 && reply?.result) {
        const value = reply.result
        if (typeof value === 'string') resolve(Buffer.from(value, 'base64'))
        else if ('recipe' in value)
          resolve({ recipe: value.recipe, pixels: Buffer.from(value.pixels, 'base64') })
        else if ('colorMatch' in value) resolve(value)
        else {
          const bytes = (
            field: keyof Omit<RetouchCropWireResult, 'bounds' | 'providerSide' | 'hdr' | 'probes'>,
          ) => Buffer.from(value[field], 'base64')
          resolve({
            bounds: value.bounds,
            providerSide: value.providerSide,
            hdr: value.hdr,
            probes: value.probes,
            context: bytes('context'),
            guide: bytes('guide'),
            targetOverlay: bytes('targetOverlay'),
            protectOverlay: bytes('protectOverlay'),
            coverage: bytes('coverage'),
            target: bytes('target'),
            protect: bytes('protect'),
          })
        }
      } else
        reject(
          new Error(reply?.error ?? 'The Retouch crop worker stopped. Prepare the draft again.'),
        )
    })
    child.send(job, (error) => {
      if (error) {
        failure = error
        child.kill()
      }
    })
  })
}
