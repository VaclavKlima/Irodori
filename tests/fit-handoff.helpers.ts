import { createHash } from 'node:crypto'
import type { ElectronApplication } from '@playwright/test'
import type { FitEditIntent, InteractiveFit } from '../src/shared/edited-view'
import { expect, type DesktopSession } from './electron.fixture'
import { navigationReady } from './masked-navigation-native.helpers'

/** Observe actual dispatch vs delivery. In the fence test only, hold the
 * last conversion reply and keep the replacement native request out of the way. */
export function watchFitHandoff(app: ElectronApplication, holdFinal = false) {
  return app.evaluateHandle(({ ipcMain }, holdFinal) => {
    type Handler = (...args: unknown[]) => Promise<unknown>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const originals = new Map<string, Handler>()
    const gate = () => {
      let open!: () => void
      const wait = new Promise<void>((resolve) => {
        open = resolve
      })
      return { wait, open }
    }
    const final = gate(),
      native = gate()
    const bins = new Map<number, number[][]>()
    const dispatch: number[] = [],
      converted: number[] = [],
      saved: number[] = []
    let retired = 0,
      armed = 0,
      expired = 0
    const timeout = globalThis.setTimeout
    globalThis.setTimeout = new Proxy(timeout, {
      apply(target, owner, args) {
        if (args[1] === 650 && new Error().stack?.includes('settingsChanged')) {
          armed++
          const finish = args[0]
          args[0] = () => {
            expired++
            finish()
          }
        }
        return Reflect.apply(target, owner, args)
      },
    })
    for (const channel of [
      'preview:edit-fit',
      'preview:fit-gesture',
      'preview:hdr',
      'edits:update',
    ]) {
      const original = handlers.get(channel)!
      originals.set(channel, original)
      handlers.set(channel, async (...args) => {
        if (channel === 'preview:hdr' && holdFinal) await native.wait
        if (channel === 'preview:fit-gesture' && !args[2]) retired++
        const serial =
          channel === 'preview:edit-fit' ? (args[2] as { serial: number }).serial : undefined
        if (serial) dispatch.push(serial)
        const result = await original(...args)
        if (channel === 'edits:update')
          saved.push((args[5] as FitEditIntent | undefined)?.serial ?? -1)
        if (serial) {
          const frame = result as InteractiveFit | null
          if (frame?.histogram && frame.edit?.serial === serial) {
            converted.push(serial)
            if (holdFinal) bins.set(serial, frame.histogram.rgb)
          }
          if (holdFinal && serial === 3) await final.wait
        }
        return result
      })
    }
    return {
      read: () => ({ dispatch, converted, saved, retired, armed, expired }),
      bins: (n: number) => bins.get(n),
      deliver: final.open,
      close: () => {
        final.open()
        native.open()
        for (const [name, handler] of originals) handlers.set(name, handler)
        globalThis.setTimeout = timeout
      },
    }
  }, holdFinal)
}

/** Window pixels, not a recycled WebGPU swapchain read. Only called outside timed intervals. */
export async function visiblePhoto({ app, page }: DesktopSession) {
  const box = await page.getByTestId('preview-viewport').boundingBox()
  if (!box) throw Error('Missing photograph')
  const win = await app.browserWindow(page)
  const sample = await win.evaluate(
    async (win, b) =>
      (
        await win.capturePage({
          x: Math.round(b.x + b.width / 2) - 90,
          y: Math.round(b.y + b.height / 2) - 60,
          width: 180,
          height: 120,
        })
      )
        .toBitmap()
        .toString('base64'),
    box,
  )
  return createHash('sha256').update(sample).digest('hex')
}

export async function nativePair(session: DesktopSession, id: string, revision: number) {
  await navigationReady(session.page, id, revision)
  await expect(session.page.locator('[data-fit-edit]')).toHaveCount(0)
  const paths = session.page.locator(
    '#histogram svg[role="slider"][data-animating="false"] path[d]',
  )
  await expect(session.page.locator('[data-samples="65536"]')).toHaveAttribute(
    'data-pending',
    'false',
  )
  await expect(paths).toHaveCount(3)
  const graph = await paths.evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d')).join(';'))
  await session.page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  return {
    pixels: await visiblePhoto(session),
    graph: createHash('sha256').update(graph).digest('hex'),
  }
}
