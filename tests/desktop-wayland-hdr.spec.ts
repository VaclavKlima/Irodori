import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { appendFile, copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertTestWindowPolicy,
  launchPackagedTestElectron,
} from '../scripts/electron-test-launch.mjs'
import { activateButton } from './button.helpers'
import { foregroundTest, requiresForeground } from './foreground'
import { placementForStage, startIdlePlacement } from './gnome-idle-placement.helpers'

async function observeFrame(page: Page, hdrMonitor: string) {
  return page.evaluate(async (hdrLabel) => {
    const [target, screens] = await Promise.all([
      window.irodori.getDisplayState(),
      window.getScreenDetails!(),
    ])
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="main-preview"]')
    const data = canvas?.dataset
    const config =
      data?.backend === 'webgpu-hdr' && data.editing === 'ready'
        ? canvas?.getContext('webgpu')?.getConfiguration()
        : null
    return {
      screen: screens.currentScreen.label,
      screenStops: screens.currentScreen.hdrHeadroom,
      hdrOutputStops: screens.screens.find((s) => s.label === hdrLabel)?.hdrHeadroom,
      monitor: target.capabilities?.monitor?.label,
      compositorMode: target.compositorMode,
      stops: target.capabilities?.headroomStops,
      requested: target.requested,
      mode: target.mode,
      generation: target.generation,
      presentation: target.presentation,
      source: data?.presentedSourceIdentity,
      settingsRevision: data?.presentedSettingsRevision,
      canvasGeneration: data?.targetGeneration,
      format: config?.format,
      tone: config?.toneMapping?.mode,
      visible: !document.hidden && !!canvas?.checkVisibility({ visibilityProperty: true }),
    }
  }, hdrMonitor)
}

