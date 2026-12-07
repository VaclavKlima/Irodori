import type { ElectronApplication } from '@playwright/test'
import { needsWaylandDisplayRefresh } from '../src/main/wayland-display'

/** Read the launched Electron process, not the Node test runner's version or display. */
export async function expectsWaylandDisplayRefresh(app: ElectronApplication) {
  const runtime = await app.evaluate(({ app }) => ({
    platform: process.platform,
    electron: process.versions.electron,
    waylandDisplay: process.env.WAYLAND_DISPLAY,
    ozonePlatform: app.commandLine.getSwitchValue('ozone-platform'),
    sessionType: process.env.XDG_SESSION_TYPE,
  }))
  return needsWaylandDisplayRefresh(runtime)
}
