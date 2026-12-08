import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { focusPreviewWindow } from './preview-pan.helpers'

/** Drive the real hit target; a single mousemove cannot detect premature capture loss. */
export async function verifySplitDrag(app: ElectronApplication, page: Page) {
  await focusPreviewWindow(app, page)
  const divider = page.getByRole('slider', { name: 'Before and After divider' }),
    viewport = page.getByTestId('preview-viewport'),
    canvas = page.getByTestId('main-preview')
  const box = (await divider.boundingBox())!,
    area = (await viewport.boundingBox())!,
    y = box.y + box.height * 0.6,
    grabX = 2,
    offsetX = grabX - box.width / 2
  const view = () => viewport.evaluate((el) => [el.dataset.panX, el.dataset.panY, el.dataset.scale])
  const presented = async () => Number(await canvas.getAttribute('data-presentation-serial'))
  const initial = await view()
  expect(box.width).toBeGreaterThanOrEqual(24)
  await divider.hover({ position: { x: grabX, y: box.height * 0.6 } })
  await page.mouse.down()
  try {
    // Grabbing the edge of the wide hit area must not snap the line to the cursor.
    await page.mouse.move(box.x + grabX + 2, y)
    await expect
      .poll(async () => Math.abs((await divider.boundingBox())!.x - box.x - 2))
      .toBeLessThan(1.1)
    // Reverse direction and cross both viewport edges without releasing or re-grabbing.
    for (const percent of [62, 28, 104, -4, 70]) {
      const previous = await presented()
      if (percent === 28) await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      await page.mouse.move(area.x + (area.width * percent) / 100 + offsetX, y, { steps: 3 })
      await expect(divider).toHaveAttribute(
        'aria-valuenow',
        String(Math.max(0, Math.min(100, percent))),
      )
      await expect.poll(presented).toBeGreaterThan(previous)
    }
  } finally {
    await page.mouse.up()
  }
  await page.mouse.move(area.x + area.width / 2, y)
  await expect(divider).toHaveAttribute('aria-valuenow', '70')
  expect(await view()).toEqual(initial)
}
