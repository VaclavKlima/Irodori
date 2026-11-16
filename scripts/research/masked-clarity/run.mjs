// Owned numeric qualification only. Oracle failures stop before candidate GPU initialization.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, copyFile, realpath } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(name)
  if (index < 0) return fallback
  if (!args[index + 1]) throw new Error(`Missing ${name} value`)
  return args[index + 1]
}
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const pin = async (path) => ({ path, sha256: digest(await readFile(path)) })
const save = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`)
const protocolPath = 'assets/tests/references/masked-clarity/protocol.json'
const textureProtocolPath = 'assets/tests/references/masked-texture/protocol.json'
const artifactRoot = resolve('artifacts/masked-clarity')
const output = resolve(option('--output', ''))
const stage = option('--stage', 'numeric')
const within = (root, path) => {
  const suffix = relative(root, path)
  return suffix !== '' && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`)
}
assert(
  args.includes('--output') && stage === 'numeric',
  'Use --stage numeric --output NEW_DIRECTORY',
)
assert(
  within(artifactRoot, output),
  'Output must be a fresh directory under artifacts/masked-clarity',
)

async function verifyFrozenInputs() {
  const protocolBytes = await readFile(protocolPath),
    protocol = JSON.parse(protocolBytes),
    lockBytes = await readFile(protocol.references.lock),
    lock = JSON.parse(lockBytes)
  assert(lock.version === 1 && lock.policy === protocol.id, 'Wrong frozen Clarity lock')
  assert(Array.isArray(lock.files) && lock.files.length > 0, 'Frozen lock has no input pins')
  const byPath = new Map()
  for (const entry of lock.files) {
    assert(
      typeof entry.path === 'string' &&
        !isAbsolute(entry.path) &&
        !entry.path.split(/[\\/]/).includes('..') &&
        /^[a-f0-9]{64}$/.test(entry.sha256) &&
        !byPath.has(entry.path),
      'Invalid or duplicate frozen input pin',
    )
    assert(
      digest(await readFile(entry.path)) === entry.sha256,
      `Frozen input changed: ${entry.path}`,
    )
    byPath.set(entry.path, entry)
  }
  const photographs = JSON.parse(await readFile(protocol.references.photographs)),
    texture = JSON.parse(await readFile(textureProtocolPath))
  const required = [
    protocolPath,
    protocol.references.generator,
    protocol.references.numeric,
    protocol.references.photographs,
    protocol.sourcePin.notice,
    'package-lock.json',
    textureProtocolPath,
    texture.reference.file,
    'scripts/research/masked-texture/reference.py',
  ]
  assert(
    Array.isArray(photographs.cases) && photographs.cases.length > 0,
    'Missing photo source cases',
  )
  for (const entry of photographs.cases) {
    required.push(entry.source, entry.notice, entry.licenseNotice)
    assert(
      byPath.get(entry.source)?.sha256 === entry.sha256,
      `Unfrozen photo source: ${entry.source}`,
    )
  }
  for (const path of required)
    assert(typeof path === 'string' && byPath.has(path), `Required input absent from lock: ${path}`)
  const reference = JSON.parse(await readFile(protocol.references.numeric))
  assert(reference.policy === protocol.id && reference.cases?.length > 0, 'Wrong numeric reference')
  return { protocol, reference, protocolBytes, lockBytes, files: lock.files }
}

