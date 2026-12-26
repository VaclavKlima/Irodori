import { expect, test } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PreviewProcess } from '../src/main/preview-process'
import type { FullPreviewResult } from '../src/main/preview-types'
import type { MaskStackPreparationJob } from '../src/main/processing/mask-stack-preparation'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import { DEFAULT_RESOURCE_SETTINGS, resolveResourcePolicy } from '../src/shared/resource-policy'
import { SDR_TARGET } from '../src/shared/hdr'
import { automaticLensSettings } from '../src/shared/lens'
import { unavailableProfile } from '../src/main/processing/metadata'

// Real bundled-Node IPC children exercise process ownership only: no decoder, image or GPU work.
const workerSource = `
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
let requests = 0
process.on('message', async (message) => {
  if (message.type === 'close') { process.exit(0); return }
  requests++
  await writeFile(join(message.output, 'producer-pid.txt'), String(process.pid))
  const result = {
    width: 1, height: 1, format: 'rgba8-srgb', byteLength: 4,
    sha256: 'a'.repeat(64), renderId: 'ipc-fixture-' + process.pid, placeholderBytes: 0,
    diagnostics: { backend: 'cpu', timings: { pid: process.pid, requests } },
  }
  if (message.path === 'terminal-error') {
    process.send({ type:'error', error:'Deliberate full terminal failure.' })
    return
  }
  if (message.path !== 'plain')
    process.send({ type: 'first-surface', progress: { status: 'declined', reason: 'ipc-fixture' } })
  if (message.path === 'exit-progress') {
    setImmediate(() => process.exit(19))
    return
  }
  if (message.path === 'hold-progress') return
  process.send({ type: 'result', result }, async () => {
    await writeFile(join(message.output, 'terminal-sent.txt'), 'sent')
  })
})
`

const maskWorkerSource = `
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
let active, previousId, cached = false
function finish(response) {
  const { jobId, output } = active
  previousId = jobId
  active = undefined
  process.send({ type: 'mask-scratch', ramBytes: cached ? 4096 : 0 })
  process.send({ ...response, jobId }, () => writeFile(join(output, 'terminal-sent'), 'sent'))
}
process.on('message', async (message) => {
  if (message.type === 'close') process.exit(0)
  if (message.type === 'release') {
    if (active) process.exit(41)
    cached = false
    process.send({ type: 'mask-scratch', ramBytes: 0 })
    return
  }
  if (message.type === 'cancel-mask-stack') {
    if (!active || active.jobId !== message.jobId) return
    const { output } = active
    const mode = basename(output)
    await writeFile(join(output, 'cancelling'), message.jobId)
    if (mode === 'exit') process.exit(19)
    if (mode === 'disconnect') {
      setInterval(() => {}, 1000)
      process.disconnect()
      return
    }
    if (mode === 'stuck') return
    if (mode === 'failure') {
      finish({ type: 'error', error: 'Deliberate refinement failure.' })
      return
    }
    if (mode === 'held')
      while (!(await readFile(join(output, 'allow-cleanup'), 'utf8').catch(() => '')))
        await new Promise((resolve) => setTimeout(resolve, 5))
    finish({ type: 'mask-stack-cancelled' })
    return
  }
  if (message.type !== 'mask-stack-working' || !message.jobId || active) process.exit(42)
  active = message
  await writeFile(join(message.output, 'producer-pid.txt'), String(process.pid))
  const result = { skipped: true, textureJobs: 0, reusedPrefix: cached }
  if (basename(message.output) === 'next') {
    if (previousId)
      process.send({ type: 'error', jobId: previousId, error: 'Stale mask terminal.' })
    finish({ type: 'result', result })
    return
  }
  cached = true
  process.send({ type: 'first-surface', jobId: message.jobId,
    progress: { status: 'interactive-fit', sha256: 'b'.repeat(64) } })
  if (basename(message.output) === 'complete') finish({ type: 'result', result })
})
`

const warmingWorkerSource = `
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const root = dirname(fileURLToPath(import.meta.url))
let warmed = false
process.on('message', async (message) => {
  if (message.type === 'close') {
    await writeFile(join(root, 'closing.txt'), String(process.pid))
    while (!(await readFile(join(root, 'close-release.txt'), 'utf8').catch(() => '')))
      await new Promise((resolve) => setTimeout(resolve, 5))
    process.exit(0)
    return
  }
  if (message.type === 'warmup') {
    await writeFile(join(root, 'warming.txt'), String(process.pid))
    while (!(await readFile(join(root, 'warm-release.txt'), 'utf8').catch(() => '')))
      await new Promise((resolve) => setTimeout(resolve, 5))
    warmed = true
    process.send({ type:'result', result:{status:'ready',kernel:message.kernel,elapsedMs:1,
      timings:{wasmMs:0.2,tableMs:0.1,gpuMs:0.6,totalMs:1}} })
    return
  }
  await writeFile(join(message.output, 'producer-pid.txt'), String(process.pid))
  process.send({ type:'result', result:{
    width:1,height:1,format:'rgba8-srgb',byteLength:4,sha256:'a'.repeat(64),
    renderId:'warming-fixture-'+process.pid,placeholderBytes:0,
    diagnostics:{backend:'cpu',timings:{pid:process.pid,warmed:Number(warmed)}},
  } })
})
`

