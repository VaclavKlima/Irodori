import type { ElectronApplication, Page } from '@playwright/test'
import { testUiMode } from '../scripts/test-ui-mode.mjs'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { activateButton } from './button.helpers'
import { expect, test } from './electron.fixture'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { focusPreviewWindow } from './preview-pan.helpers'

/** Return one normal failure reply through the real preload; later operations use the real owner. */
async function failNext(
  app: ElectronApplication,
  channel: 'edits:copy' | 'edits:update' | 'preview:context',
  message: string,
) {
  await app.evaluate(
    ({ ipcMain }, { channel, message }) => {
      type Handler = (...args: unknown[]) => unknown
      const original = (
        ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
      )._invokeHandlers.get(channel)!
      ipcMain.removeHandler(channel)
      ipcMain.handleOnce(channel, () => {
        ipcMain.handle(channel, original)
        return { error: message }
      })
    },
    { channel, message },
  )
}

async function showCopyError(app: ElectronApplication, page: Page, message: string) {
  await failNext(app, 'edits:copy', message)
  const actions = page.getByRole('button', { name: 'Actions', exact: true })
  await activateButton(actions)
  await activateButton(page.getByRole('menuitem', { name: 'Copy edits', exact: true }))
  return actions
}

test('a workspace failure is readable above the toolbar at minimum size and follows the user into Library', async ({
  irodori: { app, page },
}, info) => {
  await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'], true, 'keyboard')
  await minimumAdjustmentWindow(app, page)
  const stage = page.locator('[data-hover-controls]')
  const healthy = await stage.boundingBox()
  const banner = page.getByRole('region', { name: 'Workspace errors' })
  await expect(banner).toHaveCount(0)

  const reason = 'Could not copy the photo edits. The settings file is unreadable.'
  const diagnostic = `${reason}\nSource: /${'long-source-path/'.repeat(40)}settings.db\n${'Read failed.\n'.repeat(12)}End of diagnostic.`
  const actions = await showCopyError(app, page, diagnostic)
  const alert = banner.getByRole('alert')
  await expect(alert).toHaveText(`Workspace: ${reason}`)
  await expect(actions).toBeFocused()

  const details = banner.getByRole('button', { name: 'Details' })
  const header = page.locator('header').filter({ has: actions })
  const headerBox = (await header.boundingBox())!
  const bannerBox = (await banner.boundingBox())!
  expect(bannerBox.y).toBe(headerBox.y + headerBox.height)
  expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual((await stage.boundingBox())!.y)
  for (const element of [alert, details, page.getByRole('button', { name: 'Toggle hover' })])
    expect(
      await element.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }),
    ).toBe(true)

  await page.getByRole('button', { name: 'Export photo' }).focus()
  await page.keyboard.press('Tab')
  await expect(details).toBeFocused()
  await details.press('Enter')
  const text = banner.getByLabel('Workspace error details', { exact: true })
  await expect(text).toBeVisible()
  expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await text.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await text.press('ControlOrMeta+a')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(`Error: ${diagnostic}`)
  const consoleBox = (await page.getByTestId('console-panel').boundingBox())!
  expect(consoleBox.y + consoleBox.height).toBeLessThanOrEqual(700)
  if (testUiMode() === 'foreground') {
    await details.focus()
    await page.screenshot({ path: info.outputPath('workspace-error-details.png'), scale: 'css' })
  }
  await activateButton(details)
  await expect(text).toBeHidden()
  if (testUiMode() === 'foreground')
    await page.screenshot({ path: info.outputPath('workspace-error.png'), scale: 'css' })

  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  await expect(alert).toHaveText(`Workspace: ${reason}`)
  await activateButton(banner.getByRole('button', { name: 'Dismiss error' }))
  await expect(banner).toHaveCount(0)
  await expect(actions).toBeFocused()
  await activateButton(page.getByRole('button', { name: 'Editor', exact: true }))
  expect(await stage.boundingBox()).toEqual(healthy)
})

