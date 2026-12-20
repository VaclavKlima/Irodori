import { app, shell } from 'electron'
import type { UpdateView } from '../shared/desktop-updates'
import type { DesktopUpdateConfig } from './desktop-update-source'
import { DesktopUpdates, type DesktopUpdateOptions } from './desktop-updates'

declare const __IRODORI_DESKTOP_UPDATE_CONFIG__: DesktopUpdateConfig | null

export function appUpdates(changed: (view: UpdateView) => void) {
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
    openExternal: (url) => shell.openExternal(url),
    ...fixture,
    changed,
  })
}