function failedWarmingWorkerSource(failure: 'unavailable' | 'error') {
  return `
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const root = dirname(fileURLToPath(import.meta.url))
await appendFile(join(root, 'launches.txt'), String(process.pid) + '\\n')
let poisoned = false
process.on('message', async (message) => {
  if (message.type === 'close') {
    await writeFile(join(root, 'closing.txt'), String(process.pid))
    while (!(await readFile(join(root, 'close-release.txt'), 'utf8').catch(() => '')))
      await new Promise((resolve) => setTimeout(resolve, 5))
    process.exit(0)
    return
  }
  if (message.type === 'warmup') {
    poisoned = true
    await writeFile(join(root, 'warming.txt'), String(process.pid))
    while (!(await readFile(join(root, 'warm-release.txt'), 'utf8').catch(() => '')))
      await new Promise((resolve) => setTimeout(resolve, 5))
    if (${JSON.stringify(failure)} === 'error')
      process.send({type:'error',error:'Deliberate warm-up initialization failure.'})
    else
      process.send({type:'result',result:{status:'unavailable',kernel:message.kernel,elapsedMs:1,
        timings:{wasmMs:0.9,totalMs:1},reason:'Deliberate sticky WASM initialization failure.'}})
    return
  }
  await writeFile(join(message.output, 'producer-pid.txt'), String(process.pid))
  if (poisoned) {
    process.send({type:'error',error:'A poisoned warm-up worker was reused.'})
    return
  }
  process.send({type:'result',result:{
    width:1,height:1,format:'rgba8-srgb',byteLength:4,sha256:'a'.repeat(64),
    renderId:'fresh-fixture-'+process.pid,placeholderBytes:0,
    diagnostics:{backend:'cpu',timings:{pid:process.pid,poisoned:Number(poisoned)}},
  }})
})
`
}

function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
    throw error
  }
}
async function fixture(source = workerSource, idleMs?: number, timeoutMs = 90_000) {
  const root = test.info().outputPath('ipc-lifecycle')
  await mkdir(root, { recursive: true })
  const worker = join(root, 'worker.mjs')
  await writeFile(worker, source)
  return {
    process: new PreviewProcess(worker, timeoutMs, idleMs),
    root,
    output: async (name: string) => {
      const path = join(root, name)
      await mkdir(path)
      return path
    },
  }
}

test('Fit release waits for its own cleanup receipt or the actual worker exit', async () => {
  const instance = await fixture(
    workerSource.replace(
      'requests++',
      `if (message.type === 'release-fit') {
         if (message.lease === 'exit') process.exit(0)
         process.send({type:'released-fit', lease:'older'})
         setTimeout(() => {
           process.send({type:'released-fit', lease:message.lease})
         }, 100)
         return
       }
       requests++`,
    ),
  )
  const worker = instance.process
  const render = async (name: string) =>
    worker.renderFull('plain', await instance.output(name), new AbortController().signal)
  try {
    const first = await render('first')
    const start = performance.now()
    await worker.releaseFit('latest')
    expect(performance.now() - start).toBeGreaterThanOrEqual(90)
    expect((await render('second')).renderId).toBe(first.renderId)
    await worker.releaseFit('exit')
    expect((await render('new')).renderId).not.toBe(first.renderId)
  } finally {
    await worker.close(true)
  }
})

const redisplayWorker = workerSource.replace(
  'requests++',
  `if (message.type === 'retarget-fit') {
     if (message.lease === 'hung' || message.lease === 'shutdown') return
     if (message.lease === 'exit') process.exit(19)
     const progress = {status:'declined', reason:message.lease}
     process.send({type:'retargeted-fit', id:'stale', progress})
     setTimeout(() => process.send({type:'retargeted-fit', id:message.id, progress}),
       message.lease === 'release-first' ? 100 : message.lease === 'too-late' ? 1200 : 0)
     return
   }
   if (message.type === 'release-fit') {
     if (message.lease === 'lost-release') return
     setTimeout(() => process.send({type:'released-fit', lease:message.lease}),
       message.lease === 'conversion-first' ? 100 : 0)
     return
   }
   requests++`,
)

