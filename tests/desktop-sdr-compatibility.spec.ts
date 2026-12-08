import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertTestWindowPolicy,
  launchPackagedTestElectron,
} from '../scripts/electron-test-launch.mjs'
import { foregroundTest, requiresForeground } from './foreground'

test(
  'the packaged Wayland editor limits the whole window only for the compatibility launch',
  foregroundTest('Verify two mapped launches of the real Linux package with one isolated profile.'),
  // eslint-disable-next-line no-empty-pattern -- The shared launcher owns both packaged sessions.
  async ({}, info) => {
    requiresForeground(test, 'Real packaged window color configuration.')
    const executable = process.env.IRODORI_PACKAGED_EXECUTABLE
    test.skip(
      process.platform !== 'linux' || !process.env.WAYLAND_DISPLAY || !executable,
      'Supply the Linux package on a hardware-accelerated Wayland display.',
    )
    test.setTimeout(60_000)
    const profile = await mkdtemp(join(tmpdir(), 'irodori-sdr-compat-'))
    const file = join(profile, 'preview-preference.json')
    const saved = JSON.stringify({ version: 1, preference: 'hdr' })
    try {
      await writeFile(file, saved)
      for (const compatibility of [true, false]) {
        const session = await launchPackagedTestElectron({
          executablePath: executable!,
          userDataDir: profile,
          artifacts: info.outputPath(compatibility ? 'compatibility' : 'normal'),
          args: compatibility ? ['--sdr-compatibility'] : [],
          // Remove Playwright's own forced sRGB so it cannot make either result pass.
          env: { ...process.env, IRODORI_HDR_TEST: '1' },
        })
        try {
          const page = await session.app.firstWindow()
          await expect(page.getByTestId('workspace')).toBeVisible()
          expect(
            await session.app.evaluate(({ app }) => ({
              color: app.commandLine.getSwitchValue('force-color-profile'),
              tagDisabled: app.commandLine
                .getSwitchValue('disable-features')
                .split(',')
                .includes('WaylandWpColorManagerV1'),
              gpuDisabled:
                app.commandLine.hasSwitch('disable-gpu') ||
                app.commandLine.hasSwitch('disable-gpu-compositing'),
            })),
          ).toEqual({
            color: compatibility ? 'srgb' : '',
            tagDisabled: compatibility,
            gpuDisabled: false,
          })
          await expect
            .poll(() => page.evaluate(() => window.irodori.getDisplayState()))
            .toMatchObject({
              requested: 'hdr',
              capabilities: { hardware: true },
              ...(compatibility && {
                sdrCompatibility: true,
                mode: 'sdr',
                colorSpace: 'srgb',
                peak: 1,
              }),
            })
          if (!compatibility)
            expect(await page.evaluate(() => window.irodori.getDisplayState())).not.toHaveProperty(
              'sdrCompatibility',
            )
        } finally {
          try {
            await session.app.close()
          } finally {
            if (session.child.exitCode === null && session.child.signalCode === null)
              session.child.kill('SIGKILL')
            await assertTestWindowPolicy(session.evidenceFile)
          }
        }
        expect(await readFile(file, 'utf8')).toBe(saved)
      }
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  },
)
