import {
  BrowserWindow,
  Notification,
  type BrowserWindowConstructorOptions,
  type NotificationConstructorOptions,
} from 'electron'

// Only the isolated test entry installs this marker before importing application code.
// Environment variables alone never change normal application or development windows.
const backgroundTest =
  (globalThis as { __irodoriTestUiMode?: string }).__irodoriTestUiMode === 'background'

export function createAppWindow(options: BrowserWindowConstructorOptions): BrowserWindow {
  return new BrowserWindow(
    backgroundTest
      ? {
          ...options,
          show: false,
          focusable: false,
          paintWhenInitiallyHidden: true,
          webPreferences: { ...options.webPreferences, backgroundThrottling: false },
        }
      : options,
  )
}

export function showMainWindow(window: BrowserWindow): void {
  // Maximizing can itself show a hidden window.
  if (backgroundTest) return
  window.maximize()
  window.show()
}

export function notifyWhileAway(
  window: BrowserWindow,
  options: NotificationConstructorOptions,
): void {
  if (backgroundTest || window.isFocused() || !Notification.isSupported()) return
  new Notification(options).show()
}