test('a live Fit lease outlasts child idle retirement, then releases the exact owner', async () => {
  const instance = await fixture(
    redisplayWorker.replace(
      "status: 'declined', reason: 'ipc-fixture'",
      "status: 'fit-source', lease: 'active', editable: true",
    ),
    75,
  )
  const worker = instance.process
  const output = await instance.output('held')
  try {
    const result = await worker.renderFull(
      'offer',
      output,
      new AbortController().signal,
      undefined,
      async (progress) => {
        expect(progress).toMatchObject({ status: 'fit-source', lease: 'active' })
      },
    )
    const pid = resultPid(result)
    await worker.releaseFit('stale')
    // Exceed the general process idle timeout with no other IPC work.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(isAlive(pid)).toBe(true)
    const display = { viewport: { width: 64, height: 48 }, target: SDR_TARGET, dpr: 1 }
    expect(await worker.redisplayFit('active', display, output)).toEqual({
      status: 'declined',
      reason: 'active',
    })
    await worker.releaseFit('active')
    await expect.poll(() => isAlive(pid)).toBe(false)
  } finally {
    await worker.close(true)
  }
})

for (const mode of [
  'hung',
  'too-late',
  'lost-release',
  'release-first',
  'conversion-first',
  'exit',
  'shutdown',
]) {
  test(`Fit conversion and release each drain or retire their owner: ${mode}`, async () => {
    const instance = await fixture(redisplayWorker, undefined, 600)
    const worker = instance.process
    const render = async (name: string) =>
      worker.renderFull('plain', await instance.output(name), new AbortController().signal)
    const reusable = mode === 'release-first' || mode === 'conversion-first'
    try {
      const pid = resultPid(await render('first'))
      const fit = { viewport: { width: 64, height: 48 }, target: SDR_TARGET, dpr: 1 }
      const start = performance.now()
      const conversion = worker.redisplayFit(mode, fit, instance.root)
      const release = worker.releaseFit(mode)
      if (mode === 'shutdown') await worker.close(true)
      const combined = observe(Promise.all([conversion, release]))
      await expect.poll(combined.settled, { timeout: 2400 }).toBe(true)
      const outcome = await combined.outcome
      if (!outcome.ok) throw Error(outcome.error)
      if (reusable) {
        expect(performance.now() - start).toBeGreaterThanOrEqual(90)
        expect(outcome.value[0]).toEqual({ status: 'declined', reason: mode })
      } else {
        if (mode !== 'lost-release') expect(outcome.value[0]).toBeUndefined()
        expect(isAlive(pid)).toBe(false)
      }
      if (mode !== 'shutdown') expect(resultPid(await render('next')) === pid).toBe(reusable)
    } finally {
      await worker.close(true)
    }
  })
}

const pipeWorker = workerSource.replace(
  'requests++',
  `if (message.type === 'retarget-fit') {
     const { writeSync } = await import('node:fs')
     const reply = () => process.send({
       type:'retargeted-fit', id:message.id,
       progress: {status:'interactive-fit', pixels:{byteLength:128}, sha256:'a'.repeat(64)}
     })
     const write = () => writeSync(4, Buffer.alloc(message.lease === 'oversized' ? 129 : 128, 13))
     if (message.lease === 'bytes-first') {
       write()
       setTimeout(reply, 50)
     } else {
       reply()
       if (message.lease !== 'missing') setTimeout(write, 50)
     }
     return
   }
   requests++`,
)

for (const mode of ['bytes-first', 'receipt-first', 'missing', 'oversized']) {
  test(`binary Fit pipe joins the one active conversion: ${mode}`, async () => {
    test.skip(process.platform !== 'darwin', 'Mac edit transport only.')
    const instance = await fixture(pipeWorker, undefined, 600)
    const worker = instance.process
    const render = async (name: string) =>
      worker.renderFull('plain', await instance.output(name), new AbortController().signal)
    const fit = {
      viewport: { width: 4, height: 4 },
      dpr: 1,
      target: SDR_TARGET,
      edit: { revision: 1, serial: 1, exposureEv: 1, whiteBalance: undefined },
    }
    try {
      const pid = resultPid(await render('first'))
      const frame = worker.redisplayFit(mode, fit)
      expect(await worker.redisplayFit('concurrent', fit)).toBeUndefined()
      const result = await frame
      const valid = mode.endsWith('-first')
      if (valid) {
        expect(result?.status).toBe('interactive-fit')
        if (result?.status === 'interactive-fit')
          expect(result.pixels).toEqual(new Uint8Array(128).fill(13))
      } else {
        expect(result).toBeUndefined()
        expect(isAlive(pid)).toBe(false)
      }
      expect(resultPid(await render('next')) === pid).toBe(valid)
    } finally {
      await worker.close(true)
    }
  })
}