// These are the same primary-derived coefficients as the declared independent oracle.
const luminance = {
  srgb: [87098 / 409605, 175762 / 245763, 12673 / 175545],
  rec2020: [26158966 / 99577255, 472592308 / 697040785, 8267143 / 139408157],
}
function featureValues(entry, image) {
  const coefficients = luminance[entry.primaries]
  assert(coefficients !== undefined, `Unsupported reference primaries: ${entry.primaries}`)
  const long = Math.max(entry.width, entry.height)
  assert(
    Math.min(entry.width, entry.height) === 1 && long === 513,
    'Response case must be a 513-pixel strip',
  )
  // A central 256-sample window contains complete periods and leaves at least 128 pixels per edge.
  const indices = Array.from({ length: 256 }, (_, index) => index + 128)
  if (entry.descriptive.responseSampleIndices)
    assert(
      JSON.stringify(entry.descriptive.responseSampleIndices) === JSON.stringify(indices),
      `Unexpected response sampling: ${entry.id}`,
    )
  return indices.map((index) =>
    Math.asinh(
      coefficients.reduce((sum, value, channel) => sum + value * image[index * 4 + channel], 0) /
        0.18,
    ),
  )
}
function rms(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
}
function response(entry, image) {
  const sourceRms = rms(featureValues(entry, entry.rgba))
  assert(sourceRms > 0, `Degenerate response source: ${entry.id}`)
  return rms(featureValues(entry, image)) / sourceRms
}
function overshoot(entry, image) {
  let low = Infinity,
    high = -Infinity,
    actualLow = Infinity,
    actualHigh = -Infinity
  for (let index = 0; index < image.length; index += 4) {
    low = Math.min(low, entry.rgba[index])
    high = Math.max(high, entry.rgba[index])
    actualLow = Math.min(actualLow, image[index])
    actualHigh = Math.max(actualHigh, image[index])
  }
  assert(high > low, `Degenerate step source: ${entry.id}`)
  return Math.max(0, actualHigh - high, low - actualLow) / (high - low)
}
function proceduralGates(protocol, fixtures, images) {
  const gates = [],
    quality = protocol.gates.procedural,
    byId = new Map(fixtures.cases.map((entry) => [entry.id, entry]))
  const entryFor = (id) => {
    const entry = byId.get(id)
    assert(entry && images.has(id), `Missing procedural case: ${id}`)
    return entry
  }
  for (const axis of ['horizontal', 'vertical']) {
    for (const period of [2, 4, 8, 16, 32])
      for (const sign of ['negative', 'positive']) {
        const id = `period-${period}-${axis}-${sign}`,
          entry = entryFor(id),
          value = response(entry, images.get(id)),
          minimum =
            period <= 8
              ? quality.period2And4And8FeatureRmsGainRange[0]
              : sign === 'positive'
                ? quality.period16And32Positive25MinFeatureRmsGain
                : 0,
          maximum =
            period <= 8
              ? quality.period2And4And8FeatureRmsGainRange[1]
              : sign === 'negative'
                ? quality.period16And32Negative25MaxFeatureRmsGain
                : Infinity
        gates.push({
          id,
          metric: 'featureRmsGain',
          value,
          minimum,
          maximum: Number.isFinite(maximum) ? maximum : null,
          pass: value >= minimum && value <= maximum,
        })
      }
    const noiseId = `flat-noise-${axis}`,
      noise = entryFor(noiseId),
      gain = response(noise, images.get(noiseId))
    gates.push({
      id: noiseId,
      metric: 'featureRmsGain',
      value: gain,
      maximum: quality.flatNoisePositive25MaxFeatureRmsGain,
      pass: gain <= quality.flatNoisePositive25MaxFeatureRmsGain,
    })
    for (const sign of ['negative', 'positive']) {
      const id = `step-stress-${axis}-${sign}`,
        entry = entryFor(id),
        value = overshoot(entry, images.get(id))
      gates.push({
        id,
        metric: 'overshootFraction',
        value,
        maximum: quality.stepMaxOvershootFraction,
        pass: value <= quality.stepMaxOvershootFraction,
      })
    }
  }
  return gates
}

function compare(entry, actual, gates) {
  const expected = Float32Array.from(entry.expected),
    original = Float32Array.from(entry.rgba),
    words = new Uint32Array(actual.buffer, actual.byteOffset, actual.length),
    sourceWords = new Uint32Array(original.buffer)
  assert(actual.length === expected.length, `${entry.id}: result shape differs`)
  const item = {
    id: entry.id,
    status: 'running',
    passes: entry.passes,
    rgbFailures: 0,
    wordMismatches: 0,
    maxAbsoluteError: 0,
    maxToleranceRatio: 0,
  }
  for (let index = 0; index < actual.length; index++) {
    assert(Number.isFinite(actual[index]), `${entry.id}: nonfinite result`)
    if (index % 4 === 3) continue
    const error = Math.abs(actual[index] - expected[index]),
      tolerance = gates.absoluteRgb + gates.relativeRgb * Math.abs(expected[index])
    item.maxAbsoluteError = Math.max(item.maxAbsoluteError, error)
    item.maxToleranceRatio = Math.max(item.maxToleranceRatio, error / tolerance)
    if (error > tolerance) item.rgbFailures++
  }
  for (const index of entry.descriptive.exactSourceWordIndices)
    if (words[index] !== sourceWords[index]) item.wordMismatches++
  item.status = item.rgbFailures === 0 && item.wordMismatches === 0 ? 'passed' : 'failed'
  return item
}

