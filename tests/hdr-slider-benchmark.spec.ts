import { writeFile } from 'node:fs/promises'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { recordBenchmark } from './benchmark.helpers'
import { benchmarkImport, finishBenchmarkImport } from './import-foreground.helpers'
import { foregroundTest, requiresForeground } from './foreground'
import { hdrTestPolicy, expectReferenceHdrPreview } from './hdr-test-policy.helpers'
import { hdrPaintObserver } from './hdr-paint.helpers'

const foregroundReason =
  'HDR slider frame and histogram latency requires visible presentation and the existing foreground baseline.'
requiresForeground(test, foregroundReason)

interface SliderMeasurement {
  zoom: string
  label: string
  kind: 'paced' | 'continuous'
  p95Ms: number
  histogramP95Ms: number
  refinementMs: number
  latencies: number[]
  histograms: number[]
  sidebarMovement: number
  canonicalFrames: number
  interactiveFrames: number
  draftFrames: number
  policyFailures: number
  regressed?: boolean
  historyDelta?: number
  inputFrames?: number[]
  durationMs?: number
  drainMs?: number
  serials?: number[]
  curveSerials?: number[]
}

test.use({ hdrDisplay: true })
test(
  'all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input',
  foregroundTest(foregroundReason),
  async ({ irodori }, info) => {
    test.skip(process.env.IRODORI_PREVIEW_BENCHMARK !== '1', 'Select target hdr-slider-benchmark.')
    test.setTimeout(180000)
    const { app, page } = irodori
    await (await app.browserWindow(page)).evaluate((window) => window.setContentSize(1440, 900))
    await importPhotos(app, page, ['tests/fixtures/sony-zv1.ARW'], false)
    const canvas = page.getByTestId('main-preview')
    await expect(canvas).toHaveAttribute('data-quality', 'normal', { timeout: 60000 })
    await expectReferenceHdrPreview(page)
    const importTask = await benchmarkImport(app, page, info)
    const observe = await page.evaluateHandle(hdrPaintObserver)
    const result = await page
      .evaluate(
        async ({ interactivePolicy, observe }) => {
          const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')!
          const device = canvas.getContext('webgpu')!.getConfiguration()!.device
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
          const readPolicy = () => ({
            quality: canvas.dataset.quality,
            previewPolicy: canvas.dataset.interactivePolicy,
            presentedPolicy: canvas.dataset.presentedPolicy,
          })
          const validPolicy = (frame: ReturnType<typeof readPolicy>) =>
            frame.previewPolicy === interactivePolicy &&
            (frame.quality === 'normal'
              ? frame.presentedPolicy === 'reference'
              : frame.quality === 'interactive' &&
                interactivePolicy !== 'reference' &&
                frame.presentedPolicy === interactivePolicy)
          const canonicalSettled = () =>
            canvas.dataset.quality === 'normal' &&
            canvas.dataset.presentedPolicy === 'reference' &&
            canvas.dataset.gesturing === 'false' &&
            !!canvas.dataset.requestedSerial &&
            canvas.dataset.completedEditSerial === canvas.dataset.requestedSerial
          const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
          const changed = (element: HTMLElement, matches: () => boolean) =>
            new Promise<void>((resolve, reject) => {
              const observer = new MutationObserver(check)
              const timeout = setTimeout(() => {
                observer.disconnect()
                reject(new Error('No completed HDR frame or matching histogram'))
              }, 2000)
              function check() {
                if (matches()) {
                  observer.disconnect()
                  clearTimeout(timeout)
                  resolve()
                }
              }
              observer.observe(element, { attributes: true, subtree: true })
              check()
            })
          const measurements: SliderMeasurement[] = []
          const traces = []
          const id = (await window.irodori.listPhotos()).photos[0].id
          Object.assign(window, {
            hdrSliderBenchmark: { measurements, policy: { interactivePolicy } },
          })
          const labels = [
            'Exposure',
            'Contrast',
            'Highlights',
            'Shadows',
            'Whites',
            'Blacks',
            'Temperature',
            'Tint',
          ]
          let loaders = 0,
            hidden = 0
          for (const zoom of ['fit', '100%']) {
            canvas.focus()
            canvas.dispatchEvent(
              new KeyboardEvent('keydown', { key: zoom === 'fit' ? '0' : '1', bubbles: true }),
            )
            await frame()
            await device.queue.onSubmittedWorkDone()
            await frame()
            for (const label of labels) {
              const heading = Array.from(document.querySelectorAll('label')).find(
                (l) => l.textContent === label,
              )!
              const slider = document.getElementById(heading.htmlFor) as HTMLInputElement
              const latencies: number[] = [],
                histograms: number[] = []
              const heights: number[] = []
              let canonicalFrames = 0,
                interactiveFrames = 0,
                draftFrames = 0,
                policyFailures = 0
              for (let i = 0; i < 45; i++) {
                await frame()
                const start = performance.now()
                const value =
                  label === 'Temperature'
                    ? 3500 + (i % 30) * 200
                    : label === 'Tint'
                      ? (i % 30) - 15
                      : label === 'Exposure'
                        ? ((i % 30) - 15) / 10
                        : ((i % 30) - 15) * 5
                for (let burst = 0; burst < 4; burst++) {
                  const offset =
                    label === 'Temperature'
                      ? burst * 10
                      : label === 'Exposure'
                        ? burst / 100
                        : burst
                  setter.call(slider, String(burst === 3 ? value : value + offset))
                  slider.dispatchEvent(new Event('input', { bubbles: true }))
                }
                const matches = () =>
                  label === 'Temperature'
                    ? JSON.parse(canvas.dataset.whiteBalance!).kelvin === value
                    : label === 'Tint'
                      ? JSON.parse(canvas.dataset.whiteBalance!).tint === value
                      : canvas.dataset[label.toLowerCase()] === String(value)
                await changed(canvas, matches)
                const displayedAnalysisKey = canvas.dataset.displayedAnalysisKey
                const serial = canvas.dataset.completedEditSerial
                await device.queue.onSubmittedWorkDone()
                const painted = frame().then(() => {
                  if (
                    !matches() ||
                    serial !== canvas.dataset.completedEditSerial ||
                    !canvas.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
                  )
                    throw Error('Paced image was replaced or hidden before paint')
                  return performance.now() - start
                })
                const histogram = document.getElementById('histogram')!
                await changed(
                  histogram,
                  () =>
                    canvas.dataset.analysisPending === 'false' &&
                    canvas.dataset.analysisKey === displayedAnalysisKey &&
                    histogram.dataset.editSerial === canvas.dataset.analysisSerial &&
                    histogram.querySelector<SVGSVGElement>('svg[role="slider"]')?.dataset
                      .curveEditSerial === canvas.dataset.analysisSerial,
                )
                await frame()
                const plot = histogram.querySelector<SVGSVGElement>('svg[role="slider"]')!
                if (
                  !plot.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
                  !plot.querySelector('path[d]') ||
                  plot.dataset.curveEditSerial !== serial ||
                  canvas.dataset.completedEditSerial !== serial
                )
                  throw Error('Paced histogram does not match the visible image')
                const histogramMs = performance.now() - start
                const frameMs = await painted
                const policy = readPolicy()
                canonicalFrames += Number(policy.quality === 'normal')
                interactiveFrames += Number(policy.quality === 'interactive')
                draftFrames += Number(policy.quality === 'draft')
                policyFailures += Number(!validPolicy(policy))
                if (i >= 5) {
                  latencies.push(frameMs)
                  histograms.push(histogramMs)
                }
                loaders += Number(document.body.textContent?.includes('Loading preview…'))
                hidden += Number(getComputedStyle(canvas).visibility === 'hidden')
                heights.push(histogram.getBoundingClientRect().height)
              }
              const released = performance.now()
              slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
              await new Promise<void>((resolve, reject) => {
                const check = () => {
                  if (canonicalSettled()) resolve()
                  else if (performance.now() - released > 2000)
                    reject(
                      new Error(
                        `Refinement did not finish: ${zoom} ${label} ${JSON.stringify(canvas.dataset)}`,
                      ),
                    )
                  else requestAnimationFrame(check)
                }
                requestAnimationFrame(check)
              })
              await device.queue.onSubmittedWorkDone()
              await frame()
              const p95 = (v: number[]) =>
                [...v].sort((a, b) => a - b)[Math.ceil(v.length * 0.95) - 1]
              measurements.push({
                zoom,
                label,
                kind: 'paced',
                p95Ms: p95(latencies),
                histogramP95Ms: p95(histograms),
                refinementMs: performance.now() - released,
                latencies,
                histograms,
                sidebarMovement: Math.max(...heights) - Math.min(...heights),
                canonicalFrames,
                interactiveFrames,
                draftFrames,
                policyFailures,
              })
              // New input continues every animation frame while the GPU is busy.
              const history = await window.irodori.getEditHistory(id)
              const times = new Map<number, number>()
              const inputs = new Map<number, number>()
              let previousSerial = 0,
                regressed = false,
                continuousCanonical = 0,
                continuousInteractive = 0,
                continuousDraft = 0,
                continuousPolicyFailures = 0
              const inputFrames: number[] = []
              const histogram = document.getElementById('histogram')!
              const paints = observe(canvas, histogram, device.queue)
              const observer = new MutationObserver(() => {
                const serial = Number(canvas.dataset.completedEditSerial)
                regressed ||= serial < previousSerial
                const policy = readPolicy()
                continuousCanonical += Number(policy.quality === 'normal')
                continuousInteractive += Number(policy.quality === 'interactive')
                continuousDraft += Number(policy.quality === 'draft')
                continuousPolicyFailures += Number(!validPolicy(policy))
                previousSerial = serial
                const value =
                  label === 'Temperature'
                    ? JSON.parse(canvas.dataset.whiteBalance!).kelvin
                    : label === 'Tint'
                      ? JSON.parse(canvas.dataset.whiteBalance!).tint
                      : Number(canvas.dataset[label.toLowerCase()])
                const at = times.get(value)
                if (at !== undefined) paints.complete(serial, at)
              })
              observer.observe(canvas, {
                attributes: true,
                attributeFilter: ['data-completed-edit-serial'],
              })
              for (let i = 0; i < 45; i++) {
                inputFrames.push(await frame())
                const value =
                  label === 'Temperature'
                    ? 5000 + i * 50
                    : label === 'Tint'
                      ? i - 22
                      : label === 'Exposure'
                        ? (i - 22) / 20
                        : (i - 22) * 2
                inputs.set(i, value)
                if (i >= 5) times.set(value, performance.now())
                for (let burst = 0; burst < 4; burst++) {
                  const offset =
                    label === 'Temperature'
                      ? burst * 50
                      : label === 'Exposure'
                        ? burst / 100
                        : burst
                  setter.call(slider, String(burst === 3 ? value : value + offset))
                  slider.dispatchEvent(new Event('input', { bubbles: true }))
                }
                loaders += Number(document.body.textContent?.includes('Loading preview…'))
                hidden += Number(getComputedStyle(canvas).visibility === 'hidden')
              }
              const lastInput = performance.now()
              const final = inputs.get(44)!
              await changed(canvas, () =>
                label === 'Temperature'
                  ? JSON.parse(canvas.dataset.whiteBalance!).kelvin === final
                  : label === 'Tint'
                    ? JSON.parse(canvas.dataset.whiteBalance!).tint === final
                    : Number(canvas.dataset[label.toLowerCase()]) === final,
              )
              await changed(
                histogram,
                () =>
                  canvas.dataset.analysisKey === canvas.dataset.displayedAnalysisKey &&
                  histogram.dataset.editSerial === canvas.dataset.analysisSerial &&
                  histogram.dataset.pending === 'false',
              )
              await paints.finish()
              observer.disconnect()
              const continuous = [...paints.images.values()]
              const continuousHistogram = [...paints.curves.values()]
              const release = performance.now()
              slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
              await changed(canvas, canonicalSettled)
              await device.queue.onSubmittedWorkDone()
              await frame()
              const refinementMs = performance.now() - release
              const saved = await window.irodori.getEditHistory(id)
              measurements.push({
                zoom,
                label,
                kind: 'continuous',
                regressed,
                historyDelta: saved.snapshots.length - history.snapshots.length,
                inputFrames,
                serials: [...paints.images.keys()],
                curveSerials: [...paints.curves.keys()],
                durationMs: lastInput - inputFrames[5],
                drainMs: release - lastInput,
                p95Ms: p95(continuous),
                histogramP95Ms: p95(continuousHistogram),
                refinementMs,
                latencies: continuous,
                histograms: continuousHistogram,
                sidebarMovement: Math.max(...heights) - Math.min(...heights),
                canonicalFrames: continuousCanonical,
                interactiveFrames: continuousInteractive,
                draftFrames: continuousDraft,
                policyFailures: continuousPolicyFailures,
              })
            }
            // Separate fixed-duration traces, never added to the 40-opportunity gate.
            const heading = Array.from(document.querySelectorAll('label')).find(
              (l) => l.textContent === 'Exposure',
            )!
            const slider = document.getElementById(heading.htmlFor) as HTMLInputElement
            for (const hz of [60, 120]) {
              const histogram = document.getElementById('histogram')!
              const paints = observe(canvas, histogram, device.queue)
              const times = new Map<number, number>()
              const frames: number[] = []
              const observer = new MutationObserver(() => {
                const d = canvas.dataset
                const at = times.get(Number(d.exposure))
                if (at !== undefined) paints.complete(Number(d.completedEditSerial), at)
              })
              observer.observe(canvas, {
                attributes: true,
                attributeFilter: ['data-completed-edit-serial'],
              })
              const start = await frame()
              let last = -1
              for (let at = start; at - start < 1000; at = await frame()) {
                frames.push(at - start)
                const slot = Math.floor(((at - start + 0.25) * hz) / 1000)
                if (slot <= last || slot >= hz) continue
                last = slot
                const ev = (slot - hz / 2) / 20
                times.set(ev, performance.now())
                setter.call(slider, String(ev))
                slider.dispatchEvent(new Event('input', { bubbles: true }))
              }
              const release = performance.now()
              slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
              await changed(
                canvas,
                () =>
                  canonicalSettled() && Number(canvas.dataset.exposure) === (last - hz / 2) / 20,
              )
              await device.queue.onSubmittedWorkDone()
              await frame()
              const drainMs = performance.now() - release
              await changed(
                histogram,
                () =>
                  histogram.dataset.pending === 'false' &&
                  histogram.dataset.editSerial === canvas.dataset.analysisSerial &&
                  canvas.dataset.analysisKey === canvas.dataset.displayedAnalysisKey,
              )
              observer.disconnect()
              await paints.finish()
              traces.push({
                zoom,
                hz,
                frames,
                inputs: times.size,
                drainMs,
                images: [...paints.images],
                curves: [...paints.curves],
              })
            }
          }
          return {
            measurements,
            traces,
            policy: { interactivePolicy },
            loaders,
            hidden,
            sourceUploads: Number(canvas.dataset.sourceUploads),
            backend: canvas.dataset.backend,
            viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
          }
        },
        { ...hdrTestPolicy, observe },
      )
      .catch(async (error) => {
        await writeFile(
          info.outputPath('partial-hdr-sliders.json'),
          JSON.stringify(
            await page.evaluate(() => ({
              ...(window as unknown as { hdrSliderBenchmark: object }).hdrSliderBenchmark,
              failure: (window as unknown as { hdrSliderFailure?: object }).hdrSliderFailure,
            })),
            null,
            2,
          ),
        )
        throw error
      })
    await writeFile(info.outputPath('hdr-sliders.json'), JSON.stringify(result, null, 2))
    await observe.dispose()
    await recordBenchmark(info, {
      family: 'hdr',
      measurements: {
        cases: result.measurements.map((m) => ({
          zoom: m.zoom,
          label: m.label,
          kind: m.kind,
          images: m.latencies.length,
          curves: m.histograms.length,
          p95Ms: m.p95Ms,
          histogramP95Ms: m.histogramP95Ms,
          refinementMs: m.refinementMs,
          sidebarMovement: m.sidebarMovement,
          canonicalFrames: m.canonicalFrames,
          interactiveFrames: m.interactiveFrames,
          draftFrames: m.draftFrames,
          policyFailures: m.policyFailures,
        })),
        backend: result.backend,
        policy: result.policy,
        viewport: result.viewport,
      },
      gates: result.measurements.flatMap((m) => [
        { metric: `${m.kind}.${m.zoom}.${m.label}.p95Ms`, operator: '<=' as const, limit: 33 },
        {
          metric: `${m.kind}.${m.zoom}.${m.label}.histogramP95Ms`,
          operator: '<=' as const,
          limit: 33,
        },
        {
          metric: `${m.kind}.${m.zoom}.${m.label}.refinementMs`,
          operator: '<=' as const,
          limit: 500,
        },
      ]),
      evidence: [info.outputPath('hdr-sliders.json')],
    })
    expect(result.backend).toBe('webgpu-hdr')
    expect(result.sourceUploads).toBe(1)
    expect(result.loaders).toBe(0)
    expect(result.hidden).toBe(0)
    expect(result.measurements).toHaveLength(32)
    expect(result.traces).toHaveLength(4)
    await finishBenchmarkImport(page, importTask)
    for (const m of result.measurements) {
      const name = `${m.kind} ${m.zoom} ${m.label}`
      if (m.kind === 'continuous') {
        expect.soft(m.regressed, name).toBe(false)
        expect.soft(m.historyDelta, name).toBe(1)
        expect.soft(m.latencies.length, name).toBeGreaterThanOrEqual(30)
        expect.soft(m.histograms.length, `${name} histograms`).toBeGreaterThanOrEqual(30)
      }
      expect.soft(m.p95Ms, name).toBeLessThanOrEqual(33)
      expect.soft(m.histogramP95Ms, `${name} histogram`).toBeLessThanOrEqual(33)
      expect.soft(m.refinementMs, `${name} refinement`).toBeLessThanOrEqual(500)
      expect.soft(m.sidebarMovement).toBeLessThan(0.1)
      expect.soft(m.draftFrames).toBe(0)
      expect.soft(m.policyFailures).toBe(0)
      if (hdrTestPolicy.precision === 'f32') expect.soft(m.interactiveFrames).toBeGreaterThan(0)
      else expect.soft(m.interactiveFrames).toBe(0)
    }
  },
)
