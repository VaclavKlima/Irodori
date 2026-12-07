import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type { Locator } from '@playwright/test'
import { expect, test } from './electron.fixture'
import { activateButton } from './button.helpers'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { importPhotos } from './import.helpers'
import { PORTABLE_SETTINGS_FILE } from '../src/main/portable-folder'
import { testUiMode } from '../scripts/test-ui-mode.mjs'

test('idle footer: About has a copyable version; performance samples only on demand', async ({
  irodori: { app, page },
}) => {
  await minimumAdjustmentWindow(app, page)
  const bar = page.getByRole('contentinfo')
  const perf = bar.getByRole('button', { name: 'Irodori performance' })
  const readings = bar.getByRole('region', { name: 'Irodori performance' })
  const about = bar.getByRole('button', { name: 'About Irodori' })
  // Hidden Wayland windows may not produce the stability frames locator.hover waits for
  // after resizing. Hit-test the actual layout and deliver the pointer at that point.
  async function pointAt(target: Locator) {
    const { x, y } = await target.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      const x = bounds.x + bounds.width / 2
      const y = bounds.y + bounds.height / 2
      if (!element.contains(document.elementFromPoint(x, y)))
        throw new Error('Footer pointer target is not reachable.')
      return { x, y }
    })
    await page.mouse.move(x, y)
  }
  const count = await app.evaluateHandle(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => unknown
    const channel = 'app:performance-sample'
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers
    const original = handlers.get(channel)!
    let calls = 0
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (...args) => {
      calls++
      return original(...args)
    })
    return {
      calls: () => calls,
      restore: () => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, original)
      },
    }
  })
  try {
    await expect(bar).toHaveCSS('height', '27px')
    await expect(bar.getByTestId('task-progress')).toHaveCount(0)
    await expect(readings).toBeHidden()
    await activateButton(about)
    const info = await page.evaluate(() => window.irodori.getAppInfo())
    const version = bar.getByLabel('App version', { exact: true })
    await expect(version).toHaveText(info.version)
    await expect(bar.getByRole('region', { name: 'About Irodori' })).toContainText(
      { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[info.platform],
    )
    await version.press('ControlOrMeta+a')
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(info.version)
    await version.press('Escape')
    await expect(about).toBeFocused()
    expect(await count.evaluate((c) => c.calls())).toBe(0)

    await pointAt(perf)
    await expect(readings).toBeVisible()
    await expect(about).toBeFocused()
    await expect(readings.getByText('GPU utilization', { exact: true }).locator('+ dd')).toHaveText(
      'Unavailable',
    )
    if (process.platform !== 'win32') {
      await expect(readings).toContainText(/\d+ MiB/)
      await expect(readings.getByText('CPU', { exact: true }).locator('+ dd')).toHaveText(
        /^\d+\.\d%$/,
      )
    }
    await pointAt(readings)
    await expect(readings).toBeVisible()
    if (testUiMode() === 'foreground')
      await readings.screenshot({ path: test.info().outputPath('performance.png'), scale: 'css' })
    await pointAt(about)
    await expect(readings).toBeHidden()
    await pointAt(perf)
    await expect(readings).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(readings).toBeHidden()
    await expect(about).toBeFocused()
    await perf.focus()
    await expect(readings).toBeVisible()
    await perf.press('Escape')
    await expect(perf).toBeFocused()
    await expect(readings).toBeHidden()
    const closed = await count.evaluate((c) => c.calls())
    // Wait beyond the refresh interval and prove that a closed sheet does not sample.
    await page.waitForTimeout(2300)
    expect(await count.evaluate((c) => c.calls())).toBe(closed)
    await activateButton(about)
    await pointAt(bar.getByText('Local library', { exact: true }))
    await page.mouse.down()
    await page.mouse.up()
    await expect(version).toBeHidden()
  } finally {
    await count.evaluate((c) => c.restore())
  }
})

test('photo save feedback follows a real publication and keeps a portable-write failure across navigation and reload', async ({
  irodori: { app, page },
}, info) => {
  await importPhotos(app, page)
  const field = page.getByRole('spinbutton', { name: 'Exposure value', exact: true })
  await expect(field).toBeEditable()
  const bar = page.getByRole('contentinfo')
  // Hold the catalog writer's edits.commit (and subsequent messages in order), not the edit IPC or preview.
  const writer = await app.evaluateHandle(() => {
    const { Worker } = process.getBuiltinModule(
      'worker_threads',
    ) as typeof import('node:worker_threads')
    const original = Worker.prototype.postMessage
    let target: number | undefined
    const held: (() => void)[] = []
    Worker.prototype.postMessage = function (...args) {
      if (args[0]?.command?.operation === 'edits.commit') target = this.threadId
      if (this.threadId === target) held.push(() => original.apply(this, args))
      else original.apply(this, args)
    }
    return () => {
      Worker.prototype.postMessage = original
      for (const send of held.splice(0)) send()
    }
  })
  try {
    await field.fill('1')
    await expect(bar).not.toContainText('Saving edits')
    await field.press('Enter')
    await expect(bar).toContainText('Saving edits…')
  } finally {
    await writer.evaluate((release) => release())
  }
  await expect(bar).not.toContainText('Saving edits')
  await expect(bar).not.toContainText('Edits saved')
  const active = await page.getByTestId('preview-filename').innerText()
  const photo = (await page.evaluate(() => window.irodori.listPhotos())).photos.find(
    (p) => p.filename === active,
  )!
  const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
  const saved = await history()
  expect(saved.settings.exposureEv).toBe(1)

  // A second writer changed this test destination. The app must preserve the previous revision.
  const side = new DatabaseSync(join(info.outputPath('import-destination'), PORTABLE_SETTINGS_FILE))
  try {
    expect(
      side.prepare('UPDATE photos SET generation=generation+1 WHERE filename=?').run(active)
        .changes,
    ).toBe(1)
  } finally {
    side.close()
  }
  await field.fill('2')
  await field.press('Enter')
  await expect(bar).toContainText('Edits not saved')
  expect((await history()).revision).toBe(saved.revision)
  await activateButton(page.getByRole('button', { name: 'Library', exact: true }))
  const details = bar.getByRole('button', { name: 'Edit save details' })
  await activateButton(details)
  const error = bar.getByLabel(`Save failure for ${active}`)
  await expect(error).toContainText('Folder settings changed on disk')
  if (testUiMode() === 'foreground')
    await bar.getByRole('region', { name: 'Edit save details' }).screenshot({
      path: info.outputPath('save-warning.png'),
      scale: 'css',
    })
  await error.press('Escape')
  await expect(details).toBeFocused()
  await page.reload()
  await activateButton(details)
  await expect(error).toContainText(active)
  await activateButton(bar.getByRole('button', { name: 'Dismiss warning' }))
  await expect(bar).not.toContainText('Edits not saved')
  await expect(bar.getByTestId('console-toggle')).toBeFocused()
})
