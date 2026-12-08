import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'

// These packages distribute multiple native platforms in one npm tarball.
// Preserve shared JS and notices, but don't redistribute unused foreign executables.
export function hostRuntimeFile(
  packageName,
  relativeFile,
  platform = process.platform,
  arch = process.arch,
) {
  const [first, second, third, fourth] = relativeFile.split(sep)
  if (packageName === 'node-pty') {
    // node-gyp's makefiles and intermediate objects can contain absolute build paths.
    if (first === 'node-addon-api') return false
    if (first === 'build' && second)
      return (
        second === 'Release' &&
        (!third ||
          ['pty.node', 'spawn-helper', 'conpty.node', 'conpty_console_list.node'].includes(third))
      )
    if (
      platform !== 'win32' &&
      ((first === 'third_party' && second === 'conpty') ||
        (first === 'deps' && second === 'winpty'))
    )
      return false
  }
  if (packageName === 'onnxruntime-node' && first === 'bin' && /^napi-v\d+$/.test(second) && third)
    return third === platform && (!fourth || fourth === arch)
  if (
    (packageName === 'webgpu' && first === 'dist') ||
    (packageName === 'node-pty' && first === 'prebuilds')
  ) {
    if (/^(darwin|linux|win32)-/.test(second))
      return (
        second ===
        (packageName === 'webgpu' && platform === 'darwin'
          ? 'darwin-universal'
          : `${platform}-${arch}`)
      )
  }
  return true
}

// A dependency bump requires a deliberate review of its release-specific texts.
export async function stageRuntimeNotices(root, stage, lock) {
  const versions = {
    'onnxruntime-node': '1.31.1',
    'onnxruntime-common': '1.31.1',
    'exiftool-vendored.pl': '13.59.3',
  }
  if (process.platform === 'linux' && process.arch === 'x64')
    versions['@img/sharp-libvips-linux-x64'] = '1.3.5'
  for (const [name, version] of Object.entries(versions)) {
    if (lock[`node_modules/${name}`]?.version !== version)
      throw new Error(`Review bundled notices for ${name} before packaging this version.`)
  }
  const texts = {
    'exiftool/Artistic': 'dd90d4f42e4dcadf5a7c09eea0189d93c7b37ae560c91f0f6d5233ed3b9292a2',
    'exiftool/Copying': '8979e6dd61852041643c5c5c40ea63b2bd1b438a67d114e62cbaef808c514315',
    'onnxruntime/LICENSE': '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
    'onnxruntime/ThirdPartyNotices.txt':
      '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3',
    'sharp-libvips/THIRD-PARTY-NOTICES.md':
      '6f0d5086e3bcbee12bcdacf5878b31d1104002aeecaeb241d3fff466108082fe',
    'sharp-libvips/LGPL-3.0.txt':
      'e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118',
    'sharp-libvips/GPL-3.0.txt': '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986',
  }
  const source = join(root, 'assets/app/licenses/desktop-runtime')
  const destination = join(stage, 'licenses/desktop-runtime')
  for (const [file, digest] of Object.entries(texts)) {
    const path = join(source, file)
    if (
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex') !== digest
    )
      throw new Error(`Unexpected third-party notice: ${file}`)
    await mkdir(dirname(join(destination, file)), { recursive: true })
    await copyFile(path, join(destination, file))
  }
  await copyFile(join(source, 'README.md'), join(destination, 'README.md'))
}
