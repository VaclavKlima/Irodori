import { expect, type ElectronApplication, type Page } from '@playwright/test'

/** Wait for the window manager and renderer to agree before interacting with the layout. */
export async function setEditorContentSize(
  app: ElectronApplication,
  page: Page,
  width: number,
  height: number,
) {
  const native = await app.browserWindow(page)
  // Wait for the compositor's restore before resizing: Mutter can acknowledge
  // setContentSize and then restore the old 1440 × 900 bounds over it.
  await native.evaluate(async (window) => {
    if (!window.isMaximized()) return
    await new Promise<void>((resolve) => {
      window.once('unmaximize', () => resolve())
      window.unmaximize()
    })
  })
  await expect
    .poll(async () => {
      const size = await native.evaluate(
        (window, [width, height]) => {
          const size = window.getContentSize()
          if (size[0] !== width || size[1] !== height) window.setContentSize(width, height)
          return size
        },
        [width, height],
      )
      return [size, await page.evaluate(() => [innerWidth, innerHeight])]
    })
    .toEqual([
      [width, height],
      [width, height],
    ])
}