test(
  'Library exposes the full workspace diagnostic to native Copy without including action labels',
  foregroundTest('Requires a focused native window and the system clipboard.'),
  async ({ irodori: { app, page } }, info) => {
    await importPhotos(app, page, ['tests/fixtures/photos/alpine-lake.jpg'], true, 'keyboard')
    await minimumAdjustmentWindow(app, page)
    await focusPreviewWindow(app, page)
    const reason = 'Could not copy the photo edits.'
    const diagnostic = `${reason}\nSource: /${'photo-folder/'.repeat(36)}settings.db\nPermission denied.`
    await showCopyError(app, page, diagnostic)
    await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
    const banner = page.getByRole('region', { name: 'Workspace errors' })
    await expect(banner.getByRole('alert')).toHaveText(`Workspace: ${reason}`)
    await page.screenshot({ path: info.outputPath('library-error.png'), scale: 'css' })
    await activateButton(banner.getByRole('button', { name: 'Details' }))
    const text = banner.getByRole('region', { name: 'Workspace error details' })
    await expect(text).toHaveText(`Error: ${diagnostic}`)
    expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const bounds = (await banner.boundingBox())!
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      (await page.getByTestId('all-photos').boundingBox())!.y,
    )
    await page.screenshot({ path: info.outputPath('library-error-details.png'), scale: 'css' })

    // Keep pre-existing clipboard text inside Electron, away from logs and assertion diffs.
    const clipboard = await app.evaluateHandle(async ({ clipboard }, expected) => {
      const previous = await clipboard.readText()
      return {
        matches: async () => (await clipboard.readText()) === expected,
        restore: async () => {
          if ((await clipboard.readText()) === expected) await clipboard.writeText(previous)
        },
      }
    }, `Error: ${diagnostic}`)
    try {
      await text.press('ControlOrMeta+a')
      await page.keyboard.press('ControlOrMeta+c')
      await expect.poll(() => clipboard.evaluate((state) => state.matches())).toBe(true)
    } finally {
      await clipboard.evaluate((state) => state.restore())
      await clipboard.dispose()
    }
  },
)

test('edit and inspection failures are independently acknowledged and scoped to the current Editor photo', async ({
  irodori: { app, page },
}) => {
  await importPhotos(app, page)
  await activateButton(page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }))
  await expect(page.getByTestId('main-preview')).toHaveAttribute('data-editing', 'ready')
  const banner = page.getByRole('region', { name: 'Workspace errors' })
  const edits = banner.getByRole('group', { name: 'Photo edits' })
  const inspection = banner.getByRole('group', { name: 'Region inspection' })

  await failNext(app, 'edits:update', 'The settings file is read-only.')
  const exposure = page.getByRole('spinbutton', { name: 'Exposure value', exact: true })
  await exposure.fill('1')
  await exposure.press('Enter')
  await expect(edits.getByRole('alert')).toContainText('The settings file is read-only.')
  await failNext(app, 'preview:context', 'The inspection frame is no longer available.')
  await activateButton(page.getByRole('button', { name: 'Inspect region', exact: true }))
  await expect(inspection.getByRole('alert')).toContainText(
    'The inspection frame is no longer available.',
  )
  await expect(banner.getByRole('alert')).toHaveCount(2)
  await activateButton(edits.getByRole('button', { name: 'Dismiss error' }))
  await expect(edits).toHaveCount(0)
  await expect(inspection).toBeVisible()
  expect(Number(await exposure.inputValue())).toBe(0)

  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  await expect(banner).toHaveCount(0)
  await activateButton(page.getByRole('button', { name: 'Editor', exact: true }))
  await expect(inspection).toBeVisible()
  await activateButton(page.getByRole('button', { name: 'Select mountain-ridge.jpg', exact: true }))
  await expect(banner).toHaveCount(0)
})
