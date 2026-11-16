// Neutral source preparation only. This module never imports a Clarity operator.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { execFile, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const check = (condition, message) => {
  if (!condition) throw new Error(message)
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const save = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`)
const hash = async (path) => {
  const value = createHash('sha256')
  for await (const bytes of createReadStream(path)) value.update(bytes)
  return value.digest('hex')
}
const pin = async (path) => ({
  path: resolve(path),
  sha256: await hash(path),
  bytes: (await stat(path)).size,
})

async function tracked(path, expected) {
  await promisify(execFile)('git', ['ls-files', '--error-unmatch', '--', path])
  await promisify(execFile)('git', ['diff', '--quiet', 'HEAD', '--', path])
  const result = await pin(path)
  check(!expected || result.sha256 === expected, `Tracked original/notice differs: ${path}`)
  return result
}

/** Prepare unchanged production pixels and viewing evidence, never a candidate. */
export async function prepareSourceCase({ entry, output, signal }) {
  const { PreviewProcess } = await import('../../../src/main/preview-process.ts')
  const { prepareNativeRawExecutable } = await import('../../../src/main/native-raw-executable.ts')
  const { validateWorkingAsset, workingSourceIdentity } =
    await import('../../../src/main/working-assets.ts')
  const { neutralAdjustments } = await import('../../../src/shared/adjustments.ts')
  const { noLensSettings } = await import('../../../src/shared/lens.ts')
  signal ??= new AbortController().signal
  const directory = resolve(output)
  await mkdir(directory, { recursive: false })
  const report = {
    version: 1,
    id: entry.id,
    status: 'running',
    scope: 'Neutral production source and original SDR proof only; no Clarity execution.',
    case: entry,
    startedAt: new Date().toISOString(),
    runtime: { platform: process.platform, arch: process.arch, node: process.version },
    code: await Promise.all(
      [
        'out/main/preview-worker.js',
        'src/main/preview-process.ts',
        'src/main/processing/hdr-processing.ts',
        'src/shared/adjustments.ts',
        'package-lock.json',
      ].map(pin),
    ),
  }
  const processor = new PreviewProcess(resolve('out/main/preview-worker.js'), 240000, 30000, () =>
    prepareNativeRawExecutable(resolve('out/main')),
  )
  const started = performance.now()
  try {
    report.source = await tracked(entry.source, entry.sha256)
    check(report.source.bytes === entry.bytes, 'Original source byte count changed')
    report.notice = await tracked(entry.notice)
    report.licenseNotice = await tracked(entry.licenseNotice)
    const metadata = await processor.inspect(resolve(entry.source), signal)
    const options = {
      metadata,
      settings: { ...noLensSettings },
      revision: 0,
      processing: entry.preparation,
      adjustments: structuredClone(neutralAdjustments),
      prepareLinear: true,
    }
    const frame = await processor.renderFull(resolve(entry.source), directory, signal, options)
    check(frame.linear, 'Production source did not return authoritative linear pixels')
    check(
      frame.width === entry.width && frame.height === entry.height,
      'Expected native dimensions differ; inspect and version source selection before continuing',
    )
    check(
      frame.format === 'rgba8-srgb' &&
        frame.byteLength === frame.width * frame.height * 4 &&
        (frame.diagnostics?.proofBackend ?? frame.diagnostics?.backend) === 'gpu',
      'Neutral proof requires the unchanged production GPU SDR renderer',
    )
    const asset = {
      ...frame.linear,
      path: join(directory, 'linear.f32'),
      width: frame.width,
      height: frame.height,
    }
    await validateWorkingAsset(asset, signal)
    const pixels = await readFile(join(directory, 'full.rgba'))
    check(
      pixels.length === frame.byteLength && digest(pixels) === frame.sha256,
      'Original production proof hash or dimensions differ',
    )
    report.frame = frame
    report.asset = asset
    report.sourceIdentity = workingSourceIdentity(entry.sha256, options, true)
    report.options = options
    report.originalProof = await pin(join(directory, 'full.rgba'))
    report.views = []
    const raw = { width: frame.width, height: frame.height, channels: 4 }
    const overview = join(directory, 'source-overview.png')
    const overviewInfo = await sharp(pixels, { raw })
      .resize({ width: 1100, height: 800, fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(overview)
    report.views.push({
      kind: 'overview',
      ...(await pin(overview)),
      width: overviewInfo.width,
      height: overviewInfo.height,
      meaning: 'Neutral source location review only; resampled, not native-detail acceptance.',
    })
    for (const region of entry.regions) {
      check(
        [region.left, region.top, region.width, region.height].every(Number.isSafeInteger) &&
          region.left >= 0 &&
          region.top >= 0 &&
          region.width > 0 &&
          region.height > 0 &&
          region.left + region.width <= frame.width &&
          region.top + region.height <= frame.height,
        `Frozen source region outside native frame: ${region.name}`,
      )
      const path = join(directory, `${region.name}.png`)
      await sharp(pixels, { raw })
        .extract({
          left: region.left,
          top: region.top,
          width: region.width,
          height: region.height,
        })
        .png()
        .toFile(path)
      report.views.push({
        kind: 'native-region',
        region,
        ...(await pin(path)),
        sourcePixelsPerPngPixel: 1,
      })
    }
    check(
      (await tracked(entry.source, entry.sha256)).sha256 === report.source.sha256,
      'Original changed',
    )
    report.codeAfter = await Promise.all(report.code.map((item) => pin(item.path)))
    check(
      JSON.stringify(report.code) === JSON.stringify(report.codeAfter),
      'Processing code changed',
    )
    report.status = 'neutral-source-ready-for-source-only-inspection'
  } catch (error) {
    report.status = 'failed'
    report.error = String(error.stack ?? error)
    throw error
  } finally {
    try {
      await processor.close(true)
      report.cleanup = 'closed'
    } catch (error) {
      report.status = 'failed'
      report.cleanupError = String(error)
    }
    report.durationMs = performance.now() - started
    report.finishedAt = new Date().toISOString()
    await save(join(directory, 'source.json'), report)
  }
  check(report.status !== 'failed', report.cleanupError ?? 'Neutral source preparation failed')
  return report
}

async function main() {
  const args = process.argv.slice(2)
  const option = (name, fallback) => {
    const index = args.indexOf(name)
    if (index < 0) return fallback
    check(args[index + 1], `Missing ${name} value`)
    return args[index + 1]
  }
  const output = resolve(option('--output', ''))
  const outputRelative = relative(resolve('artifacts'), output)
  check(
    args.includes('--output') &&
      outputRelative &&
      !outputRelative.startsWith('..') &&
      !outputRelative.startsWith('/'),
    'Use --output NEW_DIRECTORY inside artifacts/',
  )
  if (!args.includes('--worker')) {
    await mkdir(output, { recursive: false })
    await copyFile(fileURLToPath(import.meta.url), join(output, 'source-generator.mjs'))
    const { build } = await import('esbuild')
    const bundle = join(output, 'source-worker.mjs')
    await build({
      entryPoints: [fileURLToPath(import.meta.url)],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
      packages: 'external',
    })
    const require = createRequire(import.meta.url)
    const executable = join(
      dirname(require.resolve(`node-${process.platform}-${process.arch}/package.json`)),
      'bin/node',
    )
    const env = { ...process.env }
    delete env.NODE_OPTIONS
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(executable, [bundle, ...args, '--worker'], {
      detached: true,
      env,
      stdio: 'inherit',
    })
    const stop = () => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }
    const timer = setTimeout(stop, 610000)
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    try {
      const outcome = await new Promise((accept, reject) => {
        child.once('error', reject)
        child.once('close', (code, signal) => accept({ code, signal }))
      })
      await save(join(output, 'source-worker-exit.json'), outcome)
      if (outcome.code !== 0) process.exitCode = 1
    } finally {
      clearTimeout(timer)
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
      stop()
    }
    return
  }
  const casesPath = resolve('assets/tests/references/masked-clarity/photo-cases.json')
  const casesBytes = await readFile(casesPath)
  const manifest = JSON.parse(casesBytes)
  check(manifest.id === 'masked-clarity-source-cases-v1', 'Wrong source-selection manifest')
  const selected = manifest.cases.filter(
    (entry) => entry.enabled && (!args.includes('--case') || entry.id === option('--case')),
  )
  check(selected.length > 0, 'No source selected')
  await writeFile(join(output, 'photo-cases.json'), casesBytes, { flag: 'wx' })
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(new Error('Neutral preparation timed out')),
    600000,
  )
  const report = {
    version: 1,
    issue: 81,
    scope: 'Neutral sources only; no candidate processing or application enablement.',
    status: 'running',
    manifest: { path: casesPath, sha256: digest(casesBytes) },
    cases: [],
  }
  try {
    for (const entry of selected) {
      const source = await prepareSourceCase({
        entry,
        output: join(output, entry.id),
        signal: controller.signal,
      })
      report.cases.push({
        id: entry.id,
        status: source.status,
        path: join(output, entry.id, 'source.json'),
      })
      await save(join(output, 'sources.json'), report)
      console.log(`${entry.id}: ${source.status}`)
    }
    report.status = 'neutral-sources-ready'
  } catch (error) {
    report.status = 'failed'
    report.error = String(error.stack ?? error)
    process.exitCode = 1
  } finally {
    clearTimeout(timer)
    await save(join(output, 'sources.json'), report)
    await writeFile(
      join(output, 'summary.md'),
      `# Masked Clarity source preparation: ${report.status}\n\n${report.cases.length} neutral sources prepared. No Clarity operator ran. Source masks and crops require source-only inspection before freezing. See sources.json and each source.json for identity, proof, dimensions, runtime and cleanup evidence.\n`,
    )
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
