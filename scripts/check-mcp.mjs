import { artifactDirectory } from './verification-runner.mjs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { launchTestElectron, assertTestWindowPolicy } from './electron-test-launch.mjs'
import { testUiMode } from './test-ui-mode.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const root = fileURLToPath(new URL('..', import.meta.url))
const output = pathToFileURL(
  join(process.env.IRODORI_VERIFICATION_DIR ?? (await artifactDirectory('mcp')), 'mcp') + '/',
)
let endpoint = 'http://127.0.0.1:9222'
const isolated = process.argv.includes('--isolated')
const hiddenWayland =
  isolated &&
  testUiMode() === 'background' &&
  process.platform === 'linux' &&
  Boolean(process.env.WAYLAND_DISPLAY)
let desktop
let child
let evidenceFile
let profile
let importDestination
const transcript = []
const visualEvidence = []

async function waitForIrodori() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const response = await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(1000) })
      if (response.ok) {
        const targets = await response.json()
        if (
          targets.some(
            (target) =>
              target.type === 'page' && target.title === 'Irodori — Personal photo editing',
          )
        )
          return
      }
    } catch {
      // The Electron window may still be starting.
    }
    await delay(250)
  }
  throw new Error('No Irodori window is available on port 9222. Start npm run dev:mcp first.')
}

function contentText(result) {
  return (result.content ?? [])
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n')
}

function controlRef(snapshot, name, role = 'button') {
  const line = snapshot.split('\n').find((line) => line.includes(`${role} "${name}"`))
  const ref = line?.match(/\[ref=([^\]]+)\]/)?.[1]
  if (!ref) throw new Error(`The accessibility snapshot did not include the ${name} ${role}.`)
  return ref
}

