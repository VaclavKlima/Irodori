import type { ElectronApplication } from '@playwright/test'

/** Force the two real waits which can straddle a provisional point save.
 * The policy gate is armed only after the control enables. For reversals
 * intercept just the first matching worker receipt: the GPU submission and
 * the independent pixel pipe must still run, and the next point must queue. */
export function holdFitSetup(app: ElectronApplication, policy: boolean) {
  return app.evaluateHandle(({ ipcMain }, policy) => {
    const prototype = process.getBuiltinModule('child_process')!.ChildProcess.prototype
    const { emit } = prototype
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (...args: unknown[]) => Promise<unknown>>
      }
    )._invokeHandlers
    const original = handlers.get('resources:get-policy')!
    let release!: () => void
    const gate = new Promise<void>((done) => {
      release = done
    })
    let pending = false
    let started = false
    if (policy) {
      handlers.set('resources:get-policy', async (...args) => {
        const reply = await original(...args)
        if (args[1] === null && !started) {
          started = pending = true
          await gate
          pending = false
        }
        return reply
      })
    } else {
      prototype.emit = new Proxy(emit, {
        apply(target, child, args) {
          if (
            !started &&
            args[0] === 'message' &&
            args[1]?.type === 'retargeted-fit' &&
            // Only an edit sends its pixels through the independent pipe.
            args[1].progress?.pixels?.byteLength
          ) {
            started = pending = true
            void gate.then(() => {
              pending = false
              Reflect.apply(target, child, args)
            })
            return true
          }
          return Reflect.apply(target, child, args)
        },
      })
    }
    return {
      state: () => ({ started, pending }),
      release,
      close() {
        if (policy) handlers.set('resources:get-policy', original)
        else prototype.emit = emit
        release()
      },
    }
  }, policy)
}
