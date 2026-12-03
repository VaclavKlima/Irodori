import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { nativeCodecChecksum } from '../../src/shared/export-codec.ts'

const directory = process.argv[2]
const binary = await readFile(join(directory, 'irodori-ultrahdr'))
await writeFile(
  join(directory, 'SHA256SUMS'),
  nativeCodecChecksum(createHash('sha256').update(binary).digest('hex')),
)
