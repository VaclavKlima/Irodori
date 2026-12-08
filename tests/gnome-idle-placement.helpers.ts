import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import type { BrowserWindow } from 'electron'
import { expect, type JSHandle } from '@playwright/test'

interface Output {
  label: string
  left: number
  top: number
  width: number
  height: number
  availableWidth: number
}

/** Test fixture only. GNOME moves to a logical neighbor, never to the pointer.
 * Distinct maximized widths remain an independent compositor placement witness. */
export function monitorMove(outputs: readonly Output[], currentWidth: number, destination: string) {
  const [a, b] = outputs
  if (
    outputs.length !== 2 ||
    !a.label ||
    !b.label ||
    a.label === b.label ||
    a.availableWidth === b.availableWidth ||
    !outputs.every(
      (o) =>
        [o.left, o.top, o.width, o.height, o.availableWidth].every(Number.isSafeInteger) &&
        o.width > 0 &&
        o.height > 0 &&
        o.availableWidth > 0 &&
        o.availableWidth <= o.width,
    ) ||
    !(a.left + a.width === b.left || b.left + b.width === a.left) ||
    Math.min(a.top + a.height, b.top + b.height) <= Math.max(a.top, b.top)
  )
    throw new Error('Idle placement requires two distinct, horizontally adjacent outputs.')
  const from = outputs.find((o) => o.availableWidth === currentWidth)
  const to = outputs.find((o) => o.label === destination)
  if (!from || !to) throw new Error('Cannot identify the maximized test window or its destination.')
  return from === to ? null : to.left < from.left ? 'left' : 'right'
}

/** A modeset can relocate a maximized window after the stage has already started.
 * Act on two consecutive native samples, at most once per stage. Never retry a refused move. */
export function placementForStage(
  wanted: number,
  readOwner: () => Promise<number>,
  move: () => Promise<void>,
) {
  let displaced: number | undefined
  let attempted = false
  return async () => {
    const width = await readOwner()
    if (width !== wanted && width === displaced) {
      if (attempted) throw new Error('The compositor did not retain the requested placement.')
      attempted = true
      await move()
    }
    displaced = width === wanted ? undefined : width
  }
}

/** Starts before the real package so an active/locked desktop never gets a test window. */
export async function startIdlePlacement() {
  const child = spawn('/usr/bin/python3', [resolve('tests/gnome-idle-placement.py')], {
    stdio: 'pipe',
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let detail = ''
  child.stderr.setEncoding('utf8').on('data', (text) => {
    detail = (detail + text).slice(-2000)
  })
  child.stdin.on('error', () => {}) // A guard refusal can close the pipe before its reply.
  const closed = once(child, 'close').catch((error) => {
    detail = String(error)
  })
  const reply = async (expected: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const line = await Promise.race([
        lines.next(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Idle placement helper timed out.')), 6000)
        }),
      ])
      if (line.done || line.value !== expected)
        throw new Error(detail.trim() || `Idle placement helper did not confirm ${expected}.`)
    } finally {
      clearTimeout(timer)
    }
  }
  async function close() {
    child.stdin.end()
    const timer = setTimeout(() => child.kill('SIGKILL'), 1500)
    try {
      await closed
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    await reply('idle')
  } catch (error) {
    await close()
    throw error
  }
  const check = async () => {
    child.stdin.write('check\n')
    await reply('idle')
  }
  return {
    close,
    async bind(win: JSHandle<BrowserWindow>, outputs: readonly Output[]) {
      await check()
      // The shared launcher already verified the real package and isolated profile.
      // Never use a title search, another window, or a focus repair during a move.
      await expect
        .poll(
          () =>
            win.evaluate(
              (w) => w.isVisible() && w.isMaximized() && w.isFocused() && w.webContents.isFocused(),
            ),
          { timeout: 5000 },
        )
        .toBe(true)
      const owner = await win.evaluateHandle((w) => {
        let lost = false
        const invalidate = () => {
          lost = true
        }
        w.on('blur', invalidate)
        w.on('hide', invalidate)
        w.on('minimize', invalidate)
        w.webContents.on('render-process-gone', invalidate)
        return () => {
          if (
            lost ||
            w.isDestroyed() ||
            w.webContents.isDestroyed() ||
            !w.isVisible() ||
            w.isMinimized() ||
            !w.isMaximized() ||
            !w.isFocused() ||
            !w.webContents.isFocused()
          )
            throw new Error(
              'The isolated maximized window lost ownership; no further move is allowed.',
            )
          return w.getContentSize()[0]
        }
      })
      const width = () => owner.evaluate((read) => read())
      const ensureOwner = async () => {
        await check()
        return width()
      }
      const place = async (label: string) => {
        const before = await ensureOwner()
        const direction = monitorMove(outputs, before, label)
        if (!direction) return
        child.stdin.write(`${direction}\n`)
        await reply('armed')
        // The helper cannot emit anything until this final native-owner check succeeds.
        if ((await width()) !== before)
          throw new Error('The window moved before the placement permit.')
        child.stdin.write('move\n')
        await reply('sent')
        const destination = outputs.find((o) => o.label === label)!
        await expect
          .poll(width, {
            timeout: 4500,
            message: `GNOME did not place the test window on ${label}.`,
          })
          .toBe(destination.availableWidth)
        await check()
      }
      return { place, ensureOwner }
    },
  }
}
