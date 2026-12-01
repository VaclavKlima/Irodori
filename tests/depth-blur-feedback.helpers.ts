import type { ElectronApplication, Page } from '@playwright/test'

/** Observe the submitted depth canvas in the same renderer task, including hidden Wayland windows. */
export function observeDepthPixels(page: Page) {
  return page.evaluateHandle(() => {
    const getTexture = GPUCanvasContext.prototype.getCurrentTexture,
      submit = GPUQueue.prototype.submit
    const mirror = document.createElement('canvas')
    const context = mirror.getContext('2d', { willReadFrequently: true })!
    let next: HTMLCanvasElement | undefined,
      frames = 0,
      adapter = ''
    GPUCanvasContext.prototype.getCurrentTexture = function () {
      const texture = getTexture.call(this)
      const canvas = this.canvas
      if (
        canvas instanceof HTMLCanvasElement &&
        canvas.parentElement?.dataset.testid === 'depth-surface'
      ) {
        next = canvas
        const info = this.getConfiguration()?.device.adapterInfo
        adapter = [info?.vendor, info?.architecture, info?.device, info?.description]
          .filter(Boolean)
          .join(' ')
      }
      return texture
    }
    GPUQueue.prototype.submit = function (commands) {
      submit.call(this, commands)
      if (!next) return
      const canvas = next
      next = undefined
      if (mirror.width !== canvas.width) mirror.width = canvas.width
      if (mirror.height !== canvas.height) mirror.height = canvas.height
      context.drawImage(canvas, 0, 0)
      frames++
    }
    return {
      read(x: number, y: number, width: number, height: number) {
        return Array.from(context.getImageData(x, y, width, height).data)
      },
      nativePatch(x: number, y: number, density: number) {
        const patch: number[] = []
        for (let row = 0; row < 8; row++)
          for (let col = 0; col < 8; col++)
            patch.push(
              ...context.getImageData(
                Math.floor(x + (col + 0.5) * density),
                Math.floor(y + (row + 0.5) * density),
                1,
                1,
              ).data,
            )
        return patch
      },
      size: () => ({ width: mirror.width, height: mirror.height, frames, adapter }),
      close() {
        GPUCanvasContext.prototype.getCurrentTexture = getTexture
        GPUQueue.prototype.submit = submit
      },
    }
  })
}

/** Delay actual draw and synchronization replies to exercise the entire handoff deterministically. */
export function observeDepthRequests(app: ElectronApplication) {
  return app.evaluateHandle(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const originals = new Map<string, Handler>()
    const counts: Record<string, number> = {}
    const gates = new Map<string, { waiting: Promise<void>; release: () => void }>()
    let delayed: string[] = []
    for (const channel of ['depth:edit', 'depth:surface', 'depth:overlay-photo', 'depth:frame']) {
      const original = handlers.get(channel)!
      originals.set(channel, original)
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (...args) => {
        const name = channel === 'depth:edit' ? (args[2] as { kind: string }).kind : channel
        counts[name] = (counts[name] ?? 0) + 1
        if (delayed.includes(name)) {
          if (!gates.has(name)) {
            let release!: () => void
            const waiting = new Promise<void>((resolve) => {
              release = resolve
            })
            gates.set(name, { waiting, release })
          }
          await gates.get(name)!.waiting
        }
        return original(...args)
      })
    }
    const release = (name: string) => {
      delayed = delayed.filter((channel) => channel !== name)
      gates.get(name)?.release()
      gates.delete(name)
    }
    return {
      counts: () => ({ ...counts }),
      arm: (names = ['draw', 'depth:surface']) => {
        delayed = names
      },
      held: (name: string) => gates.has(name),
      release,
      finish() {
        delayed = []
        for (const name of gates.keys()) release(name)
      },
      close() {
        delayed = []
        for (const name of gates.keys()) release(name)
        for (const [name, handler] of originals) {
          ipcMain.removeHandler(name)
          ipcMain.handle(name, handler)
        }
      },
    }
  })
}
