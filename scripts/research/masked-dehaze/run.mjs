import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = 'assets/tests/references/masked-dehaze'
const lockPath = `${root}/frozen-lock.json`
const files = [
  `${root}/protocol.json`,
  `${root}/reference.json`,
  `${root}/photo-cases.json`,
  'scripts/research/masked-dehaze/reference.py',
  'package-lock.json',
]
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const save = (path, data) => writeFile(path, `${JSON.stringify(data, null, 2)}\n`)

async function verifyPins() {
  const lock = JSON.parse(await readFile(lockPath, 'utf8'))
  if (lock.version !== 1 || Object.keys(lock.sha256).length !== files.length)
    throw new Error('Missing or invalid frozen Dehaze inputs')
  for (const file of files) {
    if (hash(await readFile(file)) !== lock.sha256[file])
      throw new Error(`Frozen Dehaze input changed: ${file}`)
  }
  return { ...lock, path: lockPath }
}

async function runWorker(output, stage) {
  const controller = new AbortController()
  const interrupt = () => controller.abort(new Error('The Dehaze study was interrupted'))
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  const started = performance.now()
  const report = {
    stage,
    status: 'running',
    runtime: { platform: process.platform, arch: process.arch, node: process.version },
    numeric: [],
  }
  try {
    report.inputs = await verifyPins()
    const { runNumeric } = await import('./numeric.mjs')
    const { createDehazeGpu } = await import('./gpu.mjs')
    const reference = JSON.parse(await readFile(`${root}/reference.json`, 'utf8'))
    report.currentStage = 'numeric'
    report.device = await runNumeric({
      createGpu: createDehazeGpu,
      reference,
      signal: controller.signal,
      results: report.numeric,
    })
    if (stage === 'photo') {
      report.currentStage = 'photo'
      const { runPhoto } = await import('./photo.mjs')
      report.photo = await runPhoto({
        output,
        createGpu: createDehazeGpu,
        signal: controller.signal,
      })
    }
    report.status = 'passed'
  } catch (error) {
    report.status = 'failed'
    report.error = String(error.stack ?? error)
    process.exitCode = 1
  } finally {
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', interrupt)
    await writeReports(output, { ...report, durationMs: performance.now() - started })
  }
}

async function writeReports(output, report) {
  await save(join(output, 'result.json'), report)
  const summary = [
    `# Masked Dehaze ${report.stage} study`,
    '',
    `- **${report.status}** in ${(report.durationMs / 1000).toFixed(2)} s.`,
    `- ${report.numeric.length} GPU/reference probes completed.`,
    `- Fur, edge, color, noise and atmosphere still require photographic review.`,
    '- [Detailed measurements, input pins and artifact paths](result.json).',
  ]
  if (report.error)
    summary.push(`- Last stage ${report.currentStage ?? 'launch'}: ${report.error.split('\n')[0]}`)
  await writeFile(join(output, 'summary.md'), `${summary.join('\n')}\n`)
}

async function launch(output, stage) {
  const started = performance.now()
  await mkdir(dirname(output), { recursive: true })
  await mkdir(output)
  let child
  let timer
  let terminateTimer
  const kill = (signal) => {
    if (!child?.pid) return
    if (process.platform === 'win32') return child.kill(signal)
    try {
      process.kill(-child.pid, signal)
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  const interrupt = () => {
    kill('SIGTERM')
    terminateTimer ??= setTimeout(() => kill('SIGKILL'), 2_000)
  }
  try {
    await verifyPins()
    const { build } = await import('esbuild')
    const worker = join(output, 'worker.mjs')
    const result = await build({
      entryPoints: [fileURLToPath(import.meta.url)],
      outfile: worker,
      bundle: true,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      metafile: true,
    })
    const sources = Object.keys(result.metafile.inputs).sort()
    const pins = await Promise.all(
      sources.map(async (path) => ({ path, sha256: hash(await readFile(path)) })),
    )
    await save(join(output, 'bundle-inputs.json'), pins)
    const require = createRequire(import.meta.url)
    const node = join(
      dirname(require.resolve(`node-${process.platform}-${process.arch}/package.json`)),
      'bin/node',
    )
    const env = { ...process.env }
    delete env.NODE_OPTIONS
    delete env.ELECTRON_RUN_AS_NODE
    child = spawn(node, [worker, '--stage', stage, '--output', output, '--worker'], {
      detached: true,
      stdio: 'inherit',
      env,
    })
    process.once('SIGINT', interrupt)
    process.once('SIGTERM', interrupt)
    timer = setTimeout(interrupt, 240_000)
    const exit = await new Promise((accept, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => accept({ code, signal }))
    })
    await save(join(output, 'worker-exit.json'), exit)
    if (exit.code !== 0) process.exitCode = 1
    try {
      await readFile(join(output, 'summary.md'))
    } catch {
      throw new Error(`Bundled worker exited without a receipt: ${JSON.stringify(exit)}`)
    }
  } catch (error) {
    process.exitCode = 1
    await writeReports(output, {
      stage,
      numeric: [],
      status: 'failed',
      currentStage: 'launch',
      error: String(error.stack ?? error),
      durationMs: performance.now() - started,
    })
  } finally {
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', interrupt)
    clearTimeout(timer)
    clearTimeout(terminateTimer)
    if (terminateTimer) kill('SIGKILL')
  }
}

const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const stage = option('--stage')
const target = option('--output')
const output = resolve(target ?? '')
const suffix = relative(resolve('artifacts/masked-dehaze'), output)
if (!['numeric', 'photo'].includes(stage) || !target || !suffix || suffix.startsWith('..'))
  throw new Error('Use --stage numeric|photo --output artifacts/masked-dehaze/NEW_DIRECTORY')

await (args.includes('--worker') ? runWorker(output, stage) : launch(output, stage))