async function numeric(frozen, signal, report) {
  const { protocol, reference } = frozen
  report.currentStage = 'oracle-preflight'
  report.responseSampling = {
    sourceStripLength: 513,
    firstSample: 128,
    lastSample: 383,
    sampleCount: 256,
    minimumBoundaryTrim: 128,
    basis: 'Exact independent-reference central sampling; metrics recomputed from actual arrays.',
  }
  report.oracleQualityGates = proceduralGates(
    protocol,
    reference,
    new Map(reference.cases.map((entry) => [entry.id, entry.expected])),
  )
  assert(
    report.oracleQualityGates.every((gate) => gate.pass),
    'Independent oracle violates frozen procedural quality gates; stop before candidate GPU and photographic execution. Reassess the method through an explicit new decision; do not retune this attempt.',
  )
  const { createClarityGpu, createTextureGpu } = await import('./gpu.mjs')
  const { observeResourceHardware } = await import('../../../src/main/resource-settings.ts')
  const { resolveResourcePolicy, DEFAULT_RESOURCE_SETTINGS } =
    await import('../../../src/shared/resource-policy.ts')
  const hardware = await observeResourceHardware(),
    admission = {
      policy: resolveResourcePolicy(
        DEFAULT_RESOURCE_SETTINGS,
        { ram: hardware.ram, gpu: { status: 'unknown', reason: 'adapter-unverified' } },
        0,
      ),
      reservation: { ramBytes: 0, vramBytes: 0 },
    }
  report.hardware = hardware
  report.admission = admission
  report.currentStage = 'clarity-numeric'
  const gpu = await createClarityGpu(),
    images = new Map()
  report.gpuInitialized = true
  report.adapter = gpu.adapter
  report.cases = []
  try {
    for (const entry of reference.cases) {
      signal.throwIfAborted()
      let data = Float32Array.from(entry.rgba)
      const preparation = []
      for (const amount of entry.passes) {
        preparation.push(
          await gpu.prepare(
            {
              data,
              width: entry.width,
              height: entry.height,
              primaries: entry.primaries,
              admission,
            },
            signal,
          ),
        )
        data = (await gpu.apply({ amount, coverage: Float32Array.from(entry.mask) }, signal)).data
      }
      const item = { ...compare(entry, data, protocol.gates), preparation }
      report.cases.push(item)
      images.set(entry.id, data)
      await writeFile(
        join(output, `${entry.id}.f32`),
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      )
      await save(join(output, 'result.json'), report)
      assert(
        item.status === 'passed',
        `${entry.id}: ${item.rgbFailures} RGB gates and ${item.wordMismatches} exact-word gates failed`,
      )
    }
    report.qualityGates = proceduralGates(protocol, reference, images)
    assert(
      report.qualityGates.every((gate) => gate.pass),
      'Candidate violates frozen procedural quality gates; no photographic execution',
    )
    report.currentStage = 'clarity-support'
    const width = 385,
      height = 385,
      center = 192,
      source = new Float32Array(width * height * 4),
      coverage = new Float32Array(width * height).fill(1)
    for (let index = 0; index < coverage.length; index++)
      source.set([0.375, 0.375, 0.375, 1], index * 4)
    source.set([0.5, 0.5, 0.5, 1], (center * width + center) * 4)
    const preparation = await gpu.prepare(
        { data: source, width, height, primaries: 'srgb', admission },
        signal,
      ),
      result = await gpu.apply({ amount: 25, coverage }, signal),
      actualWords = new Uint32Array(result.data.buffer),
      sourceWords = new Uint32Array(source.buffer)
    let outsideChanged = 0,
      maxSupport = 0,
      changedPixels = 0,
      alphaWordMismatches = 0
    for (let index = 0; index < coverage.length; index++) {
      if (actualWords[index * 4 + 3] !== sourceWords[index * 4 + 3]) alphaWordMismatches++
      if (
        [0, 1, 2].some(
          (channel) => actualWords[index * 4 + channel] !== sourceWords[index * 4 + channel],
        )
      ) {
        changedPixels++
        const distance = Math.max(
          Math.abs((index % width) - center),
          Math.abs(Math.floor(index / width) - center),
        )
        maxSupport = Math.max(maxSupport, distance)
        if (distance > protocol.gates.procedural.maximumSupportPx) outsideChanged++
      }
    }
    report.supportProbe = {
      width,
      height,
      center,
      bound: protocol.gates.procedural.maximumSupportPx,
      changedPixels,
      maxSupport,
      outsideChanged,
      alphaWordMismatches,
      preparation,
    }
    assert(
      changedPixels > 0 && outsideChanged === 0 && alphaWordMismatches === 0,
      'Candidate support or alpha words violate frozen bound',
    )
  } finally {
    await gpu.close()
  }
  report.currentStage = 'texture-regression'
  const textureProtocol = JSON.parse(await readFile(textureProtocolPath)),
    textureBytes = await readFile(textureProtocol.reference.file)
  assert(
    digest(textureBytes) === textureProtocol.reference.sha256,
    'Frozen Texture reference changed',
  )
  const textureReference = JSON.parse(textureBytes)
  assert(textureReference.cases.length === 19, 'Wrong Texture regression population')
  const texture = await createTextureGpu()
  report.textureRegression = { adapter: texture.adapter, cases: [] }
  try {
    for (const entry of textureReference.cases) {
      let data = Float32Array.from(entry.rgba)
      for (const amount of entry.passes) {
        await texture.prepare(
          { data, width: entry.width, height: entry.height, primaries: entry.primaries, admission },
          signal,
        )
        data = (await texture.apply({ amount, coverage: Float32Array.from(entry.mask) }, signal))
          .data
      }
      const item = compare(entry, data, textureProtocol.gates)
      report.textureRegression.cases.push(item)
      assert(item.status === 'passed', `Production Texture regression failed: ${entry.id}`)
    }
  } finally {
    await texture.close()
  }
}

