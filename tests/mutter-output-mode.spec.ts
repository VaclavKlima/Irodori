import { expect, test } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DisplayState } from '../src/main/display-state'
import { outputProofDisplayTarget } from '../src/shared/export-proof'
import {
  MutterOutputModes,
  parseMutterOutputs,
  usesMutterOutputModes,
} from '../src/main/mutter-output-mode'

const signature = 'ua((ssss)a(siiddada{sv})a{sv})a(iiduba(ssss)a{sv})a{sv}'
const left = ['HDMI-2', 'vendor', 'panel', 'one']
const right = ['DP-2', 'vendor', 'panel', 'two']
const monitor = { label: 'Same label', left: 1920, top: 0, width: 3440, height: 1440, scale: 1.25 }
const luminanceRatio = Math.log2(80 / 77)
const report = {
  monitor,
  headroomStops: luminanceRatio,
  hardware: true,
  extended: true,
  p3: true,
  reason: '',
}
const variant = (type: string, data: unknown) => ({ type, data })

function snapshot(mode: number | undefined, mirrored = false) {
  const physical = [
    [left, 0],
    [right, mode],
  ].map(([spec, color]) => [
    spec,
    [],
    {
      'display-name': variant('s', monitor.label),
      ...(color !== undefined && { 'color-mode': variant('u', color) }),
    },
  ])
  return {
    type: signature,
    data: [
      1,
      physical,
      [
        [0, 224, 1, 0, false, [left], {}],
        [1920, 0, 1.25, 0, true, mirrored ? [left, right] : [right], {}],
      ],
      { 'layout-mode': variant('u', 1) },
    ],
  }
}

test('GNOME Wayland uses the active output mode, not the most capable display or a name alone', async () => {
  expect(usesMutterOutputModes('linux', 'wayland', 'GNOME-Classic:GNOME')).toBe(true)
  expect(usesMutterOutputModes('linux', 'x11', 'GNOME')).toBe(false)
  expect(usesMutterOutputModes('linux', 'wayland', 'KDE')).toBe(false)
  expect(usesMutterOutputModes('darwin', 'wayland', 'GNOME')).toBe(false)
  let reply: unknown = snapshot(1)
  const modes = new MutterOutputModes(
    () => {},
    async () => parseMutterOutputs(reply),
  )
  await modes.refresh()
  expect(modes.forMonitor(monitor)).toBe('hdr')
  expect(modes.forMonitor({ ...monitor, left: 0, top: 224, scale: 1 })).toBe('sdr')
  expect(modes.forMonitor({ ...monitor, label: 'Other' })).toBe('unknown')
  expect(modes.forMonitor({ ...monitor, scale: 1 })).toBe('unknown')
  expect(modes.forMonitor(undefined)).toBe('unknown')
  for (const [value, expected] of [
    [0, 'sdr'],
    [2, 'sdr'],
    [19, 'unknown'],
    [undefined, 'unknown'],
  ] as const) {
    reply = snapshot(value)
    await modes.refresh()
    expect(modes.forMonitor(monitor)).toBe(expected)
  }
  for (reply of [snapshot(1, true), {}, { type: 's', data: [] }]) {
    await modes.refresh()
    expect(modes.forMonitor(monitor)).toBe('unknown')
  }
  modes.dispose()
})

test('late, failed or disposed compositor queries cannot publish an obsolete HDR mode', async () => {
  type Rows = ReturnType<typeof parseMutterOutputs>
  const resolvers: ((value: Rows) => void)[] = []
  let publishes = 0,
    fail = false
  const modes = new MutterOutputModes(
    () => publishes++,
    async () => {
      if (fail) throw new Error('D-Bus unavailable')
      return new Promise<Rows>((resolve) => resolvers.push(resolve))
    },
  )
  const pending = modes.refresh()
  void modes.refresh()
  void modes.refresh()
  expect(resolvers).toHaveLength(1)
  resolvers[0](parseMutterOutputs(snapshot(1)))
  await expect.poll(() => resolvers.length).toBe(2)
  expect(publishes).toBe(0)
  resolvers[1](parseMutterOutputs(snapshot(0)))
  await pending
  expect(modes.forMonitor(monitor)).toBe('sdr')
  fail = true
  await modes.refresh()
  expect(modes.forMonitor(monitor)).toBe('unknown')
  fail = false
  const closing = modes.refresh()
  modes.dispose()
  resolvers[2](parseMutterOutputs(snapshot(1)))
  await closing
  expect(publishes).toBe(2)
  expect(modes.forMonitor(monitor)).toBe('unknown')
})

