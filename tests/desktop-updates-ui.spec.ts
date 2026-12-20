import type { ElectronApplication, Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { activateButton } from './button.helpers'
import {
  build,
  config,
  feed,
  finishDownload,
  highlights,
  links,
  signed,
  updateActions,
  type FixtureMain,
} from './desktop-updates.helpers'
import { expect, test } from './electron.fixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Irodori 0.3.10 is available' })

async function check(page: Page) {
  await activateButton(button(page, 'About Irodori'))
  await activateButton(button(page, 'Check for updates'))
}

async function switchAway(app: ElectronApplication, page: Page) {
  // Wait for delivery before asserting that a panel *stayed* open.
  const status = await page.evaluateHandle(() => {
    const state = { received: false }
    const off = window.irodori.onWindowBlur(() => {
      off()
      state.received = true
    })
    return state
  })
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].emit('blur')
  })
  await expect.poll(() => status.evaluate((s) => s.received)).toBe(true)
  await status.dispose()
}

async function failNextSave(app: ElectronApplication, kind: 'edits' | 'workspace') {
  await app.evaluate(({ BrowserWindow, ipcMain }, kind) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents
    const send = contents.send.bind(contents)
    contents.send = (channel, ...args) => {
      if (channel !== `${kind}:flush`) return send(channel, ...args)
      contents.send = send
      queueMicrotask(() =>
        ipcMain.emit(
          `${kind}:flushed`,
          { sender: contents, senderFrame: contents.mainFrame },
          args[0],
          'Save failed',
        ),
      )
    }
  }, kind)
}

test('ordinary test and development startup stays offline without release provisioning', async ({
  irodori: { page },
}) => {
  await activateButton(button(page, 'About Irodori'))
  await expect(page.getByText('Update checks are not configured for this build.')).toBeVisible()
  await expect(button(page, 'Check for updates')).toBeDisabled()
  await expect(button(page, 'Update')).toHaveCount(0)
})