async function writeReports(report) {
  const failed = [...(report.oracleQualityGates ?? []), ...(report.qualityGates ?? [])].filter(
    (gate) => !gate.pass,
  )
  const error = String(report.error ?? '')
    .split('\n')[0]
    .slice(0, 1200)
  const summary = `# Masked Clarity numeric: ${report.status}\n\nStage: ${report.currentStage ?? 'preflight'}. ${report.cases?.length ?? 0} candidate cases; ${report.textureRegression?.cases?.length ?? 0} Texture regression cases. Duration ${((report.durationMs ?? 0) / 1000).toFixed(2)}s. GPU initialized: ${report.gpuInitialized === true}.\n\n${error || 'Frozen numerical checks passed; photographic approval remains separate.'}\n\nFailed quality gates: ${failed.map((gate) => gate.id).join(', ') || 'none'}. Background only; no CPU feature fallback or application enablement. See details.md and result.json for inputs, source pins and measurements.\n`
  assert(Buffer.byteLength(summary, 'utf8') <= 4096, 'Summary exceeded compact report budget')
  await save(join(output, 'result.json'), report)
  await writeFile(join(output, 'summary.md'), summary)
  await writeFile(
    join(output, 'details.md'),
    `# Numeric qualification details\n\nAll attempts remain retained. Photo execution requires a passed receipt with identical frozen inputs, source pins and bundle.\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n`,
  )
}

async function worker() {
  const controller = new AbortController(),
    signal = controller.signal,
    started = performance.now(),
    report = {
      version: 1,
      stage: 'numeric',
      status: 'running',
      startedAt: new Date().toISOString(),
      foreground: false,
      gpuInitialized: false,
      cpuFeatureFallback: false,
      productionEnabled: false,
    }
  let timer
  const abort = () => controller.abort(new Error('Owned numeric qualification interrupted'))
  process.once('SIGTERM', abort)
  process.once('SIGINT', abort)
  try {
    const frozen = await verifyFrozenInputs()
    report.protocolSha256 = digest(frozen.protocolBytes)
    report.frozenLockSha256 = digest(frozen.lockBytes)
    report.frozenInputs = frozen.files
    report.bundleSha256 = digest(await readFile(process.argv[1]))
    report.code = JSON.parse(await readFile(join(output, 'bundle-inputs.json')))
    for (const entry of report.code)
      assert(
        (await pin(entry.path)).sha256 === entry.sha256,
        `Implementation changed before execution: ${entry.path}`,
      )
    timer = setTimeout(
      () => controller.abort(new Error('Owned numeric budget exceeded')),
      frozen.protocol.runtime.maxSecondsPerOwnedRun * 1000,
    )
    await writeFile(join(output, 'protocol.json'), frozen.protocolBytes, { flag: 'wx' })
    await writeFile(join(output, 'frozen-lock.json'), frozen.lockBytes, { flag: 'wx' })
    await numeric(frozen, signal, report)
    const after = await verifyFrozenInputs()
    assert(
      digest(after.lockBytes) === report.frozenLockSha256,
      'Frozen lock changed during execution',
    )
    report.codeAfter = await Promise.all(report.code.map((entry) => pin(entry.path)))
    assert(
      JSON.stringify(report.code) === JSON.stringify(report.codeAfter),
      'Transitive implementation changed during execution',
    )
    report.currentStage = 'complete'
    report.status = 'passed'
  } catch (error) {
    report.status = 'failed'
    report.error = String(error.stack ?? error)
    process.exitCode = 1
  } finally {
    clearTimeout(timer)
    process.removeListener('SIGTERM', abort)
    process.removeListener('SIGINT', abort)
    report.durationMs = performance.now() - started
    report.finishedAt = new Date().toISOString()
    await writeReports(report)
    console.log(`numeric: ${report.status} (${report.currentStage ?? 'input-preflight'})`)
  }
}

