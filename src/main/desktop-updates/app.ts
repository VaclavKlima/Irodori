import { app, dialog, MenuItem, shell, type BrowserWindow, type Menu } from 'electron'
import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '../../shared/app-identity'
import type { UpdateView } from '../../shared/desktop-updates'
import { manualBrewCandidate, runningBrewCopy } from './homebrew/enrollment'
import {
  admitBrewEditor,
  DetachedBrewOwner,
  supervisorRoot,
  verifySupervisor,
  type SupervisorPins,
} from './homebrew/channel'
import { BrewInstaller } from './homebrew/installer'
import { brewLayout, brewTrial } from './homebrew/layout'
import { brewApp, brewAppDirectory } from './homebrew/proof'
import { trialRequest } from './homebrew/trial'
import { verifySetupDownload } from './setup/verify'
import type { SetupTrust } from './setup/proof'
import type { DesktopUpdateConfig } from './discovery/source'
import { DesktopUpdates, type DesktopUpdateOptions } from './coordinator'

declare const __IRODORI_DESKTOP_UPDATE_CONFIG__: DesktopUpdateConfig | null
declare const __IRODORI_HOMEBREW_PUBLIC_KEY__: string | null
declare const __IRODORI_PRIVATE_BREW_SUPERVISOR__: SupervisorPins | null
declare const __IRODORI_PRIVATE_SETUP_BRIDGE__: SetupTrust | null

// Do this before configureAppIdentity creates a profile or Chromium takes
// the single-instance lock. A misplaced trial must not open the normal app.
export function configureBrewTrial() {
  if (!brewTrial) return
  const { home } = brewLayout()
  const data = join(home, 'Library/Application Support')
  const profile = join(data, APP_NAME)
  const dir = lstatSync(profile)
  if (
    !__IRODORI_PRIVATE_BREW_SUPERVISOR__ ||
    !app.isPackaged ||
    app.commandLine.hasSwitch('user-data-dir') ||
    process.execPath !==
      join(home, 'Applications', brewAppDirectory, brewApp, 'Contents/MacOS', APP_NAME) ||
    realpathSync(process.execPath) !== process.execPath ||
    realpathSync(profile) !== profile ||
    !dir.isDirectory() ||
    dir.uid !== process.getuid!() ||
    (dir.mode & 0o777) !== 0o700
  )
    throw Error('Start only the installed private trial editor.')
  app.setPath('appData', data)
}

function localRequest() {
  return brewTrial ? trialRequest(brewLayout().home, app.getVersion()) : undefined
}

function appEnrollment(key: string) {
  try {
    return runningBrewCopy(app, key)
  } catch {
    return null // Unknown account, runtime or path: don't interfere with ordinary startup.
  }
}

export async function addSetupVerification(
  menu: Menu,
  service: DesktopUpdates,
  available: () => BrowserWindow | null,
  pick: (options: Electron.OpenDialogOptions) => Promise<string[]>,
) {
  const trust = __IRODORI_PRIVATE_SETUP_BRIDGE__
  const submenu = menu.items[0]?.submenu
  if (
    !trust ||
    !submenu ||
    !app.isPackaged ||
    process.platform !== 'darwin' ||
    process.arch !== 'arm64' ||
    process.getuid!() <= 0 ||
    process.getuid!() !== process.geteuid!() ||
    app.commandLine.hasSwitch('user-data-dir') ||
    app.getPath('exe') !== process.execPath ||
    app.getPath('userData') !== app.getPath('sessionData') ||
    service.managed
  )
    return
  const manual = async () => {
    const { home } = brewLayout()
    return (
      app.getAppPath() === join(home, 'Applications', brewApp, 'Contents/Resources/app') &&
      manualBrewCandidate(home, process.execPath, app.getPath('userData'))
    )
  }
  if (!(await manual().catch(() => false))) return
  const item = new MenuItem({
    id: 'verify-irodori-setup',
    label: 'Verify Irodori Setup…',
    async click() {
      const window = available()
      if (!item.enabled || !window) return
      item.enabled = false
      const contents = window.webContents
      const frame = contents.mainFrame
      const cancel = new AbortController()
      const abort = () => cancel.abort()
      const current = () =>
        !cancel.signal.aborted && available() === window && contents.mainFrame === frame
      app.once('before-quit', abort)
      contents.once('destroyed', abort)
      try {
        const [path] = await pick({
          title: 'Verify Irodori Setup',
          message: 'Choose the original Setup ZIP. Keep its .zip.signed file in the same folder.',
          buttonLabel: 'Verify',
          filters: [{ name: 'Irodori Setup', extensions: ['zip'] }],
          properties: ['openFile', 'noResolveAliases'],
        })
        if (!path || !current()) return
        const result = await verifySetupDownload(
          path,
          trust,
          app.getVersion(),
          process.getSystemVersion(),
          AbortSignal.any([cancel.signal, AbortSignal.timeout(120_000)]),
        )
        if (!current()) return
        if (!(await manual())) throw Error('Installation changed.')
        const check = await service.acceptSetup(result)
        const recheck = async () => {
          if (!(await manual())) throw Error('Installation changed.')
          await check()
          return current()
        }
        if (!(await recheck())) return
        const { response } = await dialog.showMessageBox(window, {
          type: 'info',
          message: `Irodori Setup ${result.version} verified`,
          detail: [
            'Nothing was installed. Back up shared photo folders and quit Irodori before opening the ZIP shown in Finder. If it changes, verify it again.',
            ...result.changes.flatMap(({ migrationWarning }) =>
              migrationWarning ? [migrationWarning] : [],
            ),
          ].join('\n\n'),
          buttons: ['Show in Finder', 'Done'],
          defaultId: 1,
          cancelId: 1,
        })
        if (response === 0 && (await recheck())) shell.showItemInFolder(path)
      } catch {
        if (current())
          await dialog.showMessageBox(window, {
            type: 'warning',
            message: 'Could not verify Irodori Setup.',
            detail:
              'Do not open this ZIP. Check that you have the latest Setup for this Mac and its matching .zip.signed file in the same folder.',
          })
      } finally {
        app.removeListener('before-quit', abort)
        contents.removeListener('destroyed', abort)
        item.enabled = true
      }
    },
  })
  submenu.insert(1, item)
}

