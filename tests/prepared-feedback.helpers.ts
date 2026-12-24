/** Also executed in Chromium. Serial numbers are per request, not per
 * numeric value. A reversal can legitimately revisit the same slider value. */
export function preparedFeedback() {
  let latest = 0
  let lastGraph: string | undefined
  let lastImage: string | undefined
  let stale = 0
  let postRelease = 0
  let held = 0
  const sample = (
    inputs: { at: number; ev: number; observed?: number }[],
    now: number,
    released: boolean,
    draft?: {
      serial: number
      value: number
      graphSerial: number
      graph: string
      image: string
      authorized: boolean
    },
  ) => {
    if (!draft) return
    const { serial, value, graph, graphSerial, image, authorized } = draft
    const point = inputs[serial - 1]
    if (
      !authorized ||
      !point ||
      point.ev !== value ||
      !Number.isSafeInteger(serial) ||
      serial < latest
    ) {
      stale++
      return
    }
    if (
      serial === latest ||
      image === lastImage ||
      graph === lastGraph ||
      !image ||
      !graph ||
      serial !== graphSerial
    ) {
      if (!released) held++
      return
    }
    latest = serial
    lastGraph = graph
    lastImage = image
    if (released) postRelease++
    else point.observed = now
  }
  return { sample, read: () => ({ stale, postRelease, held }) }
}

/** Split by delivered inputs, not the requested schedule. A queued
 * forward frame seen after reversal cannot satisfy either segment. */
export function directionalResponses(
  inputs: { at: number; ev: number; observed?: number }[],
  up: number,
) {
  const starts = [0]
  let direction = 0
  for (let i = 1; i < inputs.length; i++) {
    const sign = Math.sign(inputs[i].ev - inputs[i - 1].ev)
    if (!sign) continue
    if (direction && sign !== direction) starts.push(i)
    direction = sign
  }
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? inputs.length
    const until = inputs[end]?.at ?? up
    const live = inputs
      .slice(start, end)
      .filter((p) => p.observed !== undefined && p.observed >= p.at && p.observed < until)
    return {
      start: start + 1,
      end,
      count: live.length,
      firstMs: live.length ? live[0].observed! - inputs[start].at : null,
    }
  })
}
