import { setTimeout as wait } from 'node:timers/promises'
import { expect, test, type DesktopSession } from './electron.fixture'
import { activateButton } from './button.helpers'
import { setEditorContentSize } from './editor-window-size.helpers'
import { observeFitDraftPixels } from './fit-draft-pixels.helpers'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { openInspectorTool } from './inspector.helpers'
import { navigationReady } from './masked-navigation-native.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'
import { rawTimeline } from './raw-timeline.helpers'
import type { InteractiveFit } from '../src/shared/edited-view'

async function prepare({ app, page }: DesktopSession, count = 4) {
  await setEditorContentSize(app, page, 1440, 900)
  await page.evaluate(() => window.irodori.setPreviewPreference('sdr'))
  await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'], false, 'renderer')
  const [photo] = await page.evaluate(async () => (await window.irodori.listPhotos()).photos)
  await page.evaluate(
    ({ photo, count }) =>
      window.irodori.mutateMasks(photo.id, 0, {
        operations: Array.from({ length: count }, (_, i) => {
          const id = crypto.randomUUID()
          return [
            {
              kind: 'create' as const,
              id,
              name: `Layer ${i + 1}`,
              gradient: {
                kind: 'linear' as const,
                start: { x: 0.1 + i * 0.05, y: 0.1 },
                end: { x: 0.8, y: 0.7 },
              },
            },
            {
              kind: 'update' as const,
              id,
              texture: i === Math.min(count - 1, 1) ? 12 : 0,
              light: { exposureEv: i % 2 ? 0.3 : -0.15 },
              color: { temperature: 8, saturation: 5 },
            },
          ]
        }).flat(),
      }),
    { photo, count },
  )
  await navigationReady(page, photo.id, 1)
  return photo.id
}

for (const name of ['Exposure', 'Temperature'] as const) {
  test(`native prepared ${name}: fenced pixels, graph, reversal and Undo`, async ({
    irodori,
  }, info) => {
    test.skip(process.platform !== 'darwin', 'Mac editable Fit')
    test.setTimeout(120000)
    const { app, page } = irodori
    const id = await prepare(irodori)
    await openInspectorTool(page, name === 'Exposure' ? 'Light' : 'Color')
    const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
    const original = await history()
    const range = page.getByRole('slider', { name, exact: true })
    const main = page.getByTestId('main-preview')
    const token = await main.getAttribute('data-preview-request-id')
    const generation = await main.getAttribute('data-target-generation')
    const draft = page.locator('[data-fit-edit]')
    const graph = page.locator('[data-preview-samples] svg[data-animating="false"] path[d]')
    const pixels = await page.evaluateHandle(observeFitDraftPixels)
    const jobs = await rawTimeline(app, id, true)
    const replies = await app.evaluateHandle(({ ipcMain }) => {
      type Handler = (...args: unknown[]) => Promise<InteractiveFit | null>
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers
      const original = handlers.get('preview:edit-fit')!
      const bins = new Map<number, number[][]>()
      handlers.set('preview:edit-fit', async (...args) => {
        const reply = await original(...args)
        if (reply?.histogram && reply.edit) bins.set(reply.edit.serial, reply.histogram.rgb)
        return reply
      })
      return {
        get: (n: number) => bins.get(n),
        close: () => handlers.set('preview:edit-fit', original),
      }
    })
    const hashes: string[] = []
    const paths: string[] = []
    try {
      await range.focus()
      const inputs = name === 'Exposure' ? ['1', '-0.5', '1'] : ['6300', '4400', '6300']
      for (const [i, value] of inputs.entries()) {
        // A controlled input, not a foreground pointer measurement.
        await range.evaluate((e, value) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, value)
          e.dispatchEvent(new Event('input', { bubbles: true }))
        }, value)
        await expect(draft).toHaveAttribute(
          'data-fit-edit',
          new RegExp(`"serial":${i + 1}([,}])`),
          { timeout: 5000 },
        )
        await expect(draft).toBeVisible()
        await expect(draft).toHaveAttribute('data-target-generation', generation!)
        const edit = JSON.parse((await draft.getAttribute('data-fit-edit'))!)
        expect(edit).toMatchObject({ photoId: id, requestId: token, revision: 1, serial: i + 1 })
        expect(name === 'Exposure' ? edit.exposureEv : edit.whiteBalance.kelvin).toBe(Number(value))
        const receipt = await jobs.evaluate(
          (read, n) => read(false).conversions.find((c) => c.serial === n),
          i + 1,
        )
        const drawn = await pixels.evaluate((o) => o.read())
        expect(drawn.errors).toEqual([])
        expect(drawn.hash).toMatch(/^[a-f0-9]{64}$/)
        expect(drawn.hash).toBe(receipt?.hash)
        hashes.push(drawn.hash!)
        const bins = (await replies.evaluate((o, n) => o.get(n), i + 1))!
        const max = Math.max(1, ...bins.flat())
        const expected = bins.map(
          (channel) =>
            `M0,96 ${channel.map((n, j) => `L${(j * 256) / channel.length},${96 - (n / max) * 94}`).join(' ')} L255,96Z`,
        )
        await expect
          .poll(() => graph.evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d'))))
          .toEqual(expected)
        paths.push(expected.join(';'))
        expect((await history()).revision).toBe(1)
      }
      expect(hashes[0]).not.toBe(hashes[1])
      expect(hashes[0]).toBe(hashes[2])
      expect(paths[0]).not.toBe(paths[1])
      expect(paths[0]).toBe(paths[2])
      await range.evaluate((e) => (e as HTMLInputElement).blur())
      await navigationReady(page, id, 2)
      expect((await history()).cursor).toBe(original.cursor + 1)
      await expect(draft).toHaveCount(0)
      await activateButton(page.getByRole('button', { name: 'Undo', exact: true }), 'renderer')
      await navigationReady(page, id, 3)
      expect((await history()).settings).toEqual(original.settings)
    } finally {
      await replies.evaluate((o) => {
        o.close()
      })
      await pixels.evaluate((o) => o.close())
      const { conversions, timeline } = await jobs.evaluate((read) => read())
      info.annotations.push({
        type: 'prepared-correctness',
        description: JSON.stringify({ name, hashes, conversions, timeline }),
      })
    }
  })
}

