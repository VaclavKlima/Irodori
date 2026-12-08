import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { desktopEntry } from '../scripts/desktop-launcher.mjs'
import { configureWaylandGraphics } from '../src/main/wayland-startup'
import { DESKTOP_ID } from '../src/shared/desktop-identity'
import { monitorMove, placementForStage } from './gnome-idle-placement.helpers'

test('idle placement uses the maximized test window and two logical neighbors, never the pointer', () => {
  const left = { label: 'SDR', left: 0, top: 224, width: 1920, height: 1080, availableWidth: 1920 }
  const right = {
    label: 'HDR',
    left: 1920,
    top: 0,
    width: 3440,
    height: 1440,
    availableWidth: 3440,
  }
  const pair = [right, left]
  expect(monitorMove(pair, 1920, 'HDR')).toBe('right')
  expect(monitorMove(pair, 3440, 'SDR')).toBe('left')
  expect(monitorMove(pair, 3440, 'HDR')).toBeNull()
  expect(() => monitorMove(pair, 1100, 'SDR')).toThrow('identify')
  expect(() => monitorMove(pair, 3440, 'unknown')).toThrow('identify')
  for (const outputs of [
    [left],
    [...pair, right],
    [left, { ...right, label: left.label }],
    [left, { ...right, availableWidth: 1920 }],
    [left, { ...right, left: 0 }],
    [left, { ...right, left: 1930 }],
    [left, { ...right, top: 1600 }],
  ])
    expect(() => monitorMove(outputs, 1920, 'HDR')).toThrow('adjacent')
})

test('a late modeset relocation gets one correction, never a repeated shortcut or a focus repair', async () => {
  let width = 3440,
    moves = 0,
    owned = true
  const check = placementForStage(
    3440,
    async () => {
      if (!owned) throw new Error('Owner lost')
      return width
    },
    async () => {
      moves++
      width = 3440
    },
  )
  await check()
  width = 1920
  await check()
  expect(moves).toBe(0)
  await check()
  await check()
  expect(moves).toBe(1)
  width = 1920
  await check()
  await expect(check()).rejects.toThrow('retain')
  owned = false
  await expect(check()).rejects.toThrow('Owner lost')
  expect(moves).toBe(1)
})

test('Little Jizo originals and every platform derivative match their provenance and dimensions', async () => {
  const directory = 'assets/app/icons/'
  const manifest = JSON.parse(await readFile(directory + 'generated/manifest.json', 'utf8')) as {
    sourceSha256: string
    files: { file: string; sha256: string; bytes: number }[]
  }
  expect(
    createHash('sha256')
      .update(await readFile(directory + 'little-jizo.png'))
      .digest('hex'),
  ).toBe(manifest.sourceSha256)
  for (const file of manifest.files) {
    const bytes = await readFile(directory + 'generated/' + file.file)
    expect(bytes.length).toBe(file.bytes)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(file.sha256)
    if (file.file.endsWith('.png')) {
      const size = Number(file.file.match(/\d+/)![0]),
        metadata = await sharp(bytes).metadata()
      expect([metadata.width, metadata.height]).toEqual([size, size])
      expect(metadata.hasAlpha).toBe(true)
    }
    if (file.file.endsWith('.icns')) {
      expect(bytes.subarray(0, 4).toString()).toBe('icns')
      expect(bytes.readUInt32BE(4)).toBe(bytes.length)
    }
    if (file.file.endsWith('.ico')) {
      expect(bytes.readUInt16LE(2)).toBe(1)
      expect(bytes.readUInt16LE(4)).toBe(7)
    }
  }
})
test('desktop launchers quote paths, preserve field-code literals and reject multiline injection', () => {
  const launcher = desktopEntry(
    '/var/home/User/My Photos $`%/irodori',
    '/var/home/User/icons/jizo.png',
  )
  const commands = launcher
    .split('\n')
    .filter((line) => line.startsWith('Exec='))
    .map((line) => line.slice(5).replace(/\\\\/g, '\\'))
  const quoted = '"/var/home/User/My Photos \\$\\`%%/irodori"'
  expect(commands).toEqual([quoted, `${quoted} --sdr-compatibility`])
  expect(launcher).toContain('Actions=SDRCompatibility;')
  expect(launcher).toContain(
    '[Desktop Action SDRCompatibility]\nName=Open in SDR compatibility mode',
  )
  expect(launcher).toContain(`StartupWMClass=${DESKTOP_ID}`)
  expect(launcher).toContain('Terminal=false')
  expect(() => desktopEntry('relative', '/icon.png')).toThrow('absolute')
  expect(() => desktopEntry('/app\nExec=bad', '/icon.png')).toThrow('control')
  expect(() => desktopEntry('/app\tbad', '/icon.png')).toThrow('control')
  expect(() => desktopEntry('/app=bad', '/icon.png')).toThrow('equal')
})

function configure(flags: Map<string, string>, platform: NodeJS.Platform, socket?: string) {
  return configureWaylandGraphics(
    {
      hasSwitch: (name) => flags.has(name),
      getSwitchValue: (name) => flags.get(name) ?? '',
      appendSwitch: (name, value = '') => {
        flags.set(name, value)
      },
    },
    platform,
    socket,
  )
}

test('only an opted-in Wayland process changes color policy, retaining GPU and caller features', () => {
  for (const [platform, socket, optIn] of [
    ['linux', 'wayland-0', false],
    ['linux', 'wayland-0', true],
    ['linux', undefined, true],
    ['darwin', 'wayland-0', true],
    ['win32', undefined, true],
  ] as const) {
    const flags = new Map([
      ['enable-features', 'Existing,Vulkan'],
      ['disable-features', 'OtherDisabled'],
      ['force-color-profile', 'display-p3-d65'],
    ])
    if (optIn) flags.set('sdr-compatibility', '')
    const original = new Map(flags)
    const wayland = platform === 'linux' && !!socket
    expect(configure(flags, platform, socket)).toBe(wayland && optIn)
    if (!wayland) {
      expect(flags).toEqual(original)
      continue
    }
    expect(flags.get('ozone-platform')).toBe('wayland')
    expect(flags.has('enable-unsafe-webgpu')).toBe(true)
    expect(flags.get('enable-features')).toBe('Existing,Vulkan,DefaultANGLEVulkan,VulkanFromANGLE')
    expect(flags.get('force-color-profile')).toBe(optIn ? 'srgb' : 'display-p3-d65')
    expect(flags.get('disable-features')).toBe(
      optIn ? 'OtherDisabled,WaylandWpColorManagerV1' : 'OtherDisabled',
    )
    expect(flags.has('disable-gpu')).toBe(false)
  }
})

test('the v0.3.1 shortcut selects the same Wayland display policy only with both legacy switches', () => {
  for (const [profile, disabled, expected] of [
    ['srgb', 'OtherDisabled,WaylandWpColorManagerV1', true],
    ['srgb', 'OtherDisabled', false],
    ['', 'OtherDisabled,WaylandWpColorManagerV1', false],
    ['srgb', 'OtherDisabled,WaylandWpColorManagerV10', false],
  ] as const) {
    const flags = new Map([
      ['force-color-profile', profile],
      ['disable-features', disabled],
    ])
    expect(configure(flags, 'linux', 'wayland-0')).toBe(expected)
    expect(flags.get('force-color-profile')).toBe(profile)
    expect(flags.get('disable-features')).toBe(disabled)
    expect(configure(flags, 'linux')).toBe(false)
  }
})
