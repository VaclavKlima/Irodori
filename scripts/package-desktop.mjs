import { packager } from '@electron/packager'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { installLauncher } from './desktop-launcher.mjs'
import { stageRawSources } from './desktop-raw-sources.mjs'
import { hostRuntimeFile, stageRuntimeNotices } from './desktop-runtime.mjs'

const root = resolve('.'),
  require = createRequire(import.meta.url)
if (!['darwin', 'linux'].includes(process.platform))
  throw new Error('Local packaging currently supports macOS and Linux hosts.')
const options = process.argv.slice(2)
const candidate = options.includes('--linux-candidate')
if (
  options.length > 1 ||
  options.some((arg) => !['--install-launcher', '--linux-candidate'].includes(arg))
)
  throw new Error('Usage: npm run package:desktop -- [--install-launcher | --linux-candidate]')
if (candidate && (process.platform !== 'linux' || process.arch !== 'x64'))
  throw new Error('The Linux download candidate requires a Linux x86-64 build.')
if (options.includes('--install-launcher') && process.platform !== 'linux')
  throw new Error('Launcher installation requires Linux.')
await access(join(root, 'out/main/index.js'))
const stageRoot = join(root, 'artifacts/packaging')
await mkdir(stageRoot, { recursive: true })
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
  await stageRawSources(root, stage)
  await stageRuntimeNotices(root, stage, lock)
  if (candidate) {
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
    out: candidate ? await mkdtemp(join(stageRoot, 'linux-candidate-')) : join(root, 'dist'),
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
    overwrite: !candidate,
    osxSign: false,
    osxNotarize: false,
    darwinDarkModeSupport: true,
  })
  if (candidate) {
    // Some upstream Linux provider .so files are 0666. A relocated application
    // must not allow other users to replace code or rely on the extractor's umask.
    for (const path of paths) {
      await cp('scripts/release/LINUX-README.md', join(path, 'READ-ME-FIRST.md'))
      execFileSync('chmod', ['-R', 'go-w,a-s', '--', path])
    }
  }
  if (options.includes('--install-launcher'))
    console.log(`Launcher: ${await installLauncher(paths[0])}`)
  console.log(
    `${candidate ? 'Private Linux candidate' : 'Unsigned local application'}: ${paths.join(', ')}`,
  )
} finally {
  await rm(stage, { recursive: true, force: true })
}
