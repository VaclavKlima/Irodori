import { lstatSync, realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { DESKTOP_ID } from '../../../shared/desktop-identity.ts'

// Defined only at build time. Never select a different installation
// from a launch argument, a runtime environment variable or a profile file.
declare const __IRODORI_BREW_TRIAL__: boolean
export const brewTrial = typeof __IRODORI_BREW_TRIAL__ !== 'undefined' && __IRODORI_BREW_TRIAL__
export const trialId = `${DESKTOP_ID}.BrewTrial`
export const trialBaseVersion = '0.3.16'
export const trialVersions = ['0.251.1', '0.251.2', '0.251.3']
export const brewBundleId = brewTrial ? trialId : DESKTOP_ID

// Keep in sync with the independently installed native supervisor. Only
// the trial changes the home used for the app, profile and private runtime.
export function managedBrewPrefix(home: string) {
  return join(home, '.irodori-updates', 'homebrew')
}

export function brewLayout() {
  const { homedir, uid, username } = userInfo()
  if (!brewTrial) return { home: homedir, prefix: managedBrewPrefix(homedir) }
  const home = join(homedir, 'IrodoriTrial')
  const dir = lstatSync(home)
  if (
    process.platform !== 'darwin' ||
    process.arch !== 'arm64' ||
    uid <= 0 ||
    process.geteuid!() !== uid ||
    process.getgroups!().includes(80) ||
    lstatSync('/dev/console').uid !== uid ||
    homedir !== `/Users/${username}` ||
    !/^[a-zA-Z0-9_-]+$/.test(username) ||
    realpathSync(home) !== home ||
    !dir.isDirectory() ||
    dir.uid !== uid ||
    (dir.mode & 0o7777) !== 0o700
  )
    throw Error('A private trial requires the active Standard account and a fresh private root.')
  return { home, prefix: managedBrewPrefix(home) }
}