const client = new Client({ name: 'irodori-mcp-smoke', version: '0.1.0' })
let transport
try {
  if (isolated) {
    const probe = createServer()
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
    const port = probe.address().port
    await new Promise((resolve) => probe.close(resolve))
    endpoint = `http://127.0.0.1:${port}`
    profile = await mkdtemp(join(tmpdir(), 'irodori-mcp-'))
    importDestination = await mkdtemp(join(tmpdir(), 'irodori-mcp-photos-'))
    const env = { ...process.env }
    delete env.ELECTRON_RENDERER_URL
    delete env.ELECTRON_RUN_AS_NODE
    delete env.FORCE_COLOR
    const launched = await launchTestElectron({
      userDataDir: profile,
      artifacts: fileURLToPath(new URL('launch/', output)),
      args: [
        `--remote-debugging-port=${port}`,
        // Hidden Wayland surfaces have no native vsync after the first capture.
        ...(hiddenWayland ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
      ],
      env,
      offline: false,
    })
    ;({ app: desktop, child, evidenceFile } = launched)
    const actualProfile = await desktop.evaluate(({ app }) => app.getPath('userData'))
    if ((await realpath(actualProfile)) !== (await realpath(profile)))
      throw new Error('MCP profile isolation failed')
    // Keep exact gesture assertions independent of the workspace's release glide.
    const page = await desktop.firstWindow()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await setPhotoPicker(
      ['alpine-lake.jpg', 'mountain-ridge.jpg'].map((name) =>
        join(root, 'tests/fixtures/photos', name),
      ),
    )
  }
  await waitForIrodori()
  await mkdir(output, { recursive: true })
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      fileURLToPath(new URL('../node_modules/@playwright/mcp/cli.js', import.meta.url)),
      `--cdp-endpoint=${endpoint}`,
      '--caps=vision',
      `--output-dir=${fileURLToPath(output)}`,
    ],
    cwd: root,
    stderr: 'pipe',
  })
  transport.stderr?.on('data', (chunk) => process.stderr.write(chunk))
  await client.connect(transport)
  const { tools } = await client.listTools()
  for (const required of [
    'browser_snapshot',
    'browser_click',
    'browser_evaluate',
    'browser_take_screenshot',
  ]) {
    if (!tools.some((tool) => tool.name === required))
      throw new Error(`Missing MCP tool: ${required}`)
  }
  console.log(`Connected to Playwright MCP; discovered ${tools.length} tools.`)

  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args })
    const text = contentText(result)
    transcript.push({ tool: name, text })
    if (result.isError) throw new Error(`${name}: ${text}`)
    return { result, text }
  }

  async function screenshot(filename) {
    if (hiddenWayland && filename !== 'background-import.png') {
      // A hidden Wayland surface supplies one compositor capture. Save the
      // remaining accessibility trees while the same MCP session continues.
      const snapshot = filename.replace(/\.png$/, '.yml')
      await call('browser_snapshot', {
        filename: fileURLToPath(new URL(snapshot, output)),
      })
      visualEvidence.push(snapshot)
      return
    }
    const path = new URL(filename, output)
    const capture = await call('browser_take_screenshot', {
      type: 'png',
      filename: fileURLToPath(path),
    })
    const inline = capture.result.content?.find((item) => item.type === 'image')
    if (inline) await writeFile(path, Buffer.from(inline.data, 'base64'))
    visualEvidence.push(filename)
  }

  // The app owns one renderer window. Confirm its title before any UI action.
  const initial = await call('browser_snapshot')
  if (!initial.text.includes('Irodori')) throw new Error('The connected renderer is not Irodori.')
  async function setPhotoPicker(files) {
    await desktop.evaluate(
      ({ dialog }, { files, destination }) => {
        dialog.showOpenDialog = async (_window, options) => ({
          canceled: false,
          filePaths: options.title === 'Choose import destination' ? [destination] : files,
        })
      },
      { files, destination: importDestination },
    )
  }
  async function activate(name, target, key = 'Enter') {
    if (isolated && testUiMode() === 'background') {
      // Hidden Wayland windows do not continuously produce pointer actionability frames.
      await call('browser_evaluate', {
        element: name,
        target,
        function:
          '(element) => { if (element.disabled) throw new Error("Control is disabled"); element.focus() }',
      })
      await call('browser_press_key', { key })
      return
    }
    await call('browser_click', { element: name, target })
  }
  async function clickButton(name) {
    const snapshot = await call('browser_snapshot')
    await activate(name, controlRef(snapshot.text, name))
  }
  async function waitForText(text) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const snapshot = await call('browser_snapshot')
      if (snapshot.text.includes(text)) return snapshot
      await delay(250)
    }
    throw new Error(`MCP never observed: ${text}`)
  }
  async function openLensCorrections() {
    const groups = await waitForText('tab "Geometry"')
    await activate('Geometry', controlRef(groups.text, 'Geometry', 'tab'))
    const section = await waitForText('button "Lens corrections"')
    if (!section.text.includes('checkbox "Distortion"')) await clickButton('Lens corrections')
    return waitForText('checkbox "Distortion"')
  }
  if (isolated) {
    await clickButton('Import photos')
    await clickButton('Choose photos')
    await waitForText('Ready to import')
    await desktop.evaluate((_electron, root) => {
      const fs = process.getBuiltinModule('fs')
      const { Readable } = process.getBuiltinModule('stream')
      const { setTimeout: delay } = process.getBuiltinModule('timers/promises')
      const { resolve } = process.getBuiltinModule('path')
      const originals = new Set([
        resolve(root, 'tests/fixtures/photos/alpine-lake.jpg'),
        resolve(root, 'tests/fixtures/photos/mountain-ridge.jpg'),
      ])
      const original = fs.createReadStream
      fs.createReadStream = (path, options) => {
        if (!originals.has(String(path))) return original(path, options)
        const source = original(path, { ...options, highWaterMark: 4096 })
        return Readable.from(
          (async function* () {
            try {
              for await (const chunk of source) {
                await delay(40, undefined, { signal: options?.signal })
                yield chunk
              }
            } finally {
              source.destroy()
            }
          })(),
        )
      }
      process.getBuiltinModule('module').syncBuiltinESMExports()
      // Duplicate review later should scan at normal speed.
      globalThis.restoreCopyStream = () => {
        fs.createReadStream = original
        process.getBuiltinModule('module').syncBuiltinESMExports()
      }
    }, root)
    await clickButton('Choose destination')
    await clickButton('Import 2 photos')
    const running = await waitForText('progressbar "Importing photos"')
    if (running.text.includes('dialog "Import photos"'))
      throw new Error('Import review did not close.')
    await clickButton('Import photos')
    await waitForText('Cancel task')
    await screenshot('background-import.png')
    await waitForText('Import complete')
    await desktop.evaluate(() => {
      globalThis.restoreCopyStream()
      delete globalThis.restoreCopyStream
    })
    // The popover focuses its close button when opened and returns focus on Escape.
    await call('browser_press_key', { key: 'Escape' })
    await clickButton('Select alpine-lake.jpg')
    // A blocked foreground preview pauses background import. Install the
    // loading gate only after import, before switching to the other photograph.
    await desktop.evaluate(({ ipcMain }) => {
      const original = ipcMain._invokeHandlers.get('preview:request')
      const pending = new Promise((resolve) => {
        globalThis.releaseFullPreviewForMcp = resolve
      })
      ipcMain.removeHandler('preview:request')
      ipcMain.handle('preview:request', async (...args) => {
        await pending
        return original(...args)
      })
    })
    await clickButton('Select mountain-ridge.jpg')
    await waitForText('Loading full resolution…')
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        if (viewport.dataset.resolution !== 'loading' || viewport.querySelector('img'))
          throw new Error('Expected a neutral loader without a camera JPEG');
        return {resolution: viewport.dataset.resolution};
      }`,
    })
    await desktop.evaluate(() => {
      globalThis.releaseFullPreviewForMcp()
      delete globalThis.releaseFullPreviewForMcp
    })
    await waitForText('Full resolution')
    // Exercise zoom and a real pointer drag through MCP's coordinate tools.
    await call('browser_evaluate', {
      function: '() => document.querySelector(\'[data-testid="main-preview"]\').focus()',
    })
    await call('browser_press_key', { key: '1' })
    const center = await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        if (Number(viewport.dataset.scale) !== 1) throw new Error('Native zoom was not applied');
        const box = viewport.getBoundingClientRect();
        return {x: box.x + box.width / 2, y: box.y + box.height / 2};
      }`,
    })
    const point = JSON.parse(center.text.split('### Result\n')[1].split('\n###')[0])
    await call('browser_mouse_move_xy', point)
    await call('browser_mouse_down', {})
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        const target = document.elementFromPoint(${point.x}, ${point.y});
        if (viewport.dataset.dragging !== 'true') throw new Error('Drag did not start on ' + target?.outerHTML.slice(0, 120));
      }`,
    })
    await call('browser_mouse_move_xy', { x: point.x - 70, y: point.y - 40 })
    await call('browser_mouse_up', {})
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        if (Math.abs(Number(viewport.dataset.panX) + 70) > 1 || Math.abs(Number(viewport.dataset.panY) + 40) > 1)
          throw new Error('Pointer drag ended at ' + viewport.dataset.panX + ', ' + viewport.dataset.panY);
        return {scale: viewport.dataset.scale, x: viewport.dataset.panX, y: viewport.dataset.panY};
      }`,
    })
    await call('browser_mouse_wheel', { deltaX: 20, deltaY: 15 })
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        if (Number(viewport.dataset.scale) !== 1 || Math.abs(Number(viewport.dataset.panX) + 90) > 1 || Math.abs(Number(viewport.dataset.panY) + 55) > 1)
          throw new Error('Scroll did not pan without zooming');
        return {scale: viewport.dataset.scale, x: viewport.dataset.panX, y: viewport.dataset.panY};
      }`,
    })
    // Chromium exposes native touchpad pinches as Ctrl-wheel events.
    await call('browser_evaluate', {
      function: `async () => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        const box = viewport.getBoundingClientRect();
        viewport.dispatchEvent(new WheelEvent('wheel', {
          cancelable: true, ctrlKey: true, deltaY: -100,
          clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
        }));
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        return {scale: viewport.dataset.scale};
      }`,
    })
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        if (Math.abs(Number(viewport.dataset.scale) - Math.exp(1)) > 0.00001)
          throw new Error('Pinch zoom did not follow the gesture scale');
        return {scale: viewport.dataset.scale};
      }`,
    })
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        const image = document.querySelector('[data-testid="main-preview"]');
        const scale = Number(viewport.dataset.scale);
        if (viewport.dataset.resolution !== 'full' || !image.dataset.src.includes('/full/'))
          throw new Error('Full resolution was not displayed');
        if (scale <= 1 || Math.abs(image.getBoundingClientRect().width * devicePixelRatio - image.width) > 1 || Number(viewport.dataset.imageWidth) <= 0)
          throw new Error('Full-resolution zoom did not preserve native pixel dimensions');
        return {resolution: viewport.dataset.resolution, width: Number(viewport.dataset.imageWidth), height: Number(viewport.dataset.imageHeight), scale};
      }`,
    })
    await screenshot('preview-zoom.png')
    await call('browser_press_key', { key: '0' })
    await call('browser_evaluate', {
      function: `() => {
        const viewport = document.querySelector('[data-testid="preview-viewport"]');
        if (viewport.dataset.mode !== 'fit' || Number(viewport.dataset.panX) || Number(viewport.dataset.panY))
          throw new Error('Fit did not reset the preview');
        return {mode: viewport.dataset.mode};
      }`,
    })
    // Reopening the same files exercises duplicate detection through MCP too.
    await clickButton('Import photos')
    await clickButton('Choose photos')
    await waitForText('Ready to import')
    await clickButton('Choose destination')
    await clickButton('Import 2 photos')
    await waitForText('Import complete')
    await call('browser_evaluate', {
      function: `async () => {
        const tasks = await window.irodori.listTasks();
        const duplicateTask = tasks.find(task => task.outcomes?.duplicates === 2);
        if (!duplicateTask || duplicateTask.outcomes.imported !== 0 || (await window.irodori.listPhotos()).total !== 2)
          throw new Error('Deferred duplicate checks did not preserve the catalog');
        return duplicateTask.outcomes;
      }`,
    })
    await clickButton('Select mountain-ridge.jpg')
    await call('browser_press_key', { key: 'Home' })
    await call('browser_press_key', { key: 'Shift+End' })
    await waitForText('2 selected')
    await call('browser_press_key', { key: 'Backspace' })
    await waitForText('Remove 2 photos from Library?')
    await clickButton('Remove from Library')
    await waitForText('Open a folder to edit in place, or import photos to another folder.')
    const deleted = await call('browser_evaluate', {
      function: 'async () => ({total: (await window.irodori.listPhotos()).total})',
    })
    if (!/"total":\s*0/.test(deleted.text))
      throw new Error('The confirmed selection was not deleted.')
    // A real RAW exercises the independent lens controls through the same MCP connection.
    await Promise.all(
      ['alpine-lake.jpg', 'mountain-ridge.jpg'].map((name) =>
        access(join(importDestination, name)),
      ),
    )
    await setPhotoPicker([join(root, 'tests/fixtures/sony-zv1.ARW')])
    await clickButton('Import photos')
    await clickButton('Choose photos')
    await waitForText('Ready to import')
    await clickButton('Choose destination')
    await clickButton('Import 1 photos')
    await openLensCorrections()
    await call('browser_evaluate', {
      function: `async () => {
      for (let i=0;i<120;i++) {
        if(document.querySelector('[data-testid="preview-viewport"]')?.dataset.resolution === 'full') return true;
        await new Promise(r=>setTimeout(r,250));
      }
      throw new Error('Corrected RAW did not reach the canvas');
    }`,
    })
    const lensSnapshot = await call('browser_snapshot')
    const lensLine = lensSnapshot.text
      .split('\n')
      .find((line) => line.includes('checkbox "Distortion"'))
    const lensRef = lensLine?.match(/\[ref=([^\]]+)\]/)?.[1]
    if (!lensRef) throw new Error('MCP did not expose the distortion checkbox')
    await activate('Distortion correction', lensRef, 'Space')
    await call('browser_evaluate', {
      function: `async () => {
      const id = (await window.irodori.listPhotos()).photos[0].id;
      for(let i=0;i<120;i++) {
        const state=await window.irodori.getLensSettings(id);
        if(state.revision===1 && !state.settings.distortion && document.querySelector('[data-testid="preview-viewport"]')?.dataset.resolution==='full') return state;
        await new Promise(r=>setTimeout(r,250));
      }
      throw new Error('Lens toggle did not persist and render');
    }`,
    })
    // Reload the existing Electron document; MCP intentionally disallows file-URL navigation.
    await (await desktop.firstWindow()).reload({ waitUntil: 'domcontentloaded' })
    await openLensCorrections()
    await call('browser_evaluate', {
      function: `async () => {
      const id=(await window.irodori.listPhotos()).photos[0].id;
      const state=await window.irodori.getLensSettings(id);
      if(state.settings.distortion || state.revision!==1) throw new Error('Lens settings did not survive reload');
      return state;
    }`,
    })
    await screenshot('lens-corrections.png')
    await clickButton('Select sony-zv1.ARW')
    await call('browser_press_key', { key: 'Delete' })
    await waitForText('Remove photo from Library?')
    await clickButton('Remove from Library')
    await waitForText('Open a folder to edit in place, or import photos to another folder.')
    await access(join(importDestination, 'sony-zv1.ARW'))
  } else {
    const photoButton = initial.text.match(/button "(Select [^"]+)"/)
    if (photoButton) await clickButton(photoButton[1])
    else {
      await clickButton('Import photos')
      await clickButton('Cancel')
    }
  }
  const state = await call('browser_evaluate', {
    function: `() => ({ consoleOpen: document.querySelector('[data-testid="console-toggle"]').getAttribute('aria-expanded') })`,
  })
  if (
    !state.text.includes('"consoleOpen": "true"') &&
    !state.text.includes('"consoleOpen":"true"')
  ) {
    await clickButton('Console')
  }
  const final = await call('browser_snapshot')
  if (!/disconnected/i.test(final.text))
    throw new Error('The disconnected console was not visible.')
  await screenshot('workspace.png')
  await writeFile(
    new URL('protocol-check.json', output),
    JSON.stringify(transcript, null, 2) + '\n',
  )
  if (isolated)
    await writeFile(
      new URL('execution.json', output),
      JSON.stringify({ uiMode: testUiMode(), visualEvidence }) + '\n',
    )
  console.log(
    `Passed: MCP discovery, snapshot, ${isolated ? 'background import, progress details, full-resolution previews, persistent RAW lens controls, zoom, pointer drag, Fit reset, duplicate detection, multiple selection, confirmed removal with originals retained' : 'library interaction'}, console, and screenshot.`,
  )
  if (hiddenWayland) console.log(`Hidden Wayland evidence: ${visualEvidence.join(', ')}`)
  console.log(`Artifacts: ${fileURLToPath(output)}`)
} catch (error) {
  await mkdir(output, { recursive: true })
  await writeFile(
    new URL('protocol-check.json', output),
    JSON.stringify(transcript, null, 2) + '\n',
  )
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await client.close().catch(() => undefined)
  await transport?.close().catch(() => undefined)
  await desktop
    ?.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    .catch(() => undefined)
  await desktop?.close().catch(() => undefined)
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.kill('SIGKILL')
    await exited
  }
  if (importDestination) await rm(importDestination, { recursive: true, force: true })
  if (profile) {
    await rm(profile, { recursive: true, force: true })
    try {
      await access(profile)
      console.error('MCP temporary profile was not removed')
      process.exitCode = 1
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(error)
        process.exitCode = 1
      }
    }
  }
  if (evidenceFile) {
    await assertTestWindowPolicy(evidenceFile).catch((error) => {
      console.error(error.message)
      process.exitCode = 1
    })
  }
}
