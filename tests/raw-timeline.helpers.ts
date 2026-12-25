import type { ElectronApplication } from '@playwright/test'

/** Observe existing serialized worker jobs on both builds, without changing
 * the worker, serializing pixels or subtracting clocks from different processes. */
export function rawTimeline(app: ElectronApplication, id: string, traffic = false) {
  return app.evaluateHandle(
    ({ ipcMain }, { id, traffic }) => {
      type Child = import('node:child_process').ChildProcess
      type Handler = (...args: unknown[]) => Promise<unknown>
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const hdr = handlers.get('preview:hdr')!
      const prototype = process.getBuiltinModule('child_process')!.ChildProcess.prototype
      const on = prototype.on
      const restore = new Map<Child, () => void>()
      const stages: { kind: string; start: number; end?: number; fit?: number }[] = []
      const stacks: {
        reservedGpu: number
        reservedRam: number
        memory?: { gpuBytes: number; ramBytes: number }
      }[] = []
      const timeline: { child: number; kind: string; at: number }[] = []
      const reopen: {
        ram: number
        gpu: number
        ramLimit: number
        gpuLimit: number
        displayed: boolean
        source: string
      }[] = []
      const conversions: {
        serial: number
        file: boolean
        ms: number
        memoryBytes: number
        hash?: string
        stages?: Record<string, number>
      }[] = []
      let foreground = 0
      let request = '',
        start = 0,
        end = 0
      handlers.set('preview:hdr', async (...args) => {
        if (args[1] !== id) return hdr(...args)
        request = String(args[2])
        start = performance.now()
        foreground ||= start
        try {
          return await hdr(...args)
        } finally {
          end = performance.now()
        }
      })
      const watch = (child: Child) => {
        if (
          restore.has(child) ||
          !child.send ||
          !child.spawnargs?.some((a) => a.endsWith('preview-worker.js'))
        )
          return
        const index = restore.size + 1
        const note = (kind: string) => {
          if (traffic) timeline.push({ child: index, kind, at: performance.now() })
        }
        const spawned = () => note('spawn')
        const exited = () => note('exit')
        if (traffic) {
          child.once('spawn', spawned)
          child.once('exit', exited)
        }
        const send = child.send
        let active: (typeof stages)[number] | undefined
        let pending: { id: string; serial: number; file: boolean; start: number } | undefined
        const receive = (response: {
          type: string
          id?: string
          result?: { memory?: { gpuBytes: number; ramBytes: number } }
          progress?: { sha256?: string; pixels?: Uint8Array; timings?: Record<string, number> }
        }) => {
          note(response.type)
          if (active?.kind === 'mask-stack-working' && response.result?.memory && stacks.length)
            stacks[stacks.length - 1].memory = response.result.memory
          if (pending && response.type === 'retargeted-fit' && response.id === pending.id) {
            conversions.push({
              serial: pending.serial,
              file: pending.file,
              ms: performance.now() - pending.start,
              memoryBytes: response.progress?.pixels?.byteLength ?? 0,
              hash: response.progress?.sha256,
              stages: response.progress?.timings,
            })
            pending = undefined
          }
          if (!active) return
          if (response.type === 'first-surface') active.fit = performance.now() - start
          if (
            response.type === 'result' ||
            response.type === 'error' ||
            response.type === 'mask-stack-cancelled'
          ) {
            active.end = performance.now() - start
            active = undefined
          }
        }
        Reflect.apply(on, child, ['message', receive])
        child.send = new Proxy(send, {
          apply(target, owner, args) {
            const kind = args[0]?.type
            note(kind)
            const mask = traffic && args[0]?.frame?.maskStack
            if (mask && !mask.interactiveFit?.fitOnly) {
              const { vramBytes, ramBytes } = mask.admission.reservation
              stacks.push({ reservedGpu: vramBytes, reservedRam: ramBytes })
            }
            if (mask?.interactiveFit?.fitOnly) {
              const { reservation, policy } = mask.admission
              reopen.push({
                ram: reservation.ramBytes,
                gpu: reservation.vramBytes,
                ramLimit: policy.ram.effectiveBytes,
                gpuLimit: policy.vram.effectiveBytes,
                displayed: !!mask.interactiveFit.viewport.displayed,
                source: mask.parent.asset.sha256,
              })
            }
            if (traffic && kind === 'retarget-fit' && args[0].fit.edit) {
              const { id, fit, output } = args[0]
              pending = { id, serial: fit.edit.serial, file: !!output, start: performance.now() }
            }
            if (
              start &&
              !end &&
              [
                'full',
                'detail-preview',
                'detail-working',
                'crop-preview',
                'crop-working',
                'mask-stack-working',
                'prepared-full',
              ].includes(kind)
            ) {
              active = { kind, start: performance.now() - start }
              stages.push(active)
            }
            return Reflect.apply(target, owner, args)
          },
        })
        restore.set(child, () => {
          child.send = send
          child.off('message', receive)
          child.off('spawn', spawned)
          child.off('exit', exited)
        })
      }
      // The preview child may already exist from startup. Every dispatch
      // installs its result listener before it issues the worker request.
      prototype.on = new Proxy(on, {
        apply(target, child: Child, args) {
          if (args[0] === 'message') watch(child)
          return Reflect.apply(target, child, args)
        },
      })
      return (finish = true) => {
        if (finish) {
          prototype.on = on
          handlers.set('preview:hdr', hdr)
          for (const close of restore.values()) close()
        }
        return {
          request,
          ipcMs: end - start,
          stages,
          stacks,
          foreground,
          reopen,
          conversions,
          timeline: timeline.map((e) => ({ ...e, at: e.at - foreground })),
        }
      }
    },
    { id, traffic },
  )
}
