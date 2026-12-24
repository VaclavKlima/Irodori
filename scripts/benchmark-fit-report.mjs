// Reduce foreground Playwright annotations without exporting paths, logs,
// screenshots, fixture metadata, process IDs, or the image planes themselves.
import { readFileSync } from 'node:fs'

const round = (n) => (Number.isFinite(n) ? Number(n.toFixed(2)) : null)
function statistic(values, mode = 'median') {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const n = sorted.length
  if (!n) return null
  if (mode === 'max') return sorted.at(-1)
  if (mode === 'sum') return sorted.reduce((total, x) => total + x, 0)
  if (mode === 'p95') return sorted[Math.ceil(n * 0.95) - 1]
  return (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2
}
const readings = (fields) =>
  Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, round(value)]))

/** Keep original drafts separate from both forms of replacement.
 * A missing occurrence is not a timing sample. */
export function summarizeFit(trace) {
  const {
    scenario,
    events = [],
    frames = [],
    conversions = [],
    uploads = [],
    up,
    down,
    first,
    offer,
    ready,
    native,
    replacement,
  } = trace
  const matched = events.filter((e, i) => e.serial === i + 1 && Number.isFinite(e.paint))
  const delays = matched.map((e) => e.paint - e.at)
  const live = matched.filter((e) => e.paint <= up)
  const accepted = events[0]?.at
  const visible = matched[0]?.paint
  const final = matched.find((e) => e.serial === events.length)?.paint
  const edges = [accepted, ...live.map((e) => e.paint), up]
  const fields = {
    first,
    ready,
    offer,
    dispatch: trace.dispatch,
    adopted: trace.adopted,
    intent: trace.intent,
    sourceOnly: Number(!!trace.sourceOnly),
    accepted,
    visible,
    delay: visible - accepted,
    refused: Number(!!trace.refused),
    events: events.length,
    matched: matched.length,
    unmatched: events.length - matched.length,
    live: live.length,
    drain: matched.length - live.length,
    duration: up - down,
    rate: up > down ? (live.length * 1000) / (up - down) : null,
    gap: statistic(
      edges.slice(1).map((at, i) => at - edges[i]),
      'max',
    ),
    p50: statistic(delays),
    p95: statistic(delays, 'p95'),
    up,
    final,
    postRelease: Math.max(0, final - up),
    native,
    refine: native - up,
    replacement,
    normal: trace.normal,
    missingDraft: Number(!scenario.cancel && !Number.isFinite(final)),
    wrongBeforeFirst: trace.wrongBeforeFirst,
    blankMs: trace.blankMs,
    maxBlankMs: trace.maxBlankMs,
    stale: trace.stale,
    rollback: trace.rollback,
    blank: trace.blank,
    requests: trace.requests,
    writes: trace.writes,
    peakMiB: trace.peakKiB / 1024,
    jobs: conversions.length,
    valid: frames.filter((frame) => frame.bytes).length,
    ipc: statistic(frames.map((frame) => frame.ms)),
    child: statistic(conversions.map((frame) => frame.ms)),
    upload: statistic(uploads.map((upload) => upload.ms)),
    bytes: statistic(
      frames.map((frame) => frame.bytes),
      'sum',
    ),
    memoryBytes: statistic(
      conversions.map((frame) => frame.memoryBytes),
      'sum',
    ),
    disk: conversions.filter((frame) => frame.file).length,
  }
  for (const stage of new Set(conversions.flatMap((c) => Object.keys(c.stages ?? {})))) {
    const times = conversions.map((c) => c.stages?.[stage])
    fields[`first.${stage}`] = times[0]
    fields[`median.${stage}`] = statistic(times)
    fields[`warm.${stage}`] = statistic(times.slice(1))
  }
  const name = [
    ...(scenario.hold || scenario.intent || scenario.ungated
      ? [scenario.hold ?? scenario.intent ?? 'ungated']
      : []),
    scenario.preparation,
    scenario.temperature ? 'WB' : 'EV',
    scenario.duration || 'click',
    scenario.interrupt ?? scenario.order ?? (scenario.cancel ? 'cancel' : 'release'),
  ].join('-')
  return {
    name,
    via: trace.via,
    values: readings(fields),
    nativePixels: trace.pixels,
    histogram: trace.histogram,
    hashes: conversions.map((conversion) => conversion.hash ?? null),
    inputs: events.map((e) => [e.value, round(e.at), round(e.paint), e.serial ?? null]),
  }
}

export function summarizeInterruption(trace) {
  const { timeline } = trace
  const prior = timeline.findLast((event) => event.kind === 'saved-fit' && event.at < 0)
  const done =
    prior &&
    timeline.find(
      (event) =>
        event.at > prior.at &&
        event.child === prior.child &&
        ['exit', 'result', 'error', 'saved-fit-cancelled'].includes(event.kind),
    )
  const active = !!prior && (!done || done.at >= 0)
  const foreground = timeline.find(
    (event) =>
      event.at >= 0 &&
      ['full', 'detail-preview', 'mask-stack-working', 'crop-preview'].includes(event.kind),
  )
  const surface = timeline.find(
    (event) => event.at > 0 && event.kind === 'first-surface' && event.child === foreground?.child,
  )
  return {
    name: `offset-${trace.delay}`,
    via: trace.display?.via,
    values: readings({
      first: trace.display?.first,
      native: trace.native,
      active: Number(active),
      cancel: timeline.find((event) => event.kind === 'cancel-saved-fit')?.at,
      drain: active ? done?.at : null,
      exit: timeline.find((event) => event.kind === 'exit')?.at,
      full: foreground?.at,
      reused: prior && foreground ? Number(foreground.child === prior.child) : null,
      workerFirst: surface?.at,
    }),
  }
}

function collect(suites) {
  return suites.flatMap((suite) => [
    ...collect(suite.suites ?? []),
    ...suite.specs.flatMap((spec) =>
      spec.tests.flatMap((test) =>
        test.annotations.flatMap((annotation) => {
          const summarize =
            annotation.type === 'provisional'
              ? summarizeFit
              : annotation.type === 'foreground-interruption'
                ? summarizeInterruption
                : null
          if (!summarize) return []
          return {
            status: test.results[0].status,
            ...summarize(JSON.parse(annotation.description)),
          }
        }),
      ),
    ),
  ])
}

if (import.meta.main) {
  const files = process.argv.slice(2)
  if (!files.length)
    throw Error('Usage: node scripts/benchmark-fit-report.mjs <playwright.json> ...')
  for (const file of files) {
    const { suites, stats } = JSON.parse(readFileSync(file, 'utf8'))
    const { expected, unexpected, skipped, flaky } = stats
    // Include failed or skipped cases even when no observer could start.
    console.log(JSON.stringify({ expected, unexpected, skipped, flaky, probes: collect(suites) }))
  }
}
