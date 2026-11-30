import { fork } from 'node:child_process'
import { join } from 'node:path'
import { bundledNodeExecutable } from '../agent/config'
import type { DepthJob, DepthMapJob, DepthModelJob, DepthModelResult } from './jobs'
export function runDepthJob(job: DepthModelJob, signal: AbortSignal): Promise<DepthModelResult>
export function runDepthJob(
  job: DepthMapJob,
  signal: AbortSignal,
): Promise<{ png?: string; value?: number }>
export function runDepthJob(job: DepthJob, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    delete env.NODE_OPTIONS
    delete env.ELECTRON_RUN_AS_NODE
    const child = fork(join(import.meta.dirname, 'depth-worker.js'), {
      execPath: bundledNodeExecutable(),
      execArgv: [],
      env,
      signal,
      killSignal: 'SIGKILL',
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    })
    let reply: { result?: unknown; error?: string } | undefined,
      failure: Error | undefined,
      stderr = ''
    const timer = setTimeout(() => {
      failure = new Error('Depth Blur GPU processing timed out. Retry GPU.')
      child.kill('SIGKILL')
    }, 120000)
    child.stderr?.on('data', (s: Buffer) => {
      stderr = (stderr + s.toString()).slice(-2048)
    })
    child.on('message', (v) => {
      reply = v as typeof reply
    })
    child.on('error', (e) => {
      failure = e
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (signal.aborted) reject(signal.reason)
      else if (failure || code !== 0 || !reply?.result)
        reject(failure ?? new Error(reply?.error ?? 'Depth Blur GPU worker stopped. ' + stderr))
      else resolve(reply.result)
    })
    child.send(job, (error) => {
      if (error) {
        failure = error
        child.kill('SIGKILL')
      }
    })
  })
}
