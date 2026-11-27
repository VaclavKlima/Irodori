import { readFile } from 'node:fs/promises'
import type { ElectronApplication, Page } from '@playwright/test'
import sharp from 'sharp'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { expect, test } from './electron.fixture'
import { foregroundTest } from './foreground'
import { importPhotos } from './import.helpers'
import { observeNativeCpuReplies } from './retired-presentation.helpers'
import { captureWindow } from './window-capture.helpers'

const source = 'tests/fixtures/photos/alpine-lake.jpg'

interface RasterHandoff {
  releaseWorking(): void
  releaseShader(): void
}

async function expectCompositedPhoto(app: ElectronApplication, page: Page, path: string) {
  const canvas = page.getByTestId('main-preview')
  await expect(canvas).toHaveAttribute('data-backend', 'webgl2')
  await expect(canvas).toHaveAttribute('data-editing', 'ready')
  await expect(canvas).toBeVisible()
  const reference = await canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!
    const rect = el.getBoundingClientRect()
    const samples = [0.3, 0.4, 0.5, 0.6, 0.7].map((u) => {
      const x = Math.floor(gl.drawingBufferWidth * u)
      const y = Math.floor(gl.drawingBufferHeight / 2)
      const pixels = new Uint8Array(5 * 5 * 4)
      gl.readPixels(x - 2, gl.drawingBufferHeight - y - 3, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const rgb = [0, 0, 0]
      for (let i = 0; i < pixels.length; i += 4)
        for (let c = 0; c < 3; c++) rgb[c] += pixels[i + c] / 25
      return {
        x: rect.left + ((x + 0.5) * rect.width) / gl.drawingBufferWidth,
        y: rect.top + ((y + 0.5) * rect.height) / gl.drawingBufferHeight,
        rgb,
      }
    })
    return { samples, width: innerWidth, height: innerHeight }
  })
  expect(Math.max(...reference.samples.flatMap((sample) => sample.rgb))).toBeGreaterThan(80)
  // An entirely transparent compositor layer can still have a correct WebGL framebuffer.
  await expect
    .poll(
      async () => {
        await captureWindow(app, page, path)
        const { data, info } = await sharp(path)
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
        return Math.max(
          ...reference.samples.flatMap((sample) => {
            const x = Math.floor((sample.x * info.width) / reference.width)
            const y = Math.floor((sample.y * info.height) / reference.height)
            const shown = [0, 0, 0]
            for (let dy = -2; dy <= 2; dy++)
              for (let dx = -2; dx <= 2; dx++)
                for (let c = 0; c < 3; c++)
                  shown[c] += data[((y + dy) * info.width + x + dx) * info.channels + c] / 25
            return shown.map((value, c) => Math.abs(value - sample.rgb[c]))
          }),
        )
      },
      { message: 'The native window must show the submitted photograph at the same positions.' },
    )
    .toBeLessThanOrEqual(10)
}

test(
  'selected SDR photos remain visible in the composited window at Fit and 100%',
  foregroundTest(
    'The final native compositor handoff must be observed on a visible Editor window.',
  ),
  async ({ irodori: { app, page } }, info) => {
    await importPhotos(
      app,
      page,
      [source, 'tests/fixtures/photos/mountain-ridge.jpg'],
      false,
      'keyboard',
    )
    for (const [index, filename] of [
      'alpine-lake.jpg',
      'mountain-ridge.jpg',
      'alpine-lake.jpg',
    ].entries()) {
      await page.getByRole('button', { name: 'Select ' + filename, exact: true }).press('Enter')
      await expect(page.getByTestId('main-preview')).toHaveAttribute('aria-label', filename)
      await expect(page.getByTestId('preview-viewport')).toHaveAttribute('data-mode', 'fit')
      await expectCompositedPhoto(app, page, info.outputPath('fit-' + index + '.png'))
    }
    const canvas = page.getByTestId('main-preview')
    const selectedCanvas = await canvas.elementHandle()
    await canvas.click()
    await page.getByRole('button', { name: 'Select alpine-lake.jpg', exact: true }).click()
    expect(
      await selectedCanvas!.evaluate(
        (el) => el === document.querySelector('[data-testid="main-preview"]'),
      ),
    ).toBe(true)
    const renderer = await canvas.evaluate((el: HTMLCanvasElement) => {
      const gl = el.getContext('webgl2')!
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      return String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
    })
    info.annotations.push({ type: 'gpu-adapter', description: renderer })
    await canvas.press('1')
    await expect(canvas).toHaveAttribute('data-presented-view', /"scale":1,/)
    await expectCompositedPhoto(app, page, info.outputPath('native.png'))
  },
)

