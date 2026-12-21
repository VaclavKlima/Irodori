import { distribution } from './masked-navigation-native.helpers'
import type { DesktopSession } from './electron.fixture'

export interface PhotoInput {
  at: number
  value: number
  seen?: number
}

/** Runs in the renderer. Feed only draws that have survived a GPU completion
 * and a following animation frame. A stale input with a repeated value must
 * not acquire a new timestamp because it completed after a reversal. */
export function feedbackTimeline() {
  const inputs: PhotoInput[] = []
  let latest = -1,
    serial = 0,
    lastValue: number | undefined
  let up = 0,
    down = 0,
    firstFinal = 0,
    normal = 0,
    stale = 0,
    hidden = 0,
    moves = 0
  return {
    press(at: number) {
      down = at
    },
    move() {
      moves++
    },
    input(at: number, value: number) {
      if (down && !up && Number.isFinite(value) && inputs.at(-1)?.value !== value)
        inputs.push({ at, value })
    },
    release(at: number) {
      up = at
    },
    submitted(value: number) {
      for (let i = inputs.length - 1; i >= 0; i--) if (inputs[i].value === value) return i
      return -1
    },
    paint(index: number, draw: number, at: number, settled = false) {
      const sample = inputs[index]
      if (!sample || draw <= serial || normal) return
      serial = draw
      if (index < latest) {
        stale++
        return
      }
      if (index === inputs.length - 1 && up) {
        firstFinal ||= at
        if (settled) normal = at
      }
      if (index === latest || sample.value === lastValue) return
      latest = index
      lastValue = sample.value
      if (!up) sample.seen = at
    },
    reject() {
      stale++
    },
    blank() {
      hidden++
    },
    finish() {
      return {
        inputs,
        down,
        up,
        moves,
        normal,
        firstFinal: inputs.at(-1)?.seen ?? firstFinal,
        stale,
        hidden,
      }
    },
  }
}

export function feedbackMetrics(trace: ReturnType<ReturnType<typeof feedbackTimeline>['finish']>) {
  const { inputs, down, up, normal, firstFinal, hidden, stale, moves } = trace
  const replies = inputs.filter((i) => i.seen !== undefined)
  const times = [down, ...replies.map((i) => i.seen!), up]
  const reversal = inputs.findIndex(
    (i, n) =>
      n >= 2 && (i.value - inputs[n - 1].value) * (inputs[n - 1].value - inputs[n - 2].value) < 0,
  )
  const response = reversal < 0 ? undefined : inputs.slice(reversal).find((i) => i.seen)
  const last = inputs.at(-1)?.at
  return {
    moves,
    inputs: inputs.length,
    responses: replies.length,
    durationMs: up - down,
    updatesPerSecond: (replies.length * 1000) / (up - down),
    latencyMs: replies.length ? distribution(replies.map((i) => i.seen! - i.at)) : null,
    longestSilenceMs: Math.max(...times.slice(1).map((t, i) => t - times[i])),
    reversalMs: response ? response.seen! - inputs[reversal].at : null,
    lastInputToPreviewMs: last && firstFinal ? firstFinal - last : null,
    lastInputToNormalMs: last && normal ? normal - last : null,
    hiddenFrames: hidden,
    staleFrames: stale,
  }
}

export async function workingSet({ app }: DesktopSession) {
  return app.evaluateHandle(({ app }) => {
    let peakKiB = 0
    const timer = setInterval(() => {
      peakKiB = Math.max(
        peakKiB,
        app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0),
      )
    }, 100)
    return () => {
      clearInterval(timer)
      return peakKiB
    }
  })
}
