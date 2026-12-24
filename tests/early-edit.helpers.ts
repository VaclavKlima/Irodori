import { expect, type TestInfo } from '@playwright/test'
import type { DesktopSession } from './electron.fixture'
import { setEditorContentSize } from './editor-window-size.helpers'
import { selectColdFit } from './fit-paint.helpers'
import { openInspectorTool } from './inspector.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'

/** Leave source preparation untouched. Hold only the selected request's
 * first IPC reply, never the updated revision or the quick offers. */
export function holdNative(app: DesktopSession['app'], id: string, hold = true) {
  return app.evaluateHandle(
    ({ ipcMain }, { id, hold }) => {
      type Handler = (...args: unknown[]) => Promise<unknown>
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const original = handlers.get('preview:hdr')!
      const requests: string[] = []
      let release!: () => void
      const wait = new Promise<void>((resolve) => {
        release = resolve
      })
      handlers.set('preview:hdr', async (...args) => {
        if (args[1] !== id) return original(...args)
        const first = !requests.length
        requests.push(String(args[2]))
        const reply = await original(...args)
        if (first && hold) await wait
        return reply
      })
      return {
        read: () => requests,
        release: () => {
          release()
          handlers.set('preview:hdr', original)
        },
      }
    },
    { id, hold },
  )
}