test.describe('signed fixture in the isolated main process', () => {
  const bytes = signed(feed()).toString('base64')
  test.use({
    desktopUpdates: {
      launch: () => ({
        version: '0.3.8',
        highlights: highlights('0.3.8'),
        config,
        signed: bytes,
      }),
    },
  })

  test('quiet discovery keeps focus; both workspaces fit with Console at the native minimum', async ({
    irodori: { app, page },
  }, info) => {
    await minimumAdjustmentWindow(app, page)
    await activateButton(button(page, 'Library'))
    const search = page.getByRole('searchbox', { name: 'Search photos' })
    await search.fill('unfinished search')
    const update = button(page, 'Update')
    await expect(update).toBeVisible({ timeout: 14_000 })
    await expect(search).toBeFocused()
    await expect(search).toHaveValue('unfinished search')
    await expect(panel(page)).toBeHidden()
    for (const workspace of ['Library', 'Editor']) {
      if (workspace === 'Editor') await activateButton(button(page, 'Editor'))
      const header = page.locator('header').first()
      await expect(header).toHaveCSS('height', '48px')
      await expect(page.getByRole('contentinfo')).toHaveCSS('height', '27px')
      await expect(update).toHaveCSS('border-color', 'rgb(231, 199, 92)')
      await expect(update).toHaveCSS('-webkit-app-region', 'no-drag')
      expect(
        await update.evaluate((element) =>
          element.parentElement?.nextElementSibling?.getAttribute('aria-label'),
        ),
      ).toBe('Settings')
      await update.press('Space')
      await expect(panel(page)).toBeVisible()
      await expect(panel(page)).toContainText('763.0 MB')
      await expect(panel(page)).toContainText('Color inside masks')
      await expect(panel(page)).toContainText('More room for photos')
      await expect(panel(page)).toContainText('Mac 0.3.6')
      await expect(panel(page)).toContainText('noncommercial use only')
      await expect(
        panel(page).getByRole('button', { name: /restart|install|discard|cancel download/i }),
      ).toHaveCount(0)
      const layout = await header.evaluate((header) => {
        const area = (
          navigator as Navigator & { windowControlsOverlay: { getTitlebarAreaRect(): DOMRect } }
        ).windowControlsOverlay.getTitlebarAreaRect()
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const sheet = box('#status-update')
        return {
          overflow: header.scrollWidth - header.clientWidth,
          leftGap: box('header img').left - area.left,
          rightGap: area.right - box('[aria-label="Export photo"]').right,
          commandGap: box('#update-control').left - box('header nav').right,
          stageGap: sheet.left - box('[data-hover-controls]').right,
          consoleGap: box('#agent-console').top - sheet.bottom,
          sheetWidth: sheet.width,
          sheetTop: sheet.top,
        }
      })
      expect(layout.overflow).toBe(0)
      expect(layout.leftGap).toBeGreaterThanOrEqual(0)
      expect(layout.rightGap).toBeGreaterThanOrEqual(0)
      expect(layout.commandGap).toBeGreaterThan(0)
      expect(layout.consoleGap).toBeGreaterThanOrEqual(0)
      expect(layout.sheetWidth).toBe(344)
      expect(layout.sheetTop).toBe(56)
      if (workspace === 'Editor') expect(layout.stageGap).toBeGreaterThanOrEqual(8)
      await page.screenshot({ path: info.outputPath(`update-${workspace}.png`), scale: 'css' })
      await page.keyboard.press('Escape')
      await expect(update).toBeFocused()
      await expect(panel(page)).toBeHidden()
    }
    await activateButton(update)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(panel(page)).toBeVisible()
    await switchAway(app, page)
    await expect(panel(page)).toBeHidden()
    await activateButton(update)
    const consoleToggle = page.getByTestId('console-toggle')
    const box = (await consoleToggle.boundingBox())!
    await page.mouse.click(box.x + 10, box.y + 10)
    await expect(panel(page)).toBeHidden()
    await expect(consoleToggle).toHaveAttribute('aria-expanded', 'false')
    expect(await links(app)).toEqual([])
  })

  test('only a genuine action opens the exact verified link; Later, skip and manual restore survive opt-out and restart', async ({
    irodori: { app, page, restart },
  }) => {
    await minimumAdjustmentWindow(app, page)
    const about = button(page, 'About Irodori')
    const update = button(page, 'Update')
    await activateButton(about)
    const automatic = page.getByRole('checkbox', { name: 'Check for updates automatically' })
    await automatic.press('Space')
    await expect(automatic).not.toBeChecked()
    await activateButton(button(page, 'Check for updates'))
    await expect(update).toBeVisible()
    await expect(button(page, 'Check for updates')).toBeFocused()
    await activateButton(update)
    await activateButton(button(page, 'View instructions'))
    await expect(panel(page)).toContainText('Mac 0.3.6')
    await expect(panel(page)).toContainText('~/Applications')
    await expect(page.getByLabel('Verification command')).toHaveText(
      'shasum -a 256 Irodori-0.3.10-macos-arm64.zip',
    )
    const details = page.getByLabel('Update details', { exact: true })
    expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const digest = page.getByLabel('Expected SHA-256')
    await digest.press('ControlOrMeta+a')
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(build('0.3.10').sha256)
    const download = button(page, 'Download in browser')
    await activateButton(download, 'renderer')
    await expect(panel(page).getByRole('alert')).toContainText('Could not open')
    expect(await links(app)).toEqual([])
    await activateButton(button(page, 'Release & sources'))
    await activateButton(download)
    await expect.poll(() => links(app)).toEqual([build('0.3.10').releaseUrl, build('0.3.10').url])
    await activateButton(button(page, 'Later'))
    await expect(about).toBeFocused()
    await expect(update).toBeHidden()
    await check(page)
    await activateButton(update)
    await activateButton(button(page, 'Skip version'))
    await expect(update).toBeHidden()
    await expect(about).toBeFocused()
    const reopened = await restart()
    await activateButton(button(reopened.page, 'About Irodori'))
    await expect(
      reopened.page.getByRole('checkbox', { name: 'Check for updates automatically' }),
    ).not.toBeChecked()
    await expect(reopened.page.getByText(/0.3.10 is skipped/)).toBeVisible()
    expect(
      await reopened.app.evaluate(
        () => (globalThis as unknown as FixtureMain).__irodoriTestUpdates.requests,
      ),
    ).toBe(0)
    await activateButton(button(reopened.page, 'Check for updates'))
    await expect(button(reopened.page, 'Update')).toBeVisible()
    await expect(reopened.page.getByText(/0.3.10 is skipped/)).toHaveCount(0)
  })

  test('manual verification and connectivity failures retire stale offers; untrusted senders are rejected', async ({
    irodori: { app, page },
  }) => {
    await check(page)
    await expect(button(page, 'Update')).toBeVisible()
    expect(
      await app.evaluate(async ({ ipcMain, BrowserWindow }) => {
        const handlers = (
          ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
        )._invokeHandlers
        const sender = BrowserWindow.getAllWindows()[0].webContents
        const rejected = []
        for (const [channel, handler] of handlers) {
          if (!channel.startsWith('updates:')) continue
          try {
            await handler({ sender, senderFrame: {} })
          } catch (error) {
            if (String(error).includes('Untrusted')) rejected.push(channel)
          }
        }
        return rejected.sort()
      }),
    ).toEqual([
      'updates:automatic',
      'updates:check',
      'updates:dismiss',
      'updates:link',
      'updates:start',
    ])
    const invalid = signed(feed())
    invalid[1] ^= 1
    for (const bytes of [invalid.toString('base64'), null]) {
      await app.evaluate((_electron, value) => {
        const fixture = (globalThis as unknown as FixtureMain).__irodoriTestUpdates
        fixture.signed = value
      }, bytes)
      await activateButton(button(page, 'Check for updates'))
      await expect(
        page.getByRole('region', { name: 'About Irodori' }).getByRole('alert'),
      ).toContainText(bytes ? 'Could not verify' : 'Could not reach')
      await expect(button(page, 'Update')).toBeHidden()
    }
    expect(await links(app)).toEqual([])
  })
})

