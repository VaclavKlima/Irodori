import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import inputs from '../vendor/libraw/sources.json' with { type: 'json' }
import wrapper from '../vendor/libraw/package.json' with { type: 'json' }

/** Ship a usable source root. Do not copy a maintainer's working directory, logs or credentials. */
export async function stageRawSources(root, stage) {
  const destination = join(stage, 'sources/libraw')
  const files = [
    'scripts/native-raw/build-linux.mjs',
    'third_party/libraw/LICENSE.CDDL',
    'third_party/libraw/README.md',
    ...['ahd-shader.ts', 'raw-renderer.ts', 'raw-source.ts', 'sensor-blend.ts'].map(
      (name) => `src/main/gpu/${name}`,
    ),
    ...inputs.nativeHostFiles.map((name) => `native/raw-source/${name}`),
    ...[
      'README.md',
      'NOTICE',
      'rebuild.sh',
      'sources.json',
      'package.json',
      `irodori-libraw-wasm-${wrapper.version}.tgz`,
    ].map((name) => `vendor/libraw/${name}`),
  ]
  for (const { archive, sha256 } of [inputs.libraw, inputs.wrapper]) {
    const name = `vendor/libraw/sources/${archive}`
    if (
      createHash('sha256')
        .update(await readFile(join(root, name)))
        .digest('hex') !== sha256
    )
      throw new Error(`The decoder source archive does not match the pinned build: ${archive}`)
    files.push(name)
  }
  for (const file of files) {
    const target = join(destination, file)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(join(root, file), target)
  }
}