export async function earlyEdit(
  irodori: DesktopSession,
  photo: { id: string; filename: string },
  revision: string,
  scenario: 'held' | 'ordinary' | 'cancel' | 'temperature',
  info: TestInfo,
) {
  const { app, page } = await irodori.restart(true)
  await setEditorContentSize(app, page, 1440, 900)
  const main = page.getByTestId('main-preview')
  await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
  const wb = scenario === 'temperature'
  await openInspectorTool(page, wb ? 'Color' : 'Light')
  const slider = page.getByRole('slider', { name: wb ? 'Temperature' : 'Exposure', exact: true })
  await slider.scrollIntoViewIfNeeded()
  await focusPreviewWindow(app, page)
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
  const prior = await history()
  const gate = await holdNative(app, photo.id, scenario !== 'ordinary')
  try {
    const fit = await selectColdFit(
      page.getByRole('button', { name: `Select ${photo.filename}`, exact: true }),
      photo.id,
      revision,
    )
    const disabled = await slider.isDisabled()
    // Measure the actual first permitted edit on a native-only build too.
    if (scenario === 'ordinary' && disabled) await expect(slider).toBeEnabled({ timeout: 60000 })
    const box = (await slider.boundingBox())!
    const trace = await slider.evaluateHandle(
      (input, { photo, revision, fit, wb }) => {
        const range = input as HTMLInputElement
        const now = () => performance.now() - fit.started
        const events: {
          id: number
          value: number
          at: number
          paint?: number
          surface?: string
        }[] = []
        const capture = (e: Event) => {
          if (e.isTrusted)
            events.push({ id: events.length + 1, value: range.valueAsNumber, at: now() })
        }
        let up = 0
        const release = () => {
          up = now()
        }
        range.addEventListener('input', capture, true)
        window.addEventListener('pointerup', release, true)
        const visible = (el: Element) =>
          !document.hidden &&
          el.isConnected &&
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        const check = () => {
          for (const canvas of Array.from(
            document.querySelectorAll<HTMLCanvasElement>(
              '[data-fit-edit],[data-testid="main-preview"]',
            ),
          )) {
            if (!visible(canvas)) continue
            const d = canvas.dataset
            const draft = d.fitEdit && JSON.parse(d.fitEdit)
            const value = wb
              ? draft
                ? draft.whiteBalance?.kelvin
                : JSON.parse(d.whiteBalance ?? '{}').kelvin
              : draft
                ? draft.exposureEv
                : Number(d.exposure)
            const serial = draft ? d.fitEdit : d.completedEditSerial
            if (!serial || d.targetGeneration !== fit.target) continue
            if (
              draft
                ? draft.photoId !== photo.id || String(draft.revision) !== revision || !draft.serial
                : !d.presentedSourceIdentity?.includes(`/${photo.id}/`) || d.quality !== 'normal'
            )
              continue
            const event = draft ? events[draft.serial - 1] : events.find((e) => e.value === value)
            if (!event || event.value !== value || event.paint !== undefined) continue
            const queue = canvas.getContext('webgpu')?.getConfiguration()?.device.queue
            void queue?.onSubmittedWorkDone().then(() =>
              requestAnimationFrame(() => {
                if (
                  event.paint !== undefined ||
                  !visible(canvas) ||
                  d.targetGeneration !== fit.target ||
                  (draft ? d.fitEdit : d.completedEditSerial) !== serial
                )
                  return
                event.paint = now()
                event.surface = draft ? 'fit' : 'native'
              }),
            )
          }
        }
        const observer = new MutationObserver(check)
        observer.observe(document.querySelector('[data-testid="preview-viewport"]')!, {
          subtree: true,
          attributes: true,
          attributeFilter: ['data-fit-edit', 'data-completed-edit-serial', 'style', 'hidden'],
        })
        return {
          feedback: () => events.length > 0 && events.at(-1)?.paint !== undefined,
          close: () => {
            observer.disconnect()
            range.removeEventListener('input', capture, true)
            window.removeEventListener('pointerup', release, true)
            return { events, up }
          },
        }
      },
      { photo, revision, fit, wb },
    )
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * 0.53, y)
    await page.mouse.down()
    let timeout = false
    try {
      await page.mouse.move(box.x + box.width * 0.61, y, { steps: 3 })
      try {
        await page.waitForFunction((o) => o.feedback(), trace, { timeout: 2500 })
      } catch (error) {
        if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error
        timeout = true
      }
      if (scenario === 'cancel') await page.keyboard.press('Escape')
    } finally {
      await page.mouse.up()
    }
    const { events, up } = await trace.evaluate((o) => o.close())
    await trace.dispose()
    const first = events.find((e) => e.paint !== undefined)
    const metrics = {
      scenario,
      disabled,
      fit,
      events,
      up,
      timeout,
      firstMs: first?.paint,
      acceptedMs: events[0]?.at,
    }
    info.annotations.push({ type: 'early-edit', description: JSON.stringify(metrics) })
    expect(new Set(events.map((e) => e.value)).size).toBe(events.length)
    expect(events.length, 'Exposure or WB was blocked until native').toBeGreaterThan(0)
    expect.soft(first?.surface, 'No visible matching edit before native').toBe('fit')
    expect(timeout).toBe(false)
    if (scenario === 'cancel') {
      await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
      expect(await history()).toEqual(prior)
      await page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }).click()
      await gate.evaluate((g) => g.release())
      await expect(main).toHaveAttribute('aria-label', 'alpine-lake.jpg')
      await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
      await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
      expect(await history()).toEqual(prior)
      return
    }
    const committed = String(Number(revision) + 1)
    await expect(main).toHaveAttribute('data-presented-settings-revision', committed, {
      timeout: 60000,
    })
    await expect(main).toHaveAttribute('data-editing', 'ready', { timeout: 30000 })
    const native = await main.evaluate(
      (c, start) => Number(c.dataset.nativeEditingReadyAt) - start,
      fit.started,
    )
    const requests = await gate.evaluate((g) => g.read())
    await gate.evaluate((g) => g.release())
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    info.annotations.push({
      type: 'early-final',
      description: JSON.stringify({ scenario, native, requests: requests.length }),
    })
    expect(native).toBeGreaterThan(up)
    await expect(main).toHaveAttribute('data-presented-settings-revision', committed)
    await expect(main).toHaveAttribute('data-quality', 'normal')
    const current = await history()
    expect(current.cursor).toBe(prior.cursor + 1)
    expect(current.settings.maskStack).toEqual(prior.settings.maskStack)
    expect(current.settings.depthBlur).toEqual(prior.settings.depthBlur)
    if (wb) expect(current.settings.whiteBalance).toMatchObject({ kelvin: events.at(-1)!.value })
    else expect(current.settings.exposureEv).toBe(events.at(-1)!.value)
    const undone = await page.evaluate(({ id, rev }) => window.irodori.undoEdit(id, rev), {
      id: photo.id,
      rev: current.revision,
    })
    expect(undone.settings).toEqual(prior.settings)
  } finally {
    await gate.evaluate((g) => g.release())
    await gate.dispose()
  }
}