test.describe('routine managed release without a format change', () => {
  test.use({
    desktopUpdates: {
      launch(index) {
        const version = index ? '0.3.10' : '0.3.9'
        return {
          version,
          highlights: highlights(version),
          config: index ? null : config,
          signed: index ? null : signed(feed()).toString('base64'),
          managed: index === 0 ? true : index === 1 ? 'activation' : undefined,
        }
      },
    },
  })

  test('one trusted header action downloads, verifies and drains without a second click', async ({
    irodori: { app, page, expectQuit, userDataDir, restart },
  }, info) => {
    await minimumAdjustmentWindow(app, page)
    await check(page)
    const now = button(page, 'Update & restart')
    const details = button(page, 'Update details')
    await expect(now).toBeVisible()
    await expect(panel(page)).toBeHidden()
    await activateButton(details)
    await expect(panel(page)).toContainText('More room for photos')
    await expect(button(page, 'Download · 763.0 MB')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(details).toBeFocused()
    await activateButton(now, 'renderer')
    await expect(panel(page).getByRole('alert')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.screenshot({ path: info.outputPath('routine-offer.png'), scale: 'css' })
    expect(
      await page
        .locator('header')
        .first()
        .evaluate((h) => h.scrollWidth - h.clientWidth),
    ).toBe(0)
    expect(await updateActions(app)).toEqual([])
    await activateButton(now, 'pointer')
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '320460000')
    await expect(page.getByText(/will save and restart after verification/)).toBeVisible()
    await expect(button(page, 'Restart & update')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('routine-progress.png'), scale: 'css' })
    await expectQuit(() => finishDownload(app))
    expect(JSON.parse(await readFile(join(userDataDir, 'test-update-receipt'), 'utf8'))).toEqual([
      'download',
      'restart',
    ])

    // The test harness, not LaunchServices, supplies the next editor version.
    const next = await restart()
    await expect(next.page.getByTestId('console-panel')).toBeVisible()
    await expect(next.page.getByRole('region', { name: /What’s new in/ })).toContainText(
      'More room for photos',
    )
    await switchAway(next.app, next.page)
    await expect(next.page.getByRole('region', { name: /What’s new in/ })).toBeVisible()
    await expect(button(next.page, 'About Irodori')).not.toBeFocused()
    await next.page.screenshot({ path: info.outputPath('notes-after-blur.png'), scale: 'css' })
    expect(await updateActions(next.app)).toEqual(['health'])
    await activateButton(button(next.page, 'Done'))
    const again = await restart()
    await expect(again.page.getByTestId('app-version')).toHaveText('v0.3.10')
    await expect(again.page.getByRole('region', { name: /What’s new in/ })).toBeHidden()
  })

  test('switching apps disarms restart but keeps a verified download', async ({
    irodori: { app, page },
  }) => {
    await check(page)
    await activateButton(button(page, 'Update & restart'))
    await expect(page.getByText(/will save and restart after verification/)).toBeVisible()
    await switchAway(app, page)
    await expect(page.getByRole('progressbar')).toBeHidden()
    await finishDownload(app)
    await expect(button(page, 'Update ready')).toBeVisible()
    expect(await updateActions(app)).toEqual(['download'])
  })

  test('Keep editing disarms a running update and leaves the verified package for Later', async ({
    irodori: { app, page },
  }) => {
    await check(page)
    await activateButton(button(page, 'Update & restart'))
    await activateButton(button(page, 'Keep editing'), 'pointer')
    await expect(page.getByRole('progressbar')).toBeHidden()
    await finishDownload(app)
    const ready = button(page, 'Update ready')
    await expect(ready).toBeVisible()
    await activateButton(ready)
    await activateButton(button(page, 'Later'))
    await expect(ready).toBeFocused()
    expect(await updateActions(app)).toEqual(['download'])
  })

  test('a failed workspace checkpoint keeps the editor open without resuming on save retry', async ({
    irodori: { app, page, userDataDir },
  }) => {
    await check(page)
    await activateButton(button(page, 'Update & restart'))
    await expect(page.getByRole('progressbar')).toBeVisible()
    await failNextSave(app, 'workspace')
    await finishDownload(app)
    await expect(page.getByRole('region', { name: 'Restart paused' })).toBeVisible()
    await activateButton(button(page, 'Retry saving'))
    await expect(button(page, 'Restart & update')).toBeEnabled()
    await activateButton(button(page, 'Library'))
    await expect(button(page, 'Library')).toHaveAttribute('aria-current', 'page')
    await expect(readFile(join(userDataDir, 'test-update-receipt'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
    expect(await updateActions(app)).toEqual(['download', 'restart'])
  })

  test('cancel stops the transfer; returning to work leaves only a verified download', async ({
    irodori: { app, page },
  }) => {
    await check(page)
    const now = button(page, 'Update & restart')
    await activateButton(now)
    await activateButton(button(page, 'Cancel download'))
    await expect(now).toBeVisible()
    await activateButton(now)
    await expect(page.getByText(/will save and restart after verification/)).toBeVisible()
    await activateButton(button(page, 'Library'))
    await expect(page.getByRole('progressbar')).toBeHidden()
    // Do not touch the update controls again: Library alone must have
    // disarmed the restart, even if the transfer ends immediately afterwards.
    await finishDownload(app)
    await expect(button(page, 'Update ready')).toBeVisible()
    expect(await updateActions(app)).toEqual(['download', 'cancel', 'download'])
  })
})

test.describe('managed install controls with an inert transport', () => {
  test.use({
    desktopUpdates: {
      launch: () => ({
        version: '0.3.8',
        highlights: highlights('0.3.8'),
        config,
        signed: signed(feed()).toString('base64'),
        managed: true,
      }),
    },
  })

  test('only explicit actions transfer, cancel, discard or restart after the migration warning', async ({
    irodori: { app, page, expectQuit, userDataDir },
  }, info) => {
    await minimumAdjustmentWindow(app, page)
    await check(page)
    await expect(button(page, 'Update & restart')).toHaveCount(0)
    await activateButton(button(page, 'Update'))
    const download = button(page, 'Download · 763.0 MB')
    const restart = button(page, 'Restart & update')
    const ready = button(page, 'Update ready')
    const warning = page.locator('[data-migration-warning]')
    await expect(warning).toContainText('Mac 0.3.6')
    await activateButton(download, 'renderer')
    await expect(panel(page).getByRole('alert')).toBeVisible()
    expect(await updateActions(app)).toEqual([])
    await activateButton(download)
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '320460000')
    await activateButton(button(page, 'Keep editing'))
    await activateButton(button(page, 'Update · 42%'))
    await activateButton(button(page, 'Cancel download'))
    await activateButton(download)
    await expect(page.getByRole('progressbar')).toBeVisible()
    await finishDownload(app)
    await expect(ready).toBeVisible()
    await expect(warning).toContainText('Mac 0.3.6')
    await expect(page.getByRole('region', { name: 'Ready to restart' })).toHaveCSS('width', '344px')
    expect(
      await page
        .locator('header')
        .first()
        .evaluate((h) => h.scrollWidth - h.clientWidth),
    ).toBe(0)
    await page.screenshot({ path: info.outputPath('managed-ready.png'), scale: 'css' })
    await activateButton(button(page, 'Later'))
    await expect(ready).toBeFocused()
    await activateButton(button(page, 'About Irodori'))
    await activateButton(button(page, 'Review update'))
    await activateButton(button(page, 'Discard download'))
    await activateButton(download)
    await expect(page.getByRole('progressbar')).toBeVisible()
    await finishDownload(app)
    await activateButton(restart, 'renderer')
    await expect(page.locator('#status-update').getByRole('alert')).toBeVisible()
    await warning.evaluate((el) => el.setAttribute('hidden', ''))
    await activateButton(restart)
    await warning.evaluate((el) => el.removeAttribute('hidden'))
    const before = ['download', 'cancel', 'download', 'discard', 'download']
    expect(await updateActions(app)).toEqual(before)
    // Fail the real coordinator's first save, then let Retry saving use
    // the real editor. It must not continue the aborted restart.
    await failNextSave(app, 'edits')
    await activateButton(restart)
    await expect(page.getByRole('region', { name: 'Restart paused' })).toBeVisible()
    await activateButton(button(page, 'Retry saving'))
    await expect(restart).toBeEnabled()
    expect(await updateActions(app)).toEqual([...before, 'restart'])
    expect(await links(app)).toEqual([])
    await expectQuit(() => activateButton(restart))
    expect(JSON.parse(await readFile(join(userDataDir, 'test-update-receipt'), 'utf8'))).toEqual([
      ...before,
      'restart',
      'restart',
    ])
  })
})

test.describe('failed activation receipt', () => {
  test.use({
    desktopUpdates: {
      launch: (index) => ({
        version: index ? '0.3.10' : '0.3.8',
        highlights: highlights(index ? '0.3.10' : '0.3.8'),
        config,
        signed: null,
        managed: index ? 'health-failure' : undefined,
      }),
    },
  })

  test('unconfirmed health keeps the editor open without advancing the successful launch', async ({
    irodori: { page, restart, userDataDir },
  }) => {
    await activateButton(button(page, 'About Irodori'))
    await expect(button(page, 'What’s new')).toBeEnabled()
    const next = await restart()
    await activateButton(button(next.page, 'About Irodori'))
    await expect(next.page.getByText(/Manual recovery is required/)).toBeVisible()
    await expect(button(next.page, 'Check for updates')).toBeDisabled()
    await expect(button(next.page, 'What’s new')).toBeDisabled()
    const again = await next.page.evaluate(() => window.irodori.startDesktopUpdates())
    expect(again.showNotes).toBe(false)
    expect(await updateActions(next.app)).toEqual(['health'])
    expect(
      JSON.parse(await readFile(join(userDataDir, 'desktop-updates.json'), 'utf8')).lastLaunch,
    ).toBe('0.3.8')
    await activateButton(button(next.page, 'Library'))
    await expect(button(next.page, 'Library')).toHaveAttribute('aria-current', 'page')
  })
})

test.describe('offline manual upgrade', () => {
  test.use({
    desktopUpdates: {
      launch(index) {
        const version = index ? '0.3.10' : '0.3.8'
        return { version, highlights: highlights(version), config: null, signed: null }
      },
    },
  })
  test('cumulative What’s new opens once on successful upgrade and reopens from About without a feed', async ({
    irodori: { app, page, restart },
  }) => {
    const notes = (page: Page) => page.getByRole('region', { name: /What’s new in/ })
    await activateButton(button(page, 'About Irodori'))
    await expect(button(page, 'What’s new')).toBeEnabled()
    await expect(notes(page)).toBeHidden()
    await switchAway(app, page)
    await expect(page.getByRole('region', { name: 'About Irodori' })).toBeHidden()
    const upgraded = (await restart()).page
    await expect(notes(upgraded)).toContainText('Color inside masks')
    await expect(notes(upgraded)).toContainText('More room for photos')
    await expect(notes(upgraded)).not.toContainText('Codex Console startup')
    await activateButton(button(upgraded, 'Done'))
    await expect(button(upgraded, 'About Irodori')).toBeFocused()
    const { app: reopened, page: again } = await restart()
    await activateButton(button(again, 'About Irodori'))
    await expect(button(again, 'Check for updates')).toBeDisabled()
    await expect(notes(again)).toBeHidden()
    await activateButton(button(again, 'What’s new'))
    await expect(notes(again)).toContainText('Color inside masks')
    await expect(notes(again)).toContainText('More room for photos')
    await again.getByLabel('Installed release highlights').focus()
    await switchAway(reopened, again)
    await expect(again.getByLabel('Installed release highlights')).toBeFocused()
    await again.keyboard.press('Escape')
    await expect(button(again, 'About Irodori')).toBeFocused()
    await expect(notes(again)).toBeHidden()
  })
})
