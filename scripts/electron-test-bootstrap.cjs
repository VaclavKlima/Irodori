/* eslint-disable @typescript-eslint/no-require-imports -- Electron loads this explicit startup guard as CommonJS. */
const { app, BrowserWindow, dialog } = require('electron')
const { writeFileSync, renameSync, realpathSync } = require('node:fs')
const { pathToFileURL } = require('node:url')

// Loaded explicitly by the generated test package, before either application entry.
// NODE_OPTIONS hooks are not reliable in Electron and can leave startup unguarded.
exports.install = ({ profile, evidenceFile, mode }) => {
  if (process.type !== 'browser' || !['background', 'foreground'].includes(mode))
    throw new Error('Invalid isolated Electron test entry.')
  if (realpathSync(app.getPath('userData')) !== realpathSync(profile))
    throw new Error('Electron test profile isolation failed before application startup.')
  Object.defineProperty(globalThis, '__irodoriTestUiMode', { value: mode })
  const evidence = { mode, pid: process.pid, profile, windows: [], violations: [] }
  const save = () => {
    writeFileSync(`${evidenceFile}.tmp`, JSON.stringify(evidence, null, 2) + '\n')
    renameSync(`${evidenceFile}.tmp`, evidenceFile)
  }
  const reject = (action) => {
    evidence.violations.push(action)
    save()
    throw new Error(`Background Electron test blocked ${action}. Use an explicit foreground test.`)
  }
  if (mode === 'background') {
    if (process.platform === 'darwin') app.setActivationPolicy('accessory')
    for (const method of [
      'show',
      'showInactive',
      'focus',
      'restore',
      'moveTop',
      'maximize',
      'setFullScreen',
    ])
      BrowserWindow.prototype[method] = function () {
        return reject(`BrowserWindow.${method}`)
      }
    const capture = BrowserWindow.prototype.capturePage
    BrowserWindow.prototype.capturePage = function (rect, options = {}) {
      return capture.call(this, rect, { ...options, stayHidden: true })
    }
    app.focus = () => reject('app.focus')
    for (const method of [
      'showOpenDialog',
      'showOpenDialogSync',
      'showSaveDialog',
      'showSaveDialogSync',
      'showMessageBox',
      'showMessageBoxSync',
      'showErrorBox',
    ])
      dialog[method] = () => reject(`unmocked dialog.${method}`)
  }
  app.on('browser-window-created', (_event, window) => {
    const row = { id: window.id, showEvents: 0, focusEvents: 0, closed: false }
    evidence.windows.push(row)
    const check = (action) => {
      if (mode !== 'background') return
      evidence.violations.push(action)
      save()
      // A native event is a guard failure even if application code catches an error.
      app.exit(86)
    }
    if (mode === 'background') {
      if (process.platform === 'darwin' || process.platform === 'win32') window.setFocusable(false)
      window.webContents.setBackgroundThrottling(false)
    }
    window.on('show', () => {
      row.showEvents++
      check('native show')
      save()
    })
    window.on('focus', () => {
      row.focusEvents++
      check('native focus')
      save()
    })
    window.on('closed', () => {
      row.closed = true
      save()
    })
    save()
  })
  const timer =
    mode === 'background' &&
    setInterval(() => {
      if (
        BrowserWindow.getAllWindows().some((window) => window.isVisible() || window.isFocused())
      ) {
        evidence.violations.push('native window visible or focused')
        save()
        app.exit(86)
      }
    }, 100)
  if (timer) timer.unref()
  app.on('will-quit', () => {
    if (timer) clearInterval(timer)
    save()
  })
  save()
}

exports.start = async ({ entry, desktopUpdates, ...policy }) => {
  exports.install(policy)
  // Only an explicit fixture in the generated test package. Never make a real
  // network request or open a browser, even when exercising a valid signature.
  if (desktopUpdates) {
    const fixture = {
      config: desktopUpdates.config,
      signed: desktopUpdates.signed,
      requests: 0,
      links: [],
      request: async () => {
        fixture.requests++
        if (!fixture.signed) throw new Error('Offline test')
        return new Response(Buffer.from(fixture.signed, 'base64'))
      },
      // The release rehearsal measures the real host, unlike cross-platform UI fixtures.
      ...(desktopUpdates.hostRuntime
        ? {}
        : {
            runtime: async () => ({ platform: 'darwin', arch: 'arm64', productVersion: '27.2.1' }),
          }),
      openExternal: async (url) => {
        fixture.links.push(url)
      },
    }
    if (desktopUpdates.managed) {
      // Only for the hidden editor tests: no executable, filesystem
      // replacement or native launcher. Main still owns the actual shutdown.
      fixture.actions = []
      fixture.installer = {
        healthy:
          desktopUpdates.managed !== true
            ? async () => {
                fixture.actions.push('health')
                if (desktopUpdates.managed === 'health-failure') throw Error('Receipt lost.')
              }
            : undefined,
        async inspect(build) {
          return {
            ready: false,
            issuedAt: Date.now(),
            expiresAt: Date.now() + 60_000,
            async download(signal, progress) {
              fixture.actions.push('download')
              progress(Math.floor(build.size * 0.42))
              await new Promise((resolve) => {
                fixture.finishDownload = resolve
                signal.addEventListener('abort', resolve, { once: true })
              })
              if (signal.aborted) {
                fixture.actions.push('cancel')
                return false
              }
              progress(build.size)
              return true
            },
            async discard() {
              fixture.actions.push('discard')
            },
            async restart(idle, shutdown) {
              if (!idle()) throw Error('Editor busy.')
              fixture.actions.push('restart')
              return shutdown(async () => {
                writeFileSync(
                  `${policy.profile}/test-update-receipt`,
                  JSON.stringify(fixture.actions),
                )
              })
            },
          }
        },
      }
    }
    Object.defineProperty(globalThis, '__irodoriTestUpdates', { value: fixture })
  }
  await import(pathToFileURL(entry).href)
}
