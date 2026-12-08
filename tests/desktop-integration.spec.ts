import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { desktopEntry } from '../scripts/desktop-launcher.mjs'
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
  const command = launcher
    .split('\n')
    .find((line) => line.startsWith('Exec='))!
    .slice(5)
  const desktopDecoded = command.replace(/\\\\/g, '\\')
  expect(desktopDecoded).toBe('"/var/home/User/My Photos \\$\\`%%/irodori"')
  expect(launcher).toContain(`StartupWMClass=${DESKTOP_ID}`)
  expect(launcher).toContain('Terminal=false')
  expect(() => desktopEntry('relative', '/icon.png')).toThrow('absolute')
  expect(() => desktopEntry('/app\nExec=bad', '/icon.png')).toThrow('control')
  expect(() => desktopEntry('/app\tbad', '/icon.png')).toThrow('control')
  expect(() => desktopEntry('/app=bad', '/icon.png')).toThrow('equal')
})