async function main() {
  if (args.includes('--worker')) return worker()
  await mkdir(dirname(output), { recursive: true })
  const realParent = await realpath(dirname(output)),
    realRoot = await realpath(artifactRoot)
  assert(
    realParent === realRoot || within(realRoot, realParent),
    'Output parent escapes artifact ownership',
  )
  await mkdir(output, { recursive: false })
  const started = performance.now()
  let child,
    killed = false,
    hardStop,
    timer
  const stop = () => {
    if (!child?.pid) return
    killed = true
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
    hardStop = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }, 2000)
    hardStop.unref()
  }
  try {
    const frozen = await verifyFrozenInputs()
    await copyFile(fileURLToPath(import.meta.url), join(output, 'generator.mjs'))
    const { build } = await import('esbuild'),
      bundle = join(output, 'worker.mjs'),
      result = await build({
        entryPoints: [fileURLToPath(import.meta.url)],
        outfile: bundle,
        bundle: true,
        platform: 'node',
        format: 'esm',
        packages: 'external',
        metafile: true,
      })
    const paths = Object.keys(result.metafile.inputs)
        .map((path) => relative(process.cwd(), resolve(path)))
        .sort(),
      before = await Promise.all(paths.map(pin))
    await save(join(output, 'bundle-inputs.json'), before)
    await save(join(output, 'bundle-metafile.json'), result.metafile)
    // A second unchanged build closes the source-hash/bundle collection window.
    await build({
      entryPoints: [fileURLToPath(import.meta.url)],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
      packages: 'external',
    })
    assert(
      JSON.stringify(before) === JSON.stringify(await Promise.all(paths.map(pin))),
      'Source changed while bundling',
    )
    const require = createRequire(import.meta.url),
      executable = join(
        dirname(require.resolve(`node-${process.platform}-${process.arch}/package.json`)),
        'bin/node',
      ),
      env = { ...process.env }
    delete env.NODE_OPTIONS
    delete env.ELECTRON_RUN_AS_NODE
    child = spawn(executable, [bundle, ...args, '--worker'], {
      env,
      detached: true,
      stdio: 'inherit',
    })
    timer = setTimeout(stop, (frozen.protocol.runtime.maxSecondsPerOwnedRun + 10) * 1000)
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const outcome = await new Promise((accept, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => accept({ code, signal }))
    })
    await save(join(output, 'worker-exit.json'), { ...outcome, interrupted: killed })
    let report
    try {
      report = JSON.parse(await readFile(join(output, 'result.json')))
    } catch {
      /* Retain an interrupted worker's launch evidence below. */
    }
    if (outcome.code !== 0 || killed || report?.status !== 'passed') {
      process.exitCode = 1
      if (!report || report.status === 'running' || killed)
        await writeReports({
          ...(report ?? {}),
          version: 1,
          stage: 'numeric',
          status: 'failed',
          currentStage: report?.currentStage ?? 'worker-exit',
          foreground: false,
          cpuFeatureFallback: false,
          productionEnabled: false,
          error: report?.error ?? `Owned worker did not complete: ${JSON.stringify(outcome)}`,
          durationMs: performance.now() - started,
        })
    }
  } catch (error) {
    process.exitCode = 1
    await writeReports({
      version: 1,
      stage: 'numeric',
      status: 'failed',
      currentStage: 'launch-preflight',
      foreground: false,
      gpuInitialized: false,
      cpuFeatureFallback: false,
      productionEnabled: false,
      error: String(error.stack ?? error),
      durationMs: performance.now() - started,
    })
  } finally {
    clearTimeout(timer)
    clearTimeout(hardStop)
    process.removeListener('SIGINT', stop)
    process.removeListener('SIGTERM', stop)
    if (child?.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* The owned group has already exited. */
      }
    }
  }
}

await main()
