import type { ElectronApplication } from '@playwright/test'

/** Observe existing serialized worker jobs on both builds, without changing
 * the worker, serializing pixels or subtracting clocks from different processes. */
export function rawTimeline(app: ElectronApplication, id: string) {
  return app.evaluateHandle(({ ipcMain }, id) => {
    type Child = import('node:child_process').ChildProcess
    type Handler = (...args: unknown[]) => Promise<unknown>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const hdr = handlers.get('preview:hdr')!
    const prototype = process.getBuiltinModule('child_process')!.ChildProcess.prototype
    const on = prototype.on
    const restore = new Map<Child, () => void>()
    const stages: { kind: string; start: number; end?: number; fit?: number }[] = []
    let request = '',
      start = 0,
      end = 0
    handlers.set('preview:hdr', async (...args) => {
      if (args[1] !== id) return hdr(...args)
      request = String(args[2])
      start = performance.now()
      try {
        return await hdr(...args)
      } finally {
        end = performance.now()
      }
    })
    const watch = (child: Child) => {
      if (restore.has(child) || !child.spawnargs?.some((a) => a.endsWith('preview-worker.js')))
        return
      const send = child.send
      let active: (typeof stages)[number] | undefined
      const receive = (response: { type: string }) => {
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
    return () => {
      prototype.on = on
      handlers.set('preview:hdr', hdr)
      for (const close of restore.values()) close()
      return { request, ipcMs: end - start, stages }
    }
  }, id)
}