test(
  'the painted bitmap stays in the window while the editable photo prepares its first draw',
  foregroundTest(
    'Wayland needs a mapped Editor to sample the composited photo during the handoff.',
  ),
  async ({ irodori: { app, page } }, info) => {
    await importPhotos(app, page, [source], true, 'keyboard')
    await page.evaluate(async () => {
      const { id } = (await window.irodori.listPhotos()).photos[0]
      const edits = await window.irodori.getEdits(id)
      await window.irodori.updateEdits(
        id,
        { colorMixer: { ranges: { blue: { hue: -30 } } } },
        edits.revision,
      )
    })
    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toHaveAttribute('data-color-program', 'ready')
    // Separate the bitmap, the editable source upload and the first real shader draw.
    await page.addInitScript(() => {
      let releaseWorking!: () => void
      const working = new Promise<void>((resolve) => {
        releaseWorking = resolve
      })
      let holdShader = true
      Object.assign(window, {
        releaseWorking,
        releaseShader() {
          holdShader = false
        },
      } satisfies RasterHandoff)
      const fetch = window.fetch.bind(window)
      window.fetch = async (...args) => {
        if (String(args[0]).includes('/linear/')) await working
        return fetch(...args)
      }
      const prototype = WebGL2RenderingContext.prototype
      const extension = prototype.getExtension
      const parameter = prototype.getProgramParameter
      const completion = 0x91b1
      prototype.getExtension = function (name: string) {
        const result = extension.call(this, name)
        return name === 'KHR_parallel_shader_compile'
          ? (result ?? { COMPLETION_STATUS_KHR: completion })
          : result
      }
      prototype.getProgramParameter = function (program, name) {
        if (
          name === completion &&
          this.canvas instanceof HTMLCanvasElement &&
          this.canvas.dataset.testid === 'main-preview'
        ) {
          if (holdShader) return false
          if (!extension.call(this, 'KHR_parallel_shader_compile')) return true
        }
        return parameter.call(this, program, name)
      }
    })
    await page.reload()
    try {
      await expect(canvas).toHaveAttribute('data-backend', 'canvas2d')
      await expect(canvas).toHaveAttribute('data-presentation-serial', /[1-9]/)
      const preview = page.getByTestId('preview-viewport')
      const bounds = (await preview.boundingBox())!
      const rect = {
        x: Math.round(bounds.x + bounds.width / 2) - 16,
        y: Math.round(bounds.y + bounds.height / 2) - 16,
        width: 32,
        height: 32,
      }
      const nativeWindow = await app.browserWindow(page)
      const patch = () =>
        nativeWindow.evaluate(
          async (w, rect) =>
            (await w.capturePage(rect, { stayHidden: true, stayAwake: true }))
              .toBitmap()
              .toString('hex'),
          rect,
        )
      let bitmap = ''
      await expect
        .poll(async () => {
          bitmap = await patch()
          return new Set(bitmap.match(/.{8}/g)).size
        })
        .toBeGreaterThan(12)
      await page.evaluate(() => (window as unknown as RasterHandoff).releaseWorking())
      await expect(canvas).toHaveAttribute('data-color-program', 'pending')
      await expect(canvas).not.toHaveAttribute('data-presentation-serial', /[1-9]/)
      const handoff = page.getByTestId('bitmap-handoff')
      await expect(handoff).toBeVisible()
      expect(await patch()).toBe(bitmap)
      await expect(page.getByText('Loading preview…', { exact: true })).toBeHidden()
      await page.evaluate(() => (window as unknown as RasterHandoff).releaseShader())
      await expect(canvas).toHaveAttribute('data-color-program', 'ready')
      await expectCompositedPhoto(app, page, info.outputPath('edited.png'))
      await expect(handoff).toHaveCount(0)
    } finally {
      await page.evaluate(() => {
        const gates = window as unknown as RasterHandoff
        gates.releaseWorking()
        gates.releaseShader()
      })
    }
  },
)

