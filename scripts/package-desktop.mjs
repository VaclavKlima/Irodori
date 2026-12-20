import { packager } from '@electron/packager'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { installLauncher } from './desktop-launcher.mjs'
import { stageRawSources } from './desktop-raw-sources.mjs'
import { hostRuntimeFile, stageRuntimeNotices } from './desktop-runtime.mjs'
import { highlightsFile } from '../src/main/desktop-releases.ts'
import { stageDesktopHighlights } from './release/desktop-highlights.ts'

const root = resolve('.'),
  require = createRequire(import.meta.url)
if (!['darwin', 'linux'].includes(process.platform))
  throw new Error('Local packaging currently supports macOS and Linux hosts.')
const [option, directory, ...extra] = process.argv.slice(2)
const linuxCandidate = option === '--linux-candidate'
const macCandidate = option === '--mac-candidate'
if (
  extra.length ||
  (macCandidate ? !directory || directory.startsWith('--') : directory !== undefined) ||
  (option !== undefined && !macCandidate && !linuxCandidate && option !== '--install-launcher')
)
  throw new Error(
    'Usage: npm run package:desktop -- [--install-launcher | --linux-candidate | --mac-candidate NEW_DIRECTORY]',
  )
if (macCandidate && (process.platform !== 'darwin' || process.arch !== 'arm64'))
  throw new Error('The Mac download candidate requires an Apple Silicon Mac.')
if (linuxCandidate && (process.platform !== 'linux' || process.arch !== 'x64'))
  throw new Error('The Linux download candidate requires a Linux x86-64 build.')
if (option === '--install-launcher' && process.platform !== 'linux')
  throw new Error('Launcher installation requires Linux.')
await access(join(root, 'out/main/index.js'))
const stageRoot = join(root, 'artifacts/packaging')
await mkdir(stageRoot, { recursive: true })
let output = join(root, 'dist')
if (linuxCandidate) output = await mkdtemp(join(stageRoot, 'linux-candidate-'))
if (macCandidate) {
  output = resolve(directory)
  await mkdir(output, { mode: 0o700 })
}
const stage = await mkdtemp(join(stageRoot, 'stage-'))
try {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'))
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8')).packages
  await writeFile(
    join(stage, 'package.json'),
    JSON.stringify(
      {
        name: pkg.name,
        productName: pkg.productName,
        version: pkg.version,
        description: pkg.description,
        type: 'module',
        main: pkg.main,
        license: pkg.license,
        // A sealed package contains the dependency, not the checkout's file: tarball path.
        dependencies: Object.fromEntries(
          Object.entries(pkg.dependencies).map(([name, spec]) => [
            name,
            spec.startsWith('file:') ? lock[`node_modules/${name}`].version : spec,
          ]),
        ),
        optionalDependencies: pkg.optionalDependencies,
      },
      null,
      2,
    ),
  )
  await cp('out', join(stage, 'out'), { recursive: true })
  await cp('LICENSE', join(stage, 'LICENSE'))
  await cp('NOTICE', join(stage, 'NOTICE'))
  const highlights = await stageDesktopHighlights(root, stage, pkg.version)
  await stageRawSources(root, stage)
  await stageRuntimeNotices(root, stage, lock)
  if (linuxCandidate) {
    const tools = join(root, 'scripts/release')
    const sources = join(stage, 'sources/linux')
    await mkdir(sources, { recursive: true })
    for (const file of ['linux-sources.py', 'linux-sources.lock.json', 'LINUX-SOURCES.md'])
      await cp(join(tools, file), join(sources, file))
    execFileSync(
      'python3',
      [
        join(tools, 'linux-sources.py'),
        process.env.IRODORI_LINUX_SOURCE_CACHE ?? join(root, 'artifacts/linux-distribution-inputs'),
        '--offline',
        '--notices',
        join(stage, 'licenses/linux-components'),
      ],
      { stdio: 'inherit' },
    )
  }
  await mkdir(join(stage, 'licenses'), { recursive: true })
  await cp('assets/app/fonts/lato/OFL.txt', join(stage, 'licenses/Lato-OFL.txt'))
  await cp('assets/app/icons/manifest.json', join(stage, 'licenses/Little-Jizo-provenance.json'))
  await cp(
    'assets/app/licenses/halide-texture-LICENSE.txt',
    join(stage, 'licenses/Halide-Texture-MIT.txt'),
  )
  await cp('assets/app/licenses/README.md', join(stage, 'licenses/Texture-provenance.md'))
  const packages = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .filter((p) => p !== root)
  const excluded = new Set([
    'node_modules',
    '.git',
    'tests',
    'test',
    'fixtures',
    '__tests__',
    'examples',
    'benchmarks',
    'benchmark',
  ])
  for (const source of packages) {
    const target = join(stage, relative(root, source))
    await mkdir(dirname(target), { recursive: true })
    await cp(source, target, {
      recursive: true,
      dereference: true,
      filter: (path) =>
        hostRuntimeFile(basename(source), relative(source, path)) &&
        !relative(source, path)
          .split(sep)
          .some((part) => excluded.has(part)),
    })
  }
  const paths = await packager({
    dir: stage,
    // Keep an installed/local dist intact. A candidate is not a public release.
    out: output,
    name: 'Irodori',
    executableName: process.platform === 'darwin' ? 'Irodori' : 'irodori',
    appBundleId: 'io.github.vaclavklima.Irodori',
    appCategoryType: 'public.app-category.photography',
    platform: process.platform,
    arch: process.arch,
    electronVersion: require('electron/package.json').version,
    icon: resolve(
      process.platform === 'darwin'
        ? 'assets/app/icons/generated/irodori.icns'
        : 'assets/app/icons/generated/icon-256.png',
    ),
    asar: false,
    prune: false,
    overwrite: !linuxCandidate && !macCandidate,
    osxSign: false,
    osxNotarize: false,
    darwinDarkModeSupport: true,
  })
  for (const path of paths) {
    const resources = process.platform === 'darwin' ? 'Irodori.app/Contents/Resources' : 'resources'
    if ((await readFile(join(path, resources, 'app', highlightsFile), 'utf8')) !== highlights)
      throw new Error('Packaged desktop highlights do not match the changelog.')
  }
  if (linuxCandidate) {
    // Some upstream Linux provider .so files are 0666. A relocated application
    // must not allow other users to replace code or rely on the extractor's umask.
    for (const path of paths) {
      await cp('scripts/release/LINUX-README.md', join(path, 'READ-ME-FIRST.md'))
      execFileSync('chmod', ['-R', 'go-w,a-s', '--', path])
    }
  }
  if (option === '--install-launcher') console.log(`Launcher: ${await installLauncher(paths[0])}`)
  const label = linuxCandidate
    ? 'Private Linux candidate'
    : macCandidate
      ? 'Private Mac candidate'
      : 'Unsigned local application'
  console.log(`${label}: ${paths.join(', ')}`)
} finally {
  await rm(stage, { recursive: true, force: true })
}