// Only an explicit native menu command can start registration. No renderer
// channel, startup scan, automatic check or launch argument can request it.
export function addBrewEnrollment(
  menu: Menu,
  service: DesktopUpdates,
  available: () => BrowserWindow | null,
) {
  if (!__IRODORI_HOMEBREW_PUBLIC_KEY__) return
  const enrollment = appEnrollment(__IRODORI_HOMEBREW_PUBLIC_KEY__)
  const submenu = menu.items[0]?.submenu
  if (!enrollment || !submenu) return
  const item = new MenuItem({
    id: 'homebrew-enrollment',
    label: 'Homebrew registration…',
    async click() {
      const window = available()
      if (!item.enabled || !window) return
      item.enabled = false
      const frame = window.webContents.mainFrame
      const current = () => window === available() && window.webContents.mainFrame === frame
      try {
        const confirm = async (registered: boolean) => {
          const { response } = await dialog.showMessageBox(window, {
            type: 'question',
            message: registered
              ? 'Forget this Homebrew registration?'
              : 'Register this Homebrew copy of Irodori?',
            detail: `Irodori ${app.getVersion()} · ~/${brewTrial ? 'IrodoriTrial/' : ''}Applications/${brewAppDirectory}/${brewApp}\n\n${
              registered
                ? 'This removes only the local registration. Homebrew still owns the app.'
                : 'Remember this installation on this Mac. This does not authorize downloads, updates or restarts.'
            }`,
            buttons: [registered ? 'Forget registration' : 'Register this copy', 'Cancel'],
            defaultId: 1,
            cancelId: 1,
            noLink: true,
          })
          return response === 0
        }
        const reviewed = await service.reviewRegistration(() => enrollment.review(confirm, current))
        if (!reviewed && current())
          await dialog.showMessageBox(window, {
            type: 'info',
            message: 'An update check or download is pending.',
            detail: 'Wait for the check to finish or review the pending download first.',
          })
      } catch {
        if (current())
          await dialog.showMessageBox(window, {
            type: 'warning',
            message: 'Could not confirm this Homebrew installation.',
            detail: 'Check the app and its Homebrew receipt. No update was started.',
          })
      } finally {
        item.enabled = true
      }
    },
  })
  submenu.insert(1, item)
}

// Run before opening any settings or catalog. On a private build, missing
// evidence must never fall through to an unguarded normal launch.
export async function admitManagedUpdate() {
  if (!__IRODORI_PRIVATE_BREW_SUPERVISOR__) return
  if (
    !brewTrial &&
    app.isPackaged &&
    !app.commandLine.hasSwitch('user-data-dir') &&
    app.getPath('exe') === process.execPath &&
    app.getPath('userData') === app.getPath('sessionData') &&
    (await manualBrewCandidate(brewLayout().home, process.execPath, app.getPath('userData')))
  )
    return
  const enrollment =
    __IRODORI_HOMEBREW_PUBLIC_KEY__ && appEnrollment(__IRODORI_HOMEBREW_PUBLIC_KEY__)
  if (!enrollment) throw Error('The private managed editor cannot open this profile.')
  const root = supervisorRoot(app.getPath('userData'))
  const pins = __IRODORI_PRIVATE_BREW_SUPERVISOR__
  const verify = () => verifySupervisor(root, pins)
  await verify()
  const healthy = await admitBrewEditor(root, app.getVersion())
  return new BrewInstaller(
    enrollment,
    new DetachedBrewOwner(root, verify),
    pins,
    localRequest(),
    healthy,
  )
}

export function appUpdates(changed: (view: UpdateView) => void, installer?: BrewInstaller) {
  const test = globalThis as {
    __irodoriTestUiMode?: string
    __irodoriTestUpdates?: Pick<
      DesktopUpdateOptions,
      'config' | 'runtime' | 'request' | 'openExternal' | 'installer'
    >
  }
  // Only the isolated, unpackaged test entry can inject a transport. A normal
  // dev launch is inert; even packaged test profiles must not contact a real feed.
  const isolated = app.commandLine.hasSwitch('user-data-dir')
  const fixture =
    isolated && !app.isPackaged && test.__irodoriTestUiMode ? test.__irodoriTestUpdates : null
  return new DesktopUpdates({
    version: app.getVersion(),
    appPath: app.isPackaged || fixture ? app.getAppPath() : null,
    profile: app.getPath('userData'),
    config: app.isPackaged && !isolated ? __IRODORI_DESKTOP_UPDATE_CONFIG__ : null,
    request: localRequest(),
    openExternal: (url) =>
      brewTrial
        ? Promise.reject(Error('No public release for a private trial.'))
        : shell.openExternal(url),
    installer,
    ...fixture,
    changed,
  })
}