test(
  'Auto presents the same edited RAW on the actual HDR and SDR Wayland outputs',
  foregroundTest(
    'Requires a mapped packaged Editor, two physical outputs and an attended mode change.',
  ),
  // eslint-disable-next-line no-empty-pattern -- The shared packaged launcher owns the session.
  async ({}, info) => {
    requiresForeground(test, 'A hidden window does not verify physical display selection.')
    const hdr = process.env.IRODORI_TEST_HDR_MONITOR
    const sdr = process.env.IRODORI_TEST_SDR_MONITOR
    const executable = process.env.IRODORI_PACKAGED_EXECUTABLE
    test.skip(
      process.platform !== 'linux' ||
        !process.env.WAYLAND_DISPLAY ||
        !process.env.XDG_CURRENT_DESKTOP?.toUpperCase().split(':').includes('GNOME') ||
        !hdr ||
        !sdr ||
        !executable,
      'Supply the Linux package and both physical screen labels in an attended GNOME Wayland session.',
    )
    expect(hdr).not.toBe(sdr)
    test.setTimeout(300_000)
    const profile = await mkdtemp(join(tmpdir(), 'irodori-wayland-hdr-'))
    let session: Awaited<ReturnType<typeof launchPackagedTestElectron>> | undefined
    let seat: Awaited<ReturnType<typeof startIdlePlacement>> | undefined
    try {
      const placementMode = process.env.IRODORI_TEST_WINDOW_PLACEMENT
      if (placementMode && placementMode !== 'gnome-idle')
        throw new Error('Unknown physical test window placement mode.')
      if (placementMode) seat = await startIdlePlacement()
      const fixture = 'tests/fixtures/sony-zv1.ARW'
      const folder = info.outputPath('external-folder')
      await mkdir(folder)
      const original = join(folder, 'sony-zv1.ARW')
      await copyFile(fixture, original)
      const bytes = await readFile(fixture)
      session = await launchPackagedTestElectron({
        executablePath: executable!,
        userDataDir: profile,
        artifacts: info.outputPath('package'),
        // Remove Playwright's forced sRGB profile; no simulated headroom, events or display targets.
        env: { ...process.env, IRODORI_HDR_TEST: '1' },
      })
      const { app } = session
      const page = await app.firstWindow()
      const win = await app.browserWindow(page)
      await expect(page.getByTestId('workspace')).toBeVisible()
      const screens = await page.evaluate(async () =>
        (await window.getScreenDetails!()).screens.map((s) => ({
          label: s.label ?? '',
          availableWidth: s.availWidth,
          width: s.width,
          height: s.height,
          left: s.left ?? NaN,
          top: s.top ?? NaN,
        })),
      )
      const widthOf = (label: string) => {
        const matches = screens.filter((s) => s.label === label)
        expect(matches, `Expected one physical output named ${label}`).toHaveLength(1)
        // A maximized window's compositor-configured width is an independent placement
        // witness for this test setup. Production never infers an output from dimensions.
        expect(screens.filter((s) => s.availableWidth === matches[0].availableWidth)).toHaveLength(
          1,
        )
        return matches[0].availableWidth
      }
      const widths = { hdr: widthOf(hdr!), sdr: widthOf(sdr!) }
      const placement = await seat?.bind(win, screens)
      if (placement) {
        await test.step('Rehearse actual window placement in SDR before enabling HDR', async () => {
          for (const label of [hdr!, sdr!, hdr!]) {
            await placement.place(label)
            await expect
              .poll(() => page.evaluate(() => window.irodori.getDisplayState()))
              .toMatchObject({
                compositorMode: 'sdr',
                mode: 'sdr',
                capabilities: { monitor: { label } },
              })
          }
        })
      }
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, folder)
      await activateButton(
        page.getByTestId('empty-library').getByRole('button', { name: 'Open Folder' }),
      )
      await expect
        .poll(() => page.evaluate(async () => (await window.irodori.listPhotos()).total))
        .toBe(1)
      const [photo] = await page.evaluate(async () => (await window.irodori.listPhotos()).photos)
      expect(photo.sourceSha256).toBe(createHash('sha256').update(bytes).digest('hex'))
      const history = () => page.evaluate((id) => window.irodori.getEditHistory(id), photo.id)
      const initial = await history()
      await page.evaluate(
        ({ id, revision }) => window.irodori.updateEdits(id, { exposureEv: 0.25 }, revision),
        { id: photo.id, revision: initial.revision },
      )
      const edits = await history()
      expect(edits.settings).toMatchObject({ processing: 'hdr-v1', exposureEv: 0.25 })
      const preferences = () =>
        page.evaluate(async () => (await window.irodori.getResourceSettings()).settings)
      const limits = await preferences()
      expect(limits).toMatchObject({ ramMiB: null, vramMiB: null })
      const receipts = info.outputPath('display-frames.jsonl')
      let generation = -1
      let source: string | undefined

      // Mode switches and SDR restoration always belong to the separate operator.
      for (const [instruction, output, hdrSignal] of [
        ['Start on the HDR-capable monitor with HDR off', 'hdr', false],
        ['Enable HDR on that monitor', 'hdr', true],
        ['Move this window to the SDR monitor; leave HDR on', 'sdr', true],
        ['Move this window back to the HDR monitor', 'hdr', true],
        ['Disable HDR and confirm the original desktop is restored', 'hdr', false],
      ] as const) {
        const label = output === 'hdr' ? hdr : sdr
        const mode = output === 'hdr' && hdrSignal ? 'hdr' : 'sdr'
        await test.step(instruction, async () => {
          await win.evaluate(
            (w, message) => w.setTitle(`Irodori display test: ${message}`),
            placement ? `Verifying ${mode.toUpperCase()} on ${label} automatically` : instruction,
          )
          const reconcile =
            placement &&
            placementForStage(widths[output], placement.ensureOwner, () => placement.place(label!))
          let accepted: Awaited<ReturnType<typeof observeFrame>> | undefined
          await expect
            .poll(
              async () => {
                // Only observations are retried. A focus/idle/move refusal rejects the poll itself.
                await reconcile?.()
                const nativeWindow = await win.evaluate((w) => ({
                  maximized: w.isMaximized(),
                  visible: w.isVisible() && !w.isMinimized(),
                  width: w.getContentSize()[0],
                }))
                const frame = await observeFrame(page, hdr!)
                accepted = frame
                return {
                  ...frame,
                  nativeWindow,
                  advanced: frame.generation > generation,
                  matchedGeneration:
                    frame.presentation?.targetGeneration === frame.generation &&
                    frame.canvasGeneration === String(frame.generation),
                  validHeadroom:
                    typeof frame.stops === 'number' &&
                    frame.stops === frame.screenStops &&
                    (mode === 'hdr' ? frame.stops > 0 : frame.stops >= 0) &&
                    (!hdrSignal || (frame.hdrOutputStops ?? 0) > 0),
                }
              },
              { timeout: 45_000, intervals: [250, 500] },
            )
            .toMatchObject({
              nativeWindow: { maximized: true, visible: true, width: widths[output] },
              advanced: true,
              matchedGeneration: true,
              validHeadroom: true,
              source: source ?? expect.stringMatching(/.+/),
              screen: label,
              monitor: label,
              compositorMode: mode,
              mode,
              requested: 'auto',
              visible: true,
              presentation: {
                photoId: photo.id,
                revision: edits.revision,
                stage: 'presented',
                backend: 'webgpu-hdr',
                mode,
              },
              settingsRevision: String(edits.revision),
              format: 'rgba16float',
              tone: mode === 'hdr' ? 'extended' : 'standard',
            })
          if (!accepted) throw new Error(`Missing presented frame: ${instruction}`)
          generation = accepted.generation
          source = accepted.source
          expect(await history()).toEqual(edits)
          expect(await preferences()).toEqual(limits)
          if (placement) expect(await placement.ensureOwner()).toBe(widths[output])
          await appendFile(
            receipts,
            JSON.stringify({ instruction, windowWidth: widths[output], ...accepted }) + '\n',
          )
        })
      }
      expect((await readFile(original)).equals(bytes)).toBe(true)
      await info.attach('display-frames', { path: receipts, contentType: 'application/x-ndjson' })
    } finally {
      try {
        await seat?.close()
      } finally {
        try {
          if (session) {
            try {
              await session.app.close()
            } finally {
              if (session.child.exitCode === null && session.child.signalCode === null)
                session.child.kill('SIGKILL')
              await assertTestWindowPolicy(session.evidenceFile)
            }
          }
        } finally {
          await rm(profile, { recursive: true, force: true })
        }
      }
    }
  },
)