test('Auto and requested HDR need a confirmed HDR signal and real headroom; SDR retains the reported ratio', async () => {
  const dir = test.info().outputPath('profile')
  await mkdir(dir)
  let native: 'unknown' | 'sdr' | 'hdr' = 'unknown'
  const state = new DisplayState(dir, () => {}, { compositorMode: () => native })
  await state.open()
  const unconfirmed = state.report(report)
  expect(unconfirmed).toMatchObject({
    compositorMode: 'unknown',
    mode: 'sdr',
    peak: 1,
    headroom: 80 / 77,
  })
  native = 'sdr'
  state.compositorChanged()
  const sdr = state.get()
  expect(sdr).toMatchObject({
    compositorMode: 'sdr',
    mode: 'sdr',
    capabilities: { headroomStops: luminanceRatio },
  })
  expect(sdr.generation).toBeGreaterThan(unconfirmed.generation)
  state.compositorChanged()
  expect(state.get().generation).toBe(sdr.generation)
  expect(await state.set('hdr')).toMatchObject({ mode: 'sdr', peak: 1 })
  native = 'hdr'
  state.compositorChanged()
  expect(state.get()).toMatchObject({
    compositorMode: 'hdr',
    mode: 'hdr',
    peak: 80 / 77,
    physicalOutputVerified: false,
  })
  expect(state.report({ ...report, headroomStops: 0 }).mode).toBe('sdr')
  expect(state.report({ ...report, hardware: false }).mode).toBe('sdr')
  expect(state.report({ ...report, extended: false }).mode).toBe('sdr')
  expect(state.report(report).mode).toBe('hdr')
  expect((await state.set('sdr')).mode).toBe('sdr')
  // Other platforms still make their existing choice from the actual window probe.
  expect(new DisplayState(dir, () => {}).report(report)).toMatchObject({
    mode: 'hdr',
    peak: 80 / 77,
  })
})

test('SDR compatibility caps both previews without changing monitor evidence or the saved preference', async () => {
  const dir = test.info().outputPath('compat-profile')
  await mkdir(dir)
  const file = join(dir, 'preview-preference.json')
  const saved = JSON.stringify({ version: 1, preference: 'hdr' })
  await writeFile(file, saved)
  let native: 'hdr' | 'sdr' = 'sdr'
  const options = { compositorMode: () => native }
  const state = new DisplayState(dir, () => {}, { ...options, sdrCompatibility: true })
  await state.open()
  state.report(report)
  native = 'hdr'
  state.compositorChanged()
  const display = state.get()
  const expected = {
    sdrCompatibility: true,
    mode: 'sdr',
    colorSpace: 'srgb',
    peak: 1,
    compositorMode: 'hdr',
    headroom: 80 / 77,
    capabilities: report,
  }
  expect(display).toMatchObject({
    ...expected,
    requested: 'hdr',
    reason: expect.stringContaining('SDR compatibility'),
  })
  for (const preference of ['auto', 'hdr', 'sdr'] as const) {
    expect(outputProofDisplayTarget(display, preference, 7)).toMatchObject({
      ...expected,
      requested: preference,
    })
  }
  expect(await readFile(file, 'utf8')).toBe(saved)
  const normal = new DisplayState(dir, () => {}, options)
  await normal.open()
  expect(normal.report(report)).toMatchObject({
    requested: 'hdr',
    mode: 'hdr',
    colorSpace: 'display-p3',
  })
})
