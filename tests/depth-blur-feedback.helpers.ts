import type { ElectronApplication, Page } from '@playwright/test'

/** Record the device bound to the displayed depth canvas, not just the requested adapter. */
export function depthPresentationInfo(page: Page) {
  return page
    .getByTestId('depth-surface')
    .locator('canvas')
    .evaluate(async (canvas: HTMLCanvasElement) => {
      const adapter = canvas.getContext('webgpu')?.getConfiguration()?.device.adapterInfo
      const display = await window.irodori.getDisplayState()
      return JSON.stringify({
        adapter: adapter && [
          adapter.vendor,
          adapter.architecture,
          adapter.device,
          adapter.description,
        ],
        monitor: display.capabilities?.monitor?.label,
        scale: devicePixelRatio,
        mode: display.mode,
      })
    })
}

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
    const wait = async (name: string) => {
      if (!delayed.includes(name)) return
      if (!gates.has(name)) {
        let release!: () => void
        const waiting = new Promise<void>((resolve) => {
          release = resolve
        })
        gates.set(name, { waiting, release })
      }
      await gates.get(name)!.waiting
    }
    for (const channel of ['depth:edit', 'depth:surface', 'depth:overlay-photo', 'depth:frame']) {
      const original = handlers.get(channel)!
      originals.set(channel, original)
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (...args) => {
        const name = channel === 'depth:edit' ? (args[2] as { kind: string }).kind : channel
        counts[name] = (counts[name] ?? 0) + 1
        if (name === 'depth:frame') {
          const reply = await original(...args)
          await wait(name)
          return reply
        }
        await wait(name)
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

/** Continuously sample the same photo region from the composited native window. */
export async function observeDepthWindow(app: ElectronApplication, page: Page) {
  const box = (await page.getByTestId('preview-viewport').boundingBox())!
  const rect = {
    x: Math.round(box.x + box.width * 0.2),
    y: Math.round(box.y + box.height * 0.35),
    width: Math.floor(box.width * 0.6),
    height: 24,
  }
  const nativeWindow = await app.browserWindow(page)
  return nativeWindow.evaluateHandle((win, rect) => {
    let active = true
    let count = 0
    let changes: number[][] = []
    let latest: number[] = []
    let error = ''
    const sampling = (async () => {
      while (active) {
        const image: Electron.NativeImage = await win.capturePage(rect, {
          stayHidden: true,
          stayAwake: true,
        })
        if (image.isEmpty()) throw new Error('Empty compositor capture.')
        const patch = Array.from(image.resize({ width: 12, height: 2 }).toBitmap())
        if (patch.some((v, i) => v !== latest[i])) changes.push(patch)
        latest = patch
        count++
      }
    })().catch((e) => {
      error = String(e)
    })
    return {
      rect,
      count() {
        if (error) throw new Error(error)
        return count
      },
      reset() {
        changes = [latest]
      },
      changes: () => changes,
      latest: () => latest,
      async close() {
        active = false
        await sampling
      },
    }
  }, rect)
}

/** Render the sampled region independently at the test's 100% zoom. */
export async function depthWindowReference(
  app: ElectronApplication,
  page: Page,
  view: 'map' | 'overlay',
  rect: Electron.Rectangle,
) {
  const png = await page.getByTestId('preview-viewport').evaluate(
    async (el, { view, rect }) => {
      const [{ id }] = (await window.irodori.listPhotos()).photos
      const { revision } = await window.irodori.getEdits(id)
      const draft = await window.irodori.openDepthBlur(id, revision, crypto.randomUUID())
      const viewport = el.getBoundingClientRect()
      const bounds = {
        ...rect,
        x: Math.round(
          rect.x - viewport.x + (draft.width - viewport.width) / 2 - Number(el.dataset.panX),
        ),
        y: Math.round(
          rect.y - viewport.y + (draft.height - viewport.height) / 2 - Number(el.dataset.panY),
        ),
      }
      return (
        await window.irodori.editDepthBlur(draft, {
          kind: 'inspect',
          view,
          bounds,
          maxEdge: bounds.width,
        })
      ).image!.data
    },
    { view, rect },
  )
  return app.evaluate(({ nativeImage }, png) => {
    const image: Electron.NativeImage = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
    return Array.from(image.resize({ width: 12, height: 2 }).toBitmap())
  }, png)
}