test(
  'raster GPU loss flushes one draft, drains before retry and preserves source, view, Undo/Redo and restart',
  foregroundTest(
    'Live GPU publication after the native minimum-size resize requires foreground animation frames on Wayland.',
  ),
  async ({ irodori }, info) => {
    test.setTimeout(60000)
    const original = await readFile(source)
    let { page } = irodori
    await minimumAdjustmentWindow(irodori.app, page)
    await importPhotos(irodori.app, page, [source], true, 'keyboard')
    const id = (await page.evaluate(() => window.irodori.listPhotos())).photos[0].id,
      before = await page.evaluate((id) => window.irodori.getEdits(id), id),
      observer = await observeNativeCpuReplies(irodori.app)
    try {
      const slider = page.getByRole('slider', { name: 'Exposure', exact: true }),
        canvas = page.getByTestId('main-preview')
      await expect(slider).toBeEnabled()
      await expect(canvas).toHaveAttribute('data-backend', 'webgl2')
      await page.getByLabel('Preview zoom', { exact: true }).selectOption('1')
      const view = await canvas.evaluate((el) => ({
        scale: el.parentElement!.dataset.scale,
        x: el.parentElement!.dataset.panX,
        y: el.parentElement!.dataset.panY,
      }))
      await slider.focus()
      await page.keyboard.down('ArrowRight')
      await expect
        .poll(async () => Number(await slider.inputValue()))
        .toBeGreaterThan(before.settings.exposureEv)
      const amount = Number(await slider.inputValue())
      await expect(canvas).toHaveAttribute('data-exposure', String(amount))
      const supported = await canvas.evaluate((el) => {
        const gl = (el as HTMLCanvasElement).getContext('webgl2')!,
          extension = gl.getExtension('WEBGL_lose_context')
        extension?.loseContext()
        return !!extension
      })
      expect(supported, 'The real context-loss extension is required for this proof.').toBe(true)
      const error = page.getByTestId('preview-gpu-error')
      await expect(error).toHaveAttribute('role', 'alert')
      await expect(error).toContainText('WebGL')
      await expect(error.getByRole('button', { name: 'Retry GPU', exact: true })).toBeVisible()
      await expect(canvas).toBeHidden()
      await expect(slider).toBeDisabled()
      await page.keyboard.up('ArrowRight')
      await expect
        .poll(async () => await page.evaluate((id) => window.irodori.getEdits(id), id))
        .toMatchObject({
          revision: before.revision + 1,
          settings: { exposureEv: amount },
          canUndo: true,
        })
      await page.screenshot({ path: info.outputPath('raster-gpu-error-1100.png'), scale: 'css' })
      await error.getByRole('button', { name: 'Retry GPU', exact: true }).click()
      await expect(error).toHaveCount(0)
      await expect(slider).toBeEnabled()
      await expect(page.getByTestId('main-preview')).toHaveAttribute('data-backend', 'webgl2')
      await expect(page.getByTestId('main-preview')).toHaveAttribute(
        'data-exposure',
        String(amount),
      )
      expect(
        await page.getByTestId('main-preview').evaluate((el) => ({
          scale: el.parentElement!.dataset.scale,
          x: el.parentElement!.dataset.panX,
          y: el.parentElement!.dataset.panY,
        })),
      ).toEqual(view)
      expect(
        page.workers().some((worker) => /\/(?:hdr-)?presentation-worker-/.test(worker.url())),
      ).toBe(false)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect
        .poll(
          async () =>
            (await page.evaluate((id) => window.irodori.getEdits(id), id)).settings.exposureEv,
        )
        .toBe(before.settings.exposureEv)
      await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
      await page.getByRole('button', { name: 'Redo', exact: true }).click()
      await expect
        .poll(
          async () =>
            (await page.evaluate((id) => window.irodori.getEdits(id), id)).settings.exposureEv,
        )
        .toBe(amount)
      await observer.evaluate((control) => control.close())
      await observer.dispose()
      ;({ page } = await irodori.restart())
      await expect(page.getByTestId('main-preview')).toHaveAttribute('data-backend', 'webgl2')
      await expect(page.getByRole('slider', { name: 'Exposure', exact: true })).toBeEnabled()
      expect(
        (await page.evaluate((id) => window.irodori.getEdits(id), id)).settings.exposureEv,
      ).toBe(amount)
      expect(await readFile(source)).toEqual(original)
    } finally {
      await page.keyboard.up('ArrowRight').catch(() => undefined)
    }
  },
)
