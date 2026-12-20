import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// Only the container parser, EXIF reader and muxer may be linked into the adapter.
const lock = await readFile('native/heic/Cargo.lock', 'utf8')
for (const [, name] of lock.matchAll(/^name = "([^"]+)"$/gm)) {
  if (!['irodori-heic', 'heifer', 'heifer-isobmff'].includes(name))
    throw new Error(`Unexpected dependency in the system HEIC adapter: ${name}`)
}
const mac = process.platform === 'darwin'
const cargoHome = resolve(process.env.CARGO_HOME ?? join(homedir(), '.cargo'))
const target = resolve('native/heic/target')
execFileSync(
  'cargo',
  ['build', '--locked', '--release', '--manifest-path', 'native/heic/Cargo.toml'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(mac ? { MACOSX_DEPLOYMENT_TARGET: '26.0' } : {}),
      CARGO_TARGET_DIR: target,
      CARGO_ENCODED_RUSTFLAGS: [
        `--remap-path-prefix=${cargoHome}=/cargo`,
        `--remap-path-prefix=${process.cwd()}=/irodori`,
      ].join('\x1f'),
    },
  },
)
const name = 'irodori-heic'
const executable = join(target, 'release', name)
const binary = await readFile(executable)
const linkage = execFileSync(mac ? 'otool' : 'readelf', [mac ? '-L' : '-d', executable], {
  encoding: 'utf8',
})
if (
  binary.includes(cargoHome) ||
  binary.includes(process.cwd()) ||
  /lib(x265|de265|avcodec)/i.test(linkage) ||
  (mac
    ? !linkage.includes('/ImageIO.framework/') ||
      !linkage.includes('/CoreImage.framework/') ||
      linkage.includes('libheif')
    : !linkage.includes('[libheif.so.1]'))
)
  throw new Error('Review the system HEIC adapter dependencies before packaging.')

const directory = 'out/main/heic'
await mkdir(directory, { recursive: true })
for (const file of await readdir(directory, { withFileTypes: true })) {
  if (!file.isFile() || ![name, 'LICENSE-MIT', 'SHA256SUMS'].includes(file.name))
    throw new Error('Unexpected HEIC build output. Start from a clean out/main/heic directory.')
}
await copyFile(executable, join(directory, name))
await copyFile('assets/app/heic/LICENSE-MIT', join(directory, 'LICENSE-MIT'))
await writeFile(
  join(directory, 'SHA256SUMS'),
  `${createHash('sha256').update(binary).digest('hex')}  ${name}\n`,
)
