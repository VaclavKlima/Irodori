import type { BrowserWindow, Event, Input, MouseInputEvent, WebContents } from 'electron'

type DisplayRefreshContents = WebContents & {
  setEmbedder?: (embedder: WebContents) => void
}

export function refreshWaylandDisplay(window: BrowserWindow): void {
  if (window.isDestroyed() || !window.isVisible() || window.isMinimized()) return
  const contents = window.webContents as DisplayRefreshContents
  if (
    contents.isDestroyed() ||
    contents.isLoadingMainFrame() ||
    typeof contents.setEmbedder !== 'function'
  )
    return

  const wasFocused = window.isFocused() && contents.isFocused()
  contents.setEmbedder(contents)
  // WasHidden/WasShown can clear native view focus while leaving the window active.
  // Restore only that view's previous focus, preserving the focused DOM control.
  if (
    wasFocused &&
    !window.isDestroyed() &&
    !contents.isDestroyed() &&
    window.isFocused() &&
    !contents.isFocused()
  )
    contents.focus()
}

export class WaylandDisplayRefresh {
  private contents: WebContents
  private buttons = new Set<NonNullable<MouseInputEvent['button']>>()
  private control = false
  private pointerControl = false
  private generation = 0
  private probing = false
  private disposed = false

  constructor(private window: BrowserWindow) {
    this.contents = window.webContents
    // Observe presses before the renderer can request pointer lock. WasHidden
    // releases that lock even when native focus is immediately restored.
    this.contents.on('before-mouse-event', this.mouse)
    // WasHidden also clears the renderer's physical-Control evidence, making
    // mouse-wheel zoom switch to touchpad sensitivity while the key stays down.
    this.contents.on('before-input-event', this.keyboard)
    this.contents.on('blur', this.blur)
    this.contents.on('did-start-navigation', this.navigation)
    this.contents.on('render-process-gone', this.reset)
    window.on('blur', this.reset)
    window.on('hide', this.reset)
    window.on('minimize', this.reset)
  }

  private mouse = (_event: Event, mouse: MouseInputEvent) => {
    this.generation++
    // Recover a modifier already held when entering this view. Wheel events can
    // encode touchpad pinch, so they cannot establish physical Control.
    if (mouse.type !== 'mouseWheel' && mouse.modifiers)
      this.pointerControl = mouse.modifiers.some(
        (modifier) => modifier === 'control' || modifier === 'ctrl',
      )
    if (!mouse.button) return
    if (mouse.type === 'mouseDown') this.buttons.add(mouse.button)
    if (mouse.type === 'mouseUp') this.buttons.delete(mouse.button)
  }

  private keyboard = (_event: Event, input: Input) => {
    this.generation++
    this.control = input.control
    this.pointerControl = false
  }

  private reset = () => {
    this.generation++
    this.buttons.clear()
    this.control = false
    this.pointerControl = false
  }

  private blur = () => {
    this.generation++
    // View blur alone does not establish that the owner was deactivated.
    // Keep held presses and Control until release or actual window focus loss.
    if (this.window.isDestroyed() || !this.window.isFocused()) this.reset()
  }

  private navigation = (_event: Event, _url: string, inPlace: boolean, isMainFrame: boolean) => {
    if (isMainFrame) {
      this.generation++
      if (!inPlace) this.reset()
    }
  }

  private idle() {
    return !this.disposed && !this.buttons.size && !this.control && !this.pointerControl
  }

  async refresh(): Promise<void> {
    if (
      !this.idle() ||
      this.probing ||
      this.window.isDestroyed() ||
      !this.window.isVisible() ||
      this.window.isMinimized() ||
      this.contents.isDestroyed() ||
      this.contents.isLoadingMainFrame()
    )
      return
    const generation = this.generation
    this.probing = true
    try {
      // Native pickers survive after their opener's mouse/key release. Query actual
      // picker visibility rather than blocking monitor updates while a closed select retains focus.
      const pickerOpen: unknown = await this.contents.executeJavaScript(
        'Boolean(document.querySelector("select:open, input:open"))',
      )
      if (generation !== this.generation || !this.idle()) return
      if (typeof pickerOpen !== 'boolean') throw new Error('Invalid native picker visibility.')
      if (pickerOpen) return
      // The synchronous helper rechecks window/content lifecycle after the probe.
      refreshWaylandDisplay(this.window)
    } catch (error) {
      // Navigation or disposal can reject an obsolete probe. Its replacement owner
      // will probe again; an actual current-owner failure retains the stop-and-report policy.
      if (generation === this.generation && !this.disposed) throw error
    } finally {
      this.probing = false
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.reset()
    this.contents.off('before-mouse-event', this.mouse)
    this.contents.off('before-input-event', this.keyboard)
    this.contents.off('blur', this.blur)
    this.contents.off('did-start-navigation', this.navigation)
    this.contents.off('render-process-gone', this.reset)
    this.window.off('blur', this.reset)
    this.window.off('hide', this.reset)
    this.window.off('minimize', this.reset)
  }
}

/** Exact runtimes whose renderer can retain the previous wl_surface output's ScreenInfos. */
export function needsWaylandDisplayRefresh(runtime: {
  platform: string
  electron: string
  waylandDisplay: string | undefined
  ozonePlatform: string
  sessionType: string | undefined
}): boolean {
  const backend =
    !runtime.ozonePlatform || runtime.ozonePlatform === 'auto'
      ? runtime.sessionType
      : runtime.ozonePlatform
  return (
    runtime.platform === 'linux' &&
    !!runtime.waylandDisplay &&
    backend === 'wayland' &&
    (runtime.electron === '44.3.0' || runtime.electron === '44.12.1')
  )
}

export function installWaylandDisplayRefresh(window: BrowserWindow, ozonePlatform: string): void {
  if (
    !needsWaylandDisplayRefresh({
      platform: process.platform,
      electron: process.versions.electron,
      waylandDisplay: process.env.WAYLAND_DISPLAY,
      ozonePlatform,
      sessionType: process.env.XDG_SESSION_TYPE,
    })
  )
    return

  // With the same contents as embedder it retains the existing owner window and
  // calls WasHidden/WasShown. Chromium then queries this mapped view's entered
  // Wayland output; the renderer still reads the real currentScreen and its headroom.
  // Recheck this workaround when upgrading Electron; see docs/hdr-processing.md.
  const contents = window.webContents as DisplayRefreshContents
  if (typeof contents.setEmbedder !== 'function') return
  const display = new WaylandDisplayRefresh(window)
  const dispose = () => {
    clearInterval(timer)
    display.dispose()
  }
  const refresh = () => {
    void display.refresh().catch((error) => {
      dispose()
      console.warn('Could not refresh the Wayland display:', error)
    })
  }
  // Wayland does not supply global window coordinates or reliable move events.
  // Refresh native metadata while mapped; Blink emits events only when it changes.
  const timer = setInterval(refresh, 1000)
  timer.unref()
  window.once('closed', dispose)
}