for (const mode of ['active', 'paused', 'escape'] as const) {
  test(
    `prepared lease over 25 seconds: ${mode}`,
    foregroundTest('Real pointer capture over the idle deadline.'),
    async ({ irodori }) => {
      test.setTimeout(120000)
      const { page, app } = irodori
      const id = await prepare(irodori)
      const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), id)
      const original = await history()
      await openInspectorTool(page, 'Light')
      await focusPreviewWindow(app, page)
      const range = page.getByRole('slider', { name: 'Exposure', exact: true })
      await range.scrollIntoViewIfNeeded()
      const box = (await range.boundingBox())!
      const move = (ratio: number) =>
        page.mouse.move(box.x + box.width * ratio, box.y + box.height / 2)
      const jobs = await rawTimeline(app, id, true)
      try {
        await move(0.61)
        await page.mouse.down()
        try {
          const draft = page.locator('[data-fit-edit]')
          await expect(draft).toBeVisible()
          const first = await draft.getAttribute('data-fit-edit')
          const start = performance.now()
          if (mode === 'active')
            for (let i = 0; i < 50; i++) {
              await wait(Math.max(0, start + 500 * (i + 1) - performance.now()))
              await move(0.6 + (i % 10) * 0.02)
            }
          else await wait(25000)
          await move(0.38)
          await expect(draft).not.toHaveAttribute('data-fit-edit', first!)
          await expect(draft).toBeVisible()
          await expect
            .poll(async () => JSON.parse((await draft.getAttribute('data-fit-edit'))!).exposureEv)
            .toBe(Number(await range.inputValue()))
          expect((await history()).revision).toBe(1)
          if (mode === 'escape') await page.keyboard.press('Escape')
        } finally {
          await page.mouse.up()
        }
        await expect(page.locator('[data-fit-edit]')).toHaveCount(0)
        if (mode !== 'escape') {
          await navigationReady(page, id, 2)
          expect((await history()).cursor).toBe(original.cursor + 1)
          await page.getByRole('button', { name: 'Undo', exact: true }).click()
          await navigationReady(page, id, 3)
        } else expect((await history()).revision).toBe(1)
        expect((await history()).settings).toEqual(original.settings)
        await expect
          .poll(() =>
            jobs.evaluate((read) => read(false).timeline.some((t) => t.kind === 'release-fit')),
          )
          .toBe(true)
      } finally {
        await jobs.evaluate((read) => read())
      }
    },
  )
}