test('a real full request joins one warm-up and reuses its actual child', async () => {
  const instance = await fixture(warmingWorkerSource),
    preview = instance.process,
    output = await instance.output('full'),
    cancelledOutput = await instance.output('cancelled-demand'),
    warming = preview.prewarmHdr('linear64')
  expect(preview.prewarmHdr('linear64')).toBe(warming)
  let settled = false
  const full = preview.renderFull('plain', output, new AbortController().signal).finally(() => {
    settled = true
  })
  // Observe rejections immediately even if an assertion fails while the real warm-up is held.
  const outcome = full.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  )
  try {
    await expect
      .poll(async () => readFile(join(instance.root, 'warming.txt'), 'utf8').catch(() => ''))
      .not.toBe('')
    const pid = Number(await readFile(join(instance.root, 'warming.txt'), 'utf8'))
    expect(isAlive(pid)).toBe(true)
    expect(settled).toBe(false)
    const cancelled = new AbortController(),
      discarded = observe(preview.renderFull('plain', cancelledOutput, cancelled.signal))
    cancelled.abort()
    expect(await discarded.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(isAlive(pid)).toBe(true)
    expect(settled).toBe(false)
    expect(await readFile(join(cancelledOutput, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe(
      '',
    )
    expect(await readFile(join(output, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe('')
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    expect(await warming).toMatchObject({
      status: 'ready',
      kernel: 'linear64',
      elapsedMs: 1,
      timings: { wasmMs: 0.2, tableMs: 0.1, gpuMs: 0.6, totalMs: 1 },
    })
    const result = await outcome
    expect(result).toHaveProperty('value')
    if ('value' in result) {
      expect(resultPid(result.value)).toBe(pid)
      expect(result.value.diagnostics?.timings.warmed).toBe(1)
    }
  } finally {
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    await preview.close(true)
    await Promise.allSettled([warming, outcome])
  }
})

test('idle retirement drains its actual child before the next request launches a replacement', async () => {
  const instance = await fixture(warmingWorkerSource, 5),
    preview = instance.process,
    output = await instance.output('replacement')
  await writeFile(join(instance.root, 'warm-release.txt'), 'release')
  const warming = preview.prewarmHdr('linear64')
  let pending: ReturnType<typeof observe<FullPreviewResult>> | undefined
  try {
    await warming
    await expect
      .poll(async () => readFile(join(instance.root, 'closing.txt'), 'utf8').catch(() => ''))
      .not.toBe('')
    const pid = Number(await readFile(join(instance.root, 'closing.txt'), 'utf8'))
    expect(isAlive(pid)).toBe(true)
    pending = observe(preview.renderFull('plain', output, new AbortController().signal))
    expect(pending.settled()).toBe(false)
    expect(await readFile(join(output, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe('')
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    const result = await pending.outcome
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(resultPid(result.value)).not.toBe(pid)
      expect(isAlive(pid)).toBe(false)
      expect(result.value.diagnostics?.timings.warmed).toBe(0)
    }
  } finally {
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    await preview.close(true)
    await Promise.allSettled([warming, pending?.outcome])
  }
})

test('closing a held warm-up cancels its waiting demand without launching a replacement', async () => {
  const instance = await fixture(warmingWorkerSource),
    preview = instance.process,
    output = await instance.output('cancelled'),
    warming = preview.prewarmHdr('linear64'),
    warmOutcome = warming.then(
      () => 'ready',
      () => 'cancelled',
    ),
    pending = observe(preview.renderFull('plain', output, new AbortController().signal))
  try {
    await expect
      .poll(async () => readFile(join(instance.root, 'warming.txt'), 'utf8').catch(() => ''))
      .not.toBe('')
    const pid = Number(await readFile(join(instance.root, 'warming.txt'), 'utf8'))
    for (const retiredOrInvalid of ['grid8', 'invalid'])
      await expect(preview.prewarmHdr(retiredOrInvalid as 'linear64')).rejects.toThrow(
        'Invalid HDR warm-up kernel',
      )
    await preview.close(true)
    expect(isAlive(pid)).toBe(false)
    expect(await warmOutcome).toBe('cancelled')
    expect(await pending.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(await readFile(join(output, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe('')
  } finally {
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    await preview.close(true)
    await Promise.allSettled([warmOutcome, pending.outcome])
  }
})

for (const failure of ['unavailable', 'error'] as const) {
  test(`${failure} warm-up drains its failed child before waiting demand uses a fresh worker`, async () => {
    const instance = await fixture(failedWarmingWorkerSource(failure)),
      preview = instance.process,
      output = await instance.output('fresh-demand'),
      warming = preview.prewarmHdr('linear64')
    let warmSettled = false
    const warmOutcome = warming.then(
      (value) => {
        warmSettled = true
        return { ok: true as const, value }
      },
      (error: unknown) => {
        warmSettled = true
        return { ok: false as const, error: String(error) }
      },
    )
    const pending = observe(preview.renderFull('plain', output, new AbortController().signal))
    try {
      await expect
        .poll(async () => readFile(join(instance.root, 'warming.txt'), 'utf8').catch(() => ''))
        .not.toBe('')
      const pid = Number(await readFile(join(instance.root, 'warming.txt'), 'utf8'))
      await writeFile(join(instance.root, 'warm-release.txt'), 'release')
      await expect
        .poll(async () => readFile(join(instance.root, 'closing.txt'), 'utf8').catch(() => ''))
        .toBe(String(pid))
      expect(isAlive(pid)).toBe(true)
      expect(preview.prewarmHdr('linear64')).toBe(warming)
      expect(warmSettled).toBe(false)
      expect(pending.settled()).toBe(false)
      expect(await readFile(join(output, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe('')
      expect(
        (await readFile(join(instance.root, 'launches.txt'), 'utf8')).trim().split('\n'),
      ).toEqual([String(pid)])
      await writeFile(join(instance.root, 'close-release.txt'), 'release')
      const warm = await warmOutcome
      if (failure === 'unavailable') {
        expect(warm).toMatchObject({
          ok: true,
          value: {
            status: 'unavailable',
            kernel: 'linear64',
            elapsedMs: 1,
            timings: { wasmMs: 0.9, totalMs: 1 },
          },
        })
      } else {
        expect(warm).toMatchObject({
          ok: false,
          error: expect.stringContaining('Deliberate warm-up initialization failure'),
        })
      }
      expect(isAlive(pid)).toBe(false)
      const result = await pending.outcome
      expect(result.ok).toBe(true)
      if (result.ok) {
        const replacement = resultPid(result.value)
        expect(replacement).not.toBe(pid)
        expect(result.value.diagnostics?.timings.poisoned).toBe(0)
        expect(
          (await readFile(join(instance.root, 'launches.txt'), 'utf8')).trim().split('\n'),
        ).toEqual([String(pid), String(replacement)])
      }
    } finally {
      await writeFile(join(instance.root, 'warm-release.txt'), 'release')
      await writeFile(join(instance.root, 'close-release.txt'), 'release')
      await preview.close(true)
      await Promise.allSettled([warmOutcome, pending.outcome])
    }
  })
}

test('aborting demand during failed warm-up retirement does not launch another child', async () => {
  const instance = await fixture(failedWarmingWorkerSource('unavailable')),
    preview = instance.process,
    output = await instance.output('aborted-demand'),
    warming = preview.prewarmHdr('linear64'),
    warmOutcome = warming.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    ),
    controller = new AbortController(),
    pending = observe(preview.renderFull('plain', output, controller.signal))
  try {
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    await expect
      .poll(async () => readFile(join(instance.root, 'closing.txt'), 'utf8').catch(() => ''))
      .not.toBe('')
    const pid = Number(await readFile(join(instance.root, 'closing.txt'), 'utf8'))
    controller.abort()
    expect(await pending.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(isAlive(pid)).toBe(true)
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    expect(await warmOutcome).toMatchObject({ value: { status: 'unavailable' } })
    expect(isAlive(pid)).toBe(false)
    expect(await readFile(join(output, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe('')
    expect(
      (await readFile(join(instance.root, 'launches.txt'), 'utf8')).trim().split('\n'),
    ).toEqual([String(pid)])
  } finally {
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    await preview.close(true)
    await Promise.allSettled([warmOutcome, pending.outcome])
  }
})

test('explicit close during failed warm-up retirement cancels waiting demand without respawn', async () => {
  const instance = await fixture(failedWarmingWorkerSource('unavailable')),
    preview = instance.process,
    output = await instance.output('closed-demand'),
    warming = preview.prewarmHdr('linear64'),
    warmOutcome = warming.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    ),
    pending = observe(preview.renderFull('plain', output, new AbortController().signal))
  try {
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    await expect
      .poll(async () => readFile(join(instance.root, 'closing.txt'), 'utf8').catch(() => ''))
      .not.toBe('')
    const pid = Number(await readFile(join(instance.root, 'closing.txt'), 'utf8'))
    await preview.close(true)
    expect(isAlive(pid)).toBe(false)
    expect(await warmOutcome).toMatchObject({ value: { status: 'unavailable' } })
    expect(await pending.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(await readFile(join(output, 'producer-pid.txt'), 'utf8').catch(() => '')).toBe('')
    expect(
      (await readFile(join(instance.root, 'launches.txt'), 'utf8')).trim().split('\n'),
    ).toEqual([String(pid)])
  } finally {
    await writeFile(join(instance.root, 'warm-release.txt'), 'release')
    await writeFile(join(instance.root, 'close-release.txt'), 'release')
    await preview.close(true)
    await Promise.allSettled([warmOutcome, pending.outcome])
  }
})

function observe<T>(work: Promise<T>) {
  let settled = false
  const outcome = work.then(
    (value) => {
      settled = true
      return { ok: true as const, value }
    },
    (error: unknown) => {
      settled = true
      return { ok: false as const, error: String(error) }
    },
  )
  return { outcome, settled: () => settled }
}
async function pidAt(output: string) {
  return Number(await readFile(join(output, 'producer-pid.txt'), 'utf8'))
}
function resultPid(result: FullPreviewResult) {
  const pid = result.diagnostics?.timings.pid
  expect(Number.isSafeInteger(pid)).toBe(true)
  return pid!
}

const maskJob: MaskStackPreparationJob = {
  parent: {
    identity: 'a'.repeat(64),
    asset: {
      path: 'ipc-only',
      width: 1,
      height: 1,
      byteLength: 16,
      sha256: 'a'.repeat(64),
      transform: srgbTransform,
    },
  },
  domain: 'raster',
  adjustments: neutralAdjustments,
  admission: {
    policy: resolveResourcePolicy(
      DEFAULT_RESOURCE_SETTINGS,
      {
        ram: { totalBytes: 8 * 1024 ** 3, availableBytes: null },
        gpu: { status: 'unknown', reason: 'adapter-unverified' },
      },
      1,
    ),
    reservation: { ramBytes: 0, vramBytes: 0 },
  },
}

const savedWorker = workerSource.replace(
  'requests++',
  `
  if (message.type === 'saved-fit') {
    globalThis.active = message
    await writeFile(join(message.output, 'producer-pid.txt'), String(process.pid))
    process.send({type:'first-surface', jobId:message.jobId, progress:{status:'declined',reason:'entered'}})
    return
  }
  if (message.type === 'cancel-saved-fit') {
    const job = globalThis.active
    if (!job || !job.jobId || job.jobId !== message.jobId) process.exit(42)
    if (job.path === join(job.output, 'hung')) return
    process.send({type:'saved-fit-cancelled',jobId:'stale'})
    if (job.path === join(job.output, 'failure')) {
      process.send({type:'error',jobId:job.jobId,error:'Device lost during saved Fit.'})
      return
    }
    setTimeout(async () => {
      await writeFile(join(job.output,'clean'), job.jobId)
      globalThis.active = undefined
      if (job.path === join(job.output, 'crossed')) process.send({type:'result',jobId:job.jobId,result:{savedFitComplete:true}})
      else process.send({type:'saved-fit-cancelled',jobId:job.jobId})
    }, 60)
    return
  }
  if (globalThis.active) process.exit(43)
  requests++`,
)

test.describe('saved Fit interruption', () => {
  test.skip(process.platform !== 'darwin', 'After-save RAW generation is enabled on Mac only.')
  for (const mode of ['cancel', 'crossed', 'hung', 'failure', 'shutdown']) {
    test(`drain publication and reuse only a cooperative worker: ${mode}`, async () => {
      const instance = await fixture(savedWorker, undefined, 1000)
      const worker = instance.process
      const controller = new AbortController()
      const entered = deferred()
      const publish = deferred()
      const reusable = mode === 'cancel' || mode === 'crossed'
      const { policy, reservation } = maskJob.admission
      const request = observe(
        worker.renderSavedFit(
          join(instance.root, mode),
          instance.root,
          controller.signal,
          {
            metadata: { version: 1, lensProfile: unavailableProfile },
            revision: 1,
            settings: automaticLensSettings,
          },
          async () => {
            entered.resolve()
            await publish.promise
          },
          {
            policy,
            rendererReservation: reservation,
            originalSha256: 'a'.repeat(64),
            parentWorkingKey: 'b'.repeat(64),
          },
        ),
      )
      try {
        const early = await Promise.race([entered.promise, request.outcome])
        if (early && !early.ok) throw Error(early.error)
        const pid = await pidAt(instance.root)
        controller.abort()
        if (mode === 'shutdown') await worker.close(true)
        if (reusable) {
          await expect
            .poll(() => readFile(join(instance.root, 'clean'), 'utf8').catch(() => ''), {
              timeout: 1800,
            })
            .toMatch(/^[a-f0-9]+$/)
          expect(isAlive(pid)).toBe(true)
        }
        expect(request.settled()).toBe(false)
        publish.resolve()
        const result = await request.outcome
        expect(result.ok).toBe(false)
        if (!result.ok && reusable) expect(result.error).toMatch(/cancel/i)
        if (!result.ok && mode === 'failure') expect(result.error).toMatch(/device lost/i)
        expect(isAlive(pid)).toBe(reusable)
        if (mode !== 'shutdown') {
          const next = await worker.renderFull(
            'plain',
            await instance.output('next'),
            new AbortController().signal,
          )
          expect(resultPid(next) === pid).toBe(reusable)
        }
      } finally {
        publish.resolve()
        await worker.close(true)
        await request.outcome
      }
    })
  }
})

async function activeMask(mode: string) {
  const instance = await fixture(maskWorkerSource),
    preview = instance.process,
    output = await instance.output(mode),
    next = await instance.output('next'),
    entered = deferred(),
    publication = deferred(),
    controller = new AbortController()
  const first = observe(
    preview.prepareMaskStack(output, maskJob, controller.signal, async () => {
      entered.resolve()
      await publication.promise
      if (mode === 'fit-read')
        await readFile(join(output, 'producer-pid.txt'), { signal: controller.signal })
    }),
  )
  return {
    preview,
    output,
    controller,
    first,
    publication,
    async pid() {
      await entered.promise
      return pidAt(output)
    },
    async marker(name: string) {
      await expect.poll(() => readFile(join(output, name), 'utf8').catch(() => '')).not.toBe('')
    },
    async retry() {
      const result = await preview.prepareMaskStack(next, maskJob, new AbortController().signal)
      return { pid: await pidAt(next), cached: result.reusedPrefix }
    },
    async close() {
      publication.resolve()
      await preview.close(true)
      await first.outcome
    },
  }
}

test('mask cancellation waits for refinement cleanup and fences stale replies on reuse', async () => {
  const mask = await activeMask('held')
  try {
    const pid = await mask.pid()
    mask.publication.resolve()
    mask.controller.abort()
    await mask.marker('cancelling')
    expect(mask.first.settled()).toBe(false)
    await expect(mask.retry()).rejects.toThrow('busy')
    await writeFile(join(mask.output, 'allow-cleanup'), 'release')
    expect(await mask.first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(mask.preview.retainedMaskBytes).toBe(4096)
    expect(await mask.retry()).toEqual({ pid, cached: true })
    mask.preview.releaseFrame()
    await expect.poll(() => mask.preview.retainedMaskBytes).toBe(0)
  } finally {
    await mask.close()
  }
})

test('mask cancellation drains an aborted Fit read without losing the warm child', async () => {
  const mask = await activeMask('fit-read')
  try {
    const pid = await mask.pid()
    mask.controller.abort(new Error('Superseded mask edit.'))
    await mask.marker('terminal-sent')
    expect(mask.first.settled()).toBe(false)
    await expect(mask.retry()).rejects.toThrow('busy')
    mask.publication.resolve()
    expect(await mask.first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(await mask.retry()).toEqual({ pid, cached: true })
  } finally {
    await mask.close()
  }
})

test('a mask result racing cancellation is discarded and a photo switch releases scratch', async () => {
  const mask = await activeMask('complete')
  try {
    const pid = await mask.pid()
    await mask.marker('terminal-sent')
    mask.preview.releaseFrame()
    mask.controller.abort()
    mask.publication.resolve()
    expect(await mask.first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    expect(await mask.retry()).toEqual({ pid, cached: false })
    expect(mask.preview.retainedMaskBytes).toBe(0)
  } finally {
    await mask.close()
  }
})

test('a Fit publication failure survives mask cancellation and retires the child', async () => {
  const mask = await activeMask('publication-failure')
  try {
    const pid = await mask.pid()
    mask.controller.abort()
    await mask.marker('terminal-sent')
    mask.publication.reject(new Error('Deliberate mask publication failure.'))
    expect(await mask.first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('Deliberate mask publication failure.'),
    })
    expect(isAlive(pid)).toBe(false)
    expect(mask.preview.retainedMaskBytes).toBe(0)
    expect((await mask.retry()).pid).not.toBe(pid)
  } finally {
    await mask.close()
  }
})

for (const [mode, error] of [
  ['failure', /Deliberate refinement failure/],
  ['exit', /stopped|disconnected/],
  ['disconnect', /disconnected/],
  ['stuck', /cancelled/],
] as const) {
  test(`mask cancellation drains publication and replaces the child (${mode})`, async () => {
    const mask = await activeMask(mode)
    try {
      const pid = await mask.pid()
      mask.controller.abort()
      await mask.marker('cancelling')
      await expect.poll(() => isAlive(pid)).toBe(false)
      expect(mask.first.settled()).toBe(false)
      await expect(mask.retry()).rejects.toThrow('busy')
      mask.publication.resolve()
      expect(await mask.first.outcome).toEqual({ ok: false, error: expect.stringMatching(error) })
      expect((await mask.retry()).pid).not.toBe(pid)
    } finally {
      await mask.close()
    }
  })
}

test('a rejected publication retires the actual child before any subsequent request can reuse it', async () => {
  const instance = await fixture(),
    preview = instance.process,
    output = await instance.output('first'),
    retryOutputs = await Promise.all(
      Array.from({ length: 32 }, (_, index) => instance.output(`retry-${index}`)),
    ),
    finalOutput = await instance.output('final'),
    entered = deferred(),
    publication = deferred()
  const first = observe(
    preview.renderFull(
      'hold-progress',
      output,
      new AbortController().signal,
      undefined,
      async () => {
        entered.resolve()
        await publication.promise
      },
    ),
  )
  try {
    await entered.promise
    const firstPid = await pidAt(output)
    expect(isAlive(firstPid)).toBe(true)
    publication.reject(new Error('Deliberate publication rejection.'))
    // Exercise the interval between publication rejection and actual child exit. A busy
    // rejection is valid; admission is valid only after the old real PID has retired.
    let busyRejections = 0
    for (const retryOutput of retryOutputs) {
      if (first.settled()) break
      const previousAlive = isAlive(firstPid)
      try {
        const retried = await preview.renderFull('plain', retryOutput, new AbortController().signal)
        expect(
          previousAlive,
          'A new request was admitted while the failed producer still lived.',
        ).toBe(false)
        expect(resultPid(retried)).not.toBe(firstPid)
        break
      } catch (error) {
        expect(String(error)).toContain('busy')
        busyRejections++
      }
    }
    expect(busyRejections).toBeGreaterThan(0)
    expect(await first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('Deliberate publication rejection.'),
    })
    expect(isAlive(firstPid)).toBe(false)
    const next = await preview.renderFull('plain', finalOutput, new AbortController().signal)
    expect(resultPid(next)).toBe(await pidAt(finalOutput))
    expect(resultPid(next)).not.toBe(firstPid)
  } finally {
    publication.resolve()
    await preview.close(true)
    await first.outcome
  }
})

test('a normal terminal result waits publication and then reuses the same warm child', async () => {
  const instance = await fixture(),
    preview = instance.process,
    output = await instance.output('first'),
    nextOutput = await instance.output('next'),
    entered = deferred(),
    publication = deferred()
  const first = observe(
    preview.renderFull(
      'progress-result',
      output,
      new AbortController().signal,
      undefined,
      async () => {
        entered.resolve()
        await publication.promise
      },
    ),
  )
  try {
    await entered.promise
    const pid = await pidAt(output)
    await expect
      .poll(async () => readFile(join(output, 'terminal-sent.txt'), 'utf8').catch(() => ''))
      .toBe('sent')
    expect(first.settled()).toBe(false)
    expect(isAlive(pid)).toBe(true)
    await expect(
      preview.renderFull('plain', nextOutput, new AbortController().signal),
    ).rejects.toThrow('busy')
    publication.resolve()
    expect(await first.outcome).toMatchObject({ ok: true })
    const next = await preview.renderFull('plain', nextOutput, new AbortController().signal)
    expect(resultPid(next)).toBe(pid)
    expect(next.diagnostics?.timings.requests).toBe(2)
  } finally {
    publication.resolve()
    await preview.close(true)
    await first.outcome
  }
})

test('a full terminal error retires its actual child before admitting another request', async () => {
  const instance = await fixture(),
    preview = instance.process,
    output = await instance.output('failure'),
    nextOutput = await instance.output('next')
  try {
    await expect(
      preview.renderFull('terminal-error', output, new AbortController().signal),
    ).rejects.toThrow('Deliberate full terminal failure.')
    const pid = await pidAt(output)
    expect(isAlive(pid)).toBe(false)
    const next = await preview.renderFull('plain', nextOutput, new AbortController().signal)
    expect(resultPid(next)).not.toBe(pid)
    expect(isAlive(pid)).toBe(false)
  } finally {
    await preview.close(true)
  }
})

test('concurrent close and abort retain busy ownership until the publication callback drains', async () => {
  const instance = await fixture(),
    preview = instance.process,
    output = await instance.output('first'),
    nextOutput = await instance.output('next'),
    entered = deferred(),
    publication = deferred(),
    abort = new AbortController()
  const first = observe(
    preview.renderFull('hold-progress', output, abort.signal, undefined, async () => {
      entered.resolve()
      await publication.promise
    }),
  )
  try {
    await entered.promise
    const pid = await pidAt(output)
    const closing = preview.close(true)
    abort.abort()
    await closing
    expect(isAlive(pid)).toBe(false)
    expect(first.settled()).toBe(false)
    await expect(
      preview.renderFull('plain', nextOutput, new AbortController().signal),
    ).rejects.toThrow('busy')
    publication.resolve()
    expect(await first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('cancelled'),
    })
    const next = await preview.renderFull('plain', nextOutput, new AbortController().signal)
    expect(resultPid(next)).not.toBe(pid)
  } finally {
    publication.resolve()
    await preview.close(true)
    await first.outcome
  }
})

test('unexpected child exit still waits an in-progress publication before rejecting and replacing it', async () => {
  const instance = await fixture(),
    preview = instance.process,
    output = await instance.output('first'),
    nextOutput = await instance.output('next'),
    entered = deferred(),
    publication = deferred()
  const first = observe(
    preview.renderFull(
      'exit-progress',
      output,
      new AbortController().signal,
      undefined,
      async () => {
        entered.resolve()
        await publication.promise
      },
    ),
  )
  try {
    await entered.promise
    const pid = await pidAt(output)
    await expect.poll(() => isAlive(pid)).toBe(false)
    expect(first.settled()).toBe(false)
    await expect(
      preview.renderFull('plain', nextOutput, new AbortController().signal),
    ).rejects.toThrow('busy')
    publication.resolve()
    expect(await first.outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('stopped'),
    })
    const next = await preview.renderFull('plain', nextOutput, new AbortController().signal)
    expect(resultPid(next)).not.toBe(pid)
  } finally {
    publication.resolve()
    await preview.close(true)
    await first.outcome
  }
})
